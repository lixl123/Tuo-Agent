import type { UsageInfo } from '../../../shared/protocol.js'
import { useI18n } from '../i18n/index.js'
import { formatDuration } from './ProcessRow.js'

/** The statistics row under the composer: tokens, cost and duration. */
export function StatsPills({
  usage,
  durationMs,
  running
}: {
  usage?: UsageInfo
  durationMs?: number
  running: boolean
}): React.JSX.Element | null {
  const { t } = useI18n()
  if (!usage && durationMs == null) return null

  return (
    <div className="stats-row">
      {usage ? (
        <>
          <span className="stats-pill" title={t('stats.input')}>
            in {formatTokens(usage.input)}
          </span>
          <span className="stats-pill" title={t('stats.output')}>
            out {formatTokens(usage.output)}
          </span>
          {usage.cost > 0 ? (
            <span className="stats-pill" title={t('stats.cost')}>
              ${usage.cost.toFixed(4)}
            </span>
          ) : null}
        </>
      ) : null}
      {durationMs != null ? (
        <span className="stats-pill" title={t('stats.duration')}>
          {formatDuration(durationMs)}
        </span>
      ) : null}
      {running ? <span className="stats-pill live">{t('stats.working')}</span> : null}
    </div>
  )
}

function formatTokens(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`
  return String(value)
}
