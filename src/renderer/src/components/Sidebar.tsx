import { useI18n } from '../i18n/index.js'

export interface SidebarProps {
  collapsed: boolean
  onToggle: () => void
  workspace: string
  model: string | null
  onNewSession: () => void
  onPickWorkspace: () => void
  onOpenSettings: () => void
  running: boolean
}

/** Left rail: workspace, session actions and the plugin entry point. */
export function Sidebar(props: SidebarProps): React.JSX.Element {
  const { t } = useI18n()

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
        <button type="button" className="sidebar-action primary" onClick={props.onNewSession}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
            <path d="M8 3.5v9M3.5 8h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          {!props.collapsed ? <span>{t('sidebar.newSession')}</span> : null}
        </button>

        <button type="button" className="sidebar-action" onClick={props.onPickWorkspace}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
            <path
              d="M1.5 4.2A1.7 1.7 0 0 1 3.2 2.5h2.3c.5 0 1 .2 1.3.6l.6.7h5.4a1.7 1.7 0 0 1 1.7 1.7v6.3a1.7 1.7 0 0 1-1.7 1.7H3.2a1.7 1.7 0 0 1-1.7-1.7Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
            />
          </svg>
          {!props.collapsed ? (
            <span className="truncate">{props.workspace || t('sidebar.selectWorkspace')}</span>
          ) : null}
        </button>

        {!props.collapsed ? (
          <div className="sidebar-section">
            <div className="sidebar-section-title">{t('sidebar.conversations')}</div>
            <div className="sidebar-empty">{t('sidebar.conversationsEmpty')}</div>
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
            <span className={`sidebar-status ${props.running ? 'running' : ''}`}>
              {props.running ? t('sidebar.statusWorking') : t('sidebar.statusIdle')}
            </span>
            <span className="sidebar-model truncate">{props.model ?? '—'}</span>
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
