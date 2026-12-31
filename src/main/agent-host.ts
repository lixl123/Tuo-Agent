import { createAgentSession, type AgentSession, type AgentSessionEvent } from '@earendil-works/pi-coding-agent'
import type {
  AddCustomModelRequest,
  AgentState,
  AgentUiEvent,
  CustomProvider,
  ImageAttachment,
  MessageRole,
  ModelOption,
  QueueBehavior,
  UsageInfo
} from '../shared/protocol'
import { CustomProviderStore, findPreset, toPiProviderConfig } from './custom-providers.js'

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

    try {
      const { session } = await createAgentSession({ cwd })
      this.session = session
      this.running = false

      session.subscribe((event) => this.onSessionEvent(event))
      // Emits session_start so extensions (MCP, codemode, ...) can initialize.
      await session.bindExtensions({})

      // The user-added providers live in the app's own config, so they have to
      // be registered with every fresh runtime.
      await this.registerCustomProviders()

      this.emit(this.sessionStateEvent())
      console.log('[agent] session ready:', JSON.stringify(this.state()))
    } catch (error) {
      this.session = null
      this.lastError = error instanceof Error ? error.message : String(error)
      this.emit({ type: 'error', message: this.lastError })
    }
  }

  async stop(): Promise<void> {
    if (!this.session) return
    const session = this.session
    this.session = null
    this.running = false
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

  state(): AgentState {
    return {
      running: this.running,
      model: this.session?.model ? `${this.session.model.provider}/${this.session.model.id}` : null,
      thinkingLevel: this.session?.thinkingLevel ?? null,
      tools: this.session?.getActiveToolNames() ?? [],
      cwd: this.cwd,
      ready: this.session != null,
      error: this.lastError
    }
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

  /** List every model the current credentials can use. */
  async listModels(): Promise<ModelOption[]> {
    if (!this.session) return []
    try {
      const models = await this.session.modelRuntime.getAllAvailable()
      const labels = await this.customProviderLabels()
      return models.map((model: any) => ({
        provider: model.provider,
        id: model.id,
        name: model.name ?? model.id,
        thinking: Boolean(model.reasoning),
        contextWindow: model.contextWindow,
        providerLabel: labels.get(model.provider)
      }))
    } catch (error) {
      this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      return []
    }
  }

  /** Friendly names for the providers the user added themselves. */
  private async customProviderLabels(): Promise<Map<string, string>> {
    const stored = await this.customProviders.load()
    return new Map(stored.map((provider) => [provider.id, provider.name]))
  }

  /** Register every user-added provider with the live model runtime. */
  private async registerCustomProviders(): Promise<void> {
    if (!this.session) return
    const stored = await this.customProviders.load()
    for (const provider of stored) {
      if (provider.models.length === 0) continue
      try {
        this.session.modelRuntime.registerProvider(
          provider.id,
          toPiProviderConfig(provider) as any
        )
      } catch (error) {
        console.error('[agent] could not register provider', provider.id, error)
      }
    }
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
    if (provider && this.session) {
      try {
        this.session.modelRuntime.registerProvider(
          provider.id,
          toPiProviderConfig(provider) as any
        )
      } catch (error) {
        this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      }
    }

    return CustomProviderStore.toPublic(stored)
  }

  /** Remove a model from a user-added provider. */
  async removeCustomModel(providerId: string, modelId: string): Promise<CustomProvider[]> {
    const stored = await this.customProviders.removeModel(providerId, modelId)
    if (this.session) {
      try {
        const provider = stored.find((entry) => entry.id === providerId)
        if (provider && provider.models.length > 0) {
          this.session.modelRuntime.registerProvider(
            provider.id,
            toPiProviderConfig(provider) as any
          )
        } else {
          this.session.modelRuntime.unregisterProvider(providerId)
        }
      } catch (error) {
        this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
      }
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
