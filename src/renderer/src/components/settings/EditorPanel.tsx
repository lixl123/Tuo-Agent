import { useNamespace } from '../../i18n/index.js'
import { settingsStrings } from '../../i18n/settings.js'
import { useEditorPreferences } from '../../editor-settings.js'

/** How the in-app document view saves an edited file. */
export function EditorPanel(): React.JSX.Element {
  const t = useNamespace(settingsStrings)
  const { autoSave, setAutoSave } = useEditorPreferences()

  return (
    <div className="settings-groups">
      <div className="settings-group">
        <div className="settings-group-label">{t('editor.group')}</div>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-label">{t('editor.autosave.title')}</span>
              <span className="settings-row-desc">{t('editor.autosave.description')}</span>
            </div>
            <div className="settings-row-control">
              <label className="settings-switch-row">
                <input
                  className="settings-switch-input"
                  type="checkbox"
                  checked={autoSave}
                  aria-label={t('editor.autosave.title')}
                  onChange={(event) => setAutoSave(event.target.checked)}
                />
                <span className="settings-switch" aria-hidden />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
