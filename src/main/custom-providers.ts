import fs from 'node:fs/promises'
import path from 'node:path'
import {
  CUSTOM_PROVIDER_PRESETS,
  type CustomModel,
  type CustomProvider,
  type ProviderPreset
} from '../shared/protocol.js'

const CONFIG_FILE = 'custom-providers.json'
const CONFIG_VERSION = 1

/** A provider as it is written to disk (includes the secret). */
interface StoredProvider {
  id: string
  preset: string
  name: string
  baseUrl: string
  api: string
  apiKey: string
  models: CustomModel[]
}

interface StoredConfig {
  version: number
  providers: StoredProvider[]
}

/** Find a preset by its key. */
export function findPreset(presetId: string): ProviderPreset | undefined {
  return CUSTOM_PROVIDER_PRESETS.find((preset) => preset.id === presetId)
}

/**
 * Stores the models the user added themselves.
 *
 * The file lives in the app's own user-data directory, so Tuo Agent never
 * rewrites the user's `~/.pi/agent` configuration. It is written with 0600
 * because it holds API keys.
 */
export class CustomProviderStore {
  private readonly configDir: () => string

  constructor(configDir: () => string) {
    this.configDir = configDir
  }

  /** Resolved lazily, so `app.getPath` is only called once Electron is ready. */
  private get configPath(): string {
    return path.join(this.configDir(), CONFIG_FILE)
  }

  /** Read the stored providers; a missing or broken file yields an empty list. */
  async load(): Promise<StoredProvider[]> {
    try {
      const raw = await fs.readFile(this.configPath, 'utf8')
      const parsed = JSON.parse(raw) as StoredConfig
      if (!parsed || !Array.isArray(parsed.providers)) return []
      return parsed.providers.filter((provider) => provider && typeof provider.id === 'string')
    } catch {
      return []
    }
  }

  /** Persist the providers, keeping the file readable only by the owner. */
  private async save(providers: StoredProvider[]): Promise<void> {
    const payload: StoredConfig = { version: CONFIG_VERSION, providers }
    await fs.mkdir(path.dirname(this.configPath), { recursive: true })
    await fs.writeFile(this.configPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
    await fs.chmod(this.configPath, 0o600).catch(() => {
      // Some filesystems do not support chmod; the write above already set the mode.
    })
  }

  /**
   * Add a model to a provider, creating the provider when it is new.
   * Returns the updated provider list.
   */
  async addModel(
    preset: ProviderPreset,
    input: {
      baseUrl?: string
      apiKey?: string
      model: { id: string; name?: string; contextWindow?: number; maxTokens?: number; reasoning?: boolean; image?: boolean }
    }
  ): Promise<StoredProvider[]> {
    const providers = await this.load()
    let provider = providers.find((entry) => entry.id === preset.providerId)

    if (!provider) {
      provider = {
        id: preset.providerId,
        preset: preset.id,
        name: preset.name,
        baseUrl: input.baseUrl?.trim() || preset.baseUrl,
        api: preset.api,
        apiKey: input.apiKey?.trim() ?? '',
        models: []
      }
      providers.push(provider)
    } else {
      // Keep the endpoint and key in sync with what the user just submitted.
      if (input.baseUrl?.trim()) provider.baseUrl = input.baseUrl.trim()
      if (input.apiKey?.trim()) provider.apiKey = input.apiKey.trim()
    }

    const model: CustomModel = {
      id: input.model.id.trim(),
      name: input.model.name?.trim() || input.model.id.trim(),
      contextWindow: input.model.contextWindow ?? preset.defaultContextWindow,
      maxTokens: input.model.maxTokens ?? preset.defaultMaxTokens,
      reasoning: input.model.reasoning ?? preset.defaultReasoning,
      image: input.model.image ?? preset.defaultImage
    }

    const existing = provider.models.findIndex((entry) => entry.id === model.id)
    if (existing >= 0) provider.models[existing] = model
    else provider.models.push(model)

    await this.save(providers)
    return providers
  }

  /** Remove one model; drops the provider once its last model is gone. */
  async removeModel(providerId: string, modelId: string): Promise<StoredProvider[]> {
    const providers = await this.load()
    const provider = providers.find((entry) => entry.id === providerId)
    if (!provider) return providers

    provider.models = provider.models.filter((model) => model.id !== modelId)
    const kept = providers.filter((entry) => entry.id !== providerId || entry.models.length > 0)

    await this.save(kept)
    return kept
  }

  /** Strip the secrets before the providers cross the IPC boundary. */
  static toPublic(providers: StoredProvider[]): CustomProvider[] {
    return providers.map((provider) => ({
      id: provider.id,
      preset: provider.preset,
      name: provider.name,
      baseUrl: provider.baseUrl,
      api: provider.api,
      hasApiKey: Boolean(provider.apiKey),
      models: provider.models.map((model) => ({ ...model }))
    }))
  }
}

/**
 * Translate a stored provider into the shape pi's `registerProvider` expects.
 */
export function toPiProviderConfig(provider: StoredProvider): {
  name: string
  baseUrl: string
  api: string
  apiKey: string
  models: {
    id: string
    name: string
    input: ('text' | 'image')[]
    cost: { input: number; output: number; cacheRead: number; cacheWrite: number }
    reasoning: boolean
    contextWindow: number
    maxTokens: number
  }[]
} {
  return {
    name: provider.name,
    baseUrl: provider.baseUrl,
    api: provider.api,
    apiKey: provider.apiKey,
    models: provider.models.map((model) => ({
      id: model.id,
      name: model.name,
      input: model.image ? ['text', 'image'] : ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      reasoning: model.reasoning,
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens
    }))
  }
}
