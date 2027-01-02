/**
 * Only these protocols may be handed to the OS browser.
 *
 * This module stays free of Electron imports so the headless verification
 * script can exercise the allowlist for real.
 */
export function isExternalUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:'
  } catch {
    return false
  }
}
