import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FileNode, FilePathResult } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import './FileContextMenu.css'

export interface FileContextMenuProps {
  projectId: string
  node: FileNode
  /** Where the menu should appear, in viewport coordinates. */
  position: { x: number; y: number }
  onClose: () => void
}

interface MenuItem {
  id: string
  label: string
  run: () => void
}

/**
 * Run one file action in the main process. The renderer shows no toast, so a
 * failure — a file that vanished between the listing and the right-click,
 * for example — is only logged.
 */
function runAction(action: Promise<FilePathResult>): void {
  void action
    .then((result) => {
      if (!result.ok) console.warn('[file-menu]', result.error ?? 'unknown')
    })
    .catch((error: unknown) => {
      console.warn('[file-menu]', error)
    })
}

/**
 * The right-click menu of one file pane row. It is drawn by the renderer so
 * it can follow the app theme and the UI language; every action itself is
 * executed by the main process, which validates the path first.
 */
export function FileContextMenu(props: FileContextMenuProps): React.JSX.Element {
  const { projectId, node, position, onClose } = props
  const t = useNamespace(fileStrings)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [coords, setCoords] = useState(position)
  const [activeIndex, setActiveIndex] = useState(-1)
  const positionRef = useRef(position)

  const items: MenuItem[] = useMemo(() => {
    const list: MenuItem[] = []
    if (node.kind === 'file') {
      list.push({
        id: 'reveal',
        label: t('menu.reveal'),
        run: () => runAction(window.agent.showInFolder({ projectId, path: node.path }))
      })
      list.push({
        id: 'openDefault',
        label: t('menu.openDefault'),
        run: () => runAction(window.agent.openWithDefault({ projectId, path: node.path }))
      })
    } else {
      list.push({
        id: 'openFolder',
        label: t('menu.openFolder'),
        run: () => runAction(window.agent.showInFolder({ projectId, path: node.path }))
      })
    }
    list.push({
      id: 'copyAbsolute',
      label: t('menu.copyAbsolute'),
      run: () => runAction(window.agent.copyPath({ projectId, path: node.path, form: 'absolute' }))
    })
    list.push({
      id: 'copyRelative',
      label: t('menu.copyRelative'),
      run: () => runAction(window.agent.copyPath({ projectId, path: node.path, form: 'relative' }))
    })
    return list
  }, [projectId, node.kind, node.path, t])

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
      <div className="file-context-menu-title">{node.name}</div>
      {items.map((item, index) => (
        <button
          type="button"
          key={item.id}
          role="menuitem"
          className={`file-context-menu-item ${index === activeIndex ? 'selected' : ''}`}
          onClick={() => {
            item.run()
            onClose()
          }}
          onMouseEnter={() => setActiveIndex(index)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
