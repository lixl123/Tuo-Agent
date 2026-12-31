import { useNamespace } from '../../i18n/index.js'
import { settingsStrings } from '../../i18n/settings.js'

/**
 * The general category. Nothing is configurable yet — it exists so the
 * navigation has a home for workspace-wide preferences later on.
 */
export function GeneralPanel(): React.JSX.Element {
  const t = useNamespace(settingsStrings)

  return (
    <div className="settings-group">
      <div className="settings-group-label">{t('general.group')}</div>
      <div className="settings-card">
        <div className="settings-empty">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
            <path
              d="M4 7h16M4 12h16M4 17h10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
          <p className="settings-empty-text">{t('general.empty')}</p>
        </div>
      </div>
    </div>
  )
}
