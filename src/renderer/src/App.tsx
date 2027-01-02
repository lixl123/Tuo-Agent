import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type {
  AgentEventEnvelope,
  AppSnapshot,
  ImageAttachment,
  QueueBehavior,
  WorkspaceEvent
} from '../../shared/protocol.js'
import {
  initialState,
  initialWorkspaceState,
  workspaceReducer,
  type Entry,
  type MessageEntry
} from './state.js'
import { useI18n, useNamespace } from './i18n/index.js'
import { workspaceStrings } from './i18n/workspace.js'
import { fileStrings } from './i18n/files.js'
import { useWindowState } from './window-state.js'
import { runFileAction } from './file-action-runner.js'
import type { DocumentSaveState } from './document-autosave.js'
import { Composer } from './components/Composer.js'
import { DocumentTabs, CHAT_TAB, type DocumentTab } from './components/DocumentTabs.js'
import { DocumentView } from './components/DocumentView.js'
import { FilePane } from './components/FilePane.js'
import { Hero } from './components/Hero.js'
import { Markdown } from './components/Markdown.js'
import { ProcessRow } from './components/ProcessRow.js'
import { ProjectHome } from './components/ProjectHome.js'
import { ReasoningRow } from './components/ReasoningRow.js'
import { SettingsDialog } from './components/SettingsDialog.js'
import { Sidebar } from './components/Sidebar.js'
import { StatsPills } from './components/StatsPills.js'

const FILE_PANE_WIDTH_KEY = 'tuo-agent.file-pane-width'
const FILE_PANE_MIN = 180
/** The widest the pane gets while it shows the file tree. */
const FILE_PANE_MAX_TREE = 480
const FILE_PANE_DEFAULT = 280

function readStoredFileWidth(max: number = FILE_PANE_MAX_TREE): number {
  const raw = localStorage.getItem(FILE_PANE_WIDTH_KEY)
  const value = raw ? Number(raw) : Number.NaN
  if (!Number.isFinite(value)) return FILE_PANE_DEFAULT
  return Math.min(max, Math.max(FILE_PANE_MIN, value))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function App(): React.JSX.Element {
  const [state, dispatch] = useReducer(workspaceReducer, initialWorkspaceState)
  const { t } = useI18n()
  const tw = useNamespace(workspaceStrings)
  const tf = useNamespace(fileStrings)

  // Keeps the chrome clear of the macOS traffic lights.
  useWindowState()

  const [view, setView] = useState<'home' | 'chat'>('chat')
  const [input, setInput] = useState('')
  const [behavior, setBehavior] = useState<QueueBehavior>('followUp')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [filePaneOpen, setFilePaneOpen] = useState(true)
  const [fileWidth, setFileWidth] = useState(() => readStoredFileWidth(FILE_PANE_MAX_TREE))
  /** The open documents, one tab each. */
  const [tabs, setTabs] = useState<DocumentTab[]>([])
  /** The tab that is on screen: the conversation or a document. */
  const [activeTab, setActiveTab] = useState<string>(CHAT_TAB)
  /** The close handler of the document that is on screen, if there is one. */
  const closeHandlerRef = useRef<(() => Promise<boolean>) | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const initializedViewRef = useRef(false)

  useEffect(() => {
    const unsubscribeAgent = window.agent.onEvent((envelope: AgentEventEnvelope) =>
      dispatch({ type: 'agentEvent', envelope })
    )
    const unsubscribeWorkspace = window.agent.onWorkspaceEvent((event: WorkspaceEvent) => {
      if (event.type === 'snapshot') dispatch({ type: 'snapshot', snapshot: event.snapshot })
    })
    void window.agent.getSnapshot().then((snapshot) => {
      dispatch({ type: 'snapshot', snapshot })
    })
    return () => {
      unsubscribeAgent()
      unsubscribeWorkspace()
    }
  }, [])

  // Pick the initial view once the workspace snapshot arrives.
  useEffect(() => {
    if (!state.loaded || initializedViewRef.current) return
    initializedViewRef.current = true
    setView(state.activeSessionId ? 'chat' : 'home')
  }, [state.loaded, state.activeSessionId])

  // Removing the last project returns to the project overview.
  useEffect(() => {
    if (state.loaded && state.projects.length === 0) setView('home')
  }, [state.loaded, state.projects.length])

  // Dev switch: ?settings=1 opens the settings dialog on startup.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('settings') === '1') {
      setSettingsOpen(true)
    }
  }, [])

  useEffect(() => {
    localStorage.setItem(FILE_PANE_WIDTH_KEY, String(fileWidth))
  }, [fileWidth])

  const activeProject = useMemo(
    () => state.projects.find((project) => project.id === state.activeProjectId) ?? null,
    [state.projects, state.activeProjectId]
  )
  const activeSession = state.activeSessionId ? state.sessions[state.activeSessionId] : undefined
  const activeChat = activeSession?.chat ?? initialState

  useEffect(() => {
    const node = scrollRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [activeChat.entries, state.activeSessionId, view])

  const applySnapshot = useCallback((snapshot: AppSnapshot | null | undefined): void => {
    if (snapshot) dispatch({ type: 'snapshot', snapshot })
  }, [])

  const run = useCallback(
    async (task: () => Promise<AppSnapshot | null | undefined>): Promise<AppSnapshot | null> => {
      setActionError(null)
      try {
        const snapshot = await task()
        applySnapshot(snapshot)
        return snapshot ?? null
      } catch (error) {
        setActionError(errorMessage(error))
        return null
      }
    },
    [applySnapshot]
  )

  const addProject = useCallback((): void => {
    void run(() => window.agent.pickProjectFolder()).then((snapshot) => {
      if (snapshot) setView('chat')
    })
  }, [run])

  const selectProject = useCallback(
    (projectId: string): void => {
      void run(() => window.agent.selectProject(projectId)).then((snapshot) => {
        if (snapshot) setView('chat')
      })
    },
    [run]
  )

  const selectSession = useCallback(
    (sessionId: string): void => {
      void run(() => window.agent.selectSession(sessionId)).then((snapshot) => {
        if (snapshot) setView('chat')
      })
    },
    [run]
  )

  const createSession = useCallback(
    (projectId: string): void => {
      void run(() => window.agent.createSession(projectId)).then((snapshot) => {
        if (snapshot) setView('chat')
      })
    },
    [run]
  )

  const renameProject = useCallback(
    (projectId: string, name: string): void => {
      void run(() => window.agent.renameProject(projectId, name))
    },
    [run]
  )

  const removeProject = useCallback(
    (projectId: string): void => {
      void run(() => window.agent.removeProject(projectId))
    },
    [run]
  )

  const renameSession = useCallback(
    (sessionId: string, title: string): void => {
      void run(() => window.agent.renameSession(sessionId, title))
    },
    [run]
  )

  const deleteSession = useCallback(
    (sessionId: string): void => {
      void run(() => window.agent.deleteSession(sessionId))
    },
    [run]
  )

  const activeSessionId = state.activeSessionId

  const send = useCallback(
    (text: string, images: ImageAttachment[]) => {
      if (!activeSessionId) return
      const trimmed = text.trim()
      if (!trimmed && images.length === 0) return
      setActionError(null)
      void window.agent
        .prompt(activeSessionId, { text: trimmed, behavior, images })
        .catch((error) => setActionError(errorMessage(error)))
      setInput('')
    },
    [activeSessionId, behavior]
  )

  const abort = useCallback((): void => {
    if (activeSessionId) void window.agent.abort(activeSessionId)
  }, [activeSessionId])

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): void => {
      event.preventDefault()
      const startX = event.clientX
      const startWidth = fileWidth
      const onMove = (move: PointerEvent): void => {
        setFileWidth(Math.min(FILE_PANE_MAX_TREE, Math.max(FILE_PANE_MIN, startWidth + startX - move.clientX)))
      }
      const onUp = (): void => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [fileWidth]
  )

  const lastUsage = useMemo(() => {
    for (let index = activeChat.entries.length - 1; index >= 0; index -= 1) {
      const entry = activeChat.entries[index]
      if (entry.kind === 'message' && entry.role === 'assistant' && entry.usage) return entry.usage
    }
    return undefined
  }, [activeChat.entries])

  const lastDuration = useMemo(() => {
    for (let index = activeChat.entries.length - 1; index >= 0; index -= 1) {
      const entry = activeChat.entries[index]
      if (entry.kind === 'message' && entry.role === 'assistant' && entry.durationMs != null) {
        return entry.durationMs
      }
    }
    return undefined
  }, [activeChat.entries])

  const showHome = !state.loaded || view === 'home' || !activeSession
  const isEmpty = activeChat.entries.length === 0

  /** Open a document of the file tree in the centre column, behind a tab. */
  const openDocument = useCallback(
    (document: { path: string; name: string; extension: string }): void => {
      if (!activeProject) return
      const id = `${activeProject.id}:${document.path}`
      setTabs((previous) =>
        previous.some((tab) => tab.id === id)
          ? previous.map((tab) =>
              tab.id === id ? { ...tab, name: document.name, extension: document.extension } : tab
            )
          : [
              ...previous,
              {
                id,
                projectId: activeProject.id,
                path: document.path,
                name: document.name,
                extension: document.extension,
                status: 'idle'
              }
            ]
      )
      setActiveTab(id)
    },
    [activeProject]
  )

  /** Take a tab off the bar. */
  const removeTab = useCallback((id: string): void => {
    setTabs((previous) => previous.filter((tab) => tab.id !== id))
    setActiveTab((previous) => (previous === id ? CHAT_TAB : previous))
  }, [])

  /**
   * Close a tab. The document that is on screen decides whether it may go:
   * a pending edit that cannot be written to disk keeps the tab open.
   */
  const closeTab = useCallback(
    async (id: string): Promise<void> => {
      if (id === CHAT_TAB) return
      if (activeTab === id) {
        const handler = closeHandlerRef.current
        // The handler closes the tab itself when the edit is on disk.
        if (handler) {
          await handler()
          return
        }
      }
      removeTab(id)
    },
    [activeTab, removeTab]
  )

  /** The document on screen registers the way it is closed here. */
  const registerClose = useCallback((close: (() => Promise<boolean>) | null): void => {
    closeHandlerRef.current = close
  }, [])

  /** The tab shows the save state of its document. */
  const updateTabStatus = useCallback((id: string, status: DocumentSaveState['status']): void => {
    setTabs((previous) =>
      previous.map((tab) => (tab.id === id && tab.status !== status ? { ...tab, status } : tab))
    )
  }, [])

  /** The document that is on screen, if a tab of its own is active. */
  const activeDocument = useMemo(
    () => tabs.find((tab) => tab.id === activeTab) ?? null,
    [tabs, activeTab]
  )

  /** The id of the document on screen, readable from stable callbacks. */
  const activeDocumentIdRef = useRef<string | null>(null)
  activeDocumentIdRef.current = activeDocument?.id ?? null

  /** The document reports its save state: the tab shows it. */
  const handleStatusChange = useCallback(
    (status: DocumentSaveState['status']): void => {
      const id = activeDocumentIdRef.current
      if (!id) return
      updateTabStatus(id, status)
    },
    [updateTabStatus]
  )

  /** The document goes away: its tab leaves the bar. */
  const handleDocumentClose = useCallback((): void => {
    const id = activeDocumentIdRef.current
    if (!id) return
    removeTab(id)
  }, [removeTab])

  return (
    <div
      className={`frame ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${filePaneOpen ? '' : 'file-collapsed'}`}
      style={
        {
          '--file-pane-width': `${fileWidth}px`,
          // The grid caps the pane at this share of the window.
          '--file-pane-max': '38vw'
        } as React.CSSProperties
      }
    >
      <Sidebar
        collapsed={sidebarCollapsed}
        projects={state.projects}
        sessions={state.sessionOrder
          .map((id) => state.sessions[id])
          .filter((session): session is NonNullable<typeof session> => Boolean(session))}
        activeProjectId={state.activeProjectId}
        activeSessionId={state.activeSessionId}
        view={showHome ? 'home' : 'chat'}
        onHome={() => setView('home')}
        onAddProject={addProject}
        onSelectProject={selectProject}
        onRenameProject={renameProject}
        onRemoveProject={removeProject}
        onSelectSession={selectSession}
        onCreateSession={createSession}
        onRenameSession={renameSession}
        onDeleteSession={deleteSession}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="center">
        <header className="top-strip">
          <div className="top-strip-left">
            <button
              type="button"
              className="strip-toggle"
              onClick={() => setSidebarCollapsed((value) => !value)}
              aria-label={sidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')}
              title={sidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <path
                  d={sidebarCollapsed ? 'M6 3.5 10.5 8 6 12.5' : 'M10 3.5 5.5 8 10 12.5'}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <span
              className={`status-dot ${activeChat.running ? 'running' : activeChat.ready ? 'ready' : ''}`}
            />
            <span className="top-strip-title">
              {showHome
                ? tw('nav.projects')
                : activeChat.running
                  ? t('strip.working')
                  : activeChat.ready
                    ? t('strip.ready')
                    : t('strip.starting')}
            </span>
            {!showHome ? (
              <span
                className="top-strip-path truncate"
                title={activeProject?.path ?? activeChat.cwd}
              >
                {activeSession?.meta.title || tw('session.untitled')}
                {activeProject ? ` · ${activeProject.path}` : ''}
              </span>
            ) : null}
          </div>
          <div className="top-strip-right">
            {!filePaneOpen ? (
              <button
                type="button"
                className="strip-button"
                onClick={() => setFilePaneOpen(true)}
                title={tf('expand')}
                aria-label={tf('expand')}
              >
                <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                  <path
                    d="M2 3.2h12v9.6H2zM10 3.2v9.6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                  />
                </svg>
                {tf('title')}
              </button>
            ) : null}
          </div>
        </header>

        {tabs.length > 0 ? (
          <DocumentTabs
            tabs={tabs}
            activeId={activeTab}
            chatLabel={activeSession?.meta.title || tw('session.untitled')}
            onSelect={(id) => setActiveTab(id)}
            onClose={(id) => void closeTab(id)}
          />
        ) : null}

        {actionError ? (
          <div className="action-error" role="alert">
            <span className="truncate">{tw('error.actionFailed', { reason: actionError })}</span>
            <button
              type="button"
              className="action-error-close"
              onClick={() => setActionError(null)}
              aria-label={tw('error.dismiss')}
              title={tw('error.dismiss')}
            >
              ×
            </button>
          </div>
        ) : null}

        {activeDocument ? (
          <div className="center-document">
            <DocumentView
              key={activeDocument.id}
              projectId={activeDocument.projectId}
              path={activeDocument.path}
              extension={activeDocument.extension}
              onClose={handleDocumentClose}
              onOpenDefault={() => {
                runFileAction(
                  window.agent.openWithDefault({
                    projectId: activeDocument.projectId,
                    path: activeDocument.path
                  })
                )
              }}
              onRegisterClose={registerClose}
              onStatusChange={handleStatusChange}
            />
          </div>
        ) : !state.loaded ? (
          <div className="home-scroll">
            <div className="home-loading">{t('strip.starting')}</div>
          </div>
        ) : showHome ? (
          <ProjectHome
            projects={state.projects}
            sessions={state.sessionOrder
              .map((id) => state.sessions[id])
              .filter((session): session is NonNullable<typeof session> => Boolean(session))}
            activeProjectId={state.activeProjectId}
            activeSessionId={state.activeSessionId}
            onAddProject={addProject}
            onOpenProject={selectProject}
            onOpenSession={selectSession}
            onCreateSession={createSession}
            onRenameProject={renameProject}
            onRemoveProject={removeProject}
          />
        ) : (
          <>
            {activeProject?.missing ? (
              <div className="project-missing-banner" role="status">
                <strong>{tw('banner.missingTitle')}</strong>
                <span>{tw('banner.missingBody', { path: activeProject.path })}</span>
              </div>
            ) : null}
            <div className="chat-scroll" ref={scrollRef}>
              {isEmpty ? (
                <Hero onPick={(text) => setInput(text)} />
              ) : (
                <div className="chat-column">
                  {activeChat.entries.map((entry) => (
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
                  onStop={abort}
                  onOpenProjects={() => setView('home')}
                  onOpenSettings={() => setSettingsOpen(true)}
                  sessionId={state.activeSessionId}
                  projectId={activeProject?.id ?? null}
                  projectName={activeProject?.name ?? null}
                  running={activeChat.running}
                  model={activeChat.model}
                  thinkingLevel={activeChat.thinkingLevel}
                  tools={activeChat.tools}
                  workspace={activeProject?.path ?? activeChat.cwd}
                  steering={activeChat.steering}
                  followUp={activeChat.followUp}
                  behavior={behavior}
                  onBehaviorChange={setBehavior}
                  hero={isEmpty}
                />
                <StatsPills usage={lastUsage} durationMs={lastDuration} running={activeChat.running} />
              </div>
            </div>
          </>
        )}

        <SettingsDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          sessionId={state.activeSessionId}
          currentModel={activeChat.model}
        />
      </main>

      <FilePane
        project={activeProject}
        onCollapse={() => setFilePaneOpen(false)}
        onResizeStart={startResize}
        onOpenDocument={openDocument}
      />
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
