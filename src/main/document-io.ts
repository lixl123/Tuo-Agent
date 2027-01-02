import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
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
 * Read a text file inside a project root. The BOM and the dominant line
 * ending are reported so a later write can restore them. Files that are too
 * large or not valid UTF-8 are reported without their content.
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

  let stats
  try {
    stats = await fs.stat(absolute)
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  const size = stats.size
  if (size > MAX_DOCUMENT_BYTES) {
    return { ok: true, size, tooLarge: true }
  }

  let buffer: Buffer
  try {
    buffer = await fs.readFile(absolute)
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }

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
    return { ok: true, size, notUtf8: true }
  }

  return {
    ok: true,
    text,
    size,
    modifiedAt: normalizeMtime(stats.mtimeMs),
    bom,
    eol: detectEol(text)
  }
}

/**
 * Write a text file inside a project root. The write is refused when the
 * file changed on disk since the editor read it, and it keeps the original
 * permission bits. The content is written through a temporary file in the
 * same folder, so the rename that replaces the original is atomic.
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

  let stats
  try {
    stats = await fs.stat(absolute)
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

  const eol = request.eol ?? '\n'
  const body = request.text.replace(/\r\n/g, '\n').replace(/\n/g, eol)
  const content = request.bom ? UTF8_BOM_TEXT + body : body

  const mode = stats.mode & 0o777
  const directory = path.dirname(absolute)
  // The temporary name carries a random suffix, so it never overwrites a file
  // the project happens to own and two concurrent writes never share a path.
  const temporary = path.join(directory, `.${path.basename(absolute)}.tuo-tmp-${randomUUID()}`)
  try {
    await fs.writeFile(temporary, content, { mode })
    // `writeFile` masks the mode with the umask, so the original bits are
    // restored explicitly.
    await fs.chmod(temporary, mode)
    await fs.rename(temporary, absolute)
  } catch (error) {
    await fs.unlink(temporary).catch(() => undefined)
    return { ok: false, error: fileErrorCode(error) }
  }

  let updated
  try {
    updated = await fs.stat(absolute)
  } catch (error) {
    return { ok: false, error: fileErrorCode(error) }
  }
  return { ok: true, modifiedAt: normalizeMtime(updated.mtimeMs), size: updated.size }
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
