import type { AgentUiEvent, MessageRole, UsageInfo } from '../../shared/protocol.js'

export interface MessageEntry {
  kind: 'message'
  id: string
  role: MessageRole
  text: string
  thinking: string
  usage?: UsageInfo
  durationMs?: number
  /** True while the assistant message is still streaming. */
  streaming?: boolean
}

export interface ToolEntry {
  kind: 'tool'
  id: string
  toolName: string
  args: unknown
  status: 'running' | 'done' | 'error'
  output: string
  durationMs?: number
}

export interface NoticeEntry {
  kind: 'notice'
  id: string
  text: string
  tone: 'info' | 'error'
}

export type Entry = MessageEntry | ToolEntry | NoticeEntry

export interface ChatState {
  running: boolean
  ready: boolean
  model: string | null
  thinkingLevel: string | null
  tools: string[]
  cwd: string
  error: string | null
  entries: Entry[]
  steering: string[]
  followUp: string[]
  /** Wall clock duration of the last finished run, in milliseconds. */
  lastRunMs: number | null
}

export const initialState: ChatState = {
  running: false,
  ready: false,
  model: null,
  thinkingLevel: null,
  tools: [],
  cwd: '',
  error: null,
  entries: [],
  steering: [],
  followUp: [],
  lastRunMs: null
}

function patchMessage(
  entries: Entry[],
  id: string,
  patch: Partial<Omit<MessageEntry, 'kind' | 'id' | 'role'>>
): Entry[] {
  const index = entries.findIndex((entry) => entry.kind === 'message' && entry.id === id)
  if (index === -1) return entries
  const entry = entries[index] as MessageEntry
  const copy = entries.slice()
  copy[index] = { ...entry, ...patch }
  return copy
}

export function reducer(state: ChatState, event: AgentUiEvent): ChatState {
  switch (event.type) {
    case 'session':
      return {
        ...state,
        ready: true,
        model: event.model,
        thinkingLevel: event.thinkingLevel,
        tools: event.tools,
        cwd: event.cwd
      }

    case 'status':
      return { ...state, running: event.running }

    case 'message_start':
      return {
        ...state,
        entries: [
          ...state.entries,
          {
            kind: 'message',
            id: event.id,
            role: event.role,
            text: '',
            thinking: '',
            streaming: event.role === 'assistant'
          }
        ]
      }

    case 'message_update':
      return {
        ...state,
        entries: patchMessage(state.entries, event.id, {
          text: event.text,
          thinking: event.thinking
        })
      }

    case 'message_end':
      return {
        ...state,
        entries: patchMessage(state.entries, event.id, {
          text: event.text,
          thinking: event.thinking,
          usage: event.usage,
          durationMs: event.durationMs,
          streaming: false
        })
      }

    case 'tool_start':
      return {
        ...state,
        entries: [
          ...state.entries,
          {
            kind: 'tool',
            id: event.toolCallId,
            toolName: event.toolName,
            args: event.args,
            status: 'running',
            output: ''
          }
        ]
      }

    case 'tool_update':
      return {
        ...state,
        entries: state.entries.map((entry) =>
          entry.kind === 'tool' && entry.id === event.toolCallId
            ? { ...entry, output: event.text || entry.output }
            : entry
        )
      }

    case 'tool_end':
      return {
        ...state,
        entries: state.entries.map((entry) =>
          entry.kind === 'tool' && entry.id === event.toolCallId
            ? {
                ...entry,
                status: event.isError ? 'error' : 'done',
                output: event.text || entry.output,
                durationMs: event.durationMs
              }
            : entry
        )
      }

    case 'queue':
      return { ...state, steering: event.steering, followUp: event.followUp }

    case 'error':
      return {
        ...state,
        error: event.message,
        entries: [
          ...state.entries,
          { kind: 'notice', id: `notice-${Date.now()}`, text: event.message, tone: 'error' }
        ]
      }

    case 'settled':
      return {
        ...state,
        running: false,
        steering: [],
        followUp: []
      }

    default:
      return state
  }
}
