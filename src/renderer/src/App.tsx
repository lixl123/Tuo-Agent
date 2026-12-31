import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { AgentUiEvent, ImageAttachment, QueueBehavior } from '../../shared/protocol.js'
import { initialState, reducer, type Entry, type MessageEntry } from './state.js'
import { useI18n } from './i18n/index.js'
import { locales, type Locale } from './i18n/translations.js'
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
  const { t, locale, setLocale } = useI18n()
  const [input, setInput] = useState('')
  const [behavior, setBehavior] = useState<QueueBehavior>('followUp')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    document.documentElement.dataset.dsTheme = theme
  }, [theme])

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
          <div className="top-strip-right">
            <div className="locale-switch" role="group" aria-label={t('sidebar.language')}>
              {(Object.keys(locales) as Locale[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`locale-option ${locale === code ? 'active' : ''}`}
                  onClick={() => setLocale(code)}
                >
                  {locales[code].name}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="strip-button"
              onClick={() => setSettingsOpen(true)}
              title={t('strip.settings')}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M8 5.6A2.4 2.4 0 1 0 8 10.4 2.4 2.4 0 0 0 8 5.6Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                />
                <path
                  d="M6.7 1.6h2.6l.4 1.6 1.5.9 1.6-.5 1.3 2.2-1.2 1.2v1.8l1.2 1.2-1.3 2.2-1.6-.5-1.5.9-.4 1.6H6.7l-.4-1.6-1.5-.9-1.6.5-1.3-2.2 1.2-1.2V6.9L2 5.7l1.3-2.2 1.6.5 1.5-.9Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
              {t('strip.settings')}
            </button>
            <button
              type="button"
              className="strip-button"
              onClick={() => setTheme((value) => (value === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? t('strip.themeLight') : t('strip.themeDark')}
            </button>
            <button
              type="button"
              className="strip-button"
              onClick={() => void window.agent.newSession()}
            >
              {t('strip.newSession')}
            </button>
            {state.running ? (
              <button type="button" className="strip-button danger" onClick={() => void window.agent.abort()}>
                {t('strip.stop')}
              </button>
            ) : null}
          </div>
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
          currentThinkingLevel={state.thinkingLevel}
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
