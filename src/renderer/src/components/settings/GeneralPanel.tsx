import { useCallback, useEffect, useState } from 'react'
import { useNamespace } from '../../i18n/index.js'
import { settingsStrings } from '../../i18n/settings.js'
import type { AppInfo, UpdateInfo } from '../../../../shared/protocol.js'

/**
 * The general category: version information and update checks.
 */
export function GeneralPanel(): React.JSX.Element {
  const t = useNamespace(settingsStrings)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [update, setUpdate] = useState<UpdateInfo | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.agent
      .appInfo()
      .then((value) => {
        if (!cancelled) setInfo(value)
      })
      .catch(() => {
        /* the version block simply stays empty */
      })
    return () => {
      cancelled = true
    }
  }, [])

  const check = useCallback(async (): Promise<void> => {
    setChecking(true)
    setError(null)
    try {
      setUpdate(await window.agent.checkUpdate())
    } catch (cause) {
      setUpdate(null)
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setChecking(false)
    }
  }, [])

  const versionRows: { label: string; value: string }[] = info
    ? [
        { label: t('general.version.app'), value: info.version },
        { label: t('general.version.electron'), value: info.electron },
        { label: t('general.version.chrome'), value: info.chrome },
        { label: t('general.version.node'), value: info.node },
        { label: t('general.version.platform'), value: info.platform },
        { label: t('general.version.pi'), value: info.pi }
      ]
    : []

  return (
    <div className="settings-groups">
      <div className="settings-group">
        <div className="settings-group-label">{t('general.version.group')}</div>
        <div className="settings-card">
          {versionRows.length > 0 ? (
            versionRows.map((row) => (
              <div className="settings-row" key={row.label}>
                <div className="settings-row-text">
                  <span className="settings-row-label">{row.label}</span>
                </div>
                <div className="settings-row-control">
                  <span className="settings-info-value">{row.value}</span>
                </div>
              </div>
            ))
          ) : (
            <div className="settings-empty">
              <div className="settings-spinner" />
            </div>
          )}
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-label">{t('general.update.group')}</div>
        <div className="settings-card">
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-label">{t('general.update.check')}</span>
              <span className="settings-row-desc">{t('general.update.description')}</span>
            </div>
            <div className="settings-row-control">
              <button
                type="button"
                className="settings-button"
                onClick={() => void check()}
                disabled={checking}
              >
                {checking ? t('general.update.checking') : t('general.update.check')}
              </button>
            </div>
          </div>

          {error !== null ? (
            <div className="settings-state error">
              <span className="settings-state-text">{t('general.update.failed', { reason: error })}</span>
              <button type="button" className="settings-retry" onClick={() => void check()}>
                {t('general.update.retry')}
              </button>
            </div>
          ) : null}

          {update !== null ? (
            update.hasUpdate ? (
              <div className="settings-state warning">
                <span className="settings-state-text">
                  {t('general.update.available', { version: update.latest ?? update.current })}
                </span>
                <a
                  className="settings-button small"
                  href={update.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('general.update.release')}
                </a>
              </div>
            ) : (
              <div className="settings-state">
                <span className="settings-state-text">
                  {t('general.update.upToDate', { version: update.current })}
                </span>
              </div>
            )
          ) : null}
        </div>
      </div>
    </div>
  )
}
