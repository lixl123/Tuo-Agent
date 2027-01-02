import { useCallback, useEffect, useRef, useState } from 'react'
import type { FileErrorCode, FileNode, Project } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import { runFileAction } from '../file-action-runner.js'
import { isDocumentFile } from '../document-format.js'
import { FileContextMenu } from './FileContextMenu.js'
import { FileTypeIcon } from './FileTypeIcon.js'

type Translate = (key: string, vars?: Record<string, string | number>) => string

interface DirState {
  status: 'loading' | 'loaded' | 'error'
  entries: FileNode[]
  error?: FileErrorCode
}

interface SearchState {
  status: 'idle' | 'loading' | 'loaded' | 'error'
  query: string
  entries: FileNode[]
  truncated: boolean
  error?: FileErrorCode
}

interface CreateState {
  kind: 'file' | 'directory'
  directoryPath: string
  name: string
  error?: FileErrorCode
  busy?: boolean
}

interface MenuState {
  projectId: string
  node: FileNode | null
  directoryPath: string
  x: number
  y: number
}

export interface FilePaneProps {
  project: Project | null
  onCollapse: () => void
  onResizeStart: (event: React.PointerEvent<HTMLDivElement>) => void
  /** Called when a document of the tree is opened in the centre column. */
  onOpenDocument?: (document: { path: string; name: string; extension: string }) => void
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

function parentPath(relativePath: string): string {
  const slash = relativePath.lastIndexOf('/')
  return slash >= 0 ? relativePath.slice(0, slash) : ''
}

/** `src/nested` → `['src', 'src/nested']`, so every ancestor can be expanded. */
function ancestorPaths(dirPath: string): string[] {
  if (!dirPath) return []
  const parts = dirPath.split('/').filter(Boolean)
  const result: string[] = []
  let current = ''
  for (const part of parts) {
    current = current ? `${current}/${part}` : part
    result.push(current)
  }
  return result
}

function directoryForNode(node: FileNode | null): string {
  if (!node) return ''
  return node.kind === 'directory' ? node.path : parentPath(node.path)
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

function SearchIcon(): React.JSX.Element {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
      <circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="m10.2 10.2 3.1 3.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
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
  const { project, onCollapse, onResizeStart, onOpenDocument } = props
  const t = useNamespace(fileStrings)
  const projectId = project?.id ?? null

  const [root, setRoot] = useState<DirState>({ status: 'loading', entries: [] })
  const [children, setChildren] = useState<Record<string, DirState>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [search, setSearch] = useState<SearchState>({
    status: 'idle',
    query: '',
    entries: [],
    truncated: false
  })
  const [create, setCreate] = useState<CreateState | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const generationRef = useRef(0)
  const searchSeqRef = useRef(0)

  // The latest callback, so an effect that has to run on a project change
  // alone does not depend on the identity of the callback.
  const onOpenDocumentRef = useRef(onOpenDocument)
  useEffect(() => {
    onOpenDocumentRef.current = onOpenDocument
  }, [onOpenDocument])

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
    searchSeqRef.current += 1
    setSearchQuery('')
    setSearch({ status: 'idle', query: '', entries: [], truncated: false })
    setCreate(null)
    setMenu(null)
    void loadRoot()
    return () => {
      generationRef.current += 1
    }
  }, [loadRoot])

  const refresh = useCallback(
    (extraOpenDirs: string[] = []) => {
      if (!projectId) return
      setReloadTick((tick) => tick + 1)
      const generation = ++generationRef.current
      const openDirs = [...new Set([...expanded, ...extraOpenDirs])]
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
    },
    [projectId, expanded, loadChild]
  )

  // The file pane search is a bounded main-process walk, debounced so each
  // keystroke does not start a fresh walk. Stale answers are dropped.
  useEffect(() => {
    const trimmed = searchQuery.trim()
    if (!projectId || !trimmed) {
      setSearch({ status: 'idle', query: '', entries: [], truncated: false })
      return
    }
    const seq = ++searchSeqRef.current
    setSearch((previous) => ({
      status: 'loading',
      query: trimmed,
      entries: previous.query === trimmed ? previous.entries : [],
      truncated: false
    }))
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await window.agent.searchProjectFiles({
            projectId,
            query: trimmed,
            limit: 200,
            includeDirectories: true
          })
          if (seq !== searchSeqRef.current) return
          if (result.error) {
            setSearch({
              status: 'error',
              query: trimmed,
              entries: [],
              truncated: false,
              error: result.error
            })
          } else {
            setSearch({
              status: 'loaded',
              query: trimmed,
              entries: result.entries,
              truncated: result.truncated
            })
          }
        } catch {
          if (seq !== searchSeqRef.current) return
          setSearch({
            status: 'error',
            query: trimmed,
            entries: [],
            truncated: false,
            error: 'unreadable'
          })
        }
      })()
    }, 150)
    return () => clearTimeout(timer)
  }, [projectId, searchQuery, reloadTick])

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
    (node: FileNode | null, directoryPath: string, event: React.MouseEvent): void => {
      event.preventDefault()
      if (!projectId) return
      setMenu({ projectId, node, directoryPath, x: event.clientX, y: event.clientY })
    },
    [projectId]
  )

  const revealDirectory = useCallback(
    (dirPath: string): void => {
      setSearchQuery('')
      const dirs = ancestorPaths(dirPath)
      if (dirs.length > 0) {
        setExpanded((previous) => {
          const next = new Set(previous)
          for (const dir of dirs) next.add(dir)
          return next
        })
      }
      refresh(dirs)
    },
    [refresh]
  )

  /**
   * Open a row. A text document opens in the centre column, behind a tab of
   * its own; every other file is handed to the OS default application: the
   * program it is associated with. The main process validates the path
   * before the shell sees it.
   */
  const openNode = useCallback(
    (node: FileNode): void => {
      if (!projectId) return
      if (isDocumentFile(node.name, node.extension ?? '')) {
        onOpenDocumentRef.current?.({
          path: node.path,
          name: node.name,
          extension: node.extension ?? ''
        })
        return
      }
      runFileAction(window.agent.openWithDefault({ projectId, path: node.path }))
    },
    [projectId]
  )

  const startCreate = useCallback(
    (kind: 'file' | 'directory', directoryPath: string): void => {
      setCreate({ kind, directoryPath, name: '' })
    },
    []
  )

  const submitCreate = useCallback(async (): Promise<void> => {
    if (!projectId || !create || create.busy) return
    const name = create.name.trim()
    if (!name) {
      setCreate((previous) => (previous ? { ...previous, error: 'invalid_name' } : previous))
      return
    }
    setCreate((previous) => (previous ? { ...previous, busy: true, error: undefined } : previous))
    try {
      const result = await window.agent.createProjectEntry({
        projectId,
        path: create.directoryPath,
        name,
        kind: create.kind
      })
      if (!result.ok) {
        setCreate((previous) =>
          previous
            ? { ...previous, busy: false, error: result.error ?? 'unreadable' }
            : previous
        )
        return
      }
      const dirs = ancestorPaths(create.directoryPath)
      setCreate(null)
      setSearchQuery('')
      if (dirs.length > 0) {
        setExpanded((previous) => {
          const next = new Set(previous)
          for (const dir of dirs) next.add(dir)
          return next
        })
      }
      refresh(dirs)
    } catch {
      setCreate((previous) =>
        previous ? { ...previous, busy: false, error: 'unreadable' } : previous
      )
    }
  }, [projectId, create, refresh])

  const cancelCreate = useCallback((): void => setCreate(null), [])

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
              onContextMenu={(event) => openMenu(node, directoryForNode(node), event)}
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
          onContextMenu={(event) => openMenu(node, directoryForNode(node), event)}
          title={
            isDocumentFile(node.name, node.extension ?? '')
              ? `${node.name} · ${t('hint.openDocument')}`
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

  const renderSearchResults = (): React.ReactNode => {
    if (search.status === 'loading' && search.entries.length === 0) {
      return <div className="file-pane-placeholder">{t('search.loading')}</div>
    }
    if (search.status === 'error') {
      return (
        <div className="file-pane-error">
          <span>{errorMessage(search.error, t)}</span>
          <button
            type="button"
            className="file-retry"
            onClick={() => setReloadTick((tick) => tick + 1)}
          >
            {t('retry')}
          </button>
        </div>
      )
    }
    if (search.entries.length === 0) {
      return <div className="file-pane-placeholder">{t('search.empty')}</div>
    }
    return (
      <>
        <div className="file-tree">
          {search.entries.map((node) => {
            const isDirectory = node.kind === 'directory'
            return (
              <button
                type="button"
                className="file-row file-search-row"
                key={node.path}
                style={{ paddingLeft: 10 }}
                onClick={
                  isDirectory
                    ? () => revealDirectory(node.path)
                    : undefined
                }
                onDoubleClick={isDirectory ? undefined : () => openNode(node)}
                onKeyDown={
                  isDirectory
                    ? undefined
                    : (event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return
                        event.preventDefault()
                        openNode(node)
                      }
                }
                onContextMenu={(event) => openMenu(node, directoryForNode(node), event)}
                title={
                  isDirectory
                    ? `${node.path} · ${t('hint.revealFolder')}`
                    : isDocumentFile(node.name, node.extension ?? '')
                      ? `${node.path} · ${t('hint.openDocument')}`
                      : `${node.path} · ${t('hint.openDefault')}`
                }
              >
                <span className="file-chevron-spacer" />
                {isDirectory ? <FolderIcon /> : <FileTypeIcon extension={node.extension} />}
                <span className="file-name truncate">{node.name}</span>
                {node.path !== node.name ? (
                  <span className="file-meta truncate">{node.path}</span>
                ) : null}
              </button>
            )
          })}
        </div>
        {search.truncated ? (
          <div className="file-search-note">{t('search.truncated')}</div>
        ) : null}
      </>
    )
  }

  const rootErrorText = project?.missing && root.error === 'not_found'
    ? t('missingProject')
    : errorMessage(root.error, t)

  const searching = searchQuery.trim().length > 0
  const createExtension = create?.kind === 'file' && create.name.lastIndexOf('.') > 0
    ? create.name.slice(create.name.lastIndexOf('.') + 1).toLowerCase()
    : undefined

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
            onClick={() => refresh()}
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

      <div className="file-search">
        <span className="file-search-icon">
          <SearchIcon />
        </span>
        <input
          className="file-search-input"
          type="search"
          value={searchQuery}
          disabled={!project}
          placeholder={t('search.placeholder')}
          aria-label={t('search.placeholder')}
          onChange={(event) => setSearchQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && searchQuery) {
              event.preventDefault()
              setSearchQuery('')
            }
          }}
        />
        {searchQuery ? (
          <button
            type="button"
            className="icon-button small file-search-clear"
            onClick={() => setSearchQuery('')}
            title={t('search.clear')}
            aria-label={t('search.clear')}
          >
            <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden>
              <path
                d="m2.5 2.5 7 7m0-7-7 7"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : null}
      </div>

      {project && create ? (
        <form
          className="file-create"
          onSubmit={(event) => {
            event.preventDefault()
            void submitCreate()
          }}
        >
          <div className="file-create-row">
            {create.kind === 'directory' ? (
              <FolderIcon />
            ) : (
              <FileTypeIcon extension={createExtension} />
            )}
            <input
              className="inline-edit file-create-input"
              value={create.name}
              autoFocus
              disabled={create.busy}
              placeholder={`${
                create.kind === 'directory'
                  ? t('create.folderPlaceholder')
                  : t('create.filePlaceholder')
              }${create.directoryPath ? ` · ${create.directoryPath}` : ''}`}
              aria-label={
                create.kind === 'directory'
                  ? t('create.folderPlaceholder')
                  : t('create.filePlaceholder')
              }
              onChange={(event) =>
                setCreate((previous) =>
                  previous ? { ...previous, name: event.target.value, error: undefined } : previous
                )
              }
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  cancelCreate()
                }
              }}
            />
            <button
              type="submit"
              className="icon-button small"
              disabled={create.busy || !create.name.trim()}
              title={t('create.confirm')}
              aria-label={t('create.confirm')}
            >
              <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
                <path
                  d="m2.5 6.4 2.4 2.4 4.6-5.4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              className="icon-button small"
              disabled={create.busy}
              onClick={cancelCreate}
              title={t('create.cancel')}
              aria-label={t('create.cancel')}
            >
              <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden>
                <path
                  d="m2.5 2.5 7 7m0-7-7 7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
          {create.error ? (
            <div className="file-create-error">{errorMessage(create.error, t)}</div>
          ) : null}
        </form>
      ) : null}

      <div
        className="file-pane-body"
        onContextMenu={(event) => {
          if (event.defaultPrevented) return
          if ((event.target as HTMLElement).closest('.file-row')) return
          openMenu(null, '', event)
        }}
      >
        {!project ? (
          <div className="file-pane-placeholder">{t('noProject')}</div>
        ) : searching ? (
          renderSearchResults()
        ) : root.status === 'loading' && root.entries.length === 0 ? (
          <div className="file-pane-placeholder">{t('loading')}</div>
        ) : root.status === 'error' ? (
          <div className="file-pane-error">
            <span>{rootErrorText}</span>
            <button type="button" className="file-retry" onClick={() => refresh()}>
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
          key={`${menu.node?.path ?? '__root__'}:${menu.directoryPath}`}
          projectId={project.id}
          node={menu.node}
          directoryPath={menu.directoryPath}
          position={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          onCreate={startCreate}
        />
      ) : null}
    </aside>
  )
}
