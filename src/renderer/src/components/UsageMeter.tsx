import { useCallback, useEffect, useState } from 'react'
import type { ProviderUsage, UsageWindow } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { usageStrings } from '../i18n/usage.js'

/** How much is left before the meter turns from green over to red. */
const LOW_THRESHOLD = 20
const MEDIUM_THRESHOLD = 50

/** The colour a quota level gets. */
function levelOf(remaining: number): 'ok' | 'low' | 'medium' {
  if (remaining < LOW_THRESHOLD) return 'low'
  if (remaining < MEDIUM_THRESHOLD) return 'medium'
  return 'ok'
}

/** Describe one quota window, e.g. "5h quota · 70% left · Resets at 18:30". */
function describeWindow(window: UsageWindow, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const parts = [
    t(`window.${window.id}`),
    t('remaining', { percent: Math.round(window.remaining) })
  ]
  if (window.resetsAt > 0) {
    parts.push(t('resets', { time: new Date(window.resetsAt).toLocaleTimeString() }))
  }
  return parts.join(' · ')
}

/** How often the quota is refreshed while the app is running. */
const REFRESH_INTERVAL_MS = 60_000

/**
 * The remaining quota of every provider that reports one.
 *
 * The main process queries the providers with the API keys it stores, so the
 * renderer never sees a key. Nothing is rendered until the first answer
 * arrives, which keeps the sidebar from flickering when no provider has one.
 *
 * The meter keeps polling in the background even while it is hidden, so a
 * provider the user configures later shows up without a restart. Asking for
 * the quota of a provider without a stored key costs nothing.
 */
export function UsageMeter(): React.JSX.Element | null {
  const t = useNamespace(usageStrings)
  const [reports, setReports] = useState<ProviderUsage[] | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback((): void => {
    setLoading(true)
    void window.agent
      .listProviderUsage()
      .then(setReports)
      .catch(() => setReports([]))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
    const timer = window.setInterval(load, REFRESH_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [load])

  if (!reports || reports.length === 0) return null

  return (
    <div className="usage-meter">
      {reports.map((report) => (
        <div key={report.preset} className="usage-provider">
          <div className="usage-head">
            <span className="usage-title truncate">
              {t('providerUsage', { provider: report.provider })}
            </span>
            <button
              type="button"
              className="usage-refresh"
              onClick={load}
              disabled={loading}
              title={t('refresh')}
              aria-label={t('refresh')}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M13.2 8a5.2 5.2 0 1 1-1.6-3.8M13.4 2.2v3.2h-3.2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>

          {report.error ? (
            <div className="usage-error" title={report.error}>
              {t('failed')}
            </div>
          ) : (
            report.windows.map((window) => (
              <div key={window.id} className="usage-row" title={describeWindow(window, t)}>
                <span className="usage-label truncate">{t(`window.${window.id}`)}</span>
                <span className="usage-bar">
                  <span
                    className="usage-bar-fill"
                    data-level={levelOf(window.remaining)}
                    style={{ width: `${Math.round(window.remaining)}%` }}
                  />
                </span>
                <span className="usage-percent">{Math.round(window.remaining)}%</span>
              </div>
            ))
          )}
        </div>
      ))}
    </div>
  )
}
