/**
 * Fetching the model list of an OpenAI-compatible provider.
 *
 * The renderer is sandboxed and may not make network calls, so the "add
 * model" form asks the main process to query `GET {baseUrl}/models` with the
 * user's API key. The key is used for this request only and is never sent
 * back to the renderer.
 */

/** One model a provider reports. */
export interface FetchedProviderModel {
  id: string
  name?: string
}

/** How long the provider may take to answer the model list request. */
const REQUEST_TIMEOUT_MS = 20_000

/**
 * Query the provider's model list endpoint and return the models it offers.
 * Throws when the endpoint is unreachable or answers with an error, so the
 * caller can show the reason next to the manual model id input.
 */
export async function fetchProviderModels(options: {
  baseUrl: string
  apiKey: string
  signal?: AbortSignal
  /** Injected in tests; the global fetch is used by default. */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
}): Promise<FetchedProviderModel[]> {
  const endpoint = `${options.baseUrl.replace(/\/+$/, '')}/models`
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  const doFetch = options.fetchImpl ?? fetch

  const response = await doFetch(endpoint, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      Accept: 'application/json'
    },
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
  })

  if (!response.ok) {
    throw new Error(`The model list request failed with status ${response.status}.`)
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error('The model list response was not valid JSON.')
  }

  return toModelList(payload)
}

/** Normalize the many shapes a `/models` response can have. */
function toModelList(payload: unknown): FetchedProviderModel[] {
  const entries = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { data?: unknown })?.data)
      ? ((payload as { data: unknown[] }).data)
      : []

  const models: FetchedProviderModel[] = []
  const seen = new Set<string>()

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const id =
      typeof record.id === 'string'
        ? record.id
        : typeof record.model === 'string'
          ? record.model
          : typeof record.name === 'string'
            ? record.name
            : ''
    if (!id || seen.has(id)) continue
    seen.add(id)

    const name =
      typeof record.display_name === 'string'
        ? record.display_name
        : typeof record.displayName === 'string'
          ? record.displayName
          : typeof record.name === 'string'
            ? record.name
            : undefined

    models.push({ id, name })
  }

  return models
}
