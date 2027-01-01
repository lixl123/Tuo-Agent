import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n, useNamespace } from '../i18n/index.js'
import { imageStrings } from '../i18n/images.js'
import { ImageAttachments } from './ImageAttachments.js'
import { ModelSwitcher } from './ModelSwitcher.js'
import { ThinkingSwitcher } from './ThinkingSwitcher.js'
import type { ImageAttachment, QueueBehavior } from '../../../shared/protocol.js'

export interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSubmit: (text: string, images: ImageAttachment[]) => void
  onStop: () => void
  onOpenProjects: () => void
  onOpenSettings: () => void
  sessionId: string | null
  projectName: string | null
  running: boolean
  model: string | null
  thinkingLevel: string | null
  tools: string[]
  workspace: string
  steering: string[]
  followUp: string[]
  behavior: QueueBehavior
  onBehaviorChange: (behavior: QueueBehavior) => void
  hero?: boolean
}

/** The DeepSeek Harness style composer: an elevated card with an accessory row. */
export function Composer(props: ComposerProps): React.JSX.Element {
  const { t } = useI18n()
  const ti = useNamespace(imageStrings)
  const { value, onChange, onSubmit, onStop, running } = props
  const queued = [...props.steering, ...props.followUp]
  const [images, setImages] = useState<ImageAttachment[]>([])
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const dragDepth = useRef(0)

  const appendImages = useCallback((incoming: ImageAttachment[]): void => {
    if (incoming.length === 0) return
    setImages((current) => {
      const known = new Set(current.map((image) => image.id))
      return [...current, ...incoming.filter((image) => !known.has(image.id))]
    })
  }, [])

  const removeImage = useCallback((id: string): void => {
    // Only the attachment list changes — the typed text is left untouched.
    setImages((current) => current.filter((image) => image.id !== id))
  }, [])

  // Dev switch: ?demoImage=1 attaches a generated image so the rail can be seen.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('demoImage') !== '1') return
    void window.agent.demoImage().then((image) => {
      if (image) appendImages([image])
    })
  }, [appendImages])

  const submit = useCallback((): void => {
    const text = value.trim()
    if (!text && images.length === 0) return
    onSubmit(text, images)
    setImages([])
    setNotice(null)
  }, [value, images, onSubmit])

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  const onPickImages = (): void => {
    void window.agent
      .pickImages()
      .then((picked) => {
        setNotice(null)
        appendImages(picked)
      })
      .catch(() => setNotice(ti('pickFailed')))
  }

  /** Ctrl/Cmd+V inside the composer: also attach the clipboard image, text paste is untouched. */
  const onPaste = (): void => {
    void window.agent
      .readClipboardImage()
      .then((image) => {
        if (image) appendImages([image])
      })
      .catch(() => setNotice(ti('pasteFailed')))
  }

  const readImageFiles = useCallback(
    async (files: File[]): Promise<ImageAttachment[]> => {
      const attachments: ImageAttachment[] = []
      for (const file of files) {
        if (!file.type.startsWith('image/')) {
          setNotice(ti('unsupported'))
          continue
        }
        try {
          const dataUrl = await readFileAsDataUrl(file)
          attachments.push({
            id: `drop-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name || 'image',
            mimeType: file.type,
            dataUrl
          })
        } catch {
          setNotice(ti('readFailed', { name: file.name }))
        }
      }
      return attachments
    },
    [ti]
  )

  const onDragEnter = (event: React.DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(event)) return
    event.preventDefault()
    dragDepth.current += 1
    setDragging(true)
  }

  const onDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const onDragLeave = (event: React.DragEvent<HTMLDivElement>): void => {
    if (!hasFiles(event)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }

  const onDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (files.length === 0) return
    void readImageFiles(files).then((attachments) => {
      if (attachments.length > 0) setNotice(null)
      appendImages(attachments)
    })
  }

  return (
    <div className={`composer-root ${props.hero ? 'hero' : ''}`}>
      {queued.length > 0 ? (
        <div className="queue-dock">
          <div className="queue-panel">
            <div className="queue-header">
              <span className="queue-title">{t('composer.queue')}</span>
              <span className="queue-count">{queued.length}</span>
            </div>
            <ul className="queue-list">
              {queued.map((item, index) => (
                <li key={index} className="queue-item">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      <div
        className="composer-card"
        onPaste={onPaste}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {dragging ? (
          <div className="img-drop-overlay" aria-hidden>
            <span className="img-drop-hint">{ti('dropHint')}</span>
            <span className="img-drop-sub">{ti('dropSub')}</span>
          </div>
        ) : null}

        <div className="composer-accessory">
          <button
            type="button"
            className="composer-chip"
            onClick={props.onOpenProjects}
            title={props.workspace ? `${t('composer.workspace')}: ${props.workspace}` : t('composer.noWorkspace')}
          >
            <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
              <path
                d="M1.5 4.2A1.7 1.7 0 0 1 3.2 2.5h2.3c.5 0 1 .2 1.3.6l.6.7h5.4a1.7 1.7 0 0 1 1.7 1.7v6.3a1.7 1.7 0 0 1-1.7 1.7H3.2a1.7 1.7 0 0 1-1.7-1.7Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
              />
            </svg>
            <span>
              {props.projectName ??
                (props.workspace ? shortPath(props.workspace) : t('composer.noWorkspace'))}
            </span>
          </button>

          <ModelSwitcher
            sessionId={props.sessionId}
            currentModel={props.model}
            onOpenSettings={props.onOpenSettings}
          />
          <ThinkingSwitcher sessionId={props.sessionId} currentLevel={props.thinkingLevel} />
          <span className="composer-chip static" title={t('composer.tools')}>
            {t('composer.toolsCount', { count: props.tools.length })}
          </span>
        </div>

        <ImageAttachments images={images} onRemove={removeImage} />

        <textarea
          className="composer-input"
          value={value}
          placeholder={t('composer.placeholder')}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
        />

        {notice ? <div className="img-att-notice">{notice}</div> : null}

        <div className="composer-row">
          <div className="composer-left">
            <button
              type="button"
              className="composer-chip composer-add-image"
              onClick={onPickImages}
              title={ti('addTitle')}
              aria-label={ti('add')}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
                <rect
                  x="1.8"
                  y="2.8"
                  width="12.4"
                  height="10.4"
                  rx="2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                />
                <path
                  d="M2.4 11.6 6 8.4l2.4 2.1 2-1.7 3.2 2.8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                />
                <circle cx="10.6" cy="6" r="1.1" fill="currentColor" />
              </svg>
              <span>{ti('add')}</span>
            </button>
            {running ? (
              <label className="composer-behavior">
                <span>{t('composer.sendAs')}</span>
                <select
                  value={props.behavior}
                  onChange={(event) => props.onBehaviorChange(event.target.value as QueueBehavior)}
                >
                  <option value="followUp">{t('composer.followUp')}</option>
                  <option value="steer">{t('composer.steer')}</option>
                </select>
              </label>
            ) : (
              <span className="composer-hint">{t('composer.hint')}</span>
            )}
          </div>
          <div className="composer-right">
            {running ? (
              <button type="button" className="composer-stop" onClick={onStop}>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <rect x="2" y="2" width="8" height="8" rx="2" fill="currentColor" />
                </svg>
                {t('composer.stop')}
              </button>
            ) : null}
            <button
              type="button"
              className="composer-send"
              onClick={submit}
              disabled={!value.trim() && images.length === 0}
              aria-label={t('composer.send')}
              title={t('composer.send')}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M8 12.5V3.5M8 3.5 4 7.5M8 3.5l4 4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function hasFiles(event: React.DragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types as ArrayLike<string>).includes('Files')
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (typeof result === 'string') resolve(result)
      else reject(new Error('unexpected FileReader result'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('failed to read file'))
    reader.readAsDataURL(file)
  })
}

function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join('/')}`
}
