import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import type { DocumentSaveState } from '../document-autosave.js'
import { FileTypeIcon } from './FileTypeIcon.js'
import './DocumentTabs.css'

/** The id of the tab that shows the conversation. */
export const CHAT_TAB = 'chat'

/** One open document behind a tab. */
export interface DocumentTab {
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

export interface DocumentTabsProps {
  tabs: DocumentTab[]
  /** The id of the tab that is on screen. */
  activeId: string
  /** The name of the conversation on the chat tab. */
  chatLabel: string
  onSelect: (id: string) => void
  onClose: (id: string) => void
}

/**
 * The tab bar of the centre column: the conversation on the left, every
 * open document behind a tab of its own.
 */
export function DocumentTabs({
  tabs,
  activeId,
  chatLabel,
  onSelect,
  onClose
}: DocumentTabsProps): React.JSX.Element {
  const t = useNamespace(fileStrings)

  return (
    <div className="doc-tabs" role="tablist" aria-label={t('tabs.label')}>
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
          className={`doc-tab doc-tab-file${activeId === tab.id ? ' active' : ''}`}
        >
          <button
            type="button"
            className="doc-tab-label"
            onClick={() => onSelect(tab.id)}
            title={tab.path}
          >
            <FileTypeIcon extension={tab.extension} />
            <span className="doc-tab-name truncate">{tab.name}</span>
            {tab.status === 'dirty' || tab.status === 'conflict' ? (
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
  )
}
