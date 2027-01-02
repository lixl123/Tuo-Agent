import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import type { Stats } from 'node:fs'
import path from 'node:path'
import type {
  FileImageResult,
  FileReadResult,
  FileWriteRequest,
  FileWriteResult
} from '../shared/protocol.js'
import { fileErrorCode, resolveProjectEntry } from './project-files.js'

/** The largest text file the document view opens. */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
/** The largest image the document view loads. */
export const MAX_IMAGE_BYTES = 1024 * 1024

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])
const UTF8_BOM_TEXT = '\ufeff'

const IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml'
}

/**
 * Normalize a modification time to an ISO string with millisecond precision.
 * `stat.mtimeMs` can carry sub-millisecond fractions while `toISOString()`
 * does not, so read, write and compare all go through this helper.
 */
export function normalizeMtime(mtimeMs: number): string {
  return new Date(Math.trunc(mtimeMs)).toISOString()
}

/** Count the line endings of a text and pick the dominant one. */
function detectEol(text: string): '\n' | '\r\n' {
  const crlf = text.split('\r\n').length - 1
  const lf = text.replace(/\r\n/g, '').split('\n').length - 1
  return crlf > lf ? '\r\n' : '\n'
}

/**
 * Read a file together with the metadata of the bytes that were read.
 *
 * The metadata is taken after the read, so the mtime and the size belong to
 * the content that is returned. A file that is rewritten while it is being
 * read is read again; one that never settles is opened with the last read.
 */
async function readWithStats(
  absolute: string,
  first: Stats
): Promise<{ buffer: Buffer; stats: Stats }> {
  let stats = first
  let buffer = await fs.readFile(absolute)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const after = await fs.stat(absolute)
    const settled = after.size === stats.size && after.mtimeMs === stats.mtimeMs
    stats = after
    if (settled) break
    buffer = await fs.readFile(absolute)
  }
  return { buffer, stats }
}

/**
 * Read a text file inside a project root. The BOM and the dominant line
 * ending are reported so a later write can restore them. Files that are too
 * large are reported without their content. A file that is not valid UTF-8
 * is reported as such, with a lossy decoding that is only meant for display:
 * the write path refuses such a file, so the decoding never reaches the disk.
 */
export async function readProjectDocument(
  root: string,
  relativePath: string
): Promise<FileReadResult> {
  let absolute: string
  let isDirectory: boolean
  try {
    const resolved = await resolveProjectEntry(root, relativePath)
    absolute = resolved.absolute
    isDirectory = resolved.isDirectory
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  if (isDirectory) {
    return { ok: false, error: 'not_directory' }
  }

  let first: Stats
  try {
    first = await fs.stat(absolute)
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  if (first.size > MAX_DOCUMENT_BYTES) {
    return { ok: true, size: first.size, tooLarge: true }
  }

  let buffer: Buffer
  let stats: Stats
  try {
    const read = await readWithStats(absolute, first)
    buffer = read.buffer
    stats = read.stats
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  const size = stats.size
  const modifiedAt = normalizeMtime(stats.mtimeMs)

  // The file may have grown between the stat and the read, so the size limit
  // is checked again on what was really read.
  if (buffer.byteLength > MAX_DOCUMENT_BYTES) {
    return { ok: true, size: buffer.byteLength, tooLarge: true }
  }

  const bom = buffer.subarray(0, UTF8_BOM.length).equals(UTF8_BOM)
  const body = bom ? buffer.subarray(UTF8_BOM.length) : buffer

  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(body)
  } catch {
    // Not valid UTF-8: the file is opened read-only. The replacement
    // characters of this decoding must never be written back, which the
    // write path enforces by refusing the file.
    return {
      ok: true,
      text: new TextDecoder('utf-8').decode(body),
      size,
      modifiedAt,
      notUtf8: true
    }
  }

  return {
    ok: true,
    text,
    size,
    modifiedAt,
    bom,
    eol: detectEol(text)
  }
}

/**
 * Write a text file inside a project root. The write is refused when the
 * file changed on disk since the editor read it, and when the file on disk
 * is not valid UTF-8. It keeps the original permission bits. The content is
 * written through a temporary file in the same folder, so the rename that
 * replaces the original is atomic.
 */
export async function writeProjectDocument(
  root: string,
  request: FileWriteRequest
): Promise<FileWriteResult> {
  let absolute: string
  let isDirectory: boolean
  try {
    const resolved = await resolveProjectEntry(root, request.path)
    absolute = resolved.absolute
    isDirectory = resolved.isDirectory
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  if (isDirectory) {
    return { ok: false, error: 'not_directory' }
  }

  let first: Stats
  try {
    first = await fs.stat(absolute)
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  // The document view never opens a file this large, so a write to one can
  // only come from somewhere else: it is refused instead of read any further.
  if (first.size > MAX_DOCUMENT_BYTES) {
    return { ok: false, error: 'unreadable' }
  }

  // The file is read before it is replaced, so that a file whose bytes are
  // not valid UTF-8 can be refused: the lossy decoding the read path hands
  // out for display must never be written back. The conflict checks run on
  // the metadata of the bytes that were read.
  let current: Buffer
  let stats: Stats
  try {
    const read = await readWithStats(absolute, first)
    current = read.buffer
    stats = read.stats
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }

  if (
    request.expectedModifiedAt !== undefined &&
    normalizeMtime(stats.mtimeMs) !== request.expectedModifiedAt
  ) {
    return { ok: false, conflict: true }
  }
  if (request.expectedSize !== undefined && stats.size !== request.expectedSize) {
    return { ok: false, conflict: true }
  }

  try {
    new TextDecoder('utf-8', { fatal: true }).decode(current)
  } catch {
    return { ok: false, error: 'unreadable' }
  }

  const eol = request.eol ?? '\n'
  const body = request.text.replace(/\r\n/g, '\n').replace(/\n/g, eol)
  const content = request.bom ? UTF8_BOM_TEXT + body : body

  const mode = stats.mode & 0o777
  const directory = path.dirname(absolute)
  // The temporary name carries a random suffix, so it never overwrites a file
  // the project happens to own and two concurrent writes never share a path.
  const temporary = path.join(directory, `.${path.basename(absolute)}.tuo-tmp-${randomUUID()}`)
  let written: Stats
  try {
    await fs.writeFile(temporary, content, { mode })
    // `writeFile` masks the mode with the umask, so the original bits are
    // restored explicitly.
    await fs.chmod(temporary, mode)
    // The metadata is read from the temporary file, before the rename: a
    // rename keeps the mtime and the size of the file it moves, so these are
    // the values the replaced file has. A stat that fails here happens
    // before anything was replaced, and the write is reported as failed.
    written = await fs.stat(temporary)
    await fs.rename(temporary, absolute)
  } catch (error) {
    await fs.unlink(temporary).catch(() => undefined)
    return { ok: false, error: fileErrorCode(error) }
  }
  return { ok: true, modifiedAt: normalizeMtime(written.mtimeMs), size: written.size }
}

/**
 * Read an image inside a project root and encode it as a data URL. Only the
 * known image extensions are served, and the file must stay small.
 */
export async function readProjectImage(
  root: string,
  relativePath: string
): Promise<FileImageResult> {
  let absolute: string
  let isDirectory: boolean
  try {
    const resolved = await resolveProjectEntry(root, relativePath)
    absolute = resolved.absolute
    isDirectory = resolved.isDirectory
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  if (isDirectory) {
    return { ok: false, error: 'not_directory' }
  }

  const extension = path.extname(absolute).slice(1).toLowerCase()
  const mime = IMAGE_MIME_TYPES[extension]
  if (!mime) {
    return { ok: false, error: 'unreadable' }
  }

  let stats
  try {
    stats = await fs.stat(absolute)
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  if (stats.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'unreadable' }
  }

  let buffer: Buffer
  try {
    buffer = await fs.readFile(absolute)
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }

  return { ok: true, dataUrl: `data:${mime};base64,${buffer.toString('base64')}` }
}
