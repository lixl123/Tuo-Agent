/**
 * The URL policy of the app window: which URLs may be handed to the OS
 * browser, and which navigations only reload the page that is already open.
 *
 * This module stays free of Electron imports so the headless verification
 * script can exercise both rules for real.
 */

/** Only these protocols may be handed to the OS browser. */
export function isExternalUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:'
  } catch {
    return false
  }
}

/**
 * The identity of a page: the URL without its fragment and without a trailing
 * slash, so that a reload of the same address compares equal.
 */
export function pageKey(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    const key = parsed.toString()
    return key.endsWith('/') ? key.slice(0, -1) : key
  } catch {
    return url.trim()
  }
}

/**
 * True when the navigation only reloads the page that is already open.
 *
 * An unreadable current URL (an empty string) is treated as a different page,
 * so the navigation is refused: on the safe side, a remote page must never
 * take over the window.
 */
export function isSamePage(target: string, current: string): boolean {
  if (!current) return false
  return pageKey(target) === pageKey(current)
}
