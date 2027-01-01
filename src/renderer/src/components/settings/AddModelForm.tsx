import { useEffect, useMemo, useRef, useState } from 'react'
import { useNamespace } from '../../i18n/index.js'
import { settingsStrings } from '../../i18n/settings.js'
import {
  CUSTOM_PROVIDER_PRESETS,
  type AddCustomModelRequest,
  type CustomProvider,
  type ProviderModelInfo
} from '../../../../shared/protocol.js'
import { ProviderLogo } from '../ProviderLogo.js'

interface AddModelFormProps {
  /** Providers already added, so the form knows whether a key is stored. */
  providers: CustomProvider[]
  saving: boolean
  error: string | null
  onSubmit: (payload: AddCustomModelRequest) => void
  onCancel: () => void
}

/** Form for adding a model the user brings themselves. */
export function AddModelForm(props: AddModelFormProps): React.JSX.Element {
  const { providers, saving, error, onSubmit, onCancel } = props
  const t = useNamespace(settingsStrings)

  const firstPreset = CUSTOM_PROVIDER_PRESETS[0]
  const [presetId, setPresetId] = useState(firstPreset.id)
  const preset = useMemo(
    () => CUSTOM_PROVIDER_PRESETS.find((entry) => entry.id === presetId) ?? firstPreset,
    [presetId, firstPreset]
  )

  const [baseUrl, setBaseUrl] = useState(preset.baseUrl)
  const [apiKey, setApiKey] = useState('')
  const [modelId, setModelId] = useState(preset.defaultModelId)
  const [modelName, setModelName] = useState(preset.defaultModelName)
  const [contextWindow, setContextWindow] = useState(preset.defaultContextWindow)
  const [reasoning, setReasoning] = useState(preset.defaultReasoning)
  const [image, setImage] = useState(preset.defaultImage)
  const [localError, setLocalError] = useState<string | null>(null)

  /** Models the provider offers, fetched over its API. */
  const [availableModels, setAvailableModels] = useState<ProviderModelInfo[]>([])
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const rootRef = useRef<HTMLDivElement | null>(null)

  // The form opens below the fold of the settings pane; bring it into view.
  useEffect(() => {
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])

  // Switching the provider re-seeds the form with that provider's defaults.
  useEffect(() => {
    setBaseUrl(preset.baseUrl)
    setModelId(preset.defaultModelId)
    setModelName(preset.defaultModelName)
    setContextWindow(preset.defaultContextWindow)
    setReasoning(preset.defaultReasoning)
    setImage(preset.defaultImage)
    setLocalError(null)
    setAvailableModels([])
    setFetchError(null)
  }, [preset])

  const existing = providers.find((provider) => provider.id === preset.providerId)
  const keyRequired = !existing?.hasApiKey
  // The provider can be asked for its models with a key the user just typed
  // or with the key that is already stored for it.
  const canFetch = apiKey.trim().length > 0 || Boolean(existing?.hasApiKey)

  /** Ask the provider which models it offers; the main process does the call. */
  const fetchModels = async (): Promise<void> => {
    setFetching(true)
    setFetchError(null)
    try {
      const list = await window.agent.listProviderModels({
        preset: preset.id,
        baseUrl: baseUrl.trim() || undefined,
        apiKey: apiKey.trim() || undefined
      })
      setAvailableModels(list)
      if (list.length === 0) {
        setFetchError(t('form.fetchModelsEmpty'))
      }
    } catch (fetchFailure) {
      setAvailableModels([])
      const reason = fetchFailure instanceof Error ? fetchFailure.message : String(fetchFailure)
      setFetchError(t('form.fetchModelsFailed', { reason }))
    } finally {
      setFetching(false)
    }
  }

  /** Fill the id and the display name from the fetched list. */
  const pickModel = (id: string): void => {
    const model = availableModels.find((entry) => entry.id === id)
    if (!model) return
    setModelId(model.id)
    setModelName(model.name ?? model.id)
  }

  const submit = (): void => {
    if (!modelId.trim()) {
      setLocalError(t('form.modelIdRequired'))
      return
    }
    if (keyRequired && !apiKey.trim()) {
      setLocalError(t('form.apiKeyRequired'))
      return
    }
    setLocalError(null)
    onSubmit({
      preset: preset.id,
      baseUrl: baseUrl.trim() || undefined,
      apiKey: apiKey.trim() || undefined,
      model: {
        id: modelId.trim(),
        name: modelName.trim() || undefined,
        contextWindow: Number.isFinite(contextWindow) ? contextWindow : undefined,
        reasoning,
        image
      }
    })
  }

  return (
    <div className="settings-form" ref={rootRef}>
      <div className="settings-form-head">
        <span className="settings-form-title">{t('form.title')}</span>
        <span className="settings-form-desc">{t('form.description')}</span>
      </div>

      <div className="settings-field">
        <label className="settings-field-label" htmlFor="settings-form-provider">
          {t('form.provider')}
        </label>
        <div className="settings-provider-row">
          <ProviderLogo provider={preset.providerId} label={preset.name} size={18} />
          <div className="settings-select-wrap">
            <select
              id="settings-form-provider"
              className="settings-select"
              value={presetId}
              onChange={(event) => setPresetId(event.target.value)}
            >
              {CUSTOM_PROVIDER_PRESETS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
            <svg className="settings-select-chevron" width="10" height="10" viewBox="0 0 16 16" aria-hidden>
              <path
                d="M4 6.5 8 10.5 12 6.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </div>

      <div className="settings-field">
        <label className="settings-field-label" htmlFor="settings-form-api-key">
          {t('form.apiKey')}
        </label>
        <input
          id="settings-form-api-key"
          className="settings-input"
          type="password"
          value={apiKey}
          placeholder={t('form.apiKeyPlaceholder')}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            setApiKey(event.target.value)
            setAvailableModels([])
            setFetchError(null)
          }}
        />
        <span className="settings-field-hint">{t('form.apiKeyHint')}</span>
      </div>

      <div className="settings-field">
        <label className="settings-field-label" htmlFor="settings-form-base-url">
          {t('form.baseUrl')}
        </label>
        <input
          id="settings-form-base-url"
          className="settings-input"
          type="text"
          value={baseUrl}
          spellCheck={false}
          onChange={(event) => {
            setBaseUrl(event.target.value)
            setAvailableModels([])
            setFetchError(null)
          }}
        />
      </div>

      {/* Fetch the models this provider offers. The API key stays in the main
          process; the renderer only receives the model ids. */}
      <div className="settings-field">
        <div className="settings-fetch-row">
          <button
            type="button"
            className="settings-button small"
            onClick={() => void fetchModels()}
            disabled={fetching || !canFetch}
            title={canFetch ? t('form.fetchModelsHint') : t('form.fetchModelsNeedsKey')}
          >
            {fetching ? t('form.fetchingModels') : t('form.fetchModels')}
          </button>
          {availableModels.length > 0 ? (
            <div className="settings-select-wrap">
              <select
                className="settings-select"
                value=""
                aria-label={t('form.modelsFetched')}
                onChange={(event) => pickModel(event.target.value)}
              >
                <option value="">{t('form.modelsFetched')}</option>
                {availableModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name && model.name !== model.id ? `${model.name} · ${model.id}` : model.id}
                  </option>
                ))}
              </select>
              <svg className="settings-select-chevron" width="10" height="10" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M4 6.5 8 10.5 12 6.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          ) : null}
        </div>
        {!canFetch ? <span className="settings-field-hint">{t('form.fetchModelsNeedsKey')}</span> : null}
        {fetchError ? <p className="settings-inline-error settings-inline-error-flat">{fetchError}</p> : null}
      </div>

      <div className="settings-field-row">
        <div className="settings-field">
          <label className="settings-field-label" htmlFor="settings-form-model-id">
            {t('form.modelId')}
          </label>
          <input
            id="settings-form-model-id"
            className="settings-input"
            type="text"
            value={modelId}
            spellCheck={false}
            onChange={(event) => setModelId(event.target.value)}
          />
        </div>

        <div className="settings-field">
          <label className="settings-field-label" htmlFor="settings-form-model-name">
            {t('form.modelName')}
          </label>
          <input
            id="settings-form-model-name"
            className="settings-input"
            type="text"
            value={modelName}
            onChange={(event) => setModelName(event.target.value)}
          />
        </div>
      </div>

      <div className="settings-field">
        <label className="settings-field-label" htmlFor="settings-form-context">
          {t('form.contextWindow')}
        </label>
        <input
          id="settings-form-context"
          className="settings-input"
          type="number"
          min={1}
          step={1000}
          value={contextWindow}
          onChange={(event) => setContextWindow(Number(event.target.value))}
        />
      </div>

      <label className="settings-switch-row">
        <input
          className="settings-switch-input"
          type="checkbox"
          checked={reasoning}
          onChange={(event) => setReasoning(event.target.checked)}
        />
        <span className="settings-switch" aria-hidden />
        <span className="settings-switch-label">{t('form.reasoning')}</span>
      </label>

      <label className="settings-switch-row">
        <input
          className="settings-switch-input"
          type="checkbox"
          checked={image}
          onChange={(event) => setImage(event.target.checked)}
        />
        <span className="settings-switch" aria-hidden />
        <span className="settings-switch-label">{t('form.image')}</span>
      </label>

      {localError || error ? <p className="settings-inline-error settings-inline-error-flat">{localError ?? error}</p> : null}

      <div className="settings-form-actions">
        <button type="button" className="settings-button" onClick={onCancel} disabled={saving}>
          {t('custom.cancel')}
        </button>
        <button type="button" className="settings-button primary" onClick={submit} disabled={saving}>
          {saving ? t('custom.saving') : t('form.submit')}
        </button>
      </div>
    </div>
  )
}
