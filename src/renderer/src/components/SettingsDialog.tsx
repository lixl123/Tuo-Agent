import { useEffect, useState } from 'react'
import { useNamespace } from '../i18n/index.js'
import { settingsStrings } from '../i18n/settings.js'
import { GeneralPanel } from './settings/GeneralPanel.js'
import { AppearancePanel } from './settings/AppearancePanel.js'
import { AgentPanel } from './settings/AgentPanel.js'
import './SettingsDialog.css'

export interface SettingsDialogProps {
  open: boolean
  onClose: () => void
  /** `provider/id` of the active model, as pushed by the session event. */
  currentModel: string | null
  currentThinkingLevel: string | null
}

type SettingsSection = 'general' | 'appearance' | 'agent'

interface SectionDef {
  id: SettingsSection
  labelKey: string
  icon: React.JSX.Element
}

const SECTIONS: SectionDef[] = [
  {
    id: 'general',
    labelKey: 'nav.general',
    icon: (
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
        <path d="M2.5 5h4M10 5h3.5M2.5 11h3M9 11h4.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="8.2" cy="5" r="1.7" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="7.2" cy="11" r="1.7" fill="none" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    )
  },
  {
    id: 'appearance',
    labelKey: 'nav.appearance',
    icon: (
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
        <path
          d="M8 2.1a5.9 5.9 0 1 0 0 11.8c.9 0 1.5-.6 1.5-1.3 0-.4-.2-.8-.4-1-.3-.3-.4-.6-.4-.9 0-.8.6-1.4 1.4-1.4h1.3A2.7 2.7 0 0 0 14.1 6.6C14.1 3.9 11.4 2.1 8 2.1Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <circle cx="5.3" cy="7.2" r="1" fill="currentColor" />
        <circle cx="8.1" cy="5.1" r="1" fill="currentColor" />
        <circle cx="10.9" cy="6.8" r="1" fill="currentColor" />
      </svg>
    )
  },
  {
    id: 'agent',
    labelKey: 'nav.agent',
    icon: (
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
        <rect x="2.6" y="6" width="10.8" height="7.4" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M8 3.4V6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="8" cy="2.6" r="1.1" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <path d="M5.8 9.4h.01M10.2 9.4h.01" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    )
  }
]

/**
 * DeepSeek Harness styled settings dialog: a category rail on the left and the
 * selected category's content on the right.
 */
export function SettingsDialog(props: SettingsDialogProps): React.JSX.Element | null {
  const { open, onClose, currentModel, currentThinkingLevel } = props
  const t = useNamespace(settingsStrings)
  const [section, setSection] = useState<SettingsSection>('general')

  // Escape closes the dialog.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  const active = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0]

  return (
    <div
      className="settings-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="settings-dialog" role="dialog" aria-modal="true" aria-label={t('title')}>
        <nav className="settings-nav" aria-label={t('nav.title')}>
          <div className="settings-nav-title">{t('nav.title')}</div>
          <ul className="settings-nav-list">
            {SECTIONS.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className={`settings-nav-item ${entry.id === section ? 'active' : ''}`}
                  onClick={() => setSection(entry.id)}
                  aria-current={entry.id === section ? 'page' : undefined}
                >
                  <span className="settings-nav-icon">{entry.icon}</span>
                  <span className="settings-nav-label">{t(entry.labelKey)}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="settings-pane">
          <header className="settings-pane-head">
            <h2 className="settings-pane-title">{t(active.labelKey)}</h2>
            <button
              type="button"
              className="settings-close"
              onClick={onClose}
              aria-label={t('close')}
              title={t('close')}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </header>

          <div className="settings-pane-body">
            {section === 'general' ? <GeneralPanel /> : null}
            {section === 'appearance' ? <AppearancePanel /> : null}
            {section === 'agent' ? (
              <AgentPanel currentModel={currentModel} currentThinkingLevel={currentThinkingLevel} />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
