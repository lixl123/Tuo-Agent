import { useState } from 'react'
import { useI18n } from '../i18n/index.js'
import type { TranslationKey } from '../i18n/translations.js'
import type { ToolEntry } from '../state.js'

const TOOL_LABELS: Record<string, TranslationKey> = {
  read: 'process.read',
  write: 'process.write',
  edit: 'process.edit',
  bash: 'process.bash',
  grep: 'process.grep',
  find: 'process.find',
  ls: 'process.ls'
}

/** One agent process step: the tool call, its state and the expandable output. */
export function ProcessRow({ entry }: { entry: ToolEntry }): React.JSX.Element {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const labelKey = TOOL_LABELS[entry.toolName]
  const label = labelKey ? t(labelKey) : entry.toolName
  const summary = summarize(entry)
  const running = entry.status === 'running'

  return (
    <div className={`process-row ${entry.status}`}>
      <button type="button" className="process-header" onClick={() => setOpen((v) => !v)}>
        <span className={`process-dot ${entry.status}`} aria-hidden />
        <span className="process-label">{label}</span>
        {summary ? <span className="process-summary">{summary}</span> : null}
        <span className="process-meta">
          {running
            ? t('process.running')
            : entry.status === 'error'
              ? t('process.failed')
              : t('process.done')}
          {entry.durationMs != null ? ` · ${formatDuration(entry.durationMs)}` : ''}
        </span>
        <svg className="process-chevron" width="12" height="12" viewBox="0 0 12 12">
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {open ? (
        <div className="process-body">
          {entry.args != null ? (
            <pre className="md-code">
              <code>{typeof entry.args === 'string' ? entry.args : JSON.stringify(entry.args, null, 2)}</code>
            </pre>
          ) : null}
          {entry.output ? (
            <pre className="md-code">
              <code>{entry.output}</code>
            </pre>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function summarize(entry: ToolEntry): string {
  const args = entry.args
  if (!args || typeof args !== 'object') return ''
  const record = args as Record<string, unknown>
  for (const key of ['command', 'path', 'file_path', 'pattern', 'query', 'url']) {
    const value = record[key]
    if (typeof value === 'string' && value.length > 0) {
      return value.length > 80 ? `${value.slice(0, 80)}…` : value
    }
  }
  return ''
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  const minutes = Math.floor(ms / 60000)
  const seconds = Math.round((ms % 60000) / 1000)
  return `${minutes}m ${seconds}s`
}
