import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNamespace } from '../../i18n/index.js'
import { settingsStrings } from '../../i18n/settings.js'
import type { AddCustomModelRequest, CustomProvider, ModelOption } from '../../../../shared/protocol.js'
import { AddModelForm } from './AddModelForm.js'

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

interface ModelGroup {
  provider: string
  label: string
  items: ModelOption[]
}

export interface AgentPanelProps {
  /** `provider/id` of the active model, as pushed by the session event. */
  currentModel: string | null
  currentThinkingLevel: string | null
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
 * The agent category: pick a model, set the thinking level, and manage the
 * models the user added themselves.
 */
export function AgentPanel(props: AgentPanelProps): React.JSX.Element {
  const { currentModel, currentThinkingLevel } = props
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

  const [providers, setProviders] = useState<CustomProvider[]>([])
  const [formOpen, setFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const searchRef = useRef<HTMLInputElement | null>(null)

  // Load the model list when the panel opens (and on retry).
  useEffect(() => {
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
  }, [reloadToken])

  // Load the providers the user added themselves.
  const loadProviders = useCallback(async () => {
    try {
      setProviders(await window.agent.listCustomProviders())
    } catch {
      setProviders([])
    }
  }, [])

  useEffect(() => {
    void loadProviders()
  }, [loadProviders])

  // Drop optimistic overrides once the authoritative value arrives.
  useEffect(() => setModelOverride(null), [currentModel])
  useEffect(() => setLevelOverride(null), [currentThinkingLevel])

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
    const byProvider = new Map<string, ModelGroup>()
    for (const model of filtered) {
      const bucket = byProvider.get(model.provider)
      if (bucket) bucket.items.push(model)
      else byProvider.set(model.provider, { provider: model.provider, label: model.providerLabel ?? model.provider, items: [model] })
    }
    return { groups: [...byProvider.values()], total: filtered.length }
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

  const addModel = useCallback(
    async (request: AddCustomModelRequest) => {
      setSaving(true)
      setFormError(null)
      try {
        const updated = await window.agent.addCustomModel(request)
        setProviders(updated)
        setFormOpen(false)
        // The new model shows up in the picker right away.
        const list = await window.agent.listModels()
        setModels(list)
      } catch (error) {
        setFormError(error instanceof Error ? error.message : t('form.failed'))
      } finally {
        setSaving(false)
      }
    },
    [t]
  )

  const removeModel = useCallback(
    async (providerId: string, modelId: string) => {
      try {
        const updated = await window.agent.removeCustomModel(providerId, modelId)
        setProviders(updated)
        setModels(await window.agent.listModels())
      } catch (error) {
        setFormError(error instanceof Error ? error.message : t('form.failed'))
      }
    },
    [t]
  )

  const showSearch = !loadFailed

  return (
    <div className="settings-groups">
      {/* --- model ------------------------------------------------- */}
      <div className="settings-group">
        <div className="settings-group-head">
          <span className="settings-group-label">{t('model.title')}</span>
          {models ? <span className="settings-count">{t('model.count', { count: total })}</span> : null}
        </div>
        <div className="settings-card flush">
          <div className="settings-card-pad">
            <p className="settings-description">{t('model.description')}</p>
          </div>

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
                    <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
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
                <div className="settings-model-group" key={group.provider}>
                  <div className="settings-model-group-title">{group.label}</div>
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
                            <span className="settings-badge">{t('model.context', { size: formatContextWindow(model.contextWindow) })}</span>
                          ) : null}
                          {model.thinking ? <span className="settings-badge thinking">{t('model.thinking')}</span> : null}
                          {model.providerLabel ? <span className="settings-badge custom">{t('model.custom')}</span> : null}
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
        </div>
      </div>

      {/* --- thinking level ---------------------------------------- */}
      <div className="settings-group">
        <div className="settings-group-label">{t('thinking.title')}</div>
        <div className="settings-card">
          <div className="settings-card-pad">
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
            {activeModel && !activeModel.thinking ? <p className="settings-note">{t('thinking.unsupported')}</p> : null}
            {levelFailed ? <p className="settings-inline-error">{t('thinking.applyFailed')}</p> : null}
          </div>
        </div>
      </div>

      {/* --- my models --------------------------------------------- */}
      <div className="settings-group">
        <div className="settings-group-head">
          <span className="settings-group-label">{t('custom.title')}</span>
          {!formOpen ? (
            <button type="button" className="settings-button small" onClick={() => setFormOpen(true)}>
              {t('custom.add')}
            </button>
          ) : null}
        </div>
        <div className="settings-card">
          <div className="settings-card-pad">
            <p className="settings-description">{t('custom.description')}</p>
          </div>

          {providers.length === 0 && !formOpen ? (
            <div className="settings-state">
              <span className="settings-state-text">{t('custom.empty')}</span>
            </div>
          ) : null}

          {providers.map((provider) => (
            <div className="settings-custom-provider" key={provider.id}>
              <div className="settings-custom-provider-head">
                <span className="settings-custom-provider-name">{provider.name}</span>
                <span className="settings-custom-provider-meta">
                  {provider.hasApiKey ? (
                    <span className="settings-badge">{t('custom.hasKey')}</span>
                  ) : (
                    <span className="settings-badge">{t('custom.noKey')}</span>
                  )}
                </span>
              </div>
              {provider.models.map((model) => (
                <div className="settings-custom-model" key={model.id}>
                  <span className="settings-custom-model-main">
                    <span className="settings-custom-model-name">{model.name}</span>
                    <span className="settings-custom-model-id">{model.id}</span>
                  </span>
                  <button
                    type="button"
                    className="settings-button small danger"
                    onClick={() => void removeModel(provider.id, model.id)}
                    title={t('custom.removeTitle', { name: model.name })}
                  >
                    {t('custom.remove')}
                  </button>
                </div>
              ))}
            </div>
          ))}

          {formOpen ? (
            <AddModelForm
              providers={providers}
              saving={saving}
              error={formError}
              onSubmit={(request) => void addModel(request)}
              onCancel={() => {
                setFormOpen(false)
                setFormError(null)
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
