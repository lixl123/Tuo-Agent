/**
 * Shared types between the Electron main process and the renderer.
 * This module must stay free of runtime imports so it can be used on both sides.
 */

export type MessageRole = 'user' | 'assistant' | 'toolResult' | 'other'

/** Token usage of one assistant response. */
export interface UsageInfo {
  input: number
  output: number
  total: number
  cost: number
}

/** Normalized agent events forwarded from the main process to the UI. */
export type AgentUiEvent =
  | { type: 'session'; model: string | null; thinkingLevel: string | null; tools: string[]; cwd: string }
  | { type: 'status'; running: boolean }
  | { type: 'message_start'; id: string; role: MessageRole }
  | { type: 'message_update'; id: string; role: MessageRole; text: string; thinking: string }
  | { type: 'message_end'; id: string; role: MessageRole; text: string; thinking: string; usage?: UsageInfo; durationMs?: number }
  | { type: 'tool_start'; toolCallId: string; toolName: string; args: unknown }
  | { type: 'tool_update'; toolCallId: string; text: string }
  | { type: 'tool_end'; toolCallId: string; isError: boolean; text: string; durationMs?: number }
  | { type: 'queue'; steering: string[]; followUp: string[] }
  | { type: 'error'; message: string }
  | { type: 'settled'; aborted: boolean }

/** Snapshot of the agent session, requested by the UI after a reload. */
export interface AgentState {
  running: boolean
  model: string | null
  thinkingLevel: string | null
  tools: string[]
  cwd: string
  ready: boolean
  error: string | null
  /**
   * Message from pi when it could not pick a model on its own. Not fatal: the
   * window stays usable so the user can add a model in the settings.
   */
  modelFallback?: string | null
}

/** What should happen to a prompt sent while the agent is busy. */
export type QueueBehavior = 'steer' | 'followUp'

/** An image attached to a prompt (kept as a data URL across the IPC boundary). */
export interface ImageAttachment {
  id: string
  name: string
  mimeType: string
  /** e.g. `data:image/png;base64,iVBORw0KGgo=` */
  dataUrl: string
}

/** One model the user can switch to in the settings dialog. */
export interface ModelOption {
  provider: string
  id: string
  name: string
  /** Whether the model supports thinking levels. */
  thinking: boolean
  contextWindow?: number
  /** Friendly provider name, shown instead of the raw provider id. */
  providerLabel?: string
}

/**
 * A service the user can add a model for. Presets ship with the app; more can
 * be added later without changing the wire format.
 */
export interface ProviderPreset {
  /** Stable preset key, e.g. `minimax`. */
  id: string
  /** Display name shown in the picker. */
  name: string
  /** Provider id registered with pi. Namespaced so it cannot clash with pi's
   *  built-in providers or with the user's own `~/.pi/agent/models.json`. */
  providerId: string
  /** Default endpoint, editable by the user. */
  baseUrl: string
  /** pi API adapter for the endpoint. */
  api: string
  /** Model id offered by default. */
  defaultModelId: string
  /** Display name offered by default. */
  defaultModelName: string
  /** Context window offered by default. */
  defaultContextWindow: number
  /** Max output tokens offered by default. */
  defaultMaxTokens: number
  /** Whether the model reasons before answering. */
  defaultReasoning: boolean
  /** Whether the endpoint accepts image input. */
  defaultImage: boolean
}

/** Presets the "add model" form offers. */
export const CUSTOM_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'minimax',
    name: 'MiniMax',
    providerId: 'tuo-minimax',
    baseUrl: 'https://api.minimax.cn/v1',
    api: 'openai-completions',
    defaultModelId: 'MiniMax-M2.1',
    defaultModelName: 'MiniMax-M2.1',
    defaultContextWindow: 1000000,
    defaultMaxTokens: 131072,
    defaultReasoning: true,
    defaultImage: true
  },
  {
    id: 'kimi',
    name: 'Kimi',
    providerId: 'tuo-kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    api: 'openai-completions',
    defaultModelId: 'kimi-k2.6',
    defaultModelName: 'Kimi K2.6',
    defaultContextWindow: 262144,
    defaultMaxTokens: 32768,
    defaultReasoning: true,
    defaultImage: true
  },
  {
    // Kimi Code is a separate service with its own endpoint; it is not the
    // Moonshot chat API and needs its own API key.
    id: 'kimi-code',
    name: 'Kimi Code',
    providerId: 'tuo-kimi-code',
    baseUrl: 'https://api.kimi.com/coding/v1',
    api: 'openai-completions',
    defaultModelId: 'kimi-for-coding',
    defaultModelName: 'Kimi For Coding',
    defaultContextWindow: 1048576,
    defaultMaxTokens: 32768,
    defaultReasoning: true,
    defaultImage: true
  }
]

/** A model the user added themselves. */
export interface CustomModel {
  id: string
  name: string
  contextWindow: number
  maxTokens: number
  reasoning: boolean
  /** Whether the endpoint accepts image input. */
  image: boolean
}

/**
 * A provider the user added themselves. The API key never crosses to the
 * renderer — only whether one is stored.
 */
export interface CustomProvider {
  /** Provider id registered with pi. */
  id: string
  /** Preset the provider was created from. */
  preset: string
  /** Display name, e.g. `MiniMax`. */
  name: string
  baseUrl: string
  api: string
  /** Whether an API key is stored for this provider. */
  hasApiKey: boolean
  models: CustomModel[]
}

/** Payload for adding a model to a provider. */
export interface AddCustomModelRequest {
  /** Preset the model is added under. */
  preset: string
  /** Endpoint to use; defaults to the preset's endpoint. */
  baseUrl?: string
  /** API key. Required the first time a provider is created. */
  apiKey?: string
  model: {
    id: string
    name?: string
    contextWindow?: number
    maxTokens?: number
    reasoning?: boolean
    image?: boolean
  }
}

/**
 * A model a provider offers over its OpenAI-compatible model list endpoint.
 */
export interface ProviderModelInfo {
  /** Model id, sent to the provider as `model`. */
  id: string
  /** Display name, when the provider reports one. */
  name?: string
}

/**
 * Ask a provider which models it offers. The API key never crosses to the
 * renderer: it either travels with this request (the key the user just typed)
 * or is read from the app's own store in the main process.
 */
export interface ListProviderModelsRequest {
  /** Preset the provider belongs to. */
  preset: string
  /** Endpoint to query; defaults to the preset's endpoint. */
  baseUrl?: string
  /** API key the user just typed; falls back to the stored key. */
  apiKey?: string
}

/** Versions of the app and its runtime, shown in the settings dialog. */
export interface AppInfo {
  /** Version from package.json, e.g. `0.1.0`. */
  version: string
  /** Electron version the app runs on. */
  electron: string
  /** Chromium version Electron ships. */
  chrome: string
  /** Node.js version Electron ships. */
  node: string
  /** Platform and architecture, e.g. `darwin arm64`. */
  platform: string
  /** Version of the pi coding agent SDK. */
  pi: string
}

/** Result of an update check against the GitHub releases. */
export interface UpdateInfo {
  /** The version currently running. */
  current: string
  /** The newest published version, `null` when unknown. */
  latest: string | null
  /** Whether `latest` is newer than `current`. */
  hasUpdate: boolean
  /** Page with the release notes / download links. */
  url: string
  /** Publication date of the newest release. */
  publishedAt: string | null
}

export interface PromptRequest {
  text: string
  behavior?: QueueBehavior
  images?: ImageAttachment[]
}

export const IPC = {
  prompt: 'agent:prompt',
  abort: 'agent:abort',
  state: 'agent:state',
  newSession: 'agent:new-session',
  pickWorkspace: 'agent:pick-workspace',
  listModels: 'settings:list-models',
  setModel: 'settings:set-model',
  setThinkingLevel: 'settings:set-thinking-level',
  listCustomProviders: 'settings:list-custom-providers',
  listProviderModels: 'settings:list-provider-models',
  addCustomModel: 'settings:add-custom-model',
  removeCustomModel: 'settings:remove-custom-model',
  pickImages: 'settings:pick-images',
  readClipboardImage: 'settings:read-clipboard-image',
  demoImage: 'settings:demo-image',
  appInfo: 'settings:app-info',
  checkUpdate: 'settings:check-update',
  event: 'agent:event'
} as const

export interface AgentBridge {
  prompt(request: PromptRequest): Promise<void>
  abort(): Promise<void>
  getState(): Promise<AgentState>
  newSession(): Promise<void>
  pickWorkspace(): Promise<AgentState>
  listModels(): Promise<ModelOption[]>
  setModel(provider: string, modelId: string): Promise<void>
  setThinkingLevel(level: string): Promise<void>
  /** Providers the user added themselves. */
  listCustomProviders(): Promise<CustomProvider[]>
  /** Ask a provider which models it offers. */
  listProviderModels(request: ListProviderModelsRequest): Promise<ProviderModelInfo[]>
  /** Add a model to (or create) a provider. */
  addCustomModel(request: AddCustomModelRequest): Promise<CustomProvider[]>
  /** Remove a model from a user-added provider. */
  removeCustomModel(providerId: string, modelId: string): Promise<CustomProvider[]>
  pickImages(): Promise<ImageAttachment[]>
  readClipboardImage(): Promise<ImageAttachment | null>
  /** Dev helper: a generated image so the attachment UI can be exercised. */
  demoImage(): Promise<ImageAttachment | null>
  /** Versions of the app and its runtime. */
  appInfo(): Promise<AppInfo>
  /** Ask GitHub whether a newer release exists. */
  checkUpdate(): Promise<UpdateInfo>
  onEvent(listener: (event: AgentUiEvent) => void): () => void
}
