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
  const [downloading, setDownloading] = useState(false)
  const [percent, setPercent] = useState(0)
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null)
  const [installError, setInstallError] = useState<string | null>(null)

  useEffect(() => {
    return window.agent.onUpdateEvent((progress) => {
      if (progress.type === 'progress') setPercent(progress.percent)
      if (progress.type === 'done') setPercent(100)
    })
  }, [])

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

  const download = useCallback(async (): Promise<void> => {
    setDownloading(true)
    setError(null)
    setInstallError(null)
    setPercent(0)
    setDownloadedPath(null)
    try {
      setDownloadedPath(await window.agent.downloadUpdate())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setDownloading(false)
    }
  }, [])

  const cancelDownload = useCallback(async (): Promise<void> => {
    await window.agent.cancelUpdateDownload()
  }, [])

  const install = useCallback(async (): Promise<void> => {
    if (downloadedPath === null) return
    setInstallError(null)
    try {
      await window.agent.installUpdate(downloadedPath)
    } catch (cause) {
      setInstallError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [downloadedPath])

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
                {update.asset === null ? (
                  <a
                    className="settings-button small"
                    href={update.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('general.update.release')}
                  </a>
                ) : downloading ? (
                  <div className="settings-update-download">
                    <div className="settings-progress">
                      <div className="settings-progress-bar" style={{ width: `${percent}%` }} />
                    </div>
                    <span className="settings-state-text">
                      {t('general.update.downloading', { percent })}
                    </span>
                    <button type="button" className="settings-retry" onClick={() => void cancelDownload()}>
                      {t('general.update.cancel')}
                    </button>
                  </div>
                ) : downloadedPath !== null ? (
                  <div className="settings-update-download">
                    <span className="settings-state-text">
                      {t('general.update.downloaded', { path: downloadedPath })}
                    </span>
                    <button
                      type="button"
                      className="settings-button small"
                      onClick={() => void install()}
                    >
                      {t('general.update.install')}
                    </button>
                  </div>
                ) : (
                  <div className="settings-update-download">
                    <button
                      type="button"
                      className="settings-button small"
                      onClick={() => void download()}
                    >
                      {t('general.update.download')}
                    </button>
                    <a
                      className="settings-retry"
                      href={update.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t('general.update.release')}
                    </a>
                  </div>
                )}
                {installError !== null ? (
                  <span className="settings-state-text">
                    {t('general.update.installFailed', { reason: installError })}
                  </span>
                ) : null}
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
