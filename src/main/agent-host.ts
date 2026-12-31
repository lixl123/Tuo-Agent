import {
  createAgentSession,
  ModelRuntime,
  type AgentSession,
  type AgentSessionEvent
} from '@earendil-works/pi-coding-agent'
import type {
  AddCustomModelRequest,
  AgentState,
  AgentUiEvent,
  CustomProvider,
  ImageAttachment,
  ListProviderModelsRequest,
  MessageRole,
  ModelOption,
  ProviderModelInfo,
  QueueBehavior,
  UsageInfo
} from '../shared/protocol'
import { CustomProviderStore, findPreset, toPiProviderConfig } from './custom-providers.js'
import { fetchProviderModels } from './provider-models.js'

type Listener = (event: AgentUiEvent) => void

interface MessageParts {
  text: string
  thinking: string
}

/** Split a pi message into the plain text and the thinking text the UI shows. */
function extractParts(message: any): MessageParts {
  const parts: MessageParts = { text: '', thinking: '' }
  const content = message?.content

  if (typeof content === 'string') {
    parts.text = content
    return parts
  }
  if (!Array.isArray(content)) return parts

  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.text += block.text
    } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
      parts.thinking += block.thinking
    }
  }
  return parts
}

function toRole(message: any): MessageRole {
  switch (message?.role) {
    case 'user':
      return 'user'
    case 'assistant':
      return 'assistant'
    case 'toolResult':
      return 'toolResult'
    default:
      return 'other'
  }
}

/** Turn an arbitrary tool result payload into readable text. */
function stringifyToolResult(result: any): string {
  if (result == null) return ''
  if (typeof result === 'string') return result
  const content = (result as any).content
  if (Array.isArray(content)) {
    return content
      .map((block: any) => {
        if (typeof block === 'string') return block
        if (block?.type === 'text' && typeof block.text === 'string') return block.text
        return ''
      })
      .filter(Boolean)
      .join('\n')
  }
  try {
    return JSON.stringify(result, null, 2)
  } catch {
    return String(result)
  }
}

function stringifyArgs(args: any): string {
  if (args == null) return ''
  if (typeof args === 'string') return args
  try {
    return JSON.stringify(args, null, 2)
  } catch {
    return String(args)
  }
}

/** Extract provider usage from an assistant message, when it reports one. */
function extractUsage(message: any): UsageInfo | undefined {
  const usage = message?.usage
  if (!usage || typeof usage !== 'object') return undefined
  const input = Number(usage.input ?? 0)
  const output = Number(usage.output ?? 0)
  const total = Number(usage.totalTokens ?? usage.total ?? input + output)
  const cost = Number(usage.cost?.total ?? usage.cost ?? 0)
  if (input === 0 && output === 0 && total === 0) return undefined
  return { input, output, total, cost }
}

/**
 * Owns the pi agent session and translates pi session events into the small,
 * renderer-friendly event protocol.
 */
export class AgentHost {
  private session: AgentSession | null = null
  private readonly listeners = new Set<Listener>()
  private running = false
  private counter = 0
  private lastError: string | null = null
  private cwd = process.cwd()
  private readonly customProviders: CustomProviderStore
  /**
   * The runtime the session uses. It is created before the session so the
   * user's own providers are known when pi picks the initial model.
   */
  private modelRuntime: ModelRuntime | null = null
  /** Message from pi when it could not pick a model on its own. */
  private modelFallback: string | null = null

  constructor(options: { configDir: () => string }) {
    this.customProviders = new CustomProviderStore(options.configDir)
  }

  onEvent(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(event: AgentUiEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch (error) {
        console.error('[agent] event listener failed', error)
      }
    }
  }

  private nextId(prefix: string): string {
    this.counter += 1
    return `${prefix}-${this.counter}`
  }

  /** Create (or recreate) the agent session for the given working directory. */
  async start(cwd: string): Promise<void> {
    await this.stop()
    this.cwd = cwd
    this.lastError = null
    this.modelFallback = null

    try {
      // The runtime is created here, not inside createAgentSession, so the
      // user's own providers are registered *before* pi picks the initial
      // model. Otherwise a session could never run on a model the user added.
      //
      // The runtime keeps reading the local pi configuration
      // (`~/.pi/agent/models.json` + `auth.json`) with its default paths:
      // that configuration is only a fallback for the running session, it is
      // never the model list shown in the settings dialog.
      const modelRuntime = await ModelRuntime.create({
        // No catalog refresh over the network: the app must work offline and
        // the user's own providers are registered explicitly below.
        allowModelNetwork: false
      })
      this.modelRuntime = modelRuntime

      await this.registerCustomProviders(modelRuntime)

      const { session, modelFallbackMessage } = await createAgentSession({ cwd, modelRuntime })
      this.session = session
      this.running = false

      session.subscribe((event) => this.onSessionEvent(event))
      // Emits session_start so extensions (MCP, codemode, ...) can initialize.
      await session.bindExtensions({})

      // The user's own models win over a model found in the local pi config.
      await this.preferCustomModel()

      if (modelFallbackMessage) {
        // Not fatal: the window stays usable so the user can open the
        // settings and add a model.
        this.modelFallback = modelFallbackMessage
        console.warn('[agent] no model could be selected automatically:', modelFallbackMessage)
      }

      this.emit(this.sessionStateEvent())
      console.log('[agent] session ready:', JSON.stringify(this.state()))
    } catch (error) {
      this.session = null
      this.lastError = error instanceof Error ? error.message : String(error)
      this.emit({ type: 'error', message: this.lastError })
    }
  }

  async stop(): Promise<void> {
    const session = this.session
    this.session = null
    this.running = false
    if (session) {
      try {
        await session.abort()
      } catch {
        // ignore abort failures while shutting down
      }
      try {
        session.dispose()
      } catch {
        // ignore dispose failures
      }
    }

    const runtime = this.modelRuntime
    this.modelRuntime = null
    if (runtime) {
      try {
        await runtime.dispose()
      } catch {
        // ignore dispose failures
      }
    }
  }

  state(): AgentState {
    return {
      running: this.running,
      model: this.activeModelKey(),
      thinkingLevel: this.session?.thinkingLevel ?? null,
      tools: this.session?.getActiveToolNames() ?? [],
      cwd: this.cwd,
      ready: this.session != null,
      error: this.lastError,
      modelFallback: this.modelFallback
    }
  }

  /**
   * `provider/id` of the running model. pi uses a placeholder model when it
   * could not pick one, which is reported as "no model".
   */
  private activeModelKey(): string | null {
    const model = this.session?.model
    if (!model || model.provider === 'unknown') return null
    return `${model.provider}/${model.id}`
  }

  private sessionStateEvent(): AgentUiEvent {
    const state = this.state()
    return {
      type: 'session',
      model: state.model,
      thinkingLevel: state.thinkingLevel,
      tools: state.tools,
      cwd: state.cwd
    }
  }

  /**
   * Send a prompt. While the agent is busy the request is queued with the given
   * behavior, mirroring pi's steer/follow-up semantics.
   */
  async prompt(text: string, behavior: QueueBehavior = 'followUp', images: ImageAttachment[] = []): Promise<void> {
    const trimmed = text.trim()
    if (!trimmed && images.length === 0) return
    if (!this.session) {
      this.emit({ type: 'error', message: 'Agent session is not ready yet.' })
      return
    }

    const imageContents = images.map((image) => toImageContent(image))

    try {
      if (this.running) {
        const disposition =
          behavior === 'steer'
            ? await this.session.steer(trimmed, imageContents)
            : await this.session.followUp(trimmed, imageContents)
        if (disposition === 'queued') {
          this.emit({
            type: 'queue',
            steering: behavior === 'steer' ? [trimmed] : [],
            followUp: behavior === 'followUp' ? [trimmed] : []
          })
        }
        return
      }

      this.running = true
      this.emit({ type: 'status', running: true })
      // prompt() resolves when the run finished; the agent_settled event marks the end of work.
      await this.session.prompt(trimmed, imageContents.length > 0 ? { images: imageContents } : undefined)
    } catch (error) {
      this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      if (!this.running) return
      this.running = false
      this.emit({ type: 'status', running: false })
    }
  }

  /**
   * The models the user added themselves. Models that come from the local pi
   * configuration are deliberately left out: the settings dialog only offers
   * what the user configured in this app.
   */
  async listModels(): Promise<ModelOption[]> {
    try {
      const providers = await this.listCustomProviders()
      const models: ModelOption[] = []
      for (const provider of providers) {
        for (const model of provider.models) {
          models.push({
            provider: provider.id,
            id: model.id,
            name: model.name,
            thinking: model.reasoning,
            contextWindow: model.contextWindow,
            providerLabel: provider.name
          })
        }
      }
      return models
    } catch (error) {
      this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      return []
    }
  }

  /**
   * Register every user-added provider with the given runtime. The providers
   * live in the app's own config, so they have to be registered with every
   * fresh runtime.
   */
  private async registerCustomProviders(runtime: ModelRuntime): Promise<void> {
    const stored = await this.customProviders.load()
    for (const provider of stored) {
      if (provider.models.length === 0) continue
      try {
        runtime.registerProvider(provider.id, toPiProviderConfig(provider) as any)
      } catch (error) {
        console.error('[agent] could not register provider', provider.id, error)
      }
    }
    // Recompute the availability snapshot so the freshly registered providers
    // are known before the session picks its initial model.
    try {
      await runtime.refresh({ allowNetwork: false })
    } catch (error) {
      console.error('[agent] could not refresh the model runtime', error)
    }
  }

  /**
   * Make one of the user's own models the session model. pi may pick a model
   * from the local pi configuration; the models the user added themselves take
   * precedence. When `preferred` is given, that model is tried first.
   */
  private async preferCustomModel(preferred?: { providerId: string; modelId: string }): Promise<void> {
    if (!this.session) return
    const runtime = this.modelRuntime
    if (!runtime) return

    const providers = await this.listCustomProviders()
    const current = this.activeModelKey()
    const isOwnModel = (providerId: string, modelId: string): boolean =>
      providers.some(
        (provider) =>
          provider.id === providerId && provider.models.some((model) => model.id === modelId)
      )

    // The session already runs on one of the user's own models: keep it.
    if (current) {
      const [providerId, ...rest] = current.split('/')
      if (isOwnModel(providerId, rest.join('/'))) return
    }

    const candidates: { providerId: string; modelId: string }[] = []
    if (preferred) candidates.push(preferred)
    for (const provider of providers) {
      for (const model of provider.models) {
        candidates.push({ providerId: provider.id, modelId: model.id })
      }
    }

    for (const candidate of candidates) {
      const live = runtime.getModel(candidate.providerId, candidate.modelId)
      if (!live) continue
      try {
        await this.session.setModel(live as any)
        return
      } catch (error) {
        console.error(
          '[agent] could not select the user model',
          candidate.providerId,
          candidate.modelId,
          error
        )
      }
    }
  }

  /**
   * Ask a provider which models it offers. The API key is either the one the
   * user just typed or the one stored in the app's own config; it never goes
   * back to the renderer.
   */
  async listProviderModels(request: ListProviderModelsRequest): Promise<ProviderModelInfo[]> {
    const preset = findPreset(request?.preset ?? '')
    if (!preset) {
      throw new Error(`Unknown provider preset: ${request?.preset ?? ''}`)
    }

    const baseUrl = request.baseUrl?.trim() || preset.baseUrl
    const stored = await this.customProviders.load()
    const provider = stored.find((entry) => entry.id === preset.providerId)
    const apiKey = request.apiKey?.trim() || provider?.apiKey || ''
    if (!apiKey) {
      throw new Error('An API key is required to list the models of a provider.')
    }

    return fetchProviderModels({ baseUrl, apiKey })
  }

  /** Providers the user added themselves, without their API keys. */
  async listCustomProviders(): Promise<CustomProvider[]> {
    return CustomProviderStore.toPublic(await this.customProviders.load())
  }

  /** Add a model to a user-added provider, creating the provider if needed. */
  async addCustomModel(request: AddCustomModelRequest): Promise<CustomProvider[]> {
    const preset = findPreset(request?.preset ?? '')
    if (!preset) {
      throw new Error(`Unknown provider preset: ${request?.preset ?? ''}`)
    }
    const modelId = request.model?.id?.trim()
    if (!modelId) {
      throw new Error('A model id is required.')
    }

    const stored = await this.customProviders.addModel(preset, {
      baseUrl: request.baseUrl,
      apiKey: request.apiKey,
      model: {
        id: modelId,
        name: request.model.name,
        contextWindow: request.model.contextWindow,
        maxTokens: request.model.maxTokens,
        reasoning: request.model.reasoning,
        image: request.model.image
      }
    })

    // Make the model usable right away.
    const provider = stored.find((entry) => entry.id === preset.providerId)
    const runtime = this.modelRuntime ?? this.session?.modelRuntime
    if (provider && runtime) {
      try {
        runtime.registerProvider(provider.id, toPiProviderConfig(provider) as any)
      } catch (error) {
        this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      }
    }

    // The session may run on the placeholder model because nothing was
    // available, or on a model from the local pi configuration: the model the
    // user just added takes over.
    if (this.session) {
      await this.preferCustomModel({ providerId: preset.providerId, modelId: request.model.id.trim() })
      this.emit(this.sessionStateEvent())
    }

    return CustomProviderStore.toPublic(stored)
  }

  /** Remove a model from a user-added provider. */
  async removeCustomModel(providerId: string, modelId: string): Promise<CustomProvider[]> {
    const stored = await this.customProviders.removeModel(providerId, modelId)
    const runtime = this.modelRuntime ?? this.session?.modelRuntime
    if (runtime) {
      try {
        const provider = stored.find((entry) => entry.id === providerId)
        if (provider && provider.models.length > 0) {
          runtime.registerProvider(provider.id, toPiProviderConfig(provider) as any)
        } else {
          runtime.unregisterProvider(providerId)
        }
      } catch (error) {
        this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      }
    }
    // The removed model may have been the running one: fall back to another
    // model the user added.
    if (this.session) {
      await this.preferCustomModel()
      this.emit(this.sessionStateEvent())
    }
    return CustomProviderStore.toPublic(stored)
  }

  /** Switch the session to another model. */
  async setModel(provider: string, modelId: string): Promise<void> {
    if (!this.session) return
    const model = this.session.modelRuntime.getModel(provider, modelId)
    if (!model) {
      this.emit({ type: 'error', message: `Unknown model: ${provider}/${modelId}` })
      return
    }
    try {
      await this.session.setModel(model as any)
      this.emit(this.sessionStateEvent())
    } catch (error) {
      this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Change the thinking level of the active model. */
  async setThinkingLevel(level: string): Promise<void> {
    if (!this.session) return
    try {
      this.session.setThinkingLevel(level as any)
      this.emit(this.sessionStateEvent())
    } catch (error) {
      this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async abort(): Promise<void> {
    if (!this.session) return
    try {
      await this.session.abort()
    } catch (error) {
      this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  private onSessionEvent(event: AgentSessionEvent): void {
    if (process.env.HR_DEBUG_EVENTS) {
      console.log('[agent] event:', event.type)
    }
    switch (event.type) {
      case 'agent_start':
        this.running = true
        this.emit({ type: 'status', running: true })
        break

      case 'message_start': {
        const parts = extractParts(event.message)
        this.lastMessageId = this.nextId('msg')
        this.messageStartedAt.set(this.lastMessageId, Date.now())
        this.emit({
          type: 'message_start',
          id: this.lastMessageId,
          role: toRole(event.message)
        })
        if (parts.text || parts.thinking) {
          this.emit({
            type: 'message_update',
            id: this.lastMessageId,
            role: toRole(event.message),
            text: parts.text,
            thinking: parts.thinking
          })
        }
        break
      }

      case 'message_update': {
        const parts = extractParts(event.message)
        this.emit({
          type: 'message_update',
          id: this.lastMessageId,
          role: toRole(event.message),
          text: parts.text,
          thinking: parts.thinking
        })
        break
      }

      case 'message_end': {
        const parts = extractParts(event.message)
        const startedAt = this.messageStartedAt.get(this.lastMessageId)
        this.messageStartedAt.delete(this.lastMessageId)
        this.emit({
          type: 'message_end',
          id: this.lastMessageId,
          role: toRole(event.message),
          text: parts.text,
          thinking: parts.thinking,
          usage: extractUsage(event.message),
          durationMs: startedAt ? Date.now() - startedAt : undefined
        })
        break
      }

      case 'tool_execution_start':
        this.emit({
          type: 'tool_start',
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          args: safeParse(stringifyArgs(event.args))
        })
        break

      case 'tool_execution_update':
        this.emit({
          type: 'tool_update',
          toolCallId: event.toolCallId,
          text: stringifyToolResult(event.partialResult)
        })
        break

      case 'tool_execution_end':
        this.emit({
          type: 'tool_end',
          toolCallId: event.toolCallId,
          isError: event.isError,
          text: stringifyToolResult(event.result),
          durationMs: event.durationMs
        })
        break

      case 'queue_update':
        this.emit({
          type: 'queue',
          steering: [...event.steering],
          followUp: [...event.followUp]
        })
        break

      case 'agent_settled':
        this.running = false
        this.emit({ type: 'status', running: false })
        this.emit({ type: 'settled', aborted: event.aborted })
        break

      default:
        break
    }
  }

  /** Id of the most recent message, so updates can be merged into it. */
  private lastMessageId = 'msg-0'

  /** Start timestamps per message id, used to report response durations. */
  private readonly messageStartedAt = new Map<string, number>()
}

/** Parse JSON when possible so the renderer can show structured args. */
function safeParse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/** Convert an attached image into pi's ImageContent shape (raw base64 data). */
function toImageContent(image: ImageAttachment): { type: 'image'; data: string; mimeType: string } {
  const commaIndex = image.dataUrl.indexOf(',')
  const data = commaIndex >= 0 ? image.dataUrl.slice(commaIndex + 1) : image.dataUrl
  return { type: 'image', data, mimeType: image.mimeType }
}
