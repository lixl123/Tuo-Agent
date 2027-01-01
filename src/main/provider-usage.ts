/**
 * Reading the remaining quota of a provider.
 *
 * MiniMax reports it with the user's subscription key:
 *
 *   curl -H 'Authorization: Bearer <订阅 Key>' \
 *     'https://api.minimax.cn/backend/account/token_plan/remains_percent'
 *
 * The renderer is sandboxed and may not make network calls, and the API key
 * never leaves the main process, so the query happens here.
 */

import type { UsageWindow } from '../shared/protocol.js'

/** How long the provider may take to answer the usage request. */
const REQUEST_TIMEOUT_MS = 20_000

/** The quota windows a provider reports. */
export interface FetchedUsage {
  /** Display name of the provider, e.g. `MiniMax`. */
  provider: string
  /** The quota windows, empty when the payload carried none. */
  windows: UsageWindow[]
}

/** Parse one quota window out of a provider payload. */
type UsageParser = (payload: unknown) => UsageWindow[]

/**
 * MiniMax answers with the share that was *used* per window, so the rest is
 * what is left of the plan.
 */
const parseMinimaxRemains: UsageParser = (payload) => {
  const rows = (payload as { model_remains?: unknown })?.model_remains
  if (!Array.isArray(rows)) return []

  const windows: UsageWindow[] = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const record = row as Record<string, unknown>

    const interval = toWindow(
      'interval',
      record.current_interval_used_percent,
      record.end_time
    )
    if (interval) windows.push(interval)

    const weekly = toWindow(
      'weekly',
      record.current_weekly_used_percent,
      record.weekly_end_time
    )
    if (weekly) windows.push(weekly)
  }
  return windows
}

/**
 * Every provider that reports a quota has its own payload shape, so the
 * parser is picked by the preset id.
 */
const PARSERS: Record<string, UsageParser> = {
  minimax: parseMinimaxRemains
}

/**
 * Query the provider's usage endpoint and return the quota windows it
 * reports. Throws when the endpoint is unreachable or answers with an error,
 * so the caller can show the reason.
 */
export async function fetchProviderUsage(options: {
  preset: string
  provider: string
  usageUrl: string
  apiKey: string
  signal?: AbortSignal
  /** Injected in tests; the global fetch is used by default. */
  fetchImpl?: typeof fetch
}): Promise<FetchedUsage> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const doFetch = options.fetchImpl ?? fetch

  const response = await doFetch(options.usageUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      Accept: 'application/json'
    },
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  })

  if (!response.ok) {
    throw new Error(`The usage request failed with status ${response.status}.`)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('The usage response was not valid JSON.')
  }

  const baseResp = (payload as { base_resp?: { status_code?: number; status_msg?: string } })
    ?.base_resp
  if (baseResp && typeof baseResp.status_code === 'number' && baseResp.status_code !== 0) {
    throw new Error(baseResp.status_msg || `The usage request failed (${baseResp.status_code}).`)
  }

  const parse = PARSERS[options.preset]
  return { provider: options.provider, windows: parse ? parse(payload) : [] }
}

/** Turn a "used percent" field into a quota window. */
function toWindow(id: string, usedPercent: unknown, resetsAt: unknown): UsageWindow | null {
  const used = parsePercent(usedPercent)
  if (used === null) return null
  return {
    id,
    remaining: Math.min(100, Math.max(0, 100 - used)),
    resetsAt: typeof resetsAt === 'number' && Number.isFinite(resetsAt) ? resetsAt : 0
  }
}

/** Read `"30%"` or `30` as a number; `null` when the field is not a percent. */
function parsePercent(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*%?$/)
  if (!match) return null
  const parsed = Number.parseFloat(match[1])
  return Number.isFinite(parsed) ? parsed : null
}
