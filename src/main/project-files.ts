import fs from 'node:fs/promises'
import path from 'node:path'
import type { FileErrorCode, FileNode } from '../shared/protocol.js'

/** Entries the file pane never shows: version control metadata, caches and dependencies. */
export const NOISE_NAMES: ReadonlySet<string> = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  '__pycache__',
  '.idea',
  '.vscode',
  '.cache',
  '.next',
  '.nuxt',
  '.turbo',
  '.parcel-cache',
  '.DS_Store',
  'Thumbs.db'
])

/** A directory error with a renderer-friendly code. */
export class ProjectFileError extends Error {
  readonly code: FileErrorCode

  constructor(code: FileErrorCode, message: string) {
    super(message)
    this.name = 'ProjectFileError'
    this.code = code
  }
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

function mapFsError(error: unknown): ProjectFileError {
  if (error instanceof ProjectFileError) return error
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'EACCES' || code === 'EPERM') {
    return new ProjectFileError('denied', 'Permission denied')
  }
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return new ProjectFileError('not_found', 'Folder not found')
  }
  return new ProjectFileError(
    'unreadable',
    error instanceof Error ? error.message : String(error)
  )
}

/**
 * Split a renderer-supplied relative path into safe segments. Absolute paths,
 * drive letters and any `..` segment are rejected before touching the disk.
 */
function splitRelativePath(relativePath: string): string[] {
  if (typeof relativePath !== 'string' || relativePath.includes('\0')) {
    throw new ProjectFileError('outside', 'Invalid path')
  }
  if (relativePath === '') return []
  if (path.isAbsolute(relativePath) || /^[A-Za-z]:/.test(relativePath)) {
    throw new ProjectFileError('outside', 'Absolute paths are not allowed')
  }
  const segments: string[] = []
  for (const segment of relativePath.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      throw new ProjectFileError('outside', 'Path escapes the project folder')
    }
    segments.push(segment)
  }
  return segments
}

interface ResolvedTarget {
  rootReal: string
  targetReal: string
  relative: string
}

/**
 * Resolve a relative path inside the project root. Both the lexical path and
 * the real path (after following symlinks) must stay inside the root.
 */
export async function resolveInsideRoot(
  root: string,
  relativePath = ''
): Promise<ResolvedTarget> {
  const segments = splitRelativePath(relativePath)

  let rootReal: string
  try {
    rootReal = await fs.realpath(root)
  } catch (error) {
    throw mapFsError(error)
  }

  const candidate = path.resolve(rootReal, ...segments)
  if (!isInside(rootReal, candidate)) {
    throw new ProjectFileError('outside', 'Path escapes the project folder')
  }

  let targetReal: string
  try {
    targetReal = await fs.realpath(candidate)
  } catch (error) {
    throw mapFsError(error)
  }
  if (!isInside(rootReal, targetReal)) {
    throw new ProjectFileError('outside', 'Path escapes the project folder')
  }

  return { rootReal, targetReal, relative: segments.join('/') }
}

/** Map a filesystem error or listing error to the wire error code. */
export function fileErrorCode(error: unknown): FileErrorCode {
  if (error instanceof ProjectFileError) return error.code
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  if (code === 'EACCES' || code === 'EPERM') return 'denied'
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'not_found'
  return 'unreadable'
}

/**
 * List one directory inside a project root. Directories come first, then
 * files, both sorted by name. Noise entries (`.git`, `node_modules`, ...) are
 * hidden and symlinks that escape the root are never followed.
 */
export async function listProjectDirectory(
  root: string,
  relativePath = ''
): Promise<{ path: string; entries: FileNode[] }> {
  const target = await resolveInsideRoot(root, relativePath)

  let stats
  try {
    stats = await fs.stat(target.targetReal)
  } catch (error) {
    throw mapFsError(error)
  }
  if (!stats.isDirectory()) {
    throw new ProjectFileError('not_directory', 'Not a folder')
  }

  let dirents
  try {
    dirents = await fs.readdir(target.targetReal, { withFileTypes: true })
  } catch (error) {
    throw mapFsError(error)
  }

  const entries: FileNode[] = []
  for (const entry of dirents) {
    if (NOISE_NAMES.has(entry.name)) continue

    const nodePath = target.relative ? `${target.relative}/${entry.name}` : entry.name
    const symlink = entry.isSymbolicLink()
    let kind: FileNode['kind'] = 'file'
    let size: number | undefined

    if (symlink) {
      // Only follow a symlink when its target stays inside the project root.
      try {
        const childReal = await fs.realpath(path.join(target.targetReal, entry.name))
        if (isInside(target.rootReal, childReal)) {
          const childStats = await fs.stat(childReal)
          if (childStats.isDirectory()) {
            kind = 'directory'
          } else {
            size = childStats.size
          }
        }
      } catch {
        // Broken or unreadable link: show it as a plain entry without size.
      }
    } else if (entry.isDirectory()) {
      kind = 'directory'
    } else if (entry.isFile()) {
      try {
        const childStats = await fs.lstat(path.join(target.targetReal, entry.name))
        size = childStats.size
      } catch {
        // Size is optional metadata; a failed stat does not hide the entry.
      }
    }

    const node: FileNode = { name: entry.name, path: nodePath, kind }
    if (symlink) node.symlink = true
    if (kind === 'file') {
      if (size !== undefined) node.size = size
      const extension = path.extname(entry.name)
      if (extension) node.extension = extension.slice(1).toLowerCase()
    }
    entries.push(node)
  }

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
    const left = a.name.toLowerCase()
    const right = b.name.toLowerCase()
    if (left < right) return -1
    if (left > right) return 1
    if (a.name < b.name) return -1
    if (a.name > b.name) return 1
    return 0
  })

  return { path: target.relative, entries }
}
