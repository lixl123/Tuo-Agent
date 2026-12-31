import { useCallback, useEffect, useMemo, useState } from 'react'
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
 * The agent category: the models the user added themselves, the thinking level
 * of the active model, and the flow to add a model.
 *
 * Only user-added models are listed here. Models that pi finds in the local
 * configuration (`~/.pi/agent/models.json`, where cc-switch writes) may still
 * run the session as a fallback, but they are never offered in this list.
 */
export function AgentPanel(props: AgentPanelProps): React.JSX.Element {
  const { currentModel, currentThinkingLevel } = props
  const t = useNamespace(settingsStrings)

  const [models, setModels] = useState<ModelOption[] | null>(null)
  const [providers, setProviders] = useState<CustomProvider[]>([])
  /** Message from pi when it could not pick a model on its own. */
  const [modelFallback, setModelFallback] = useState<string | null>(null)

  const [modelOverride, setModelOverride] = useState<string | null>(null)
  const [busyModel, setBusyModel] = useState<string | null>(null)
  const [modelFailed, setModelFailed] = useState(false)

  const [levelOverride, setLevelOverride] = useState<string | null>(null)
  const [busyLevel, setBusyLevel] = useState(false)
  const [levelFailed, setLevelFailed] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Load the models the user added themselves.
  const loadModels = useCallback(async () => {
    const list = await window.agent.listModels()
    setModels(list)
    return list
  }, [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([window.agent.listModels(), window.agent.listCustomProviders(), window.agent.getState()])
      .then(([list, customProviders, snapshot]) => {
        if (cancelled) return
        setModels(list)
        setProviders(customProviders)
        setModelFallback(snapshot.modelFallback ?? null)
      })
      .catch(() => {
        if (cancelled) return
        setModels([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Drop optimistic overrides once the authoritative value arrives.
  useEffect(() => setModelOverride(null), [currentModel])
  useEffect(() => setLevelOverride(null), [currentThinkingLevel])

  const activeModelKey = modelOverride ?? currentModel
  const activeLevel = levelOverride ?? currentThinkingLevel

  const groups = useMemo(() => {
    const byProvider = new Map<string, ModelGroup>()
    for (const model of models ?? []) {
      const bucket = byProvider.get(model.provider)
      if (bucket) bucket.items.push(model)
      else {
        byProvider.set(model.provider, {
          provider: model.provider,
          label: model.providerLabel ?? model.provider,
          items: [model]
        })
      }
    }
    return [...byProvider.values()]
  }, [models])

  const total = models?.length ?? 0

  // The active model, as far as the user's own models are concerned. A model
  // that comes from the local pi configuration is not part of this list.
  const activeModel = useMemo(
    () => (models ?? []).find((model) => modelKey(model) === activeModelKey),
    [models, activeModelKey]
  )
  const activeIsCustom = activeModel !== undefined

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
        await loadModels()
        const snapshot = await window.agent.getState()
        setModelFallback(snapshot.modelFallback ?? null)
      } catch (error) {
        setFormError(error instanceof Error ? error.message : t('form.failed'))
      } finally {
        setSaving(false)
      }
    },
    [loadModels, t]
  )

  const removeModel = useCallback(
    async (providerId: string, modelId: string) => {
      try {
        const updated = await window.agent.removeCustomModel(providerId, modelId)
        setProviders(updated)
        await loadModels()
      } catch (error) {
        setFormError(error instanceof Error ? error.message : t('form.failed'))
      }
    },
    [loadModels, t]
  )

  const hasModels = total > 0

  return (
    <div className="settings-groups">
      {/* --- my models --------------------------------------------- */}
      <div className="settings-group">
        <div className="settings-group-head">
          <span className="settings-group-label">{t('custom.title')}</span>
          <span className="settings-group-actions">
            {models ? <span className="settings-count">{t('model.count', { count: total })}</span> : null}
            {!formOpen ? (
              <button type="button" className="settings-button small" onClick={() => setFormOpen(true)}>
                {t('custom.add')}
              </button>
            ) : null}
          </span>
        </div>
        <div className="settings-card">
          <div className="settings-card-pad">
            <p className="settings-description">{t('custom.description')}</p>
          </div>

          {/* pi could not pick a model on its own: not fatal, the user can
              add one right here. */}
          {modelFallback ? (
            <div className="settings-state warning">
              <span className="settings-state-text">{t('model.fallback')}</span>
            </div>
          ) : null}
          {modelFallback ? (
            <p className="settings-note settings-note-pad">{t('model.fallbackDetail', { message: modelFallback })}</p>
          ) : null}

          {!hasModels && !formOpen ? (
            <div className="settings-state">
              <span className="settings-state-text">{t('custom.empty')}</span>
            </div>
          ) : null}

          {groups.map((group) => (
            <div className="settings-custom-provider" key={group.provider}>
              <div className="settings-custom-provider-head">
                <span className="settings-custom-provider-name">{group.label}</span>
                <span className="settings-custom-provider-meta">
                  {providers.find((provider) => provider.id === group.provider)?.hasApiKey ? (
                    <span className="settings-badge">{t('custom.hasKey')}</span>
                  ) : (
                    <span className="settings-badge">{t('custom.noKey')}</span>
                  )}
                </span>
              </div>
              {group.items.map((model) => {
                const key = modelKey(model)
                const isActive = key === activeModelKey
                const isBusy = busyModel === key
                return (
                  <div className="settings-custom-model" key={key}>
                    <button
                      type="button"
                      className={`settings-model-pick ${isActive ? 'active' : ''}`}
                      onClick={() => selectModel(model)}
                      disabled={busyModel !== null}
                      aria-current={isActive ? 'true' : undefined}
                      title={t('model.use', { name: model.name })}
                    >
                      <span className="settings-model-name">{model.name}</span>
                      <span className="settings-model-id">{model.id}</span>
                    </button>
                    <span className="settings-model-meta">
                      {isBusy ? <span className="settings-badge busy">{t('model.applying')}</span> : null}
                      {model.contextWindow ? (
                        <span className="settings-badge">{t('model.context', { size: formatContextWindow(model.contextWindow) })}</span>
                      ) : null}
                      {model.thinking ? <span className="settings-badge thinking">{t('model.thinking')}</span> : null}
                      {isActive ? <span className="settings-badge active">{t('model.active')}</span> : null}
                    </span>
                    <button
                      type="button"
                      className="settings-button small danger"
                      onClick={() => void removeModel(model.provider, model.id)}
                      title={t('custom.removeTitle', { name: model.name })}
                    >
                      {t('custom.remove')}
                    </button>
                  </div>
                )
              })}
            </div>
          ))}

          {modelFailed ? <p className="settings-inline-error">{t('model.applyFailed')}</p> : null}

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
            {/* The session runs on a model from the local pi configuration:
                it is a fallback and cannot be picked here. */}
            {!activeIsCustom && activeModelKey ? <p className="settings-note">{t('model.fromPi')}</p> : null}
            {levelFailed ? <p className="settings-inline-error">{t('thinking.applyFailed')}</p> : null}
          </div>
        </div>
      </div>
    </div>
  )
}
