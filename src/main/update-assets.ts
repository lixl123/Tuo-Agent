import type { UpdateAsset } from '../shared/protocol.js'

/** A release asset as the GitHub API returns it. */
export interface GitHubAsset {
  name?: string
  browser_download_url?: string
  size?: number
}

/** Strip a leading `v` so `v1.2.3` and `1.2.3` compare the same. */
export function normalizeVersion(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/^v/i, '')
  return trimmed.length > 0 ? trimmed : null
}

/** Compare two dotted versions; returns > 0 when `a` is newer than `b`. */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string): number[] =>
    value
      .split(/[.-]/)
      .map((part) => Number.parseInt(part, 10))
      .map((part) => (Number.isFinite(part) ? part : 0))

  const left = parts(a)
  const right = parts(b)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/** The architecture tokens electron-builder puts into the artifact names. */
export function archOf(name: string): 'arm64' | 'x64' | null {
  const lower = name.toLowerCase()
  if (lower.includes('arm64') || lower.includes('aarch64')) return 'arm64'
  if (lower.includes('x64') || lower.includes('x86_64') || lower.includes('amd64')) return 'x64'
  return null
}

type UsableAsset = GitHubAsset & { name: string; browser_download_url: string }

/**
 * Pick the artifact that can be installed on this machine.
 *
 * The order of the lists is the order of preference; the first entry that
 * matches the platform (and the architecture, when the name mentions one)
 * wins. Names are matched loosely because electron-builder writes
 * `Tuo Agent-1.0.0-arm64.dmg`, `Tuo-Agent-1.0.0-setup.exe`, …
 */
export function pickAsset(
  assets: GitHubAsset[],
  platform: string,
  arch: string
): UpdateAsset | null {
  const usable = assets.filter(
    (asset): asset is UsableAsset =>
      typeof asset.name === 'string' &&
      typeof asset.browser_download_url === 'string' &&
      asset.name.length > 0
  )
  if (usable.length === 0) return null

  const byPreference = (extensions: string[]): UsableAsset | null => {
    for (const extension of extensions) {
      const candidates = usable.filter((asset) => asset.name.toLowerCase().endsWith(extension))
      if (candidates.length === 0) continue
      const exact = candidates.find((asset) => archOf(asset.name) === arch)
      if (exact) return exact
      // Every candidate names a different architecture — it cannot run here.
      if (candidates.every((asset) => archOf(asset.name) !== null)) return null
      return candidates[0]
    }
    return null
  }

  const chosen =
    platform === 'darwin'
      ? byPreference(['.dmg', '.zip'])
      : platform === 'win32'
        ? byPreference(['.exe', '.msi'])
        : byPreference(['.appimage', '.deb', '.rpm', '.tar.gz'])

  if (chosen === null) return null
  return {
    name: chosen.name,
    url: chosen.browser_download_url,
    size: chosen.size ?? 0
  }
}
