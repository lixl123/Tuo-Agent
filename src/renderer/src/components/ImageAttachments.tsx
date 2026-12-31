import { useEffect, useState } from 'react'
import type { ImageAttachment } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { imageStrings } from '../i18n/images.js'
import './ImageAttachments.css'

export interface ImageAttachmentsProps {
  images: ImageAttachment[]
  onRemove: (id: string) => void
}

/**
 * The thumbnail rail above the composer textarea: one small rounded tile per
 * attachment with its name, a size hint and a remove button. Clicking a
 * thumbnail opens a larger preview overlay.
 */
export function ImageAttachments({ images, onRemove }: ImageAttachmentsProps): React.JSX.Element | null {
  const t = useNamespace(imageStrings)
  const [preview, setPreview] = useState<ImageAttachment | null>(null)

  useEffect(() => {
    if (!preview) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [preview])

  // Drop the overlay if the attachment it points at was removed or sent.
  const previewImage = preview && images.some((image) => image.id === preview.id) ? preview : null

  if (images.length === 0) return null

  return (
    <>
      <div className="img-att-rail" role="list" aria-label={t('rail')}>
        {images.map((image) => (
          <div className="img-att-item" role="listitem" key={image.id}>
            <button
              type="button"
              className="img-att-thumb"
              onClick={() => setPreview(image)}
              title={t('preview', { name: image.name })}
              aria-label={t('preview', { name: image.name })}
            >
              <img src={image.dataUrl} alt={image.name} draggable={false} />
            </button>
            <div className="img-att-meta">
              <span className="img-att-name" title={image.name}>
                {image.name}
              </span>
              <span className="img-att-size">{formatBytes(byteLengthOf(image.dataUrl))}</span>
            </div>
            <button
              type="button"
              className="img-att-remove"
              onClick={() => onRemove(image.id)}
              title={t('remove')}
              aria-label={t('remove')}
            >
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                <path
                  d="M2 2l6 6M8 2 2 8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        ))}
      </div>

      {previewImage ? (
        <div
          className="img-att-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={t('preview', { name: previewImage.name })}
          onClick={() => setPreview(null)}
        >
          <div className="img-att-dialog" onClick={(event) => event.stopPropagation()}>
            <img className="img-att-full" src={previewImage.dataUrl} alt={previewImage.name} />
            <div className="img-att-bar">
              <span className="img-att-bar-name" title={previewImage.name}>
                {previewImage.name}
              </span>
              <span className="img-att-bar-size">{formatBytes(byteLengthOf(previewImage.dataUrl))}</span>
              <span className="img-att-bar-hint">{t('previewHint')}</span>
              <button
                type="button"
                className="img-att-close"
                onClick={() => setPreview(null)}
                title={t('closePreview')}
                aria-label={t('closePreview')}
              >
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                  <path
                    d="M2.5 2.5l7 7M9.5 2.5l-7 7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

/** Approximate payload size of a `data:<mime>;base64,...` URL, in bytes. */
function byteLengthOf(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  const payload = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  if (payload.length === 0) return 0
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding)
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
