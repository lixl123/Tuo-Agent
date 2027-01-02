/**
 * Downloading of a release artifact.
 *
 * The logic lives here (and not in `update.ts`) so it can be verified without
 * Electron: the OS services are injected by the caller.
 */

/** How far the download got. */
export interface DownloadProgress {
  /** Bytes written so far. */
  received: number
  /** Total size of the artifact, `0` when the server does not tell. */
  total: number
  /** Percentage between 0 and 100. */
  percent: number
}

export interface DownloadOptions {
  /** Where the artifact comes from. */
  url: string
  /** The file the artifact is written to. */
  targetPath: string
  /** Extra request headers, e.g. a user agent. */
  headers?: Record<string, string>
  /** Aborts the download. */
  signal?: AbortSignal
  /** Called while the bytes arrive. */
  onProgress: (progress: DownloadProgress) => void
  /**
   * The request implementation; the global `fetch` is used by default. The
   * app passes Chromium's `net.fetch` so the download honours the proxy of
   * the operating system.
   */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
}

/**
 * Download a file to disk and report the progress.
 *
 * The file is removed when the download fails, so a half-written installer is
 * never left behind.
 */
export async function downloadToFile(options: DownloadOptions): Promise<{
  path: string
  bytes: number
}> {
  const fs = await import('node:fs')
  const fsp = await import('node:fs/promises')
  const { Readable, Transform } = await import('node:stream')
  const { pipeline } = await import('node:stream/promises')

  const doFetch = options.fetchImpl ?? fetch
  const response = await doFetch(options.url, {
    headers: options.headers,
    signal: options.signal
  })
  if (!response.ok || !response.body) {
    throw new Error(`Download failed with ${response.status}`)
  }

  const headerLength = Number.parseInt(response.headers.get('content-length') ?? '', 10)
  const total =
    Number.isFinite(headerLength) && headerLength > 0 ? headerLength : 0
  let received = 0
  let lastReport = 0

  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      const now = Date.now()
      if (now - lastReport > 120 || received === total) {
        lastReport = now
        options.onProgress({
          received,
          total,
          percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0
        })
      }
      callback(null, chunk)
    }
  })

  const source = Readable.fromWeb(response.body as never)
  try {
    await pipeline(source, counter, fs.createWriteStream(options.targetPath))
  } catch (error) {
    await fsp.rm(options.targetPath, { force: true }).catch(() => undefined)
    throw error
  }

  return { path: options.targetPath, bytes: received }
}
