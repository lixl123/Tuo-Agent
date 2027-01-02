import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FileErrorCode } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import { useEditorPreferences } from '../editor-settings.js'
import { documentSaveReducer, hasPendingChanges, writeExpectations } from '../document-autosave.js'
import type { DocumentSaveState } from '../document-autosave.js'
import { renderMarkdown } from '../markdown-renderer.js'
import { editorLanguageFor, isMarkdownExtension } from '../document-format.js'
import { documentDirectory, isExternalReference, resolveDocumentRelativePath } from '../document-paths.js'
import { CodeEditor } from './CodeEditor.js'
import './DocumentView.css'

/** How long the editor waits before an edit is written back to disk. */
const SAVE_DEBOUNCE_MS = 500
/** How long a link that could not be opened stays on screen. */
const LINK_NOTICE_MS = 4000

export interface DocumentViewProps {
  projectId: string
  /** Project-relative path of the open document. */
  path: string
  /** Extension without the dot, lowercased. */
  extension: string
  /** Called when the document may be closed: the tab goes away. */
  onClose?: () => void
  /**
   * Where the document actions are drawn: the top strip. The document itself
   * has no header row of its own, so the height of the strip is the same on
   * every tab.
   */
  actionsSlot?: HTMLElement | null
  /**
   * Hands the app a way to close the document. The handler returns false
   * when the pending edit could not be written to disk: the document then
   * stays open and says why.
   */
  onRegisterClose?: (close: (() => Promise<boolean>) | null) => void
  /** Reports the save state, so the tab can show it. */
  onStatusChange?: (status: DocumentSaveState['status']) => void
}

/** How the document itself was opened. */
type LoadState =
  | { status: 'loading' }
  | { status: 'ready' }
  | { status: 'tooLarge' }
  | { status: 'notUtf8' }
  | { status: 'error'; code?: FileErrorCode }

/** What the body of the pane shows. */
type ViewMode = 'rendered' | 'source'

/** Everything one write to disk needs, captured before the request is sent. */
interface WriteSnapshot {
  projectId: string
  path: string
  text: string
  /** The mtime the file had when it was read; a mismatch is a conflict. */
  expectedModifiedAt?: string
  /** The size the file had when it was read; a mismatch is a conflict. */
  expectedSize?: number
  bom: boolean
  eol: '\n' | '\r\n'
}

const INITIAL_STATE: DocumentSaveState = {
  status: 'idle',
  text: '',
  baseline: '',
  bom: false,
  eol: '\n'
}

/**
 * The document view: one open file in the centre column, behind a tab. A
 * markdown file can be read as rendered text or edited as source, every
 * other document is edited as source only. Edits are written back to disk
 * automatically.
 *
 * The panel is keyed by the document it shows, so opening another file
 * remounts it: the pending edit of the old file is flushed to disk before it
 * goes away.
 */
export function DocumentView(props: DocumentViewProps): React.JSX.Element {
  return <DocumentPanel key={`${props.projectId}:${props.path}`} {...props} />
}

function DocumentPanel(props: DocumentViewProps): React.JSX.Element {
  const {
    projectId,
    path,
    extension,
    onClose,
    onRegisterClose,
    onStatusChange,
    actionsSlot
  } = props
  const t = useNamespace(fileStrings)
  // The editor settings: with auto-save off the document keeps its edit
  // until the user saves it by hand.
  const { autoSave } = useEditorPreferences()

  const [state, dispatch] = useReducer(documentSaveReducer, INITIAL_STATE)
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [mode, setMode] = useState<ViewMode>('rendered')
  /** The lossy decoding of a file that is not valid UTF-8, shown read-only. */
  const [readOnlyText, setReadOnlyText] = useState('')
  /** True when going back was refused because the pending edit is not on disk. */
  const [closeFailed, setCloseFailed] = useState(false)
  /** What a click on a link that cannot be opened says, and which click it was. */
  const [linkNotice, setLinkNotice] = useState<{ text: string; seq: number } | null>(null)

  // The latest save state, readable from callbacks that must not be rebuilt
  // on every keystroke.
  const stateRef = useRef<DocumentSaveState>(state)
  stateRef.current = state
  const mountedRef = useRef(true)
  // True while a write is running: only one request is in flight at a time.
  const savingRef = useRef(false)
  // The write that still has to go out, set while another one is running.
  // The flag belongs to the request, not to the panel: an overwrite must not
  // be swallowed by the write that happens to be running.
  const requestedRef = useRef<{ text: string; force: boolean } | null>(null)
  // The promise of the running write loop.
  const writePromiseRef = useRef<Promise<void>>(Promise.resolve())
  // The latest flush, so the unmount cleanup can reach it.
  const flushRef = useRef<(() => Promise<void>) | null>(null)
  // Set once the user discards the pending edit: nothing may reach the disk
  // after that, neither from the unmount flush nor from the debounce timer.
  const discardedRef = useRef(false)
  const linkSeqRef = useRef(0)
  // Bumped when the document changes, so a read that is still in flight for
  // an older document is dropped.
  const readGenerationRef = useRef(0)
  const renderedRef = useRef<HTMLDivElement | null>(null)

  const isMarkdown = isMarkdownExtension(extension)
  const language = editorLanguageFor(extension)
  const directory = documentDirectory(path)

  /** Read the document from disk and put it into the save state. */
  const readDocument = useCallback(
    async (kind: 'loaded' | 'reloaded'): Promise<void> => {
      const generation = ++readGenerationRef.current
      setLoad({ status: 'loading' })
      try {
        const result = await window.agent.readProjectFile({ projectId, path })
        if (generation !== readGenerationRef.current || !mountedRef.current) return
        if (!result.ok) {
          setLoad({ status: 'error', code: result.error })
          return
        }
        if (result.tooLarge) {
          setLoad({ status: 'tooLarge' })
          return
        }
        if (result.notUtf8) {
          // The text is a lossy decoding for display: it is shown read-only,
          // and the main process refuses to write such a file.
          setReadOnlyText(typeof result.text === 'string' ? result.text : '')
          setLoad({ status: 'notUtf8' })
          return
        }
        if (typeof result.text !== 'string') {
          setLoad({ status: 'error' })
          return
        }
        const text = result.text
        const modifiedAt = result.modifiedAt ?? ''
        const size = result.size ?? 0
        if (kind === 'loaded') {
          dispatch({
            type: 'loaded',
            text,
            baseline: text,
            modifiedAt,
            size,
            bom: result.bom ?? false,
            eol: result.eol ?? '\n'
          })
        } else {
          dispatch({
            type: 'reloaded',
            text,
            baseline: text,
            modifiedAt,
            size,
            bom: result.bom ?? false,
            eol: result.eol ?? '\n'
          })
        }
        setLoad({ status: 'ready' })
      } catch {
        if (generation !== readGenerationRef.current || !mountedRef.current) return
        setLoad({ status: 'error' })
      }
    },
    [projectId, path]
  )

  /**
   * Write one text to disk. The request carries the mtime and the size the
   * file had when it was read, so a file that changed in the meantime is
   * refused instead of overwritten.
   */
  const writeOnce = useCallback(
    async (text: string, force: boolean): Promise<void> => {
      const current = stateRef.current
      const snapshot: WriteSnapshot = {
        projectId,
        path,
        text,
        ...writeExpectations(current, force),
        bom: current.bom,
        eol: current.eol
      }
      if (mountedRef.current) dispatch({ type: 'save-started', text })
      try {
        const result = await window.agent.writeProjectFile({
          projectId: snapshot.projectId,
          path: snapshot.path,
          text: snapshot.text,
          expectedModifiedAt: snapshot.expectedModifiedAt,
          expectedSize: snapshot.expectedSize,
          bom: snapshot.bom,
          eol: snapshot.eol
        })
        if (result.ok) {
          const modifiedAt = result.modifiedAt ?? snapshot.expectedModifiedAt ?? ''
          const size = result.size ?? snapshot.expectedSize ?? 0
          // The baseline is updated even when the panel is gone: the write
          // that follows has to carry the mtime and the size the file has
          // now, otherwise it is refused as a conflict and the edit is lost.
          stateRef.current = { ...stateRef.current, baseline: text, modifiedAt, size }
          if (mountedRef.current) {
            dispatch({ type: 'save-succeeded', text, modifiedAt, size })
          }
        } else if (result.conflict) {
          if (mountedRef.current) dispatch({ type: 'save-conflict' })
        } else {
          if (mountedRef.current) {
            dispatch({ type: 'save-failed', error: result.error ?? 'unreadable' })
          }
        }
      } catch {
        if (mountedRef.current) dispatch({ type: 'save-failed', error: 'unreadable' })
      }
    },
    [projectId, path]
  )

  /**
   * Write the given text and keep writing while the text changes. Only one
   * request is in flight at a time: an edit made during a write is picked up
   * by the next round of the loop.
   */
  const startSave = useCallback(
    (text: string, options?: { force?: boolean }): Promise<void> => {
      if (discardedRef.current) return Promise.resolve()
      // An overwrite stays an overwrite, even when a newer text replaces the
      // request it left behind.
      const force = options?.force === true || requestedRef.current?.force === true
      if (!force && text === stateRef.current.baseline) {
        return Promise.resolve()
      }
      requestedRef.current = { text, force }
      if (savingRef.current) {
        // A write is already running: it picks the text up.
        return writePromiseRef.current
      }
      savingRef.current = true
      const promise = (async (): Promise<void> => {
        try {
          while (requestedRef.current !== null) {
            const requested = requestedRef.current
            requestedRef.current = null
            await writeOnce(requested.text, requested.force)
          }
        } finally {
          savingRef.current = false
        }
      })()
      writePromiseRef.current = promise
      return promise
    },
    [writeOnce]
  )

  /** Write the pending text to disk right away. */
  const flush = useCallback(async (): Promise<void> => {
    if (discardedRef.current) return
    const current = stateRef.current
    if (!hasPendingChanges(current)) return
    requestedRef.current = {
      text: current.text,
      force: requestedRef.current?.force === true
    }
    if (savingRef.current) {
      await writePromiseRef.current
      return
    }
    await startSave(current.text)
  }, [startSave])

  // Whether the panel is on screen. The setup runs again after the double
  // mount of StrictMode, so the flag is never left behind.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Open the document.
  useEffect(() => {
    void readDocument('loaded')
    return () => {
      // A read that is still in flight belongs to a document that is gone.
      readGenerationRef.current += 1
    }
  }, [readDocument])

  // Save the pending edit half a second after the last keystroke, unless
  // auto-save is turned off in the settings.
  useEffect(() => {
    if (!autoSave || state.status !== 'dirty') return
    const timer = window.setTimeout(() => {
      void startSave(stateRef.current.text)
    }, SAVE_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [autoSave, state.status, state.text, startSave])

  // Cmd/Ctrl+S saves the pending edit right away, with auto-save on or off.
  useEffect(() => {
    if (load.status !== 'ready') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
      if (event.key.toLowerCase() !== 's') return
      event.preventDefault()
      const current = stateRef.current
      if (!hasPendingChanges(current)) return
      void startSave(current.text)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [load.status, startSave])

  // The pending edit must reach the disk before the document is closed.
  useEffect(() => {
    flushRef.current = flush
    return () => {
      void flushRef.current?.()
    }
  }, [flush])

  const handleChange = useCallback((text: string): void => {
    dispatch({ type: 'edited', text })
  }, [])

  // A read-only editor never changes its text, so there is nothing to save.
  const ignoreChange = useCallback((): void => {}, [])

  /** Write the pending edit right away: the save button and Cmd/Ctrl+S. */
  const handleSave = useCallback((): void => {
    const current = stateRef.current
    if (!hasPendingChanges(current)) return
    void startSave(current.text)
  }, [startSave])

  /**
   * Close the document. The pending edit is written to disk first: a write
   * that was refused or failed leaves the edit on screen, so the document
   * stays open and the user is told why.
   */
  const handleClose = useCallback(async (): Promise<boolean> => {
    await flushRef.current?.()
    if (hasPendingChanges(stateRef.current)) {
      setCloseFailed(true)
      return false
    }
    onClose?.()
    return true
  }, [onClose])

  /** Drop the pending edit and close the document. */
  const handleDiscard = useCallback((): void => {
    // A write that is already in flight is the last one; the unmount flush
    // and the debounce timer stop at the flag.
    discardedRef.current = true
    requestedRef.current = null
    onClose?.()
  }, [onClose])

  // The app closes the document through this handler: the tab button does
  // not close a document that still holds an unsaved edit.
  useEffect(() => {
    if (!onRegisterClose) return
    onRegisterClose(handleClose)
    return () => {
      onRegisterClose(null)
    }
  }, [handleClose, onRegisterClose])

  // The tab shows the save state of the document.
  useEffect(() => {
    onStatusChange?.(state.status)
  }, [onStatusChange, state.status])

  // The way back is open again once the document matches the disk.
  useEffect(() => {
    if (state.status === 'saved' || state.status === 'idle') setCloseFailed(false)
  }, [state.status])

  const showLinkNotice = useCallback((text: string): void => {
    linkSeqRef.current += 1
    setLinkNotice({ text, seq: linkSeqRef.current })
  }, [])

  useEffect(() => {
    if (!linkNotice) return
    const timer = window.setTimeout(() => setLinkNotice(null), LINK_NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [linkNotice])

  const handleReload = useCallback((): void => {
    void readDocument('reloaded')
  }, [readDocument])

  const handleOverwrite = useCallback((): void => {
    void startSave(stateRef.current.text, { force: true })
  }, [startSave])

  // The markdown is only rendered while it is on screen: rendering it on
  // every keystroke in the source view would slow the editor down.
  const renderedHtml = useMemo(
    () => (isMarkdown && mode === 'rendered' ? renderMarkdown(state.text) : ''),
    [isMarkdown, mode, state.text]
  )

  // Load the images the document points at. They are served as data URLs by
  // the main process, so a relative path never reaches the network.
  useEffect(() => {
    const container = renderedRef.current
    if (!container) return
    const images = Array.from(container.querySelectorAll('img'))
    if (images.length === 0) return
    let cancelled = false
    for (const image of images) {
      const source = image.getAttribute('src') ?? ''
      // An URL is left alone: the content security policy decides whether
      // it may be loaded. Everything else is a path inside the project.
      if (!source || isExternalReference(source)) continue
      const target = resolveDocumentRelativePath(directory, source)
      if (!target) {
        replaceWithAltText(image, image.alt || t('doc.imageMissing'))
        continue
      }
      void window.agent
        .readProjectImage({ projectId, path: target })
        .then((result) => {
          if (cancelled) return
          if (result.ok && result.dataUrl) {
            image.src = result.dataUrl
            return
          }
          replaceWithAltText(image, image.alt || t('doc.imageMissing'))
        })
        .catch(() => {
          if (cancelled) return
          replaceWithAltText(image, image.alt || t('doc.imageMissing'))
        })
    }
    return () => {
      cancelled = true
    }
  }, [renderedHtml, projectId, directory, t])

  /** Open a link in the system browser, but never in the app window. */
  const handleRenderedClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest('a')
      if (!anchor) return
      const href = anchor.getAttribute('href')
      if (!href) return
      // The click must never navigate the app window.
      event.preventDefault()
      let url: URL
      try {
        url = new URL(href)
      } catch {
        // A relative link, or a malformed one: there is nothing to open,
        // but the click must not pass without a word.
        showLinkNotice(t('doc.linkBlocked'))
        return
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'mailto:') {
        showLinkNotice(t('doc.linkBlocked'))
        return
      }
      setLinkNotice(null)
      window.open(url.href, '_blank')
    },
    [showLinkNotice, t]
  )

  // The save status stays on the element, not on screen: the tab shows an
  // unsaved dot and the tests read the state from here.
  /** The body of the pane: the document as text, or as rendered markdown. */
  function renderBody(): React.JSX.Element {
    if (load.status === 'loading') {
      return <div className="doc-placeholder">{t('loading')}</div>
    }
    if (load.status === 'tooLarge') {
      return <div className="doc-too-large">{t('doc.tooLarge')}</div>
    }
    if (load.status === 'notUtf8') {
      return (
        <div className="doc-source">
          <CodeEditor value={readOnlyText} language={language} onChange={ignoreChange} readOnly />
        </div>
      )
    }
    if (load.status === 'error') {
      return <div className="doc-error">{t(`error.${load.code ?? 'unreadable'}`)}</div>
    }
    if (!isMarkdown || mode === 'source') {
      return (
        <div className="doc-source">
          <CodeEditor value={state.text} language={language} onChange={handleChange} />
        </div>
      )
    }
    return (
      <div
        className="doc-rendered"
        ref={renderedRef}
        onClick={handleRenderedClick}
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    )
  }

  /** The actions of the document: the mode toggle and the manual save. */
  const actions = (
    <div className="doc-head-actions">
      {isMarkdown && load.status !== 'notUtf8' ? (
        <div className="doc-mode-toggle" role="group">
          <button
            type="button"
            className={`doc-mode-button${mode === 'rendered' ? ' active' : ''}`}
            onClick={() => setMode('rendered')}
            aria-pressed={mode === 'rendered'}
          >
            {t('doc.preview')}
          </button>
          <button
            type="button"
            className={`doc-mode-button${mode === 'source' ? ' active' : ''}`}
            onClick={() => setMode('source')}
            aria-pressed={mode === 'source'}
          >
            {t('doc.edit')}
          </button>
        </div>
      ) : null}
      {!autoSave && load.status === 'ready' ? (
        <button
          type="button"
          className="doc-button doc-save"
          onClick={handleSave}
          disabled={!hasPendingChanges(state)}
          title={t('doc.saveHint')}
        >
          {t('doc.save')}
        </button>
      ) : null}
    </div>
  )

  return (
    <div className="doc-view" data-status={load.status === 'ready' ? state.status : ''}>
      {/* The actions live in the top strip, next to the tabs: the strip keeps
          one height whether the active tab is the conversation or a file. */}
      {actionsSlot ? createPortal(actions, actionsSlot) : null}

      {state.status === 'conflict' ? (
        <div className="doc-conflict">
          <span className="doc-conflict-text">{t('doc.conflict')}</span>
          <button type="button" className="doc-bar-button" onClick={handleReload}>
            {t('doc.reload')}
          </button>
          <button type="button" className="doc-bar-button" onClick={handleOverwrite}>
            {t('doc.overwrite')}
          </button>
        </div>
      ) : null}

      {closeFailed ? (
        <div className="doc-notice doc-notice-error" role="alert">
          <span className="doc-notice-text">{t('doc.closeFailed')}</span>
          <button type="button" className="doc-bar-button" onClick={handleDiscard}>
            {t('doc.discard')}
          </button>
        </div>
      ) : null}

      {load.status === 'notUtf8' ? (
        <div className="doc-notice">{t('doc.notUtf8')}</div>
      ) : null}

      {linkNotice ? (
        <div className="doc-notice" role="status">
          <span className="doc-notice-text">{linkNotice.text}</span>
        </div>
      ) : null}

      <div className="doc-body">{renderBody()}</div>
    </div>
  )
}

/** Replace a broken image with the text that stands in for it. */
function replaceWithAltText(image: HTMLImageElement, text: string): void {
  const placeholder = document.createElement('span')
  placeholder.className = 'doc-image-missing'
  placeholder.textContent = text
  image.replaceWith(placeholder)
}
