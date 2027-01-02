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
 * The schemes that make a reference an URL rather than a path inside the
 * project. Only these are left to the browser; every other reference is a
 * path that is resolved against the document.
 */
const URL_SCHEME = /^(?:https?|data|file|blob|ftp|mailto|tel|sms|javascript|vbscript):/i

/**
 * True when the reference is an URL and not a path inside the project. A
 * path may contain a colon (`notes:2024/plan.md`), so only the known
 * protocols count.
 */
export function isExternalReference(reference: string): boolean {
  return URL_SCHEME.test(reference)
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
  // A root-relative path and an URL are not project relative.
  if (reference.startsWith('/') || isExternalReference(reference)) return null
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
