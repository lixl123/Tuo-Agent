import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNamespace } from '../i18n/index.js'
import { settingsStrings } from '../i18n/settings.js'
import type { ModelOption } from '../../../shared/protocol.js'
import './SettingsDialog.css'

export interface SettingsDialogProps {
  open: boolean
  onClose: () => void
  /** `provider/id` of the active model, as pushed by the session event. */
  currentModel: string | null
  currentThinkingLevel: string | null
}

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

interface ModelGroup {
  provider: string
  items: ModelOption[]
}

function modelKey(model: ModelOption): string {
  return `${model.provider}/${model.id}`
}

/** 128000 → "128K", 1000000 → "1M". */
function formatContextWindow(size: number): string {
  if (size >= 1_000_000) {
    const millions = size / 1_000_000
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`
  }
  if (size >= 1000) return `${Math.round(size / 1000)}K`
  return String(size)
}

/**
 * DeepSeek Harness styled settings dialog: model picker grouped by provider,
 * a thinking-level selector and a search filter. Selection state is optimistic
 * only — the authoritative active model / thinking level arrive through props.
 */
export function SettingsDialog(props: SettingsDialogProps): React.JSX.Element | null {
  const { open, onClose, currentModel, currentThinkingLevel } = props
  const t = useNamespace(settingsStrings)

  const [models, setModels] = useState<ModelOption[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [query, setQuery] = useState('')

  const [modelOverride, setModelOverride] = useState<string | null>(null)
  const [busyModel, setBusyModel] = useState<string | null>(null)
  const [modelFailed, setModelFailed] = useState(false)

  const [levelOverride, setLevelOverride] = useState<string | null>(null)
  const [busyLevel, setBusyLevel] = useState(false)
  const [levelFailed, setLevelFailed] = useState(false)

  const searchRef = useRef<HTMLInputElement | null>(null)

  // Load the model list whenever the dialog opens (and on retry).
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    window.agent
      .listModels()
      .then((list) => {
        if (cancelled) return
        setModels(list)
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setLoadFailed(true)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, reloadToken])

  // Reset transient state on every open.
  useEffect(() => {
    if (!open) return
    setQuery('')
    setModelOverride(null)
    setLevelOverride(null)
    setBusyModel(null)
    setBusyLevel(false)
    setModelFailed(false)
    setLevelFailed(false)
    setLoadFailed(false)
    // Focus after the re-render so the search box exists even if the previous
    // open ended in an error state.
    const frame = requestAnimationFrame(() => searchRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])

  // Drop optimistic overrides once the authoritative value arrives.
  useEffect(() => setModelOverride(null), [currentModel])
  useEffect(() => setLevelOverride(null), [currentThinkingLevel])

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

  const activeModelKey = modelOverride ?? currentModel
  const activeLevel = levelOverride ?? currentThinkingLevel

  const { groups, total } = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const filtered = (models ?? []).filter((model) => {
      if (!needle) return true
      return (
        model.name.toLowerCase().includes(needle) ||
        model.id.toLowerCase().includes(needle) ||
        model.provider.toLowerCase().includes(needle)
      )
    })
    const byProvider = new Map<string, ModelOption[]>()
    for (const model of filtered) {
      const bucket = byProvider.get(model.provider)
      if (bucket) bucket.push(model)
      else byProvider.set(model.provider, [model])
    }
    const list: ModelGroup[] = [...byProvider.entries()].map(([provider, items]) => ({ provider, items }))
    return { groups: list, total: filtered.length }
  }, [models, query])

  const activeModel = useMemo(
    () => (models ?? []).find((model) => modelKey(model) === activeModelKey),
    [models, activeModelKey]
  )

  const selectModel = useCallback(
    (model: ModelOption) => {
      const key = modelKey(model)
      if (key === activeModelKey || busyModel !== null) return
      setBusyModel(key)
      setModelFailed(false)
      window.agent
        .setModel(model.provider, model.id)
        .then(() => setModelOverride(key))
        .catch(() => setModelFailed(true))
        .finally(() => setBusyModel(null))
    },
    [activeModelKey, busyModel]
  )

  const selectLevel = useCallback(
    (level: string) => {
      if (level === activeLevel || busyLevel) return
      setBusyLevel(true)
      setLevelFailed(false)
      window.agent
        .setThinkingLevel(level)
        .then(() => setLevelOverride(level))
        .catch(() => setLevelFailed(true))
        .finally(() => setBusyLevel(false))
    },
    [activeLevel, busyLevel]
  )

  if (!open) return null

  const showSearch = !loadFailed

  return (
    <div
      className="settings-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="settings-dialog" role="dialog" aria-modal="true" aria-label={t('title')}>
        <header className="settings-head">
          <div className="settings-head-text">
            <h2 className="settings-title">{t('title')}</h2>
            <p className="settings-subtitle">{t('subtitle')}</p>
          </div>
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

        <div className="settings-body">
          {/* --- model ------------------------------------------------ */}
          <section className="settings-section">
            <div className="settings-section-head">
              <h3 className="settings-section-title">{t('model.title')}</h3>
              {models ? <span className="settings-count">{t('model.count', { count: total })}</span> : null}
            </div>
            <p className="settings-description">{t('model.description')}</p>

            {showSearch ? (
              <div className="settings-search">
                <svg className="settings-search-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                  <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M10.5 10.5 13.5 13.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
                <input
                  ref={searchRef}
                  className="settings-search-input"
                  type="text"
                  value={query}
                  placeholder={t('model.search')}
                  aria-label={t('model.search')}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query ? (
                  <button
                    type="button"
                    className="settings-search-clear"
                    onClick={() => setQuery('')}
                    aria-label={t('model.clearSearch')}
                    title={t('model.clearSearch')}
                  >
                    <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden>
                      <path
                        d="M4 4l8 8M12 4l-8 8"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                ) : null}
              </div>
            ) : null}

            {loading ? (
              <div className="settings-state">
                <span className="settings-spinner" aria-hidden />
                <span className="settings-state-text">{t('model.loading')}</span>
              </div>
            ) : null}

            {!loading && loadFailed ? (
              <div className="settings-state error">
                <span className="settings-state-text">{t('model.error')}</span>
                <button type="button" className="settings-retry" onClick={() => setReloadToken((n) => n + 1)}>
                  {t('model.retry')}
                </button>
              </div>
            ) : null}

            {!loading && !loadFailed && models && models.length === 0 ? (
              <div className="settings-state">
                <span className="settings-state-text">{t('model.empty')}</span>
              </div>
            ) : null}

            {!loading && !loadFailed && models && models.length > 0 && total === 0 ? (
              <div className="settings-state">
                <span className="settings-state-text">{t('model.noMatches', { query: query.trim() })}</span>
              </div>
            ) : null}

            {!loading && !loadFailed && total > 0 ? (
              <div className="settings-models">
                {groups.map((group) => (
                  <div className="settings-group" key={group.provider}>
                    <div className="settings-group-title">{group.provider}</div>
                    {group.items.map((model) => {
                      const key = modelKey(model)
                      const isActive = key === activeModelKey
                      const isBusy = busyModel === key
                      return (
                        <button
                          type="button"
                          className={`settings-model ${isActive ? 'active' : ''}`}
                          key={key}
                          onClick={() => selectModel(model)}
                          disabled={busyModel !== null}
                          aria-current={isActive ? 'true' : undefined}
                        >
                          <span className="settings-model-main">
                            <span className="settings-model-name">{model.name}</span>
                            <span className="settings-model-id">{model.id}</span>
                          </span>
                          <span className="settings-model-meta">
                            {isBusy ? <span className="settings-badge busy">{t('model.applying')}</span> : null}
                            {model.contextWindow ? (
                              <span className="settings-badge">
                                {t('model.context', { size: formatContextWindow(model.contextWindow) })}
                              </span>
                            ) : null}
                            {model.thinking ? (
                              <span className="settings-badge thinking">{t('model.thinking')}</span>
                            ) : null}
                            {isActive ? <span className="settings-badge active">{t('model.active')}</span> : null}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            ) : null}

            {modelFailed ? <p className="settings-inline-error">{t('model.applyFailed')}</p> : null}
          </section>

          {/* --- thinking level --------------------------------------- */}
          <section className="settings-section">
            <div className="settings-section-head">
              <h3 className="settings-section-title">{t('thinking.title')}</h3>
            </div>
            <p className="settings-description">{t('thinking.description')}</p>
            <div className="settings-levels" role="radiogroup" aria-label={t('thinking.title')}>
              {THINKING_LEVELS.map((level) => {
                const isActive = level === activeLevel
                return (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    className={`settings-level ${isActive ? 'active' : ''}`}
                    key={level}
                    onClick={() => selectLevel(level)}
                    disabled={busyLevel}
                  >
                    {t(`level.${level}`)}
                  </button>
                )
              })}
            </div>
            {activeModel && !activeModel.thinking ? (
              <p className="settings-note">{t('thinking.unsupported')}</p>
            ) : null}
            {levelFailed ? <p className="settings-inline-error">{t('thinking.applyFailed')}</p> : null}
          </section>
        </div>
      </div>
    </div>
  )
}
