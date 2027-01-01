import type {
  AgentEventEnvelope,
  AgentUiEvent,
  AppSnapshot,
  MessageRole,
  Project,
  SessionMeta,
  UsageInfo
} from '../../shared/protocol.js'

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


/* ------------------------------------------------------------------
   Multi-project / multi-session workspace state
   ------------------------------------------------------------------ */

export interface SessionUi {
  meta: SessionMeta
  chat: ChatState
}

export interface WorkspaceUiState {
  loaded: boolean
  projects: Project[]
  sessions: Record<string, SessionUi>
  sessionOrder: string[]
  activeProjectId: string | null
  activeSessionId: string | null
}

export const initialWorkspaceState: WorkspaceUiState = {
  loaded: false,
  projects: [],
  sessions: {},
  sessionOrder: [],
  activeProjectId: null,
  activeSessionId: null
}

export type WorkspaceAction =
  | { type: 'snapshot'; snapshot: AppSnapshot }
  | { type: 'agentEvent'; envelope: AgentEventEnvelope }

/** Merge a full snapshot into the UI state without discarding chat entries. */
function mergeSnapshot(state: WorkspaceUiState, snapshot: AppSnapshot): WorkspaceUiState {
  const nextSessions: Record<string, SessionUi> = {}
  const order: string[] = []

  for (const summary of snapshot.sessions) {
    const existing = state.sessions[summary.id]
    const meta: SessionMeta = {
      id: summary.id,
      projectId: summary.projectId,
      title: summary.title,
      createdAt: summary.createdAt,
      updatedAt: summary.updatedAt
    }
    const live = summary.state
    let chat: ChatState
    if (existing) {
      chat = {
        ...existing.chat,
        running: live.running,
        ready: live.ready,
        model: live.model,
        thinkingLevel: live.thinkingLevel,
        tools: live.tools,
        cwd: live.cwd,
        error: live.error,
        steering: live.running ? existing.chat.steering : [],
        followUp: live.running ? existing.chat.followUp : []
      }
    } else {
      chat = {
        ...initialState,
        running: live.running,
        ready: live.ready,
        model: live.model,
        thinkingLevel: live.thinkingLevel,
        tools: live.tools,
        cwd: live.cwd,
        error: live.error,
        entries: live.error
          ? [{ kind: 'notice', id: `notice-${summary.id}`, text: live.error, tone: 'error' }]
          : []
      }
    }
    nextSessions[summary.id] = { meta, chat }
    order.push(summary.id)
  }

  return {
    loaded: true,
    projects: snapshot.projects,
    sessions: nextSessions,
    sessionOrder: order,
    activeProjectId: snapshot.activeProjectId,
    activeSessionId: snapshot.activeSessionId
  }
}

export function workspaceReducer(
  state: WorkspaceUiState,
  action: WorkspaceAction
): WorkspaceUiState {
  switch (action.type) {
    case 'snapshot':
      return mergeSnapshot(state, action.snapshot)

    case 'agentEvent': {
      const { sessionId, projectId, event } = action.envelope
      const existing = state.sessions[sessionId]
      if (!existing) {
        const meta: SessionMeta = {
          id: sessionId,
          projectId,
          title: '',
          createdAt: 0,
          updatedAt: 0
        }
        const chat = reducer(initialState, event)
        return {
          ...state,
          sessions: { ...state.sessions, [sessionId]: { meta, chat } },
          sessionOrder: state.sessionOrder.includes(sessionId)
            ? state.sessionOrder
            : [...state.sessionOrder, sessionId]
        }
      }
      const chat = reducer(existing.chat, event)
      if (chat === existing.chat) return state
      return {
        ...state,
        sessions: { ...state.sessions, [sessionId]: { ...existing, chat } }
      }
    }

    default:
      return state
  }
}
