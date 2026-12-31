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
  pickImages: 'settings:pick-images',
  readClipboardImage: 'settings:read-clipboard-image',
  demoImage: 'settings:demo-image',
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
  pickImages(): Promise<ImageAttachment[]>
  readClipboardImage(): Promise<ImageAttachment | null>
  /** Dev helper: a generated image so the attachment UI can be exercised. */
  demoImage(): Promise<ImageAttachment | null>
  onEvent(listener: (event: AgentUiEvent) => void): () => void
}
