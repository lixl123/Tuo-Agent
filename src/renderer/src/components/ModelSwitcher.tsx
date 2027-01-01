import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ModelOption } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { modelStrings } from '../i18n/models.js'
import { ProviderLogo } from './ProviderLogo.js'

export interface ModelSwitcherProps {
  /** Session the picked model applies to. */
  sessionId: string | null
  /** `provider/id` of the active model, as pushed by the session event. */
  currentModel: string | null
  onOpenSettings: () => void
}

interface ModelGroup {
  provider: string
  label: string
  items: ModelOption[]
}

function modelKey(model: ModelOption): string {
  return `${model.provider}/${model.id}`
}

/** `provider/id` → `id`, so a model without a friendly name still reads well. */
function modelIdFromKey(key: string): string {
  const index = key.indexOf('/')
  return index >= 0 ? key.slice(index + 1) : key
}

/**
 * The model chip in the composer. It lists the models the user configured in
 * this app and switches the running session to the picked one.
 */
export function ModelSwitcher(props: ModelSwitcherProps): React.JSX.Element {
  const { sessionId, currentModel, onOpenSettings } = props
  const t = useNamespace(modelStrings)
  const [models, setModels] = useState<ModelOption[] | null>(null)
  const [open, setOpen] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  const loadModels = useCallback(async () => {
    try {
      setModels(await window.agent.listModels())
    } catch {
      setModels([])
    }
  }, [])

  // Reload on mount and whenever the active model changes, so a model added
  // in the settings dialog shows up without restarting the app.
  useEffect(() => {
    void loadModels()
  }, [loadModels, currentModel])

  useEffect(() => {
    if (!open) return
    void loadModels()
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
  }, [open, loadModels])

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

  const activeModel = useMemo(
    () => (models ?? []).find((model) => modelKey(model) === currentModel),
    [models, currentModel]
  )
  const label = activeModel?.name ?? (currentModel ? modelIdFromKey(currentModel) : '—')

  const selectModel = useCallback(
    async (model: ModelOption): Promise<void> => {
      const key = modelKey(model)
      if (!sessionId || key === currentModel || busyKey !== null) {
        setOpen(false)
        return
      }
      setBusyKey(key)
      setFailed(false)
      try {
        await window.agent.setModel(sessionId, model.provider, model.id)
        setOpen(false)
      } catch {
        setFailed(true)
      } finally {
        setBusyKey(null)
      }
    },
    [sessionId, currentModel, busyKey]
  )

  return (
    <div className="model-switcher" ref={rootRef}>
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
        {activeModel ? (
          <ProviderLogo provider={activeModel.provider} label={activeModel.providerLabel} size={14} />
        ) : null}
        <span className="model-chip-label">{busyKey ? t('applying') : label}</span>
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
        <div className="model-menu" role="menu" aria-label={t('choose')}>
          {groups.length === 0 ? (
            <div className="model-menu-empty">
              <span>{t('empty')}</span>
              <button
                type="button"
                className="model-menu-link"
                onClick={() => {
                  setOpen(false)
                  onOpenSettings()
                }}
              >
                {t('addInSettings')}
              </button>
            </div>
          ) : (
            groups.map((group) => (
              <div className="model-menu-group" key={group.provider}>
                <div className="model-menu-group-label">
                  <ProviderLogo provider={group.provider} label={group.label} size={14} />
                  <span>{group.label}</span>
                </div>
                {group.items.map((model) => {
                  const key = modelKey(model)
                  const isActive = key === currentModel
                  const isBusy = busyKey === key
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      className={`model-menu-item ${isActive ? 'active' : ''}`}
                      onClick={() => void selectModel(model)}
                      disabled={busyKey !== null}
                      title={t('use', { name: model.name })}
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
                        <span className="model-menu-name">{model.name}</span>
                        <span className="model-menu-id">{model.id}</span>
                      </span>
                      {isBusy ? <span className="model-menu-badge">{t('applying')}</span> : null}
                    </button>
                  )
                })}
              </div>
            ))
          )}
          {failed ? <div className="model-menu-error">{t('applyFailed')}</div> : null}
        </div>
      ) : null}
    </div>
  )
}
