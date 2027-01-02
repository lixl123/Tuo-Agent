import fs from 'node:fs/promises'
import path from 'node:path'
import type { FileErrorCode, FileNode, ResolvedFilePath } from '../shared/protocol.js'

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
  if (code === 'EEXIST') {
    return new ProjectFileError('exists', 'An entry with that name already exists')
  }
  if (code === 'EINVAL' || code === 'ENAMETOOLONG') {
    return new ProjectFileError('invalid_name', 'Invalid name')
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
  if (code === 'EEXIST') return 'exists'
  if (code === 'EINVAL' || code === 'ENAMETOOLONG') return 'invalid_name'
  return 'unreadable'
}

/**
 * Resolve a relative path inside a project root to an absolute location on
 * disk. The path is validated the same way directory listings are, so
 * absolute paths, `..` traversal and escaping symlinks are rejected. The
 * returned absolute path is the real path, which keeps `/tmp` and
 * `/private/tmp` style differences out of the caller's way.
 */
export async function resolveProjectEntry(
  root: string,
  relativePath = ''
): Promise<ResolvedFilePath> {
  const target = await resolveInsideRoot(root, relativePath)
  let stats
  try {
    stats = await fs.stat(target.targetReal)
  } catch (error) {
    throw mapFsError(error)
  }
  return {
    absolute: target.targetReal,
    isDirectory: stats.isDirectory(),
    relative: target.relative
  }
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

/**
 * Create an empty file or folder inside an existing project folder. The name
 * must be one path segment; the parent folder is validated with the same
 * rules as directory listings, so nothing can be created outside the project.
 */
export async function createProjectEntry(
  root: string,
  relativeDir: string,
  name: string,
  kind: 'file' | 'directory'
): Promise<FileNode> {
  if (kind !== 'file' && kind !== 'directory') {
    throw new ProjectFileError('invalid_name', 'Unknown entry kind')
  }
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    NOISE_NAMES.has(trimmed)
  ) {
    throw new ProjectFileError('invalid_name', 'Invalid name')
  }

  const target = await resolveInsideRoot(root, typeof relativeDir === 'string' ? relativeDir : '')
  let stats
  try {
    stats = await fs.stat(target.targetReal)
  } catch (error) {
    throw mapFsError(error)
  }
  if (!stats.isDirectory()) {
    throw new ProjectFileError('not_directory', 'Not a folder')
  }

  const absolute = path.join(target.targetReal, trimmed)
  if (!isInside(target.rootReal, absolute)) {
    throw new ProjectFileError('outside', 'Path escapes the project folder')
  }

  try {
    if (kind === 'directory') {
      await fs.mkdir(absolute)
    } else {
      await fs.writeFile(absolute, '', { flag: 'wx' })
    }
  } catch (error) {
    throw mapFsError(error)
  }

  const relative = target.relative ? `${target.relative}/${trimmed}` : trimmed
  const node: FileNode = { name: trimmed, path: relative, kind }
  if (kind === 'file') {
    node.size = 0
    const extension = path.extname(trimmed)
    if (extension) node.extension = extension.slice(1).toLowerCase()
  }
  return node
}

const SEARCH_DEFAULT_LIMIT = 100
const SEARCH_MAX_LIMIT = 200
const SEARCH_MAX_ENTRIES = 30_000
const SEARCH_MAX_DEPTH = 16

/**
 * Rank a relative path against a `@` mention query. Lower is better; `null`
 * means no match. Exact and prefix matches on the file name win over substring
 * and fuzzy subsequence matches on the whole path.
 */
function scorePathMatch(relativePath: string, query: string): number | null {
  const lowerPath = relativePath.toLowerCase()
  const lowerQuery = query.toLowerCase()
  const slash = lowerPath.lastIndexOf('/')
  const base = slash >= 0 ? lowerPath.slice(slash + 1) : lowerPath

  if (base === lowerQuery) return 0
  if (base.startsWith(lowerQuery)) return 1
  if (lowerPath.startsWith(lowerQuery)) return 2
  if (base.includes(lowerQuery)) return 3
  if (lowerPath.includes(lowerQuery)) return 4

  let index = 0
  for (const char of lowerPath) {
    if (char === lowerQuery[index]) index += 1
    if (index === lowerQuery.length) break
  }
  return index === lowerQuery.length ? 5 : null
}

/**
 * Search every file inside a project root by path. Noise folders (`.git`,
 * `node_modules`, ...) and symlinks are skipped, so the walk never leaves the
 * project folder or follows cycles. The walk is bounded, and the best matches
 * are returned up to `limit`.
 */
export async function searchProjectFiles(
  root: string,
  query = '',
  limit = SEARCH_DEFAULT_LIMIT,
  options: { includeDirectories?: boolean } = {}
): Promise<{ entries: FileNode[]; truncated: boolean }> {
  const includeDirectories = options.includeDirectories === true
  const target = await resolveInsideRoot(root, '')
  const trimmedQuery = typeof query === 'string' ? query.trim() : ''
  const maxResults = Math.min(
    SEARCH_MAX_LIMIT,
    Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : SEARCH_DEFAULT_LIMIT)
  )

  const candidates: Array<{ path: string; kind: FileNode['kind'] }> = []
  let visited = 0
  let hitBudget = false
  const queue: Array<{ abs: string; rel: string; depth: number }> = [
    { abs: target.targetReal, rel: '', depth: 0 }
  ]

  while (queue.length > 0) {
    const current = queue.shift()!
    let dirents
    try {
      dirents = await fs.readdir(current.abs, { withFileTypes: true })
    } catch {
      // Unreadable subfolders are skipped; the caller still gets the rest.
      continue
    }

    for (const entry of dirents) {
      if (NOISE_NAMES.has(entry.name)) continue
      if (entry.isSymbolicLink()) continue

      visited += 1
      if (visited > SEARCH_MAX_ENTRIES) {
        hitBudget = true
        break
      }

      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (includeDirectories) candidates.push({ path: rel, kind: 'directory' })
        if (current.depth < SEARCH_MAX_DEPTH) {
          queue.push({ abs: path.join(current.abs, entry.name), rel, depth: current.depth + 1 })
        }
      } else if (entry.isFile()) {
        candidates.push({ path: rel, kind: 'file' })
      }
    }
    if (hitBudget) break
  }

  const matched: Array<{ path: string; kind: FileNode['kind']; score: number }> = []
  for (const candidate of candidates) {
    if (!trimmedQuery) {
      matched.push({ ...candidate, score: 0 })
      continue
    }
    const score = scorePathMatch(candidate.path, trimmedQuery)
    if (score !== null) matched.push({ ...candidate, score })
  }

  matched.sort((left, right) => {
    if (left.score !== right.score) return left.score - right.score
    const leftDepth = left.path.split('/').length
    const rightDepth = right.path.split('/').length
    if (leftDepth !== rightDepth) return leftDepth - rightDepth
    if (left.path.length !== right.path.length) return left.path.length - right.path.length
    return left.path < right.path ? -1 : left.path > right.path ? 1 : 0
  })

  const selected = matched.slice(0, maxResults)
  const entries: FileNode[] = selected.map(({ path: relativePath, kind }) => {
    const slash = relativePath.lastIndexOf('/')
    const name = slash >= 0 ? relativePath.slice(slash + 1) : relativePath
    const node: FileNode = { name, path: relativePath, kind }
    if (kind === 'file') {
      const extension = path.extname(name)
      if (extension) node.extension = extension.slice(1).toLowerCase()
    }
    return node
  })

  return { entries, truncated: hitBudget || matched.length > maxResults }
}
