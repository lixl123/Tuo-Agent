/**
 * Renderer-side helpers for the file pane's OS-level actions.
 *
 * The renderer never touches the filesystem or the shell itself: it asks the
 * main process to run an action and only reports the outcome. The app has no
 * toast mechanism yet, so a failure — a file that vanished between the
 * listing and the click, for example — is only logged.
 */
import type { FilePathResult } from '../../shared/protocol.js'

/**
 * Run one file action in the main process and log its failure.
 */
export function runFileAction(action: Promise<FilePathResult>): void {
  void action
    .then((result) => {
      if (!result.ok) console.warn('[file-action]', result.error ?? 'unknown')
    })
    .catch((error: unknown) => {
      console.warn('[file-action]', error)
    })
}
