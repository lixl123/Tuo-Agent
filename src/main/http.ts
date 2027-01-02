/**
 * Network access for the main process.
 *
 * Node's `fetch` (undici) does not know about the proxy settings of the
 * operating system: on a machine that reaches the internet through a local
 * proxy — a very common setup — every request fails with `fetch failed`
 * (a connect timeout), while the browser and `curl` work fine.
 *
 * Electron's `net.fetch` uses Chromium's network stack, which does honour the
 * system proxy (macOS: Network settings / `scutil --proxy`). It is therefore
 * the transport of choice; Node's `fetch` stays as the fallback for the cases
 * Chromium cannot serve (for example a request made before the app is ready).
 */

import { app, net } from 'electron'

/** The `fetch` shape used across the main process. */
export type FetchLike = (
  input: string | Request | URL,
  init?: RequestInit
) => Promise<Response>

/**
 * Perform a request with Chromium's network stack, falling back to Node's
 * `fetch` when Chromium cannot serve it.
 *
 * The fallback keeps the app working on a machine without any proxy, where
 * Chromium's request fails for a reason Node's stack handles better.
 */
export async function httpFetch(
  input: string | Request | URL,
  init?: RequestInit
): Promise<Response> {
  if (app.isReady()) {
    try {
      return (await net.fetch(input as never, init as never)) as unknown as Response
    } catch (error) {
      console.warn('[http] Chromium request failed, falling back to Node:', error)
    }
  }
  return fetch(input, init)
}

/**
 * Turn a network error into a message a user can act on.
 *
 * Node's `fetch` reports every connection problem as `fetch failed`, which
 * says nothing about the cause — a blocked network, an unreachable proxy or
 * a wrong host all look the same.
 */
export function describeNetworkError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (
    message === 'fetch failed' ||
    message.includes('UND_ERR_CONNECT_TIMEOUT') ||
    message.includes('UND_ERR_SOCKET') ||
    message.includes('ETIMEDOUT')
  ) {
    return 'The network request failed (no connection). Check the network and the system proxy, then try again.'
  }
  return message
}
