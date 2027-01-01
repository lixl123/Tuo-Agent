import { useCallback, useEffect, useRef, useState } from 'react'
import { useNamespace } from '../i18n/index.js'
import { thinkingStrings } from '../i18n/thinking.js'

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

export interface ThinkingSwitcherProps {
  /** Session the picked level applies to. */
  sessionId: string | null
  /** Thinking level of the active model, as pushed by the session event. */
  currentLevel: string | null
}

function levelLabel(level: string, t: (key: string) => string): string {
  const key = `level.${level}`
  const text = t(key)
  return text === key ? level : text
}

/**
 * The thinking level chip in the composer. Picking a level applies it to the
 * running session right away.
 */
export function ThinkingSwitcher(props: ThinkingSwitcherProps): React.JSX.Element {
  const { sessionId, currentLevel } = props
  const t = useNamespace(thinkingStrings)
  const [open, setOpen] = useState(false)
  const [busyLevel, setBusyLevel] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const selectLevel = useCallback(
    async (level: string): Promise<void> => {
      if (!sessionId || level === currentLevel || busyLevel !== null) {
        setOpen(false)
        return
      }
      setBusyLevel(level)
      setFailed(false)
      try {
        await window.agent.setThinkingLevel(sessionId, level)
        setOpen(false)
      } catch {
        setFailed(true)
      } finally {
        setBusyLevel(null)
      }
    },
    [sessionId, currentLevel, busyLevel]
  )

  const label = currentLevel ? levelLabel(currentLevel, t) : '—'

  return (
    <div className="model-switcher thinking-switcher" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`composer-chip model-chip ${open ? 'open' : ''}`}
        onClick={() => {
          setFailed(false)
          setOpen((value) => !value)
        }}
        title={t('title')}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!sessionId}
      >
        <span className="model-chip-label">{busyLevel ? t('applying') : label}</span>
        <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden>
          <path
            d="M2.5 4.5 6 8l3.5-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open ? (
        <div className="model-menu thinking-menu" role="menu" aria-label={t('choose')}>
          {THINKING_LEVELS.map((level) => {
            const isActive = level === currentLevel
            const isBusy = busyLevel === level
            return (
              <button
                key={level}
                type="button"
                role="menuitemradio"
                aria-checked={isActive}
                className={`model-menu-item ${isActive ? 'active' : ''}`}
                onClick={() => void selectLevel(level)}
                disabled={busyLevel !== null}
              >
                <svg className="model-menu-check" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  {isActive ? (
                    <path
                      d="M2.5 6.2 5 8.6l4.5-5.2"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : null}
                </svg>
                <span className="model-menu-text">
                  <span className="model-menu-name">{levelLabel(level, t)}</span>
                </span>
                {isBusy ? <span className="model-menu-badge">{t('applying')}</span> : null}
              </button>
            )
          })}
          {failed ? <div className="model-menu-error">{t('applyFailed')}</div> : null}
        </div>
      ) : null}
    </div>
  )
}
