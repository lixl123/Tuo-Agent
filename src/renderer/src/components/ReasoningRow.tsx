import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n/index.js'
import { Markdown } from './Markdown.js'

/**
 * Collapsible reasoning ("thinking") row. While the model streams its thinking
 * the summary fades out at the right edge, matching the DeepSeek Harness look.
 */
export function ReasoningRow({
  text,
  streaming
}: {
  text: string
  streaming?: boolean
}): React.JSX.Element {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const bodyRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!expanded && bodyRef.current) bodyRef.current.textContent = ''
  }, [expanded])

  const preview = text.trim().split('\n').filter(Boolean).slice(-1)[0] ?? ''

  return (
    <div className={`reasoning-row ${expanded ? 'expanded' : ''}`}>
      <button type="button" className="reasoning-header" onClick={() => setExpanded((v) => !v)}>
        <svg className="reasoning-icon" width="14" height="14" viewBox="0 0 16 16">
          <path
            d="M8 1.6a4.2 4.2 0 0 0-4.2 4.2c0 .9-.4 1.5-1 2.2-.4.5 0 1.2.7 1.2h8.9c.7 0 1.1-.7.7-1.2-.6-.7-1-1.3-1-2.2A4.2 4.2 0 0 0 8 1.6Z"
            fill="currentColor"
            opacity="0.85"
          />
          <path d="M6.4 11.2h3.2a1.6 1.6 0 0 1-3.2 0Z" fill="currentColor" opacity="0.6" />
        </svg>
        <span className="reasoning-title">{t('reasoning.title')}</span>
        {preview ? (
          <>
            <span className="reasoning-separator" />
            <span className="reasoning-summary" data-streaming={streaming ? 'true' : undefined}>
              {preview}
            </span>
          </>
        ) : null}
        <svg className="reasoning-chevron" width="12" height="12" viewBox="0 0 12 12">
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {expanded ? (
        <div className="reasoning-body" ref={bodyRef}>
          <Markdown text={text} />
        </div>
      ) : null}
    </div>
  )
}
