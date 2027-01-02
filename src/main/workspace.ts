import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  CUSTOM_PROVIDER_PRESETS,
  type AddCustomModelRequest,
  type AgentEventEnvelope,
  type AgentState,
  type AgentUiEvent,
  type AppSnapshot,
  type CustomProvider,
  type FileCreateRequest,
  type FileCreateResult,
  type FileImageResult,
  type FileListRequest,
  type FileListResult,
  type FilePathOutcome,
  type FileReadResult,
  type FileSearchRequest,
  type FileSearchResult,
  type FileWriteRequest,
  type FileWriteResult,
  type ImageAttachment,
  type ListProviderModelsRequest,
  type ModelOption,
  type Project,
  type PromptRequest,
  type ProviderModelInfo,
  type ProviderUsage,
  type QueueBehavior,
  type SessionMeta,
  type SessionSummary,
  type SkillOption,
  type WorkspaceEvent
} from '../shared/protocol.js'
import { CustomProviderStore, findPreset } from './custom-providers.js'
import {
  readProjectDocument as readDocument,
  readProjectImage as readImage,
  writeProjectDocument as writeDocument
} from './document-io.js'
import {
  createProjectEntry as createEntry,
  fileErrorCode,
  listProjectDirectory,
  resolveProjectEntry,
  searchProjectFiles
} from './project-files.js'
import {
  ProjectStore,
  type StoredProject,
  type StoredWorkspaceState
} from './project-store.js'
import { fetchProviderModels } from './provider-models.js'
import { httpFetch } from './http.js'
import { fetchProviderUsage } from './provider-usage.js'

/** The slice of an agent host the workspace service drives. */
export interface SessionHost {
  onEvent(listener: (event: AgentUiEvent) => void): () => void
  start(cwd: string): Promise<void>
  stop(): Promise<void>
  state(): AgentState
  prompt(text: string, behavior?: QueueBehavior, images?: ImageAttachment[]): Promise<void>
  abort(): Promise<void>
  /** Skills loaded for this session, offered by the composer's `/` menu. */
  listSkills(): SkillOption[]
  setModel(provider: string, modelId: string): Promise<void>
  setThinkingLevel(level: string): Promise<void>
  /** Reload user-added providers from the app store into this host's runtime. */
  refreshProviders(): Promise<void>
  /** Re-run model selection for this host and push the new state. */
  selectPreferredModel(preferred?: { providerId: string; modelId: string }): Promise<void>
}

export interface WorkspaceServiceOptions {
  configDir: () => string
  createHost: (sessionId: string, projectId: string) => SessionHost
  emitAgentEvent: (envelope: AgentEventEnvelope) => void
  emitWorkspaceEvent: (event: WorkspaceEvent) => void
  now?: () => number
}

interface SessionRecord {
  meta: SessionMeta
  host: SessionHost | null
  unsubscribe: (() => void) | null
  hostStarted: boolean
  starting: Promise<void> | null
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    const stats = await fs.stat(target)
    return stats.isDirectory()
  } catch {
    return false
  }
}

/** First non-empty line of a prompt, trimmed to a sidebar-friendly title. */
function deriveSessionTitle(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((entry) => entry.replace(/\s+/g, ' ').trim())
    .find(Boolean)
  if (!line) return ''
  return line.length > 48 ? `${line.slice(0, 47)}…` : line
}

function idleState(cwd: string): AgentState {
  return {
    running: false,
    model: null,
    thinkingLevel: null,
    tools: [],
    cwd,
    ready: false,
    error: null,
    modelFallback: null
  }
}

/**
 * Owns the project list, every conversation and its agent host. Each
 * conversation gets its own host, so a run in one project keeps streaming
 * while the user works in another.
 */
export class WorkspaceService {
  private readonly options: WorkspaceServiceOptions
  private readonly store: ProjectStore
  private readonly providerStore: CustomProviderStore
  private readonly now: () => number

  private readonly projects = new Map<string, StoredProject>()
  private readonly sessions = new Map<string, SessionRecord>()
  private projectOrder: string[] = []
  private sessionOrder: string[] = []
  private activeProjectId: string | null = null
  private activeSessionId: string | null = null

  constructor(options: WorkspaceServiceOptions) {
    this.options = options
    this.store = new ProjectStore(options.configDir)
    this.providerStore = new CustomProviderStore(options.configDir)
    this.now = options.now ?? (() => Date.now())
  }

  /** Load persisted projects/sessions and start the restored active session. */
  async init(): Promise<void> {
    const stored = await this.store.load()
    this.projects.clear()
    this.sessions.clear()
    this.projectOrder = []
    this.sessionOrder = []

    for (const project of stored.projects) {
      this.projects.set(project.id, { ...project })
      this.projectOrder.push(project.id)
    }
    for (const session of stored.sessions) {
      this.addSessionRecord({ ...session })
    }

    let changed = false
    for (const projectId of this.projectOrder) {
      if (this.projectSessionIds(projectId).length === 0) {
        const meta = this.createSessionMeta(projectId, '')
        this.addSessionRecord(meta)
        changed = true
      }
    }

    let activeProjectId: string | null =
      stored.activeProjectId && this.projects.has(stored.activeProjectId)
        ? stored.activeProjectId
        : (this.projectOrder[0] ?? null)

    if (activeProjectId && !this.projects.has(activeProjectId)) activeProjectId = null

    let activeSessionId: string | null = null
    if (activeProjectId) {
      const project = this.projects.get(activeProjectId)!
      const storedActive = stored.activeSessionId
      if (storedActive && this.isProjectSession(storedActive, activeProjectId)) {
        activeSessionId = storedActive
      } else if (project.lastSessionId && this.isProjectSession(project.lastSessionId, activeProjectId)) {
        activeSessionId = project.lastSessionId
      } else {
        activeSessionId = this.firstSessionOf(activeProjectId)
      }
      if (activeSessionId && project.lastSessionId !== activeSessionId) {
        project.lastSessionId = activeSessionId
        changed = true
      }
    }

    if (
      changed ||
      activeProjectId !== stored.activeProjectId ||
      activeSessionId !== stored.activeSessionId
    ) {
      this.activeProjectId = activeProjectId
      this.activeSessionId = activeSessionId
      await this.persist()
    } else {
      this.activeProjectId = activeProjectId
      this.activeSessionId = activeSessionId
    }

    if (this.activeSessionId) {
      const record = this.sessions.get(this.activeSessionId)
      if (record) await this.ensureHost(record)
    }
  }

  /** Snapshot of every project and session, with live the runtime state. */
  async getSnapshot(): Promise<AppSnapshot> {
    const projects: Project[] = []
    for (const projectId of this.projectOrder) {
      const project = this.projects.get(projectId)!
      projects.push({
        id: project.id,
        name: project.name,
        path: project.path,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        missing: !(await isDirectory(project.path))
      })
    }

    const sessions: SessionSummary[] = []
    for (const sessionId of this.sessionOrder) {
      const record = this.sessions.get(sessionId)!
      const project = this.projects.get(record.meta.projectId)
      sessions.push({ ...record.meta, state: this.recordState(record, project) })
    }

    return {
      projects,
      sessions,
      activeProjectId: this.activeProjectId,
      activeSessionId: this.activeSessionId
    }
  }

  async addProject(folderPath: string): Promise<AppSnapshot> {
    const trimmed = (folderPath ?? '').trim()
    if (!trimmed) throw new Error('A folder path is required.')
    const resolved = path.resolve(trimmed)

    let stats
    try {
      stats = await fs.stat(resolved)
    } catch {
      throw new Error(`Folder does not exist: ${resolved}`)
    }
    if (!stats.isDirectory()) {
      throw new Error(`Not a folder: ${resolved}`)
    }

    const existing = this.projectOrder
      .map((id) => this.projects.get(id)!)
      .find((project) => project.path === resolved)
    if (existing) return this.selectProject(existing.id)

    const time = this.now()
    const project: StoredProject = {
      id: this.newId('project'),
      name: path.basename(resolved) || resolved,
      path: resolved,
      createdAt: time,
      updatedAt: time,
      lastSessionId: null
    }
    this.projects.set(project.id, project)
    this.projectOrder.push(project.id)

    const record = this.addSessionRecord(this.createSessionMeta(project.id, ''))
    project.lastSessionId = record.meta.id
    this.activeProjectId = project.id
    this.activeSessionId = record.meta.id

    await this.persist()
    await this.ensureHost(record)
    return this.broadcastSnapshot()
  }

  /** Remove a project from the app. The folder on disk is never touched. */
  async removeProject(projectId: string): Promise<AppSnapshot> {
    const project = this.projects.get(projectId)
    if (!project) throw new Error(`Unknown project: ${projectId}`)

    const sessionIds = this.projectSessionIds(projectId)
    const removed = new Set(sessionIds)
    for (const sessionId of sessionIds) {
      const record = this.sessions.get(sessionId)
      if (record) await this.stopRecord(record)
      this.sessions.delete(sessionId)
    }
    this.sessionOrder = this.sessionOrder.filter((id) => !removed.has(id))
    this.projectOrder = this.projectOrder.filter((id) => id !== projectId)
    this.projects.delete(projectId)

    if (this.activeProjectId === projectId) {
      const nextProjectId = this.projectOrder[0] ?? null
      this.activeProjectId = nextProjectId
      if (nextProjectId) {
        const nextProject = this.projects.get(nextProjectId)!
        let nextSessionId =
          nextProject.lastSessionId && this.isProjectSession(nextProject.lastSessionId, nextProjectId)
            ? nextProject.lastSessionId
            : this.firstSessionOf(nextProjectId)
        if (!nextSessionId) {
          const meta = this.createSessionMeta(nextProjectId, '')
          this.addSessionRecord(meta)
          nextSessionId = meta.id
        }
        nextProject.lastSessionId = nextSessionId
        this.activeSessionId = nextSessionId
      } else {
        this.activeSessionId = null
      }
    } else if (this.activeSessionId && removed.has(this.activeSessionId)) {
      this.activeSessionId = null
    }

    await this.persist()
    if (this.activeSessionId) {
      const nextRecord = this.sessions.get(this.activeSessionId)
      if (nextRecord) await this.ensureHost(nextRecord)
    }
    return this.broadcastSnapshot()
  }

  async renameProject(projectId: string, name: string): Promise<AppSnapshot> {
    const project = this.projects.get(projectId)
    if (!project) throw new Error(`Unknown project: ${projectId}`)
    const trimmed = (name ?? '').trim()
    if (!trimmed) throw new Error('Project name cannot be empty.')
    project.name = trimmed
    project.updatedAt = this.now()
    await this.persist()
    return this.broadcastSnapshot()
  }

  /** Switch the current project; its last selected session becomes active. */
  async selectProject(projectId: string): Promise<AppSnapshot> {
    const project = this.projects.get(projectId)
    if (!project) throw new Error(`Unknown project: ${projectId}`)

    let sessionId =
      project.lastSessionId && this.isProjectSession(project.lastSessionId, projectId)
        ? project.lastSessionId
        : this.firstSessionOf(projectId)
    if (!sessionId) {
      const meta = this.createSessionMeta(projectId, '')
      this.addSessionRecord(meta)
      sessionId = meta.id
    }

    project.lastSessionId = sessionId
    this.activeProjectId = projectId
    this.activeSessionId = sessionId
    await this.persist()

    const record = this.sessions.get(sessionId)
    if (record) await this.ensureHost(record)
    return this.broadcastSnapshot()
  }

  async createSession(projectId: string, title = ''): Promise<AppSnapshot> {
    const project = this.projects.get(projectId)
    if (!project) throw new Error(`Unknown project: ${projectId}`)

    const time = this.now()
    const record = this.addSessionRecord(this.createSessionMeta(projectId, (title ?? '').trim()))
    project.lastSessionId = record.meta.id
    project.updatedAt = time
    this.activeProjectId = projectId
    this.activeSessionId = record.meta.id

    await this.persist()
    await this.ensureHost(record)
    return this.broadcastSnapshot()
  }

  async renameSession(sessionId: string, title: string): Promise<AppSnapshot> {
    const record = this.sessions.get(sessionId)
    if (!record) throw new Error(`Unknown session: ${sessionId}`)
    const trimmed = (title ?? '').trim()
    if (!trimmed) throw new Error('Conversation name cannot be empty.')
    record.meta.title = trimmed
    record.meta.updatedAt = this.now()
    await this.persist()
    return this.broadcastSnapshot()
  }

  /** Delete a conversation and stop its host. Project folders are never touched. */
  async deleteSession(sessionId: string): Promise<AppSnapshot> {
    const record = this.sessions.get(sessionId)
    if (!record) throw new Error(`Unknown session: ${sessionId}`)

    const projectId = record.meta.projectId
    const project = this.projects.get(projectId)
    const wasActive = this.activeSessionId === sessionId

    await this.stopRecord(record)
    this.sessions.delete(sessionId)
    this.sessionOrder = this.sessionOrder.filter((id) => id !== sessionId)

    if (project) {
      if (project.lastSessionId === sessionId) project.lastSessionId = null
      if (this.projectSessionIds(projectId).length === 0) {
        const fresh = this.addSessionRecord(this.createSessionMeta(projectId, ''))
        project.lastSessionId = fresh.meta.id
      }
      if (wasActive) {
        const ids = this.projectSessionIds(projectId)
        const nextId =
          project.lastSessionId && ids.includes(project.lastSessionId)
            ? project.lastSessionId
            : (ids[0] ?? null)
        this.activeSessionId = nextId
        if (nextId) project.lastSessionId = nextId
      } else if (!project.lastSessionId) {
        project.lastSessionId =
          this.activeSessionId && this.isProjectSession(this.activeSessionId, projectId)
            ? this.activeSessionId
            : (this.firstSessionOf(projectId) ?? null)
      }
    } else if (wasActive) {
      this.activeSessionId = null
    }

    await this.persist()
    if (this.activeSessionId) {
      const nextRecord = this.sessions.get(this.activeSessionId)
      if (nextRecord) await this.ensureHost(nextRecord)
    }
    return this.broadcastSnapshot()
  }

  async selectSession(sessionId: string): Promise<AppSnapshot> {
    const record = this.sessions.get(sessionId)
    if (!record) throw new Error(`Unknown session: ${sessionId}`)
    const project = this.projects.get(record.meta.projectId)
    if (!project) throw new Error(`Unknown project: ${record.meta.projectId}`)

    this.activeProjectId = project.id
    this.activeSessionId = sessionId
    project.lastSessionId = sessionId
    await this.persist()

    await this.ensureHost(record)
    return this.broadcastSnapshot()
  }

  async prompt(sessionId: string, request: PromptRequest): Promise<void> {
    const record = this.sessions.get(sessionId)
    if (!record) throw new Error(`Unknown session: ${sessionId}`)
    const projectId = record.meta.projectId
    const project = this.projects.get(projectId)
    const text = request?.text ?? ''

    if (project && !(await isDirectory(project.path))) {
      this.emitAgentEvent({
        sessionId,
        projectId,
        event: { type: 'error', message: `Project folder is not available: ${project.path}` }
      })
      return
    }

    const host = await this.ensureHost(record)
    if (!host) {
      this.emitAgentEvent({
        sessionId,
        projectId,
        event: { type: 'error', message: 'Agent session is not ready yet.' }
      })
      return
    }

    if (!record.meta.title.trim()) {
      const title = deriveSessionTitle(text)
      if (title) {
        record.meta.title = title
        record.meta.updatedAt = this.now()
        await this.persist()
        await this.broadcastSnapshot()
      }
    }

    await host.prompt(text, request?.behavior ?? 'followUp', request?.images ?? [])
  }

  async abort(sessionId: string): Promise<void> {
    const record = this.sessions.get(sessionId)
    if (!record?.host) return
    await record.host.abort()
  }

  async getState(sessionId?: string): Promise<AgentState> {
    const record = sessionId
      ? this.sessions.get(sessionId)
      : this.activeSessionId
        ? this.sessions.get(this.activeSessionId)
        : undefined
    if (record) {
      return this.recordState(record, this.projects.get(record.meta.projectId))
    }
    const project = this.activeProjectId ? this.projects.get(this.activeProjectId) : undefined
    return idleState(project?.path ?? '')
  }

  async setModel(sessionId: string, provider: string, modelId: string): Promise<void> {
    const record = this.sessions.get(sessionId)
    if (!record) throw new Error(`Unknown session: ${sessionId}`)
    const host = await this.ensureHost(record)
    if (!host) return
    await host.setModel(provider, modelId)
    await this.broadcastSnapshot()
  }

  async setThinkingLevel(sessionId: string, level: string): Promise<void> {
    const record = this.sessions.get(sessionId)
    if (!record) throw new Error(`Unknown session: ${sessionId}`)
    const host = await this.ensureHost(record)
    if (!host) return
    await host.setThinkingLevel(level)
    await this.broadcastSnapshot()
  }

  /** List one directory inside a project; errors come back as readable codes. */
  async listProjectFiles(request: FileListRequest): Promise<FileListResult> {
    const requestedPath = typeof request?.path === 'string' ? request.path : ''
    const project = request?.projectId ? this.projects.get(request.projectId) : undefined
    if (!project) {
      return { path: requestedPath, entries: [], error: 'not_found' }
    }
    try {
      const listed = await listProjectDirectory(project.path, requestedPath)
      return { path: listed.path, entries: listed.entries }
    } catch (error) {
      return { path: requestedPath, entries: [], error: fileErrorCode(error) }
    }
  }

  /** Search project files by path for the composer's `@` mention menu. */
  async searchProjectFiles(request: FileSearchRequest): Promise<FileSearchResult> {
    const query = typeof request?.query === 'string' ? request.query : ''
    const project = request?.projectId ? this.projects.get(request.projectId) : undefined
    if (!project) {
      return { entries: [], truncated: false, error: 'not_found' }
    }
    try {
      const result = await searchProjectFiles(project.path, query, request.limit, {
        includeDirectories: request.includeDirectories === true
      })
      return { entries: result.entries, truncated: result.truncated }
    } catch (error) {
      return { entries: [], truncated: false, error: fileErrorCode(error) }
    }
  }

  /** Create an empty file or folder inside a project folder. */
  async createProjectEntry(request: FileCreateRequest): Promise<FileCreateResult> {
    const project = request?.projectId ? this.projects.get(request.projectId) : undefined
    if (!project) return { ok: false, error: 'not_found' }
    try {
      const node = await createEntry(
        project.path,
        typeof request.path === 'string' ? request.path : '',
        request.name,
        request.kind
      )
      return { ok: true, node }
    } catch (error) {
      return { ok: false, error: fileErrorCode(error) }
    }
  }

  /**
   * Resolve a project-relative path to an absolute location on disk. Used by
   * the file pane's context menu, so every path is validated the same way
   * directory listings are.
   */
  async resolveProjectPath(projectId: string, relativePath = ''): Promise<FilePathOutcome> {
    const project = projectId ? this.projects.get(projectId) : undefined
    if (!project) {
      return { error: 'not_found' }
    }
    try {
      const resolved = await resolveProjectEntry(project.path, relativePath)
      return {
        absolute: resolved.absolute,
        isDirectory: resolved.isDirectory,
        relative: resolved.relative
      }
    } catch (error) {
      return { error: fileErrorCode(error) }
    }
  }

  /** Read a project text file for the document view. */
  async readProjectDocument(projectId: string, relativePath: string): Promise<FileReadResult> {
    const project = projectId ? this.projects.get(projectId) : undefined
    if (!project) {
      return { ok: false, error: 'not_found' }
    }
    try {
      return await readDocument(project.path, relativePath)
    } catch (error) {
      return { ok: false, error: fileErrorCode(error) }
    }
  }

  /** Write a project text file back, refusing to overwrite outside changes. */
  async writeProjectDocument(
    projectId: string,
    request: FileWriteRequest
  ): Promise<FileWriteResult> {
    const project = projectId ? this.projects.get(projectId) : undefined
    if (!project) {
      return { ok: false, error: 'not_found' }
    }
    try {
      return await writeDocument(project.path, request)
    } catch (error) {
      return { ok: false, error: fileErrorCode(error) }
    }
  }

  /** Read a project image as a data URL. */
  async readProjectImage(projectId: string, relativePath: string): Promise<FileImageResult> {
    const project = projectId ? this.projects.get(projectId) : undefined
    if (!project) {
      return { ok: false, error: 'not_found' }
    }
    try {
      return await readImage(project.path, relativePath)
    } catch (error) {
      return { ok: false, error: fileErrorCode(error) }
    }
  }

  /** Skills loaded for one session, offered by the composer's `/` menu. */
  async listSkills(sessionId: string): Promise<SkillOption[]> {
    const record = sessionId ? this.sessions.get(sessionId) : undefined
    if (!record) return []
    const host = await this.ensureHost(record)
    if (!host) return []
    try {
      return host.listSkills()
    } catch (error) {
      console.error('[workspace] could not list skills', error)
      return []
    }
  }

  /** Models the user added in the settings dialog. */
  async listModels(): Promise<ModelOption[]> {
    const providers = await this.listCustomProviders()
    const models: ModelOption[] = []
    for (const provider of providers) {
      for (const model of provider.models) {
        models.push({
          provider: provider.id,
          id: model.id,
          name: model.name,
          thinking: model.reasoning,
          contextWindow: model.contextWindow,
          providerLabel: provider.name
        })
      }
    }
    return models
  }

  async listCustomProviders(): Promise<CustomProvider[]> {
    return CustomProviderStore.toPublic(await this.providerStore.load())
  }

  /**
   * Remaining quota of every provider that reports one. Only providers the
   * user configured (an API key is stored) are queried; a provider that fails
   * to answer comes back with its error instead of breaking the whole list.
   */
  async listProviderUsage(): Promise<ProviderUsage[]> {
    const stored = await this.providerStore.load()
    const reports: ProviderUsage[] = []

    for (const preset of CUSTOM_PROVIDER_PRESETS) {
      if (!preset.usageUrl) continue
      const provider = stored.find((entry) => entry.id === preset.providerId)
      if (!provider?.apiKey) continue

      try {
        const usage = await fetchProviderUsage({
          preset: preset.id,
          provider: preset.name,
          usageUrl: preset.usageUrl,
          apiKey: provider.apiKey,
          fetchImpl: httpFetch
        })
        reports.push({
          preset: preset.id,
          provider: usage.provider,
          windows: usage.windows
        })
      } catch (error) {
        reports.push({
          preset: preset.id,
          provider: preset.name,
          windows: [],
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }
    return reports
  }

  async listProviderModels(request: ListProviderModelsRequest): Promise<ProviderModelInfo[]> {
    const preset = findPreset(request?.preset ?? '')
    if (!preset) {
      throw new Error(`Unknown provider preset: ${request?.preset ?? ''}`)
    }
    const baseUrl = request.baseUrl?.trim() || preset.baseUrl
    const stored = await this.providerStore.load()
    const provider = stored.find((entry) => entry.id === preset.providerId)
    const apiKey = request.apiKey?.trim() || provider?.apiKey || ''
    if (!apiKey) {
      throw new Error('An API key is required to list the models of a provider.')
    }
    return fetchProviderModels({ baseUrl, apiKey, fetchImpl: httpFetch })
  }

  async addCustomModel(request: AddCustomModelRequest): Promise<CustomProvider[]> {
    const preset = findPreset(request?.preset ?? '')
    if (!preset) {
      throw new Error(`Unknown provider preset: ${request?.preset ?? ''}`)
    }
    const modelId = request.model?.id?.trim()
    if (!modelId) {
      throw new Error('A model id is required.')
    }

    await this.providerStore.addModel(preset, {
      baseUrl: request.baseUrl,
      apiKey: request.apiKey,
      model: {
        id: modelId,
        name: request.model.name,
        contextWindow: request.model.contextWindow,
        maxTokens: request.model.maxTokens,
        reasoning: request.model.reasoning,
        image: request.model.image
      }
    })

    await this.syncProviders()
    const active = this.activeSessionRecord()
    if (active?.host) {
      try {
        await active.host.selectPreferredModel({ providerId: preset.providerId, modelId })
      } catch (error) {
        console.error('[workspace] could not select the added model', error)
      }
    }

    return CustomProviderStore.toPublic(await this.providerStore.load())
  }

  async removeCustomModel(providerId: string, modelId: string): Promise<CustomProvider[]> {
    const stored = await this.providerStore.removeModel(providerId, modelId)
    await this.syncProviders()
    for (const record of this.sessions.values()) {
      if (!record.host) continue
      try {
        await record.host.selectPreferredModel()
      } catch (error) {
        console.error('[workspace] could not re-select a model after removal', error)
      }
    }
    return CustomProviderStore.toPublic(stored)
  }

  /** Stop every host; called when the app quits. */
  async dispose(): Promise<void> {
    for (const record of this.sessions.values()) {
      await this.stopRecord(record)
    }
  }

  private async syncProviders(): Promise<void> {
    for (const record of this.sessions.values()) {
      if (!record.host) continue
      try {
        await record.host.refreshProviders()
      } catch (error) {
        console.error('[workspace] provider sync failed', error)
      }
    }
  }

  private newId(prefix: string): string {
    return `${prefix}_${randomUUID()}`
  }

  private createSessionMeta(projectId: string, title: string): SessionMeta {
    const time = this.now()
    return { id: this.newId('session'), projectId, title, createdAt: time, updatedAt: time }
  }

  private addSessionRecord(meta: SessionMeta): SessionRecord {
    const record: SessionRecord = {
      meta,
      host: null,
      unsubscribe: null,
      hostStarted: false,
      starting: null
    }
    this.sessions.set(meta.id, record)
    this.sessionOrder.push(meta.id)
    return record
  }

  private projectSessionIds(projectId: string): string[] {
    return this.sessionOrder.filter(
      (sessionId) => this.sessions.get(sessionId)?.meta.projectId === projectId
    )
  }

  private firstSessionOf(projectId: string): string | null {
    return this.projectSessionIds(projectId)[0] ?? null
  }

  private isProjectSession(sessionId: string, projectId: string): boolean {
    const record = this.sessions.get(sessionId)
    return Boolean(record && record.meta.projectId === projectId)
  }

  private activeSessionRecord(): SessionRecord | undefined {
    return this.activeSessionId ? this.sessions.get(this.activeSessionId) : undefined
  }

  private recordState(record: SessionRecord, project: StoredProject | undefined): AgentState {
    if (record.host) return record.host.state()
    return idleState(project?.path ?? '')
  }

  private async toStoredState(): Promise<StoredWorkspaceState> {
    return {
      projects: this.projectOrder.map((id) => ({ ...this.projects.get(id)! })),
      sessions: this.sessionOrder.map((id) => ({ ...this.sessions.get(id)!.meta })),
      activeProjectId: this.activeProjectId,
      activeSessionId: this.activeSessionId
    }
  }

  private async persist(): Promise<void> {
    await this.store.save(await this.toStoredState())
  }

  private async ensureHost(record: SessionRecord): Promise<SessionHost | null> {
    const project = this.projects.get(record.meta.projectId)
    if (!project) return null
    if (record.starting) {
      await record.starting
      return record.host
    }
    if (record.hostStarted && record.host) return record.host
    if (!(await isDirectory(project.path))) return null

    let host = record.host
    if (!host) {
      try {
        host = this.options.createHost(record.meta.id, record.meta.projectId)
      } catch (error) {
        this.emitAgentEvent({
          sessionId: record.meta.id,
          projectId: record.meta.projectId,
          event: { type: 'error', message: errorMessage(error) }
        })
        return null
      }
      record.host = host
      record.unsubscribe = host.onEvent((event) => {
        this.emitAgentEvent({
          sessionId: record.meta.id,
          projectId: record.meta.projectId,
          event
        })
      })
    }

    const startingHost = host
    record.starting = (async () => {
      try {
        await startingHost.start(project.path)
      } catch (error) {
        this.emitAgentEvent({
          sessionId: record.meta.id,
          projectId: record.meta.projectId,
          event: { type: 'error', message: errorMessage(error) }
        })
      } finally {
        record.hostStarted = true
        record.starting = null
      }
    })()
    await record.starting
    return host
  }

  private async stopRecord(record: SessionRecord): Promise<void> {
    if (record.starting) {
      try {
        await record.starting
      } catch {
        // start failures are already reported as events
      }
    }
    const host = record.host
    record.host = null
    record.hostStarted = false
    if (record.unsubscribe) {
      try {
        record.unsubscribe()
      } catch {
        // ignore listener cleanup errors
      }
      record.unsubscribe = null
    }
    if (host) {
      try {
        await host.stop()
      } catch (error) {
        console.error('[workspace] could not stop a session host', error)
      }
    }
  }

  private emitAgentEvent(envelope: AgentEventEnvelope): void {
    try {
      this.options.emitAgentEvent(envelope)
    } catch (error) {
      console.error('[workspace] agent event listener failed', error)
    }
  }

  private emitWorkspaceEvent(event: WorkspaceEvent): void {
    try {
      this.options.emitWorkspaceEvent(event)
    } catch (error) {
      console.error('[workspace] workspace event listener failed', error)
    }
  }

  private async broadcastSnapshot(): Promise<AppSnapshot> {
    const snapshot = await this.getSnapshot()
    this.emitWorkspaceEvent({ type: 'snapshot', snapshot })
    return snapshot
  }
}
