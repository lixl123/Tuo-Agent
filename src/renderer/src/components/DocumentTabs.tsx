import { useEffect, useRef, useState } from 'react'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import type { DocumentSaveState } from '../document-autosave.js'
import { FileTypeIcon } from './FileTypeIcon.js'
import './DocumentTabs.css'

/** The id of the tab that shows the conversation. */
export const CHAT_TAB = 'chat'

/** One open document behind a tab. */
export interface DocumentTab {
  kind: 'document'
  /** The project and the path of the document: unique in the app. */
  id: string
  projectId: string
  /** Project-relative path of the document. */
  path: string
  /** File name shown on the tab. */
  name: string
  /** Extension without the dot, lowercased. */
  extension: string
  /** The save state of the document, shown as a dot on the tab. */
  status: DocumentSaveState['status']
}

/** One terminal shell behind a tab. */
export interface TerminalTab {
  kind: 'terminal'
  /** The id of the tab, unique in the app. */
  id: string
  /** The id of the shell process in the main process. */
  sessionId: string
  projectId: string
  /** The shell shown on the tab (zsh, bash, …). */
  name: string
}

/** Everything that can sit behind a tab besides the conversation. */
export type OpenTab = DocumentTab | TerminalTab

export interface DocumentTabsProps {
  tabs: OpenTab[]
  /** The id of the tab that is on screen. */
  activeId: string
  /** The name of the conversation on the chat tab. */
  chatLabel: string
  onSelect: (id: string) => void
  onClose: (id: string) => void
  /** The "+" menu: open a new conversation. */
  onAddConversation: () => void
  /** The "+" menu: open a terminal shell in the project folder. */
  onAddTerminal: () => void
  /** False when there is no project to add a tab to. */
  canAdd: boolean
}

/**
 * The tab bar of the centre column: the conversation on the left, every
 * open document and terminal shell behind a tab of its own, and a "+" menu
 * at the far right to add a conversation or a terminal.
 */
export function DocumentTabs({
  tabs,
  activeId,
  chatLabel,
  onSelect,
  onClose,
  onAddConversation,
  onAddTerminal,
  canAdd
}: DocumentTabsProps): React.JSX.Element {
  const t = useNamespace(fileStrings)
  const [addOpen, setAddOpen] = useState(false)
  const addRef = useRef<HTMLDivElement | null>(null)

  // A click outside the "+" menu or Escape closes it.
  useEffect(() => {
    if (!addOpen) return
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target
      if (target instanceof Node && addRef.current?.contains(target)) return
      setAddOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setAddOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [addOpen])

  return (
    <div className="doc-tabs">
      <div className="doc-tab-list" role="tablist" aria-label={t('tabs.label')}>
        <button
          type="button"
          role="tab"
          aria-selected={activeId === CHAT_TAB}
          className={`doc-tab doc-tab-chat${activeId === CHAT_TAB ? ' active' : ''}`}
          onClick={() => onSelect(CHAT_TAB)}
          title={chatLabel}
        >
          <svg className="doc-tab-icon" width="13" height="13" viewBox="0 0 16 16" aria-hidden>
            <path
              d="M2.6 3.4h10.8v7.2H7.4L4 13.2v-2.6H2.6z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </svg>
          <span className="doc-tab-name truncate">{chatLabel}</span>
        </button>

        {tabs.map((tab) => (
          <div
            key={tab.id}
            role="tab"
            aria-selected={activeId === tab.id}
            className={`doc-tab doc-tab-file${tab.kind === 'terminal' ? ' doc-tab-terminal' : ''}${
              activeId === tab.id ? ' active' : ''
            }`}
          >
            <button
              type="button"
              className="doc-tab-label"
              onClick={() => onSelect(tab.id)}
              title={tab.kind === 'document' ? tab.path : `${t('tabs.terminal')} · ${tab.name}`}
            >
              {tab.kind === 'document' ? (
                <FileTypeIcon extension={tab.extension} />
              ) : (
                <FileTypeIcon extension="sh" />
              )}
              <span className="doc-tab-name truncate">{tab.name}</span>
              {tab.kind === 'document' && (tab.status === 'dirty' || tab.status === 'conflict') ? (
                <span className="doc-tab-dot" title={t('tabs.unsaved')} />
              ) : null}
            </button>
            <button
              type="button"
              className="doc-tab-close"
              onClick={() => onClose(tab.id)}
              title={t('tabs.close')}
              aria-label={t('tabs.close')}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="doc-tab-add-wrap" ref={addRef}>
        <button
          type="button"
          className="doc-tab-add"
          onClick={() => setAddOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={addOpen}
          aria-label={t('tabs.add')}
          title={t('tabs.add')}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden>
            <path
              d="M8 3v10M3 8h10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>

        {addOpen ? (
          <div className="doc-tab-add-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              className="doc-tab-add-item"
              disabled={!canAdd}
              onClick={() => {
                setAddOpen(false)
                onAddConversation()
              }}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M2.6 3.4h10.8v7.2H7.4L4 13.2v-2.6H2.6z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{t('tabs.newConversation')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="doc-tab-add-item"
              disabled={!canAdd}
              onClick={() => {
                setAddOpen(false)
                onAddTerminal()
              }}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden>
                <path
                  d="M3.2 4.3 6.8 8l-3.6 3.7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M8.4 11.7h4.4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                />
              </svg>
              <span>{t('tabs.newTerminal')}</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
