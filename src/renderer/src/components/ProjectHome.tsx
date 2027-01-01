import { useState } from 'react'
import type { Project } from '../../../shared/protocol.js'
import type { SessionUi } from '../state.js'
import { useNamespace } from '../i18n/index.js'
import { workspaceStrings } from '../i18n/workspace.js'

export interface ProjectHomeProps {
  projects: Project[]
  sessions: SessionUi[]
  activeProjectId: string | null
  activeSessionId: string | null
  onAddProject: () => void
  onOpenProject: (projectId: string) => void
  onOpenSession: (sessionId: string) => void
  onCreateSession: (projectId: string) => void
  onRenameProject: (projectId: string, name: string) => void
  onRemoveProject: (projectId: string) => void
}

/**
 * The overview shown on the home view: every project with its folder and its
 * conversations. The empty state is the main entry point for adding a project.
 */
export function ProjectHome(props: ProjectHomeProps): React.JSX.Element {
  const tw = useNamespace(workspaceStrings)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  const beginRename = (project: Project): void => {
    setEditingId(project.id)
    setDraft(project.name)
  }

  const commitRename = (project: Project): void => {
    const name = draft.trim()
    setEditingId(null)
    if (name && name !== project.name) props.onRenameProject(project.id, name)
  }

  return (
    <div className="home-scroll">
      <div className="home">
        <header className="home-head">
          <div className="home-head-text">
            <h1 className="home-title">{tw('home.title')}</h1>
            <p className="home-subtitle">{tw('home.subtitle')}</p>
          </div>
          {props.projects.length > 0 ? (
            <button type="button" className="home-add" onClick={props.onAddProject}>
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M8 3.5v9M3.5 8h9"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              {tw('home.addProject')}
            </button>
          ) : null}
        </header>

        {props.projects.length === 0 ? (
          <div className="home-empty">
            <div className="home-empty-mark">◆</div>
            <h2 className="home-empty-title">{tw('home.emptyTitle')}</h2>
            <p className="home-empty-subtitle">{tw('home.emptySubtitle')}</p>
            <button type="button" className="home-add primary" onClick={props.onAddProject}>
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M8 3.5v9M3.5 8h9"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              {tw('home.addProject')}
            </button>
          </div>
        ) : (
          <div className="project-cards">
            {props.projects.map((project) => {
              const projectSessions = props.sessions.filter(
                (session) => session.meta.projectId === project.id
              )
              const runningCount = projectSessions.filter(
                (session) => session.chat.running
              ).length
              const editing = editingId === project.id
              return (
                <section
                  className={`project-card ${project.id === props.activeProjectId ? 'active' : ''} ${project.missing ? 'missing' : ''}`}
                  key={project.id}
                >
                  <div className="project-card-head">
                    {editing ? (
                      <input
                        className="inline-edit project-card-edit"
                        autoFocus
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            commitRename(project)
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            setEditingId(null)
                          }
                        }}
                        onBlur={() => setEditingId(null)}
                        placeholder={tw('project.namePlaceholder')}
                        aria-label={tw('project.rename')}
                      />
                    ) : (
                      <h3 className="project-card-name truncate" title={project.name}>
                        {project.name}
                      </h3>
                    )}
                    <div className="project-card-badges">
                      {project.missing ? (
                        <span className="badge warning">{tw('home.missing')}</span>
                      ) : null}
                      {runningCount > 0 ? (
                        <span className="badge running">
                          {tw('home.runningCount', { count: runningCount })}
                        </span>
                      ) : null}
                    </div>
                    <div className="project-card-actions">
                      <button
                        type="button"
                        className="home-card-action primary"
                        onClick={() => props.onOpenProject(project.id)}
                      >
                        {tw('home.open')}
                      </button>
                      <button
                        type="button"
                        className="icon-button small"
                        onClick={() => beginRename(project)}
                        title={tw('project.rename')}
                        aria-label={tw('project.rename')}
                      >
                        <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
                          <path
                            d="M10.8 2.9 13.1 5.2 5.9 12.4l-3 .7.7-3Z"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.2"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="icon-button small danger"
                        onClick={() => {
                          if (
                            window.confirm(tw('project.removeConfirm', { name: project.name }))
                          ) {
                            props.onRemoveProject(project.id)
                          }
                        }}
                        title={tw('project.remove')}
                        aria-label={tw('project.remove')}
                      >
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
                      </button>
                    </div>
                  </div>

                  <div className="project-card-path truncate" title={project.path}>
                    {project.path}
                  </div>

                  {project.missing ? (
                    <div className="project-card-missing">
                      {tw('home.missingDetail', { path: project.path })}
                    </div>
                  ) : null}

                  <div className="project-card-sessions">
                    <div className="project-card-sessions-head">
                      <span className="project-card-sessions-label">{tw('home.sessions')}</span>
                      <span className="project-card-count">
                        {projectSessions.length === 1
                          ? tw('home.sessionCountOne')
                          : tw('home.sessionCount', { count: projectSessions.length })}
                      </span>
                      <button
                        type="button"
                        className="project-card-new"
                        onClick={() => props.onCreateSession(project.id)}
                        title={tw('project.newSession', { name: project.name })}
                      >
                        + {tw('session.new')}
                      </button>
                    </div>
                    {projectSessions.length === 0 ? (
                      <div className="project-card-empty">{tw('sidebar.noSessions')}</div>
                    ) : (
                      projectSessions.map((session) => (
                        <button
                          type="button"
                          key={session.meta.id}
                          className={`project-card-session ${session.meta.id === props.activeSessionId ? 'active' : ''}`}
                          onClick={() => props.onOpenSession(session.meta.id)}
                          title={session.meta.title || tw('session.untitled')}
                        >
                          <span
                            className={`session-dot ${session.chat.running ? 'running' : ''}`}
                          />
                          <span className="truncate">
                            {session.meta.title || tw('session.untitled')}
                          </span>
                          {session.chat.running ? (
                            <span className="project-card-session-running">
                              {tw('session.running')}
                            </span>
                          ) : null}
                        </button>
                      ))
                    )}
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
