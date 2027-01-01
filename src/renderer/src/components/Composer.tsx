import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n, useNamespace } from '../i18n/index.js'
import { imageStrings } from '../i18n/images.js'
import { composerStrings } from '../i18n/composer.js'
import {
  applyComposerTrigger,
  detectComposerTrigger,
  fileInsertion,
  filterSkills,
  skillInsertion
} from '../composer-triggers.js'
import { ImageAttachments } from './ImageAttachments.js'
import { ModelSwitcher } from './ModelSwitcher.js'
import { ThinkingSwitcher } from './ThinkingSwitcher.js'
import type {
  FileNode,
  ImageAttachment,
  QueueBehavior,
  SkillOption
} from '../../../shared/protocol.js'

export interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSubmit: (text: string, images: ImageAttachment[]) => void
  onStop: () => void
  onOpenProjects: () => void
  onOpenSettings: () => void
  sessionId: string | null
  projectId: string | null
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

interface MenuItem {
  key: string
  kind: 'skill' | 'file'
  /** Text shown in the menu row. */
  label: string
  /** Skill description or file extension. */
  detail: string
  /** Skill name or project-relative file path. */
  value: string
}

/**
 * The DeepSeek Harness style composer: an elevated card with the text on top
 * and a single toolbar row (attachments, project, model, thinking level, send)
 * below it. The input grows with the draft so the user always sees what they
 * typed.
 */
export function Composer(props: ComposerProps): React.JSX.Element {
  const { t } = useI18n()
  const ti = useNamespace(imageStrings)
  const tc = useNamespace(composerStrings)
  const { value, onChange, onSubmit, onStop, running } = props
  const queued = [...props.steering, ...props.followUp]
  const [images, setImages] = useState<ImageAttachment[]>([])
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const dragDepth = useRef(0)

  // `/` skill menu and `@` file mention menu.
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const pendingCursorRef = useRef<number | null>(null)
  const [cursor, setCursor] = useState(0)
  const [focused, setFocused] = useState(false)
  const [dismissedToken, setDismissedToken] = useState<string | null>(null)
  const [skills, setSkills] = useState<SkillOption[]>([])
  const [skillsLoading, setSkillsLoading] = useState(false)
  const [fileResults, setFileResults] = useState<FileNode[]>([])
  const [filesLoading, setFilesLoading] = useState(false)
  const [filesTruncated, setFilesTruncated] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [selectedIndex, setSelectedIndex] = useState(0)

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

  const trigger = useMemo(
    () => (focused ? detectComposerTrigger(value, cursor) : null),
    [focused, value, cursor]
  )
  const menuOpen = trigger !== null && trigger.token !== dismissedToken
  const skillMenuActive = menuOpen && trigger?.kind === 'skill'
  const fileMenuActive = menuOpen && trigger?.kind === 'file'
  const fileQuery = fileMenuActive ? trigger.query : ''

  // Load the active session's skills when the `/` menu opens. This is the same
  // list pi uses to expand `/skill:name`, so the menu matches what works.
  useEffect(() => {
    if (!skillMenuActive) return
    const sessionId = props.sessionId
    if (!sessionId) {
      setSkills([])
      setSkillsLoading(false)
      return
    }
    let cancelled = false
    setSkillsLoading(true)
    void window.agent
      .listSkills(sessionId)
      .then((list) => {
        if (cancelled) return
        setSkills(list)
        setSkillsLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        setSkills([])
        setSkillsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [skillMenuActive, props.sessionId])

  // Search the active project's files for the `@` menu; debounce so typing
  // does not walk the folder on every keystroke and ignore stale responses.
  useEffect(() => {
    if (!fileMenuActive) return
    const projectId = props.projectId
    if (!projectId) {
      setFileResults([])
      setFilesTruncated(false)
      setFileError(null)
      setFilesLoading(false)
      return
    }
    let cancelled = false
    setFilesLoading(true)
    const timer = window.setTimeout(() => {
      void window.agent
        .searchProjectFiles({ projectId, query: fileQuery })
        .then((result) => {
          if (cancelled) return
          setFileResults(result.entries)
          setFilesTruncated(result.truncated)
          setFileError(result.error ?? null)
          setFilesLoading(false)
        })
        .catch(() => {
          if (cancelled) return
          setFileResults([])
          setFilesTruncated(false)
          setFileError('searchFailed')
          setFilesLoading(false)
        })
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [fileMenuActive, fileQuery, props.projectId])

  const menuItems = useMemo<MenuItem[]>(() => {
    if (!trigger) return []
    if (trigger.kind === 'skill') {
      return filterSkills(skills, trigger.query).map((skill) => ({
        key: `skill:${skill.name}`,
        kind: 'skill' as const,
        label: skillInsertion(skill.name).trim(),
        detail: skill.description,
        value: skill.name
      }))
    }
    return fileResults.map((file) => ({
      key: `file:${file.path}`,
      kind: 'file' as const,
      label: file.path,
      detail: file.extension ? file.extension.toUpperCase() : '',
      value: file.path
    }))
  }, [trigger, skills, fileResults])

  useEffect(() => {
    setSelectedIndex(0)
  }, [trigger?.kind, trigger?.query, menuOpen])

  useEffect(() => {
    setSelectedIndex((index) => Math.min(index, Math.max(0, menuItems.length - 1)))
  }, [menuItems.length])

  useEffect(() => {
    if (!menuOpen) return
    const node = menuRef.current?.querySelector<HTMLElement>(`[data-index="${selectedIndex}"]`)
    node?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex, menuOpen, menuItems.length])

  // Restore the caret after inserting a completion once React applies the
  // controlled value.
  useEffect(() => {
    const pending = pendingCursorRef.current
    if (pending === null) return
    pendingCursorRef.current = null
    const node = textareaRef.current
    if (!node) return
    node.focus()
    node.setSelectionRange(pending, pending)
    setCursor(pending)
  }, [value])

  const acceptMenuItem = useCallback(
    (item: MenuItem): void => {
      if (!trigger) return
      const replacement = item.kind === 'skill' ? skillInsertion(item.value) : fileInsertion(item.value)
      const next = applyComposerTrigger(value, trigger, replacement)
      pendingCursorRef.current = next.cursor
      setDismissedToken(null)
      onChange(next.value)
    },
    [trigger, value, onChange]
  )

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
    setDismissedToken(null)
  }, [value, images, onSubmit])

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (menuOpen) {
      if (event.key === 'ArrowDown' && menuItems.length > 0) {
        event.preventDefault()
        setSelectedIndex((index) => (index + 1) % menuItems.length)
        return
      }
      if (event.key === 'ArrowUp' && menuItems.length > 0) {
        event.preventDefault()
        setSelectedIndex((index) => (index - 1 + menuItems.length) % menuItems.length)
        return
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && menuItems.length > 0) {
        event.preventDefault()
        acceptMenuItem(menuItems[Math.min(selectedIndex, menuItems.length - 1)])
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setDismissedToken(trigger?.token ?? null)
        return
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submit()
    }
  }

  /** The input grows with the draft, so the user always sees what they typed. */
  const resizeInput = useCallback((): void => {
    const node = textareaRef.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${node.scrollHeight}px`
  }, [])

  useEffect(() => {
    resizeInput()
  }, [resizeInput, value])

  const onInputChange = (event: React.ChangeEvent<HTMLTextAreaElement>): void => {
    onChange(event.target.value)
    setCursor(event.target.selectionStart ?? event.target.value.length)
    // Any edit changes the trigger token; allow a dismissed menu to reopen.
    if (dismissedToken !== null) setDismissedToken(null)
  }

  const syncCursor = (event: React.SyntheticEvent<HTMLTextAreaElement>): void => {
    const target = event.currentTarget
    setCursor(target.selectionStart ?? target.value.length)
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

  const menuEmpty: string | null = (() => {
    if (!menuOpen || !trigger) return null
    if (trigger.kind === 'skill') {
      if (!props.sessionId) return tc('skillEmpty')
      if (skillsLoading) return tc('skillLoading')
      return menuItems.length === 0 ? tc('skillEmpty') : null
    }
    if (!props.projectId) return tc('fileNoProject')
    if (fileError) return tc('fileMissing')
    if (filesLoading && menuItems.length === 0) return tc('fileLoading')
    return menuItems.length === 0 ? tc('fileEmpty') : null
  })()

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

        {menuOpen && trigger ? (
          <div
            className="composer-menu"
            role="listbox"
            aria-label={tc('menuLabel')}
            ref={menuRef}
            onMouseDown={(event) => event.preventDefault()}
          >
            <div className="composer-menu-header">
              <span className="composer-menu-title">
                {tc(trigger.kind === 'skill' ? 'skillTitle' : 'fileTitle')}
              </span>
              <span className="composer-menu-hint">{tc('menuHint')}</span>
            </div>
            {menuEmpty ? (
              <div className="composer-menu-empty">{menuEmpty}</div>
            ) : (
              <div className="composer-menu-list">
                {menuItems.map((item, index) => (
                  <button
                    type="button"
                    key={item.key}
                    role="option"
                    aria-selected={index === selectedIndex}
                    data-index={index}
                    className={`composer-menu-item ${index === selectedIndex ? 'selected' : ''}`}
                    onMouseEnter={() => setSelectedIndex(index)}
                    onClick={() => acceptMenuItem(item)}
                  >
                    <span className="composer-menu-primary">{item.label}</span>
                    {item.detail ? (
                      <span className="composer-menu-detail">{item.detail}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
            {trigger.kind === 'file' && filesTruncated && !menuEmpty ? (
              <div className="composer-menu-footer">
                {tc('filesTruncated', { count: menuItems.length })}
              </div>
            ) : null}
          </div>
        ) : null}

        <ImageAttachments images={images} onRemove={removeImage} />

        <textarea
          ref={textareaRef}
          className="composer-input"
          value={value}
          placeholder={t('composer.placeholder')}
          title={t('composer.hint')}
          onChange={onInputChange}
          onKeyDown={onKeyDown}
          onKeyUp={syncCursor}
          onClick={syncCursor}
          onSelect={syncCursor}
          onFocus={(event) => {
            setFocused(true)
            setCursor(event.currentTarget.selectionStart ?? value.length)
          }}
          onBlur={() => setFocused(false)}
          rows={1}
        />

        {notice ? <div className="img-att-notice">{notice}</div> : null}

        <div className="composer-toolbar">
          <div className="composer-toolbar-left">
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
          </div>

          <div className="composer-toolbar-right">
            {running ? null : (
              <span className="composer-meta" title={t('composer.tools')}>
                {t('composer.toolsCount', { count: props.tools.length })}
              </span>
            )}

            {running ? (
              <label className="composer-behavior" title={t('composer.sendAs')}>
                <select
                  value={props.behavior}
                  onChange={(event) => props.onBehaviorChange(event.target.value as QueueBehavior)}
                  aria-label={t('composer.sendAs')}
                >
                  <option value="followUp">{t('composer.followUp')}</option>
                  <option value="steer">{t('composer.steer')}</option>
                </select>
              </label>
            ) : null}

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
