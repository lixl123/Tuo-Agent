/**
 * Path helpers for the document view.
 *
 * A reference inside a document (a relative image path, for example) is
 * resolved against the directory the document lives in, not against the
 * project root. The result is always a project-relative path with `/`
 * separators and without `.` or `..` segments.
 */

/** The directory a project-relative path lives in. */
export function documentDirectory(path: string): string {
  return path.split('/').slice(0, -1).join('/')
}

/**
 * Resolve a reference from a document against the directory of the document.
 *
 * Returns null when the reference is not a project-relative path or when it
 * would leave the project root — the caller shows the alt text instead.
 */
export function resolveDocumentRelativePath(
  baseDir: string,
  reference: string
): string | null {
  if (!reference) return null
  // A root-relative path and anything with a protocol (an URL, a data URL)
  // are not project relative.
  if (reference.startsWith('/') || reference.includes(':')) return null
  let decoded = reference
  try {
    decoded = decodeURIComponent(reference)
  } catch {
    // A malformed escape sequence is used as it is.
  }
  const segments = (baseDir ? baseDir.split('/') : []).concat(decoded.split('/'))
  const resolved: string[] = []
  for (const segment of segments) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      // Walking above the project root is refused.
      if (resolved.length === 0) return null
      resolved.pop()
      continue
    }
    resolved.push(segment)
  }
  if (resolved.length === 0) return null
  return resolved.join('/')
}
