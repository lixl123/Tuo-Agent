import { app, dialog, shell } from 'electron'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type { UpdateAsset, UpdateInfo, UpdateProgress } from '../shared/protocol.js'
import { describeNetworkError, httpFetch } from './http.js'
import { compareVersions, normalizeVersion, pickAsset, type GitHubAsset } from './update-assets.js'
import { downloadToFile } from './update-download.js'

/** Where the releases live; the update check reads the newest one. */
const REPO_SLUG = 'lixl123/Tuo-Agent'
const RELEASES_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`
const RELEASES_LIST_API = `https://api.github.com/repos/${REPO_SLUG}/releases?per_page=20`
const RELEASES_PAGE = `https://github.com/${REPO_SLUG}/releases`

const GITHUB_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'Tuo-Agent'
} as const

/** A release as the GitHub API returns it. */
interface GitHubRelease {
  tag_name?: string
  html_url?: string
  published_at?: string
  draft?: boolean
  prerelease?: boolean
  assets?: GitHubAsset[]
}

/**
 * Ask GitHub for the newest published release and compare it with the running
 * version. The renderer may not talk to the network, so this runs here.
 *
 * `/releases/latest` answers 404 when the repository has no published release
 * yet, so a 404 falls back to the release list; an empty list simply means the
 * app is up to date.
 */
export async function checkForUpdate(): Promise<UpdateInfo> {
  const current = app.getVersion()

  let payload: GitHubRelease | null = null

  try {
    const response = await httpFetch(RELEASES_API, { headers: GITHUB_HEADERS })
    if (response.ok) {
      payload = (await response.json()) as GitHubRelease
    } else if (response.status !== 404) {
      throw new Error(`GitHub responded with ${response.status}`)
    }
  } catch (error) {
    throw new Error(describeNetworkError(error))
  }

  if (payload === null) {
    // No `/releases/latest` (404) — look at the release list instead.
    let list: GitHubRelease[]
    try {
      const response = await httpFetch(RELEASES_LIST_API, { headers: GITHUB_HEADERS })
      if (!response.ok) {
        throw new Error(`GitHub responded with ${response.status}`)
      }
      list = (await response.json()) as GitHubRelease[]
    } catch (error) {
      throw new Error(describeNetworkError(error))
    }

    const published = list
      .filter((release) => release.draft !== true && release.prerelease !== true)
      .sort((a, b) => (a.published_at ?? '').localeCompare(b.published_at ?? ''))
      .pop()
    payload = published ?? null
  }

  if (payload === null) {
    // The repository has no published release at all — nothing to update to.
    return {
      current,
      latest: null,
      hasUpdate: false,
      url: RELEASES_PAGE,
      publishedAt: null,
      asset: null
    }
  }

  const latest = normalizeVersion(payload.tag_name)
  const url = payload.html_url ?? RELEASES_PAGE
  const asset = pickAsset(payload.assets ?? [], process.platform, process.arch)

  return {
    current,
    latest,
    hasUpdate: latest !== null && compareVersions(latest, current) > 0,
    url,
    publishedAt: payload.published_at ?? null,
    asset
  }
}

/** The download that is currently running, so it can be cancelled. */
let activeDownload: AbortController | null = null

/** Files this module downloaded; only these may be handed to the OS. */
const downloadedFiles = new Set<string>()

/** Where a downloaded installer is stored. */
function downloadDir(): string {
  return path.join(app.getPath('downloads'), 'Tuo-Agent')
}

/**
 * Download the release artifact for this machine and report the progress.
 *
 * The file lands in the user's download folder; the progress events are
 * forwarded to the renderer so it can show a bar.
 */
export async function downloadUpdate(
  asset: UpdateAsset,
  onProgress: (progress: UpdateProgress) => void
): Promise<string> {
  if (activeDownload) {
    throw new Error('A download is already running.')
  }

  const controller = new AbortController()
  activeDownload = controller

  await fsp.mkdir(downloadDir(), { recursive: true })
  const filePath = path.join(downloadDir(), asset.name)

  try {
    const result = await downloadToFile({
      url: asset.url,
      targetPath: filePath,
      fetchImpl: httpFetch,
      headers: { 'User-Agent': 'Tuo-Agent' },
      signal: controller.signal,
      onProgress: (progress) =>
        onProgress({
          type: 'progress',
          received: progress.received,
          // The API size is the fallback when the server sends no length.
          total: progress.total > 0 ? progress.total : asset.size,
          percent:
            progress.total > 0
              ? progress.percent
              : asset.size > 0
                ? Math.min(100, Math.round((progress.received / asset.size) * 100))
                : 0
        })
    })

    downloadedFiles.add(filePath)
    onProgress({ type: 'done', filePath: result.path, assetName: asset.name })
    return result.path
  } catch (error) {
    if (controller.signal.aborted) {
      onProgress({ type: 'cancelled' })
      throw new Error('The download was cancelled.')
    }
    const message = describeNetworkError(error)
    onProgress({ type: 'error', message })
    throw new Error(message)
  } finally {
    activeDownload = null
  }
}

/** Stop the running download, if any. */
export function cancelUpdateDownload(): boolean {
  if (!activeDownload) return false
  activeDownload.abort()
  return true
}

/**
 * Open a downloaded installer with the operating system.
 *
 * Only files this module downloaded are accepted, so the renderer cannot use
 * the update flow to open arbitrary paths.
 */
export async function installUpdate(filePath: string): Promise<void> {
  if (!downloadedFiles.has(filePath)) {
    throw new Error('This file was not downloaded by the app.')
  }
  if (!fs.existsSync(filePath)) {
    throw new Error('The downloaded file is gone.')
  }

  if (process.platform === 'linux') {
    // The AppImage needs the executable bit to run.
    await fsp.chmod(filePath, 0o755).catch(() => undefined)
  }

  const error = await shell.openPath(filePath)
  if (error) throw new Error(error)

  if (process.platform === 'darwin') {
    // The disk image is mounted now; the user has to drag the app across.
    await dialog.showMessageBox({
      type: 'info',
      buttons: ['OK'],
      defaultId: 0,
      message: 'The update has been downloaded',
      detail:
        'The disk image is open. Drag Tuo Agent into the Applications folder to finish the update.'
    })
  }
}
