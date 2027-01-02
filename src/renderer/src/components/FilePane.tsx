import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FileErrorCode, FileNode, Project } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import { runFileAction } from '../file-action-runner.js'
import { isDocumentExtension } from '../document-format.js'
import { DocumentView } from './DocumentView.js'
import { FileContextMenu } from './FileContextMenu.js'
import { FileTypeIcon } from './FileTypeIcon.js'

type Translate = (key: string, vars?: Record<string, string | number>) => string

interface DirState {
  status: 'loading' | 'loaded' | 'error'
  entries: FileNode[]
  error?: FileErrorCode
}

/** What the pane shows in place of the file tree. */
export type FilePaneMode = 'tree' | 'document'

/** A document opened in the pane, tied to the project it came from. */
interface OpenDocument {
  projectId: string
  path: string
}

export interface FilePaneProps {
  project: Project | null
  onCollapse: () => void
  onResizeStart: (event: React.PointerEvent<HTMLDivElement>) => void
  /** Called when the pane switches between the file tree and a document. */
  onModeChange?: (mode: FilePaneMode) => void
}

/**
 * The file name and the extension of a project-relative path. The extension
 * is lowercased and carries no dot, like the one the file listing reports.
 */
function splitDocumentPath(path: string): { name: string; extension: string } {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return {
    name,
    extension: dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

function formatFileMeta(node: FileNode, t: Translate): string {
  const parts: string[] = []
  if (node.size !== undefined) parts.push(formatSize(node.size))
  if (node.extension) parts.push(node.extension.toUpperCase())
  else if (!node.symlink) parts.push(t('kind.file'))
  if (node.symlink) parts.push(t('symlink'))
  return parts.join(' · ')
}

function errorMessage(code: FileErrorCode | undefined, t: Translate): string {
  return t(`error.${code ?? 'unreadable'}`)
}

function FolderIcon(): React.JSX.Element {
  return (
    <svg className="file-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden>
      <path
        d="M1.5 4.2A1.7 1.7 0 0 1 3.2 2.5h2.3c.5 0 1 .2 1.3.6l.6.7h5.4a1.7 1.7 0 0 1 1.7 1.7v6.3a1.7 1.7 0 0 1-1.7 1.7H3.2a1.7 1.7 0 0 1-1.7-1.7Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  )
}

/**
 * The right-hand pane of the workbench: a lazily loaded tree of the current
 * project folder. All filesystem access goes through the main process, which
 * validates every path against the project root.
 */
export function FilePane(props: FilePaneProps): React.JSX.Element {
  const { project, onCollapse, onResizeStart, onModeChange } = props
  const t = useNamespace(fileStrings)
  const projectId = project?.id ?? null

  const [root, setRoot] = useState<DirState>({ status: 'loading', entries: [] })
  const [children, setChildren] = useState<Record<string, DirState>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState<{ projectId: string; node: FileNode; x: number; y: number } | null>(
    null
  )
  const [openDocument, setOpenDocument] = useState<OpenDocument | null>(null)
  const generationRef = useRef(0)

  // A document belongs to the project it was opened from: a document of the
  // previous project is never shown in the new one.
  const activeDocument = useMemo(
    () => (openDocument && openDocument.projectId === projectId ? openDocument : null),
    [openDocument, projectId]
  )
  const documentInfo = useMemo(
    () => (activeDocument ? splitDocumentPath(activeDocument.path) : null),
    [activeDocument]
  )

  const loadRoot = useCallback(async () => {
    const generation = ++generationRef.current
    setChildren({})
    setExpanded(new Set())
    if (!projectId) {
      setRoot({ status: 'loading', entries: [] })
      return
    }
    setRoot({ status: 'loading', entries: [] })
    try {
      const result = await window.agent.listProjectFiles({ projectId, path: '' })
      if (generation !== generationRef.current) return
      if (result.error) {
        setRoot({ status: 'error', entries: [], error: result.error })
      } else {
        setRoot({ status: 'loaded', entries: result.entries })
      }
    } catch {
      if (generation !== generationRef.current) return
      setRoot({ status: 'error', entries: [], error: 'unreadable' })
    }
  }, [projectId])

  const loadChild = useCallback(
    async (dirPath: string, generation: number) => {
      if (!projectId) return
      setChildren((previous) => ({
        ...previous,
        [dirPath]: { status: 'loading', entries: previous[dirPath]?.entries ?? [] }
      }))
      try {
        const result = await window.agent.listProjectFiles({ projectId, path: dirPath })
        if (generation !== generationRef.current) return
        setChildren((previous) => ({
          ...previous,
          [dirPath]: result.error
            ? { status: 'error', entries: [], error: result.error }
            : { status: 'loaded', entries: result.entries }
        }))
      } catch {
        if (generation !== generationRef.current) return
        setChildren((previous) => ({
          ...previous,
          [dirPath]: { status: 'error', entries: [], error: 'unreadable' }
        }))
      }
    },
    [projectId]
  )

  // Reload whenever the current project changes.
  useEffect(() => {
    void loadRoot()
    return () => {
      generationRef.current += 1
    }
  }, [loadRoot])

  // A menu that stays open across a project switch would point at the old
  // project, so close it when the project changes.
  useEffect(() => {
    setMenu(null)
  }, [projectId])

  // A document belongs to the project it was opened from: a project switch
  // closes it and puts the pane back into the file tree.
  useEffect(() => {
    setOpenDocument(null)
    onModeChange?.('tree')
  }, [projectId, onModeChange])

  const refresh = useCallback(() => {
    if (!projectId) return
    const generation = ++generationRef.current
    const openDirs = [...expanded]
    setRoot((previous) => ({ status: 'loading', entries: previous.entries }))
    void (async () => {
      try {
        const result = await window.agent.listProjectFiles({ projectId, path: '' })
        if (generation !== generationRef.current) return
        if (result.error) {
          setRoot({ status: 'error', entries: [], error: result.error })
          setChildren({})
          setExpanded(new Set())
          return
        }
        setRoot({ status: 'loaded', entries: result.entries })
        for (const dir of openDirs) void loadChild(dir, generation)
      } catch {
        if (generation !== generationRef.current) return
        setRoot({ status: 'error', entries: [], error: 'unreadable' })
      }
    })()
  }, [projectId, expanded, loadChild])

  const toggleDir = useCallback(
    (node: FileNode): void => {
      if (!projectId) return
      if (expanded.has(node.path)) {
        setExpanded((previous) => {
          const next = new Set(previous)
          next.delete(node.path)
          return next
        })
        return
      }
      setExpanded((previous) => new Set(previous).add(node.path))
      const existing = children[node.path]
      if (!existing || existing.status === 'error') {
        void loadChild(node.path, generationRef.current)
      }
    },
    [projectId, expanded, children, loadChild]
  )

  const openMenu = useCallback(
    (node: FileNode, event: React.MouseEvent): void => {
      event.preventDefault()
      if (!projectId) return
      setMenu({ projectId, node, x: event.clientX, y: event.clientY })
    },
    [projectId]
  )

  /**
   * Open a row. A text document opens in the pane itself; every other file
   * is handed to the OS default application: the program it is associated
   * with. The main process validates the path before the shell sees it.
   */
  const openNode = useCallback(
    (node: FileNode): void => {
      if (!projectId) return
      if (isDocumentExtension(node.extension ?? '')) {
        setOpenDocument({ projectId, path: node.path })
        onModeChange?.('document')
        return
      }
      runFileAction(window.agent.openWithDefault({ projectId, path: node.path }))
    },
    [projectId, onModeChange]
  )

  /** Leave the document and show the file tree again. */
  const closeDocument = useCallback((): void => {
    setOpenDocument(null)
    onModeChange?.('tree')
  }, [onModeChange])

  /** Hand the open document to the OS default application. */
  const openDocumentWithDefault = useCallback((): void => {
    if (!activeDocument) return
    runFileAction(
      window.agent.openWithDefault({ projectId: activeDocument.projectId, path: activeDocument.path })
    )
  }, [activeDocument])

  const renderEntries = (entries: FileNode[], depth: number): React.ReactNode =>
    entries.map((node) => {
      const indent = 10 + depth * 14
      if (node.kind === 'directory') {
        const isOpen = expanded.has(node.path)
        const child = children[node.path]
        return (
          <div className="file-group" key={node.path}>
            <button
              type="button"
              className={`file-row file-row-dir ${isOpen ? 'open' : ''}`}
              style={{ paddingLeft: indent }}
              onClick={(event) => {
                // The second click of a double click must not collapse the
                // folder again — `detail` counts the clicks of the series.
                if (event.detail > 1) return
                toggleDir(node)
              }}
              onContextMenu={(event) => openMenu(node, event)}
              aria-expanded={isOpen}
              title={node.name}
            >
              <svg
                className={`file-chevron ${isOpen ? 'open' : ''}`}
                width="10"
                height="10"
                viewBox="0 0 12 12"
                aria-hidden
              >
                <path
                  d="M4 2.5 8 6l-4 3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <FolderIcon />
              <span className="file-name truncate">{node.name}</span>
              {node.symlink ? <span className="file-tag">{t('symlink')}</span> : null}
              {isOpen && child?.status === 'loaded' ? (
                <span className="file-meta">
                  {child.entries.length === 1
                    ? t('countOne')
                    : t('count', { count: child.entries.length })}
                </span>
              ) : null}
            </button>
            {isOpen ? (
              <div className="file-children">
                {child?.status === 'loading' ? (
                  <div className="file-state" style={{ paddingLeft: indent + 24 }}>
                    {t('loading')}
                  </div>
                ) : null}
                {child?.status === 'error' ? (
                  <div className="file-state error" style={{ paddingLeft: indent + 24 }}>
                    <span>{errorMessage(child.error, t)}</span>
                    <button
                      type="button"
                      className="file-retry"
                      onClick={() => void loadChild(node.path, generationRef.current)}
                    >
                      {t('retry')}
                    </button>
                  </div>
                ) : null}
                {child?.status === 'loaded' ? (
                  child.entries.length === 0 ? (
                    <div className="file-state" style={{ paddingLeft: indent + 24 }}>
                      {t('empty')}
                    </div>
                  ) : (
                    renderEntries(child.entries, depth + 1)
                  )
                ) : null}
              </div>
            ) : null}
          </div>
        )
      }

      return (
        <button
          type="button"
          className="file-row file-row-file"
          key={node.path}
          style={{ paddingLeft: indent }}
          onDoubleClick={() => openNode(node)}
          onKeyDown={(event) => {
            // The keyboard equivalent of the double click. `preventDefault`
            // stops the button from also raising a click.
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            openNode(node)
          }}
          onContextMenu={(event) => openMenu(node, event)}
          title={
            isDocumentExtension(node.extension ?? '')
              ? node.name
              : `${node.name} · ${t('hint.openDefault')}`
          }
        >
          <span className="file-chevron-spacer" />
          <FileTypeIcon extension={node.extension} />
          <span className="file-name truncate">{node.name}</span>
          <span className="file-meta">{formatFileMeta(node, t)}</span>
        </button>
      )
    })

  const rootErrorText = project?.missing && root.error === 'not_found'
    ? t('missingProject')
    : errorMessage(root.error, t)

  return (
    <aside className="file-pane" aria-label={t('title')}>
      <div
        className="file-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('resize')}
        title={t('resize')}
        onPointerDown={onResizeStart}
      />
      <header className="file-pane-head">
        <div className="file-pane-title-wrap">
          <span className="file-pane-title">{t('title')}</span>
          {project ? (
            <span className="file-pane-project truncate" title={project.path}>
              {project.name}
            </span>
          ) : null}
        </div>
        <div className="file-pane-actions">
          <button
            type="button"
            className="icon-button"
            onClick={refresh}
            disabled={!project}
            title={t('refresh')}
            aria-label={t('refresh')}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
              <path
                d="M13 8a5 5 0 1 1-1.5-3.6M13 2.8v2.8h-2.8"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={onCollapse}
            title={t('collapse')}
            aria-label={t('collapse')}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
              <path
                d="M6 3.5 10.5 8 6 12.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </header>

      <div className={`file-pane-body${activeDocument ? ' file-pane-body-document' : ''}`}>
        {activeDocument && documentInfo ? (
          <DocumentView
            projectId={activeDocument.projectId}
            path={activeDocument.path}
            name={documentInfo.name}
            extension={documentInfo.extension}
            onBack={closeDocument}
            onOpenDefault={openDocumentWithDefault}
          />
        ) : !project ? (
          <div className="file-pane-placeholder">{t('noProject')}</div>
        ) : root.status === 'loading' && root.entries.length === 0 ? (
          <div className="file-pane-placeholder">{t('loading')}</div>
        ) : root.status === 'error' ? (
          <div className="file-pane-error">
            <span>{rootErrorText}</span>
            <button type="button" className="file-retry" onClick={refresh}>
              {t('retry')}
            </button>
          </div>
        ) : root.entries.length === 0 ? (
          <div className="file-pane-placeholder">{t('empty')}</div>
        ) : (
          <div className="file-tree">{renderEntries(root.entries, 0)}</div>
        )}
      </div>

      {menu && project && menu.projectId === project.id ? (
        <FileContextMenu
          key={menu.node.path}
          projectId={project.id}
          node={menu.node}
          position={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </aside>
  )
}
