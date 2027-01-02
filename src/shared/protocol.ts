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
  /** Endpoint that reports the remaining quota, when the provider has one. */
  usageUrl?: string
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
    defaultImage: true,
    usageUrl: 'https://api.minimax.cn/backend/account/token_plan/remains_percent'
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

/** One quota window of a provider, e.g. a 5h and a weekly allowance. */
export interface UsageWindow {
  /** Stable key of the window, e.g. `interval` or `weekly`. */
  id: string
  /** Remaining share of the window, 0–100. */
  remaining: number
  /** When the window resets (epoch ms); 0 when the provider does not say. */
  resetsAt: number
}

/**
 * The remaining quota of a provider. Only providers that report a usage
 * endpoint appear here, and only once the user stored an API key for them.
 */
export interface ProviderUsage {
  /** Preset the usage belongs to, e.g. `minimax`. */
  preset: string
  /** Display name of the provider, e.g. `MiniMax`. */
  provider: string
  /** The quota windows the provider reports. */
  windows: UsageWindow[]
  /** Why the quota could not be read; absent when it was read. */
  error?: string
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

/** State of the app window, so the chrome can adapt to it. */
export interface WindowState {
  /** True while the window fills the whole screen. */
  fullscreen: boolean
  /** `process.platform` of the host: `darwin`, `win32` or `linux`. */
  platform: string
}

/** A downloadable artifact of a GitHub release. */
export interface UpdateAsset {
  /** File name of the artifact, e.g. `Tuo-Agent-1.2.0-arm64.dmg`. */
  name: string
  /** Direct download URL. */
  url: string
  /** Size in bytes; `0` when unknown. */
  size: number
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
  /** The artifact that fits this platform, `null` when the release has none. */
  asset: UpdateAsset | null
}

/** Progress of the update download, streamed to the renderer. */
export type UpdateProgress =
  | { type: 'progress'; received: number; total: number; percent: number }
  | { type: 'done'; filePath: string; assetName: string }
  | { type: 'cancelled' }
  | { type: 'error'; message: string }

export interface PromptRequest {
  text: string
  behavior?: QueueBehavior
  images?: ImageAttachment[]
}

/** A project: a local folder the agent can work in. */
export interface Project {
  id: string
  name: string
  /** Absolute path of the project folder. */
  path: string
  createdAt: number
  updatedAt: number
  /** True when the folder no longer exists on disk. Computed by main. */
  missing?: boolean
}

/** Persisted metadata of one conversation inside a project. */
export interface SessionMeta {
  id: string
  projectId: string
  /** User-facing title; empty until the first prompt or a rename. */
  title: string
  createdAt: number
  updatedAt: number
}

/** A session together with its runtime state snapshot. */
export interface SessionSummary extends SessionMeta {
  state: AgentState
}

/** Full state of projects and sessions, used to restore the UI after a reload. */
export interface AppSnapshot {
  projects: Project[]
  sessions: SessionSummary[]
  activeProjectId: string | null
  activeSessionId: string | null
}

/** Agent event tagged with the session (and project) it belongs to. */
export interface AgentEventEnvelope {
  sessionId: string
  projectId: string
  event: AgentUiEvent
}

/** Events about the project/session list itself. */
export type WorkspaceEvent = { type: 'snapshot'; snapshot: AppSnapshot }

/** Reason a directory could not be listed. */
export type FileErrorCode =
  | 'outside'
  | 'not_found'
  | 'denied'
  | 'not_directory'
  | 'unreadable'
  | 'exists'
  | 'invalid_name'

/** One entry of a project folder, as listed by the file pane. */
export interface FileNode {
  name: string
  /** Path relative to the project root, using `/` separators. */
  path: string
  kind: 'file' | 'directory'
  /** Size in bytes; only set for files. */
  size?: number
  /** Lowercase extension without the dot; only set for files that have one. */
  extension?: string
  /** True when the entry is a symbolic link. */
  symlink?: boolean
}

export interface FileListRequest {
  projectId: string
  /** Relative path inside the project; empty or omitted means the root. */
  path?: string
}

export interface FileListResult {
  /** Relative path that was listed. */
  path: string
  entries: FileNode[]
  /** Present when the directory could not be read. */
  error?: FileErrorCode
}

/** A skill available in one session, offered by the composer's `/` menu. */
export interface SkillOption {
  name: string
  description: string
  /** Absolute path of the skill's SKILL.md. */
  path: string
}

/** Search project files by path for the composer's `@` file mention menu. */
export interface FileSearchRequest {
  projectId: string
  /** Free text typed after `@`; empty lists the first files. */
  query: string
  /** Maximum number of entries to return. Main clamps it to a safe range. */
  limit?: number
  /** Also return matching folders, for the file pane search. */
  includeDirectories?: boolean
}

export interface FileSearchResult {
  entries: FileNode[]
  /** True when more files matched than the returned entries hold. */
  truncated: boolean
  /** Present when the project folder could not be searched. */
  error?: FileErrorCode
}

/** Create a new empty file or folder inside a project folder. */
export interface FileCreateRequest {
  projectId: string
  /** Relative path of the parent folder; empty or omitted means the root. */
  path?: string
  /** Name of the new entry; must be a single path segment. */
  name: string
  /** Whether to create a file or a folder. */
  kind: 'file' | 'directory'
}

/** Outcome of creating a project file or folder. */
export interface FileCreateResult {
  /** True when the entry was created. */
  ok: boolean
  /** Present when the entry could not be created. */
  error?: FileErrorCode
  /** The entry that was created. */
  node?: FileNode
}

/** A project path resolved to a concrete location on disk. */
export interface ResolvedFilePath {
  /** Absolute path on disk. */
  absolute: string
  /** True when the path points at a directory. */
  isDirectory: boolean
  /** Path relative to the project root, using `/` separators. */
  relative: string
}

/** Outcome of resolving a project path; `error` is set when it failed. */
export interface FilePathOutcome extends Partial<ResolvedFilePath> {
  error?: FileErrorCode
}

/** A path inside a project, addressed by its relative path. */
export interface FilePathRequest {
  projectId: string
  /** Path relative to the project root, using `/` separators. */
  path: string
}

/** Result of a main-process file action. */
export interface FilePathResult {
  /** True when the action succeeded. */
  ok: boolean
  /** Present when the action failed. */
  error?: FileErrorCode
}

/** Copy a project path to the clipboard, absolute or relative. */
export interface CopyPathRequest extends FilePathRequest {
  /** `absolute` = full path on disk, `relative` = path inside the project. */
  form: 'absolute' | 'relative'
}

/** Read one text file inside a project. */
export interface FileReadRequest {
  projectId: string
  /** Path relative to the project root, using `/` separators. */
  path: string
}

/** The content of a project text file and the metadata the editor needs. */
export interface FileReadResult {
  /** True when the file could be read. */
  ok: boolean
  /**
   * The decoded file content, without a UTF-8 BOM. For a file that is not
   * valid UTF-8 it is a lossy decoding for display only: the write path
   * refuses such a file, so it never reaches the disk.
   */
  text?: string
  /** Size on disk, in bytes. */
  size?: number
  /** Last modification time as an ISO string; used to detect outside changes. */
  modifiedAt?: string
  /** The file starts with a UTF-8 BOM. */
  bom?: boolean
  /** The dominant line ending of the file, kept when writing back. */
  eol?: '\n' | '\r\n'
  /** The file is larger than the editor can open. */
  tooLarge?: boolean
  /** The file is not valid UTF-8, so it can only be opened read-only. */
  notUtf8?: boolean
  /** Present when the file could not be read. */
  error?: FileErrorCode
}

/** Write one text file inside a project. */
export interface FileWriteRequest {
  projectId: string
  /** Path relative to the project root, using `/` separators. */
  path: string
  /** The new file content, without a BOM. */
  text: string
  /** The modification time seen when the file was read; a mismatch is a conflict. */
  expectedModifiedAt?: string
  /** The size seen when the file was read; a mismatch is a conflict. */
  expectedSize?: number
  /** The file has a UTF-8 BOM; it is added back when writing. */
  bom?: boolean
  /** The dominant line ending; the content is written with it. */
  eol?: '\n' | '\r\n'
}

/** Outcome of writing a project text file. */
export interface FileWriteResult {
  /** True when the file was written. */
  ok: boolean
  /** Present when the file could not be written. */
  error?: FileErrorCode
  /** The file changed on disk since it was read, so the write was refused. */
  conflict?: boolean
  /** The modification time after the write. */
  modifiedAt?: string
  /** Size on disk after the write, in bytes; used as the next expected size. */
  size?: number
}

/** Read one image inside a project. */
export interface FileImageRequest {
  projectId: string
  /** Path relative to the project root, using `/` separators. */
  path: string
}

/** An image from a project, encoded as a data URL. */
export interface FileImageResult {
  /** True when the image could be read. */
  ok: boolean
  /** The image encoded as a data URL. */
  dataUrl?: string
  /** Present when the image could not be read. */
  error?: FileErrorCode
}

/** Open a shell in a project folder for a terminal tab. */
export interface TerminalCreateRequest {
  projectId: string
  /** Initial columns of the terminal. */
  cols?: number
  /** Initial rows of the terminal. */
  rows?: number
}

/** Result of opening a terminal shell. */
export interface TerminalCreateResult {
  /** True when the shell process was started. */
  ok: boolean
  /** The id of the terminal session; used by the other terminal calls. */
  id?: string
  /** The shell program that was started (zsh, bash, …). */
  shell?: string
  /** Why the shell could not be started. */
  error?: string
}

/** Output of a terminal shell, as it arrived from the process. */
export interface TerminalDataEvent {
  id: string
  data: string
}

/** The end of a terminal shell. */
export interface TerminalExitEvent {
  id: string
  exitCode: number
}

export const IPC = {
  snapshot: 'workspace:snapshot',
  pickProjectFolder: 'workspace:pick-project-folder',
  addProject: 'workspace:add-project',
  removeProject: 'workspace:remove-project',
  renameProject: 'workspace:rename-project',
  selectProject: 'workspace:select-project',
  createSession: 'workspace:create-session',
  renameSession: 'workspace:rename-session',
  deleteSession: 'workspace:delete-session',
  selectSession: 'workspace:select-session',
  listProjectFiles: 'files:list',
  searchProjectFiles: 'files:search',
  createProjectEntry: 'files:create',
  showInFolder: 'files:show-in-folder',
  openWithDefault: 'files:open-with-default',
  copyPath: 'files:copy-path',
  readProjectFile: 'files:read',
  writeProjectFile: 'files:write',
  readProjectImage: 'files:read-image',
  createTerminal: 'terminal:create',
  writeTerminal: 'terminal:write',
  resizeTerminal: 'terminal:resize',
  disposeTerminal: 'terminal:dispose',
  terminalData: 'terminal:data',
  terminalExit: 'terminal:exit',
  prompt: 'agent:prompt',
  abort: 'agent:abort',
  state: 'agent:state',
  listSkills: 'agent:list-skills',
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
  downloadUpdate: 'settings:download-update',
  cancelUpdateDownload: 'settings:cancel-update-download',
  installUpdate: 'settings:install-update',
  providerUsage: 'settings:provider-usage',
  windowState: 'window:state',
  setLocale: 'ui:locale',
  event: 'agent:event',
  workspaceEvent: 'workspace:event',
  updateEvent: 'settings:update-event'
} as const

export interface AgentBridge {
  /** The host platform (`darwin`, `win32`, `linux`), known before the first render. */
  readonly platform: string
  /** Snapshot of all projects, sessions and their runtime state. */
  getSnapshot(): Promise<AppSnapshot>
  /** Show the folder picker and add the chosen folder as a project; null when cancelled. */
  pickProjectFolder(): Promise<AppSnapshot | null>
  /** Add an existing local folder as a project (used by tests and deep links). */
  addProject(folderPath: string): Promise<AppSnapshot>
  removeProject(projectId: string): Promise<AppSnapshot>
  renameProject(projectId: string, name: string): Promise<AppSnapshot>
  selectProject(projectId: string): Promise<AppSnapshot>
  createSession(projectId: string, title?: string): Promise<AppSnapshot>
  renameSession(sessionId: string, title: string): Promise<AppSnapshot>
  deleteSession(sessionId: string): Promise<AppSnapshot>
  selectSession(sessionId: string): Promise<AppSnapshot>
  /** List one directory of a project; the path is validated inside the project root. */
  listProjectFiles(request: FileListRequest): Promise<FileListResult>
  /** Search a project's files by path, for the composer's `@` mention menu. */
  searchProjectFiles(request: FileSearchRequest): Promise<FileSearchResult>
  /** Create an empty file or folder inside a project folder. */
  createProjectEntry(request: FileCreateRequest): Promise<FileCreateResult>
  /** Reveal a file in the OS file manager, or open a directory. */
  showInFolder(request: FilePathRequest): Promise<FilePathResult>
  /** Open a file with the OS default application. */
  openWithDefault(request: FilePathRequest): Promise<FilePathResult>
  /** Copy a project path (absolute or relative) to the clipboard. */
  copyPath(request: CopyPathRequest): Promise<FilePathResult>
  /** Read a project text file for the document view. */
  readProjectFile(request: FileReadRequest): Promise<FileReadResult>
  /** Write a project text file back, refusing to overwrite outside changes. */
  writeProjectFile(request: FileWriteRequest): Promise<FileWriteResult>
  /** Read a project image as a data URL. */
  readProjectImage(request: FileImageRequest): Promise<FileImageResult>
  /** Start a shell in the project folder for a terminal tab. */
  createTerminal(request: TerminalCreateRequest): Promise<TerminalCreateResult>
  /** Send input to a terminal shell. */
  writeTerminal(id: string, data: string): Promise<void>
  /** Tell the shell how large the terminal is. */
  resizeTerminal(id: string, cols: number, rows: number): Promise<void>
  /** Stop a terminal shell and forget it. */
  disposeTerminal(id: string): Promise<void>
  /** Notified with every chunk a terminal shell prints. */
  onTerminalData(listener: (event: TerminalDataEvent) => void): () => void
  /** Notified when a terminal shell exits. */
  onTerminalExit(listener: (event: TerminalExitEvent) => void): () => void

  prompt(sessionId: string, request: PromptRequest): Promise<void>
  abort(sessionId: string): Promise<void>
  /** Runtime state of one session; defaults to the active session. */
  getState(sessionId?: string): Promise<AgentState>
  /** Skills loaded for one session, offered by the composer's `/` menu. */
  listSkills(sessionId: string): Promise<SkillOption[]>
  setModel(sessionId: string, provider: string, modelId: string): Promise<void>
  setThinkingLevel(sessionId: string, level: string): Promise<void>
  listModels(): Promise<ModelOption[]>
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
  /** Download the release artifact for this platform; progress arrives via `onUpdateEvent`. */
  downloadUpdate(): Promise<string>
  /** Stop a running update download. */
  cancelUpdateDownload(): Promise<boolean>
  /** Open a downloaded installer with the operating system. */
  installUpdate(filePath: string): Promise<void>
  /** Notified while an update is downloaded. */
  onUpdateEvent(listener: (progress: UpdateProgress) => void): () => void
  /** Remaining quota of the providers that report one. */
  listProviderUsage(): Promise<ProviderUsage[]>
  /** Fullscreen state of the main window. */
  getWindowState(): Promise<WindowState>
  /** Notified whenever the main window enters or leaves fullscreen. */
  onWindowState(listener: (state: WindowState) => void): () => void
  /** Tell the main process which locale the interface uses, so the native
   *  application menu can be rebuilt in the same language. */
  setLocale(locale: string): Promise<void>
  onEvent(listener: (event: AgentEventEnvelope) => void): () => void
  onWorkspaceEvent(listener: (event: WorkspaceEvent) => void): () => void
}
