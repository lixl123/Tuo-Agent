export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'error'

export interface DocumentSaveState {
  status: SaveStatus
  /** The text in the editor right now. */
  text: string
  /** The text as it was last read from or written to disk. */
  baseline: string
  /** The mtime of the file as last read or written. */
  modifiedAt?: string
  /** The size in bytes of the file as last read or written. */
  size?: number
  /** Whether the file starts with a UTF-8 BOM. */
  bom: boolean
  /** The dominant line ending of the file. */
  eol: '\n' | '\r\n'
  /** The error code of the last failed save. */
  error?: string
}

export type DocumentSaveAction =
  | {
      type: 'loaded'
      text: string
      baseline: string
      modifiedAt: string
      size: number
      bom: boolean
      eol: '\n' | '\r\n'
    }
  | { type: 'edited'; text: string }
  | { type: 'save-started' }
  | { type: 'save-succeeded'; modifiedAt: string; size: number }
  | { type: 'save-conflict' }
  | { type: 'save-failed'; error: string }
  | { type: 'reloaded'; text: string; baseline: string; modifiedAt: string; size: number }

/**
 * Reduce a document action into the next save state.
 *
 * Loading or reloading a file starts idle with the text on disk as the
 * baseline; editing marks the document dirty until a save succeeds. A
 * conflict or a failure keeps the pending changes so the user can decide
 * what to do with them.
 */
export function documentSaveReducer(
  state: DocumentSaveState,
  action: DocumentSaveAction
): DocumentSaveState {
  switch (action.type) {
    case 'loaded':
      return {
        status: 'idle',
        text: action.text,
        baseline: action.baseline,
        modifiedAt: action.modifiedAt,
        size: action.size,
        bom: action.bom,
        eol: action.eol,
        error: undefined
      }
    case 'reloaded':
      return {
        status: 'idle',
        text: action.text,
        baseline: action.baseline,
        modifiedAt: action.modifiedAt,
        size: action.size,
        bom: state.bom,
        eol: state.eol,
        error: undefined
      }
    case 'edited':
      return {
        ...state,
        status: action.text === state.baseline ? 'idle' : 'dirty',
        text: action.text,
        error: undefined
      }
    case 'save-started':
      return { ...state, status: 'saving' }
    case 'save-succeeded':
      return {
        ...state,
        status: 'saved',
        baseline: state.text,
        modifiedAt: action.modifiedAt,
        size: action.size,
        error: undefined
      }
    case 'save-conflict':
      return { ...state, status: 'conflict' }
    case 'save-failed':
      return { ...state, status: 'error', error: action.error }
  }
}

/** True when the editor holds text that is not on disk yet. */
export function hasPendingChanges(state: DocumentSaveState): boolean {
  return state.text !== state.baseline
}
