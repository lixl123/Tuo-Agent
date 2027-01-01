import { useState } from 'react'
import type { Project } from '../../../shared/protocol.js'
import type { SessionUi } from '../state.js'
import { useI18n, useNamespace } from '../i18n/index.js'
import { workspaceStrings } from '../i18n/workspace.js'

export interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
  projects: Project[]
  sessions: SessionUi[]
  activeProjectId: string | null
  activeSessionId: string | null
  view: 'home' | 'chat'
  onHome: () => void
  onAddProject: () => void
  onSelectProject: (projectId: string) => void
  onRenameProject: (projectId: string, name: string) => void
  onRemoveProject: (projectId: string) => void
  onSelectSession: (sessionId: string) => void
  onCreateSession: (projectId: string) => void
  onRenameSession: (sessionId: string, title: string) => void
  onDeleteSession: (sessionId: string) => void
  onOpenSettings: () => void
}

function PlusIcon(): React.JSX.Element {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
      <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function FolderPlusIcon(): React.JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
      <path
        d="M1.5 4.2A1.7 1.7 0 0 1 3.2 2.5h2.3c.5 0 1 .2 1.3.6l.6.7h5.4a1.7 1.7 0 0 1 1.7 1.7v6.3a1.7 1.7 0 0 1-1.7 1.7H3.2a1.7 1.7 0 0 1-1.7-1.7Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path d="M8 7v4M6 9h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function HomeIcon(): React.JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
      <path
        d="M2.5 7.2 8 2.5l5.5 4.7v5.6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PencilIcon(): React.JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
      <path
        d="M10.8 2.9 13.1 5.2 5.9 12.4l-3 .7.7-3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function TrashIcon(): React.JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
      <path
        d="M2.8 4.3h10.4M6.2 4.3V2.8h3.6v1.5M4.1 4.3l.6 8.4a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9l.6-8.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChevronIcon({ open }: { open: boolean }): React.JSX.Element {
  return (
    <svg
      className={`project-chevron ${open ? 'open' : ''}`}
      width="10"
      height="10"
      viewBox="0 0 12 12"
      aria-hidden
    >
      <path
        d="M4 2.5 8 6l-4 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Left rail: project overview entry, projects with their conversations and settings. */
export function Sidebar(props: SidebarProps): React.JSX.Element {
  const { t } = useI18n()
  const tw = useNamespace(workspaceStrings)
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(new Set())
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const activeSession = props.sessions.find((session) => session.meta.id === props.activeSessionId)

  const toggleProject = (projectId: string): void => {
    setCollapsedProjects((previous) => {
      const next = new Set(previous)
      if (next.has(projectId)) next.delete(projectId)
      else next.add(projectId)
      return next
    })
  }

  const beginRenameProject = (project: Project): void => {
    setEditingSessionId(null)
    setEditingProjectId(project.id)
    setDraft(project.name)
  }

  const beginRenameSession = (session: SessionUi): void => {
    setEditingProjectId(null)
    setEditingSessionId(session.meta.id)
    setDraft(session.meta.title || '')
  }

  const commitProjectRename = (project: Project): void => {
    const name = draft.trim()
    setEditingProjectId(null)
    if (name && name !== project.name) {
      props.onRenameProject(project.id, name)
    }
  }

  const commitSessionRename = (session: SessionUi): void => {
    const title = draft.trim()
    setEditingSessionId(null)
    if (title && title !== session.meta.title) {
      props.onRenameSession(session.meta.id, title)
    }
  }

  const renderSession = (session: SessionUi): React.JSX.Element => {
    const title = session.meta.title || tw('session.untitled')
    const isActive = session.meta.id === props.activeSessionId
    const editing = editingSessionId === session.meta.id

    if (editing) {
      return (
        <div className={`session-row active ${isActive ? 'selected' : ''}`} key={session.meta.id}>
          <span className={`session-dot ${session.chat.running ? 'running' : ''}`} />
          <input
            className="inline-edit session-edit"
            autoFocus
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commitSessionRename(session)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                setEditingSessionId(null)
              }
            }}
            onBlur={() => setEditingSessionId(null)}
            placeholder={tw('session.namePlaceholder')}
            aria-label={tw('session.rename')}
          />
        </div>
      )
    }

    return (
      <div className={`session-row ${isActive ? 'selected' : ''}`} key={session.meta.id}>
        <button
          type="button"
          className="session-select"
          onClick={() => props.onSelectSession(session.meta.id)}
          title={title}
        >
          <span
            className={`session-dot ${session.chat.running ? 'running' : ''}`}
            title={session.chat.running ? tw('session.running') : tw('session.idle')}
          />
          <span className="session-title truncate">{title}</span>
        </button>
        <div className="session-actions">
          <button
            type="button"
            className="icon-button small"
            onClick={() => beginRenameSession(session)}
            title={tw('session.rename')}
            aria-label={tw('session.rename')}
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            className="icon-button small danger"
            onClick={() => {
              if (window.confirm(tw('session.deleteConfirm', { name: title }))) {
                props.onDeleteSession(session.meta.id)
              }
            }}
            title={tw('session.delete')}
            aria-label={tw('session.delete')}
          >
            <TrashIcon />
          </button>
        </div>
      </div>
    )
  }

  const renderProject = (project: Project): React.JSX.Element => {
    const projectSessions = props.sessions.filter(
      (session) => session.meta.projectId === project.id
    )
    const runningCount = projectSessions.filter((session) => session.chat.running).length
    const isActiveProject = project.id === props.activeProjectId
    const expanded = !collapsedProjects.has(project.id)
    const editing = editingProjectId === project.id

    return (
      <div
        className={`project-group ${isActiveProject ? 'active' : ''} ${project.missing ? 'missing' : ''}`}
        key={project.id}
      >
        <div className="project-row">
          <button
            type="button"
            className="project-toggle"
            onClick={() => toggleProject(project.id)}
            aria-label={
              expanded
                ? tw('sidebar.collapseProject', { name: project.name })
                : tw('sidebar.expandProject', { name: project.name })
            }
            aria-expanded={expanded}
          >
            <ChevronIcon open={expanded} />
          </button>
          {editing ? (
            <input
              className="inline-edit project-edit"
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  commitProjectRename(project)
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  setEditingProjectId(null)
                }
              }}
              onBlur={() => setEditingProjectId(null)}
              placeholder={tw('project.namePlaceholder')}
              aria-label={tw('project.rename')}
            />
          ) : (
            <button
              type="button"
              className="project-select"
              onClick={() => props.onSelectProject(project.id)}
              title={project.path}
            >
              <span className="project-name truncate">{project.name}</span>
              {project.missing ? (
                <span className="project-missing-badge" title={tw('home.missing')}>
                  !
                </span>
              ) : null}
              {runningCount > 0 ? (
                <span
                  className="project-running-badge"
                  title={tw('home.runningCount', { count: runningCount })}
                >
                  {runningCount}
                </span>
              ) : null}
            </button>
          )}
          <div className="project-actions">
            <button
              type="button"
              className="icon-button small"
              onClick={() => props.onCreateSession(project.id)}
              title={tw('project.newSession', { name: project.name })}
              aria-label={tw('project.newSession', { name: project.name })}
            >
              <PlusIcon />
            </button>
            <button
              type="button"
              className="icon-button small"
              onClick={() => beginRenameProject(project)}
              title={tw('project.rename')}
              aria-label={tw('project.rename')}
            >
              <PencilIcon />
            </button>
            <button
              type="button"
              className="icon-button small danger"
              onClick={() => {
                if (window.confirm(tw('project.removeConfirm', { name: project.name }))) {
                  props.onRemoveProject(project.id)
                }
              }}
              title={tw('project.remove')}
              aria-label={tw('project.remove')}
            >
              <TrashIcon />
            </button>
          </div>
        </div>
        {!editing ? (
          <div className="project-path truncate" title={project.path}>
            {project.path}
          </div>
        ) : null}
        {expanded && !editing ? (
          <div className="project-sessions">
            {projectSessions.length === 0 ? (
              <div className="project-empty">{tw('sidebar.noSessions')}</div>
            ) : (
              projectSessions.map((session) => renderSession(session))
            )}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <aside className={`sidebar ${props.collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-head">
        <div className="sidebar-brand">
          <img className="sidebar-logo" src="/logo.svg" alt="" width={18} height={18} />
          {!props.collapsed ? <span className="sidebar-name">{t('app.name')}</span> : null}
        </div>
        <button
          type="button"
          className="sidebar-collapse"
          onClick={props.onToggle}
          aria-label={props.collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          title={props.collapsed ? t('sidebar.expand') : t('sidebar.collapse')}
        >
          <svg width="14" height="14" viewBox="0 0 16 16">
            <path
              d={props.collapsed ? 'M6 3.5 10.5 8 6 12.5' : 'M10 3.5 5.5 8 10 12.5'}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>

      <div className="sidebar-body">
        <button
          type="button"
          className={`sidebar-action ${props.view === 'home' ? 'active' : ''}`}
          onClick={props.onHome}
          title={tw('nav.home')}
          aria-label={tw('nav.home')}
        >
          <HomeIcon />
          {!props.collapsed ? <span>{tw('nav.home')}</span> : null}
        </button>

        <button
          type="button"
          className="sidebar-action primary"
          onClick={() =>
            props.activeProjectId
              ? props.onCreateSession(props.activeProjectId)
              : props.onAddProject()
          }
          title={tw('sidebar.newSession')}
        >
          <PlusIcon />
          {!props.collapsed ? <span>{tw('sidebar.newSession')}</span> : null}
        </button>

        <button
          type="button"
          className="sidebar-action"
          onClick={props.onAddProject}
          title={tw('sidebar.addProject')}
        >
          <FolderPlusIcon />
          {!props.collapsed ? <span>{tw('sidebar.addProject')}</span> : null}
        </button>

        {!props.collapsed ? (
          <div className="sidebar-section">
            <div className="sidebar-section-title">{tw('sidebar.projects')}</div>
            {props.projects.length === 0 ? (
              <div className="sidebar-empty">{tw('sidebar.noProjects')}</div>
            ) : (
              <div className="project-list">{props.projects.map(renderProject)}</div>
            )}
          </div>
        ) : null}

        {!props.collapsed ? (
          <div className="sidebar-section">
            <div className="sidebar-section-title">{t('sidebar.plugins')}</div>
            <div className="sidebar-empty">{t('sidebar.pluginsEmpty')}</div>
          </div>
        ) : null}
      </div>

      <div className="sidebar-foot">
        {!props.collapsed ? (
          <div className="sidebar-foot-status">
            <span className={`sidebar-status ${activeSession?.chat.running ? 'running' : ''}`}>
              {activeSession?.chat.running ? t('sidebar.statusWorking') : t('sidebar.statusIdle')}
            </span>
            <span className="sidebar-model truncate">{activeSession?.chat.model ?? '—'}</span>
          </div>
        ) : null}
        <button
          type="button"
          className="sidebar-action sidebar-settings"
          onClick={props.onOpenSettings}
          aria-label={t('sidebar.settings')}
          title={t('sidebar.settings')}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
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
          {!props.collapsed ? <span>{t('sidebar.settings')}</span> : null}
        </button>
      </div>
    </aside>
  )
}
