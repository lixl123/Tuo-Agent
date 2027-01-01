import path from 'node:path'
import type {
  CopyPathRequest,
  FileErrorCode,
  FilePathOutcome,
  FilePathRequest,
  FilePathResult
} from '../shared/protocol.js'

/**
 * The file actions behind the file pane's context menu: reveal a file in the
 * OS file manager, open a file with the default application and copy a path
 * to the clipboard.
 *
 * The Electron APIs (`shell`, `clipboard`) are injected instead of imported,
 * so `src/main/index.ts` stays the only module that knows about Electron and
 * the behaviour can be exercised headlessly with fakes.
 */

/** Resolves a project-relative path to a location on disk. */
export type PathResolver = (
  projectId: string,
  relativePath: string
) => Promise<FilePathOutcome>

/** The OS calls the actions need, injected so tests can supply fakes. */
export interface FileActionDeps {
  /** Resolves a path inside a project, validating it against the project root. */
  resolveProjectPath: PathResolver
  /** Opens a file or folder with the OS default application; resolves with an
   *  error message on failure and an empty string on success. */
  openPath: (target: string) => Promise<string>
  /** Reveals a file in the OS file manager and selects it. */
  showItemInFolder: (target: string) => void
  /** Writes text to the system clipboard. */
  writeText: (text: string) => void
}

/** A resolved target, or the reason it could not be resolved. */
type ActionTarget =
  | { ok: true; absolute: string; isDirectory: boolean; relative: string | undefined }
  | { ok: false; error: FileErrorCode }

/**
 * Resolve the path an action points at. The project's own path validation
 * runs here, so an unknown project or a path outside the project root is
 * rejected before anything is opened or copied.
 */
async function resolveTarget(
  request: FilePathRequest | undefined,
  deps: FileActionDeps
): Promise<ActionTarget> {
  const outcome = await deps.resolveProjectPath(request?.projectId ?? '', request?.path ?? '')
  if (outcome.error) {
    return { ok: false, error: outcome.error }
  }
  if (outcome.absolute === undefined) {
    return { ok: false, error: 'not_found' }
  }
  return {
    ok: true,
    absolute: outcome.absolute,
    isDirectory: outcome.isDirectory === true,
    relative: outcome.relative
  }
}

/**
 * Reveal a file in the OS file manager. A file is revealed and selected in
 * its parent folder; a directory is opened itself.
 */
export async function showInFolder(
  request: FilePathRequest,
  deps: FileActionDeps
): Promise<FilePathResult> {
  const target = await resolveTarget(request, deps)
  if (!target.ok) {
    return { ok: false, error: target.error }
  }
  if (!target.isDirectory) {
    deps.showItemInFolder(target.absolute)
    return { ok: true }
  }
  const failure = await deps.openPath(target.absolute)
  if (failure) {
    return { ok: false, error: 'unreadable' }
  }
  return { ok: true }
}

/** Open a file or folder with the OS default application. */
export async function openWithDefault(
  request: FilePathRequest,
  deps: FileActionDeps
): Promise<FilePathResult> {
  const target = await resolveTarget(request, deps)
  if (!target.ok) {
    return { ok: false, error: target.error }
  }
  const failure = await deps.openPath(target.absolute)
  if (failure) {
    return { ok: false, error: 'unreadable' }
  }
  return { ok: true }
}

/**
 * Copy a path to the clipboard: the absolute path on disk, or the path
 * relative to the project root.
 */
export async function copyPath(
  request: CopyPathRequest,
  deps: FileActionDeps
): Promise<FilePathResult> {
  const target = await resolveTarget(request, deps)
  if (!target.ok) {
    return { ok: false, error: target.error }
  }
  if (request?.form === 'relative') {
    if (target.relative === undefined) {
      return { ok: false, error: 'not_found' }
    }
    // The project root's relative path is empty; the project folder name is
    // the meaningful thing to copy in that case.
    deps.writeText(target.relative === '' ? path.basename(target.absolute) : target.relative)
    return { ok: true }
  }
  deps.writeText(target.absolute)
  return { ok: true }
}
