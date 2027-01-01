import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { AgentUiEvent, ImageAttachment, QueueBehavior } from '../../shared/protocol.js'
import { initialState, reducer, type Entry, type MessageEntry } from './state.js'
import { useI18n } from './i18n/index.js'
import { Composer } from './components/Composer.js'
import { Hero } from './components/Hero.js'
import { Markdown } from './components/Markdown.js'
import { ProcessRow } from './components/ProcessRow.js'
import { ReasoningRow } from './components/ReasoningRow.js'
import { SettingsDialog } from './components/SettingsDialog.js'
import { Sidebar } from './components/Sidebar.js'
import { StatsPills } from './components/StatsPills.js'

export default function App(): React.JSX.Element {
  const [state, dispatch] = useReducer(reducer, initialState)
  const { t } = useI18n()
  const [input, setInput] = useState('')
  const [behavior, setBehavior] = useState<QueueBehavior>('followUp')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const unsubscribe = window.agent.onEvent((event: AgentUiEvent) => dispatch(event))
    void window.agent.getState().then((snapshot) => {
      dispatch({
        type: 'session',
        model: snapshot.model,
        thinkingLevel: snapshot.thinkingLevel,
        tools: snapshot.tools,
        cwd: snapshot.cwd
      })
      if (snapshot.error) dispatch({ type: 'error', message: snapshot.error })
    })
    return unsubscribe
  }, [])

  // Dev switch: ?settings=1 opens the settings dialog on startup.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('settings') === '1') {
      setSettingsOpen(true)
    }
  }, [])

  useEffect(() => {
    const node = scrollRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [state.entries])

  const send = useCallback(
    (text: string, images: ImageAttachment[]) => {
      const trimmed = text.trim()
      if (!trimmed && images.length === 0) return
      void window.agent.prompt({ text: trimmed, behavior, images })
      setInput('')
    },
    [behavior]
  )

  const lastUsage = useMemo(() => {
    for (let index = state.entries.length - 1; index >= 0; index -= 1) {
      const entry = state.entries[index]
      if (entry.kind === 'message' && entry.role === 'assistant' && entry.usage) return entry.usage
    }
    return undefined
  }, [state.entries])

  const lastDuration = useMemo(() => {
    for (let index = state.entries.length - 1; index >= 0; index -= 1) {
      const entry = state.entries[index]
      if (entry.kind === 'message' && entry.role === 'assistant' && entry.durationMs != null) {
        return entry.durationMs
      }
    }
    return undefined
  }, [state.entries])

  const isEmpty = state.entries.length === 0

  return (
    <div className={`frame ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed((value) => !value)}
        workspace={state.cwd}
        model={state.model}
        running={state.running}
        onNewSession={() => void window.agent.newSession()}
        onPickWorkspace={() => void window.agent.pickWorkspace()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="center">
        <header className="top-strip">
          <div className="top-strip-left">
            <span className={`status-dot ${state.running ? 'running' : state.ready ? 'ready' : ''}`} />
            <span className="top-strip-title">
              {state.running ? t('strip.working') : state.ready ? t('strip.ready') : t('strip.starting')}
            </span>
            <span className="top-strip-path truncate" title={state.cwd}>
              {state.cwd}
            </span>
          </div>
          {state.running ? (
            <div className="top-strip-right">
              <button type="button" className="strip-button danger" onClick={() => void window.agent.abort()}>
                {t('strip.stop')}
              </button>
            </div>
          ) : null}
        </header>

        <div className="chat-scroll" ref={scrollRef}>
          {isEmpty ? (
            <Hero onPick={(text) => setInput(text)} />
          ) : (
            <div className="chat-column">
              {state.entries.map((entry) => (
                <EntryView key={entry.id} entry={entry} />
              ))}
            </div>
          )}
        </div>

        <div className="composer-area">
          <div className="composer-inner">
            <Composer
              value={input}
              onChange={setInput}
              onSubmit={send}
              onStop={() => void window.agent.abort()}
              onPickWorkspace={() => void window.agent.pickWorkspace()}
              onOpenSettings={() => setSettingsOpen(true)}
              running={state.running}
              model={state.model}
              thinkingLevel={state.thinkingLevel}
              tools={state.tools}
              workspace={state.cwd}
              steering={state.steering}
              followUp={state.followUp}
              behavior={behavior}
              onBehaviorChange={setBehavior}
              hero={isEmpty}
            />
            <StatsPills usage={lastUsage} durationMs={lastDuration} running={state.running} />
          </div>
        </div>

        <SettingsDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          currentModel={state.model}
        />
      </main>
    </div>
  )
}

function EntryView({ entry }: { entry: Entry }): React.JSX.Element | null {
  if (entry.kind === 'notice') {
    return <div className={`notice ${entry.tone}`}>{entry.text}</div>
  }

  if (entry.kind === 'tool') {
    return <ProcessRow entry={entry} />
  }

  if (entry.role === 'user') {
    return (
      <div className="flow-row user-row">
        <div className="user-bubble">
          <Markdown text={entry.text} />
        </div>
      </div>
    )
  }

  if (entry.role === 'assistant') {
    return <AssistantMessage entry={entry} />
  }

  return null
}

function AssistantMessage({ entry }: { entry: MessageEntry }): React.JSX.Element {
  return (
    <div className="flow-row assistant-row">
      {entry.thinking ? (
        <ReasoningRow text={entry.thinking} streaming={entry.streaming} />
      ) : null}
      {entry.text ? (
        <div className="assistant-body">
          <Markdown text={entry.text} />
        </div>
      ) : entry.streaming ? (
        <div className="assistant-body">
          <span className="streaming-dots">
            <i />
            <i />
            <i />
          </span>
        </div>
      ) : null}
    </div>
  )
}
