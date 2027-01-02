import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FileNode } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import { runFileAction } from '../file-action-runner.js'
import './FileContextMenu.css'

export interface FileContextMenuProps {
  projectId: string
  /** The row that was right-clicked; `null` for the empty area of the pane. */
  node: FileNode | null
  /** Folder the "new file" / "new folder" actions create inside. */
  directoryPath: string
  /** Where the menu should appear, in viewport coordinates. */
  position: { x: number; y: number }
  onClose: () => void
  /** Called when a new file or folder should be created in `directoryPath`. */
  onCreate?: (kind: 'file' | 'directory', directoryPath: string) => void
}

type MenuIcon =
  | 'newFile'
  | 'newFolder'
  | 'folder'
  | 'openDefault'
  | 'copy'

interface MenuItem {
  id: string
  label: string
  icon: MenuIcon
  run: () => void
  separatorBefore?: boolean
}

const ICON_PATHS: Record<MenuIcon, React.ReactNode> = {
  newFile: (
    <>
      <path d="M3.5 2.2h5.4l3.6 3.6v8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1Z" />
      <path d="M8.9 2.2v3.6h3.6" />
      <path d="M8 8v3.6M6.2 9.8h3.6" />
    </>
  ),
  newFolder: (
    <>
      <path d="M1.7 4.3A1.7 1.7 0 0 1 3.4 2.6h2.2c.5 0 1 .2 1.3.6l.6.7h5.1a1.7 1.7 0 0 1 1.7 1.7v6a1.7 1.7 0 0 1-1.7 1.7H3.4a1.7 1.7 0 0 1-1.7-1.7Z" />
      <path d="M8 7.4v3.4M6.3 9.1h3.4" />
    </>
  ),
  folder: (
    <path d="M1.7 4.3A1.7 1.7 0 0 1 3.4 2.6h2.2c.5 0 1 .2 1.3.6l.6.7h5.1a1.7 1.7 0 0 1 1.7 1.7v6a1.7 1.7 0 0 1-1.7 1.7H3.4a1.7 1.7 0 0 1-1.7-1.7Z" />
  ),
  openDefault: (
    <>
      <path d="M6.4 3.6H3.3a1 1 0 0 0-1 1v8.1a1 1 0 0 0 1 1h8.1a1 1 0 0 0 1-1V9.6" />
      <path d="M9.2 2.6h4.2v4.2" />
      <path d="M13.4 2.6 7.6 8.4" />
    </>
  ),
  copy: (
    <>
      <rect x="5.4" y="5.1" width="7.3" height="8" rx="1.2" />
      <path d="M3.5 10.9h-.4a1 1 0 0 1-1-1V3.4a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.4" />
    </>
  )
}

function MenuGlyph({ icon }: { icon: MenuIcon }): React.JSX.Element {
  return (
    <svg
      className="file-menu-icon"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {ICON_PATHS[icon]}
    </svg>
  )
}

/**
 * The right-click menu of one file pane row (or of the empty pane area). It
 * is drawn by the renderer so it can follow the app theme and the UI
 * language; every action itself is executed by the main process, which
 * validates the path first.
 */
export function FileContextMenu(props: FileContextMenuProps): React.JSX.Element {
  const { projectId, node, directoryPath, position, onClose, onCreate } = props
  const t = useNamespace(fileStrings)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [coords, setCoords] = useState(position)
  const [activeIndex, setActiveIndex] = useState(-1)
  const positionRef = useRef(position)

  const items: MenuItem[] = useMemo(() => {
    const list: MenuItem[] = []

    if (onCreate) {
      list.push({
        id: 'createFile',
        label: t('menu.createFile'),
        icon: 'newFile',
        run: () => onCreate('file', directoryPath)
      })
      list.push({
        id: 'createFolder',
        label: t('menu.createFolder'),
        icon: 'newFolder',
        run: () => onCreate('directory', directoryPath)
      })
    }

    if (node?.kind === 'file') {
      list.push({
        id: 'reveal',
        label: t('menu.reveal'),
        icon: 'folder',
        separatorBefore: list.length > 0,
        run: () => runFileAction(window.agent.showInFolder({ projectId, path: node.path }))
      })
      list.push({
        id: 'openDefault',
        label: t('menu.openDefault'),
        icon: 'openDefault',
        run: () => runFileAction(window.agent.openWithDefault({ projectId, path: node.path }))
      })
    } else if (node?.kind === 'directory') {
      list.push({
        id: 'openFolder',
        label: t('menu.openFolder'),
        icon: 'folder',
        separatorBefore: list.length > 0,
        run: () => runFileAction(window.agent.showInFolder({ projectId, path: node.path }))
      })
    }

    if (node) {
      list.push({
        id: 'copyAbsolute',
        label: t('menu.copyAbsolute'),
        icon: 'copy',
        separatorBefore: list.length > 0,
        run: () =>
          runFileAction(window.agent.copyPath({ projectId, path: node.path, form: 'absolute' }))
      })
      list.push({
        id: 'copyRelative',
        label: t('menu.copyRelative'),
        icon: 'copy',
        run: () =>
          runFileAction(window.agent.copyPath({ projectId, path: node.path, form: 'relative' }))
      })
    }

    return list
  }, [projectId, node, directoryPath, t, onCreate])

  // Keep the menu inside the viewport when it is opened near an edge.
  const clampToViewport = useCallback((): void => {
    const element = menuRef.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    const next = {
      x: Math.max(8, Math.min(positionRef.current.x, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(positionRef.current.y, window.innerHeight - rect.height - 8))
    }
    // Only a real change updates the state, so a re-render of the parent
    // does not trigger another render of the menu.
    setCoords((previous) => (previous.x === next.x && previous.y === next.y ? previous : next))
  }, [])

  const { x, y } = position
  useLayoutEffect(() => {
    positionRef.current = { x, y }
    clampToViewport()
  }, [x, y, clampToViewport])

  // A resized window can leave the menu outside of it, so clamp it again.
  useEffect(() => {
    window.addEventListener('resize', clampToViewport)
    return () => window.removeEventListener('resize', clampToViewport)
  }, [clampToViewport])

  // Close on Escape, on a click outside the menu, on scroll and on blur. The
  // key handler runs in the capture phase and stops the event, so the
  // composer does not also react to the arrow keys while the menu is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((index) => (index + 1) % items.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        // With nothing highlighted, "up" starts at the last item.
        setActiveIndex((index) =>
          index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length
        )
        return
      }
      if (event.key === 'Enter' && activeIndex >= 0) {
        event.preventDefault()
        event.stopPropagation()
        items[activeIndex]?.run()
        onClose()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) onClose()
    }
    const onBlur = (): void => onClose()
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [items, activeIndex, onClose])

  // Scroll inside the file pane moves the row under the menu, so close it.
  useEffect(() => {
    const scroller = menuRef.current?.closest('.file-pane')?.querySelector('.file-pane-body')
    if (!scroller) return
    scroller.addEventListener('scroll', onClose)
    return () => scroller.removeEventListener('scroll', onClose)
  }, [onClose])

  return (
    <div
      className="file-context-menu"
      ref={menuRef}
      role="menu"
      aria-label={t('menu.title')}
      style={{ left: `${coords.x}px`, top: `${coords.y}px` }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="file-context-menu-title">
        {node ? node.name : directoryPath ? `${t('menu.root')} · ${directoryPath}` : t('menu.root')}
      </div>
      {items.map((item, index) => (
        <div key={item.id}>
          {item.separatorBefore ? <div className="file-context-menu-sep" /> : null}
          <button
            type="button"
            role="menuitem"
            className={`file-context-menu-item ${index === activeIndex ? 'selected' : ''}`}
            onClick={() => {
              item.run()
              onClose()
            }}
            onMouseEnter={() => setActiveIndex(index)}
          >
            <MenuGlyph icon={item.icon} />
            <span>{item.label}</span>
          </button>
        </div>
      ))}
    </div>
  )
}
