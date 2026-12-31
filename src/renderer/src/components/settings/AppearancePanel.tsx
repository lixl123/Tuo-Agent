import { useNamespace } from '../../i18n/index.js'
import { settingsStrings } from '../../i18n/settings.js'
import { useI18n } from '../../i18n/index.js'
import { locales, type Locale } from '../../i18n/translations.js'
import { useTheme, type ThemePreference } from '../../theme.js'

const THEME_OPTIONS: { value: ThemePreference; labelKey: string }[] = [
  { value: 'system', labelKey: 'appearance.theme.system' },
  { value: 'light', labelKey: 'appearance.theme.light' },
  { value: 'dark', labelKey: 'appearance.theme.dark' }
]

/** Theme and language of the interface. */
export function AppearancePanel(): React.JSX.Element {
  const t = useNamespace(settingsStrings)
  const { locale, setLocale } = useI18n()
  const { preference, setPreference } = useTheme()

  return (
    <div className="settings-group">
      <div className="settings-group-label">{t('appearance.group')}</div>
      <div className="settings-card">
        <div className="settings-row">
          <div className="settings-row-text">
            <span className="settings-row-label">{t('appearance.theme.title')}</span>
            <span className="settings-row-desc">{t('appearance.theme.description')}</span>
          </div>
          <div className="settings-row-control">
            <div className="settings-select-wrap">
              <select
                className="settings-select"
                value={preference}
                aria-label={t('appearance.theme.title')}
                onChange={(event) => setPreference(event.target.value as ThemePreference)}
              >
                {THEME_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </option>
                ))}
              </select>
              <svg className="settings-select-chevron" width="10" height="10" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M4 6.5 8 10.5 12 6.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-row-text">
            <span className="settings-row-label">{t('appearance.language.title')}</span>
            <span className="settings-row-desc">{t('appearance.language.description')}</span>
          </div>
          <div className="settings-row-control">
            <div className="settings-select-wrap">
              <select
                className="settings-select"
                value={locale}
                aria-label={t('appearance.language.title')}
                onChange={(event) => setLocale(event.target.value as Locale)}
              >
                {(Object.keys(locales) as Locale[]).map((code) => (
                  <option key={code} value={code}>
                    {locales[code].name}
                  </option>
                ))}
              </select>
              <svg className="settings-select-chevron" width="10" height="10" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M4 6.5 8 10.5 12 6.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
