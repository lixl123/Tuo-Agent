import type { FileErrorCode } from '../../shared/protocol.js'

export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'error'

export interface DocumentSaveState {
  status: SaveStatus
  /** The text in the editor right now. */
  text: string
  /** The text as it was last read from or written to disk. */
  baseline: string
  /** The text handed to the write that is currently in flight. */
  pendingText?: string
  /** The mtime of the file as last read or written. */
  modifiedAt?: string
  /** The size in bytes of the file as last read or written. */
  size?: number
  /** Whether the file starts with a UTF-8 BOM. */
  bom: boolean
  /** The dominant line ending of the file. */
  eol: '\n' | '\r\n'
  /** The error code of the last failed save. */
  error?: FileErrorCode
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
  | { type: 'save-started'; text: string }
  | { type: 'save-succeeded'; text: string; modifiedAt: string; size: number }
  | { type: 'save-conflict' }
  | { type: 'save-failed'; error: FileErrorCode }
  | { type: 'reloaded'; text: string; baseline: string; modifiedAt: string; size: number }

/**
 * Reduce a document action into the next save state.
 *
 * Loading or reloading a file starts idle with the text on disk as the
 * baseline; editing marks the document dirty until a save succeeds. A
 * conflict or a failure keeps the pending changes so the user can decide
 * what to do with them.
 *
 * A save reports the text that was actually written, not the text the editor
 * holds when the write returns: text typed while the write was in flight is
 * not on disk yet, so the baseline becomes the written text and the document
 * stays dirty until the next save.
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
        pendingText: undefined,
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
        pendingText: undefined,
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
      return { ...state, status: 'saving', pendingText: action.text }
    case 'save-succeeded':
      return {
        ...state,
        status: state.text === action.text ? 'saved' : 'dirty',
        baseline: action.text,
        pendingText: undefined,
        modifiedAt: action.modifiedAt,
        size: action.size,
        error: undefined
      }
    case 'save-conflict':
      return { ...state, status: 'conflict', pendingText: undefined }
    case 'save-failed':
      return { ...state, status: 'error', pendingText: undefined, error: action.error }
  }
}

/** True when the editor holds text that is not on disk yet. */
export function hasPendingChanges(state: DocumentSaveState): boolean {
  return state.text !== state.baseline
}
