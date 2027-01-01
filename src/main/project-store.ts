import fs from 'node:fs/promises'
import path from 'node:path'

const CONFIG_FILE = 'projects.json'
const CONFIG_VERSION = 1

/** A project as it is written to disk. */
export interface StoredProject {
  id: string
  name: string
  path: string
  createdAt: number
  updatedAt: number
  /** Last session selected inside this project. */
  lastSessionId: string | null
}

/** One conversation inside a project. Runtime state is never persisted. */
export interface StoredSession {
  id: string
  projectId: string
  /** Empty string means the conversation has no title yet. */
  title: string
  createdAt: number
  updatedAt: number
}

export interface StoredWorkspaceState {
  projects: StoredProject[]
  sessions: StoredSession[]
  activeProjectId: string | null
  activeSessionId: string | null
}

interface StoredFile {
  version: number
  projects: StoredProject[]
  sessions: StoredSession[]
  activeProjectId: string | null
  activeSessionId: string | null
}

export function emptyWorkspace(): StoredWorkspaceState {
  return { projects: [], sessions: [], activeProjectId: null, activeSessionId: null }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asTimestamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * Validate and repair persisted data. Broken or stale records are dropped
 * instead of crashing the app on startup.
 */
export function sanitizeWorkspace(value: unknown): StoredWorkspaceState {
  if (!isRecord(value)) return emptyWorkspace()

  const projects: StoredProject[] = []
  const projectIds = new Set<string>()
  const projectPaths = new Set<string>()

  if (Array.isArray(value.projects)) {
    for (const raw of value.projects) {
      if (!isRecord(raw)) continue
      const id = asString(raw.id)
      const rawPath = asString(raw.path)
      if (!id || !rawPath || projectIds.has(id)) continue
      const normalizedPath = path.resolve(rawPath)
      if (projectPaths.has(normalizedPath)) continue
      const name = asString(raw.name)?.trim() || path.basename(normalizedPath) || normalizedPath
      const createdAt = asTimestamp(raw.createdAt)
      const updatedAt = asTimestamp(raw.updatedAt) || createdAt
      const lastSessionId = asString(raw.lastSessionId)
      projects.push({
        id,
        name,
        path: normalizedPath,
        createdAt,
        updatedAt,
        lastSessionId
      })
      projectIds.add(id)
      projectPaths.add(normalizedPath)
    }
  }

  const sessions: StoredSession[] = []
  const sessionIds = new Set<string>()
  if (Array.isArray(value.sessions)) {
    for (const raw of value.sessions) {
      if (!isRecord(raw)) continue
      const id = asString(raw.id)
      const projectId = asString(raw.projectId)
      if (!id || !projectId || sessionIds.has(id) || !projectIds.has(projectId)) continue
      const createdAt = asTimestamp(raw.createdAt)
      const updatedAt = asTimestamp(raw.updatedAt) || createdAt
      sessions.push({
        id,
        projectId,
        title: asString(raw.title) ?? '',
        createdAt,
        updatedAt
      })
      sessionIds.add(id)
    }
  }

  const belongsToProject = (sessionId: string | null, projectId: string | null): boolean => {
    if (!sessionId || !projectId) return false
    return sessions.some((session) => session.id === sessionId && session.projectId === projectId)
  }

  // Repair each project's remembered session.
  for (const project of projects) {
    if (!belongsToProject(project.lastSessionId, project.id)) {
      project.lastSessionId =
        sessions.find((session) => session.projectId === project.id)?.id ?? null
    }
  }

  let activeProjectId = asString(value.activeProjectId)
  if (!activeProjectId || !projectIds.has(activeProjectId)) {
    activeProjectId = projects[0]?.id ?? null
  }

  let activeSessionId = asString(value.activeSessionId)
  if (!belongsToProject(activeSessionId, activeProjectId)) {
    const project = projects.find((entry) => entry.id === activeProjectId)
    activeSessionId =
      project?.lastSessionId ??
      sessions.find((session) => session.projectId === activeProjectId)?.id ??
      null
  }

  return { projects, sessions, activeProjectId, activeSessionId }
}

/**
 * Stores the project list and conversation metadata in the app's own
 * user-data directory (`projects.json`, mode 0600). The file never contains
 * API keys or session transcripts.
 */
export class ProjectStore {
  private readonly configDir: () => string

  constructor(configDir: () => string) {
    this.configDir = configDir
  }

  /** Resolved lazily, so `app.getPath` is only called once Electron is ready. */
  get configPath(): string {
    return path.join(this.configDir(), CONFIG_FILE)
  }

  /** Read the stored workspace; a missing or broken file yields an empty state. */
  async load(): Promise<StoredWorkspaceState> {
    try {
      const raw = await fs.readFile(this.configPath, 'utf8')
      return sanitizeWorkspace(JSON.parse(raw))
    } catch {
      return emptyWorkspace()
    }
  }

  /** Persist the workspace, keeping the file readable only by the owner. */
  async save(state: StoredWorkspaceState): Promise<void> {
    const payload: StoredFile = {
      version: CONFIG_VERSION,
      projects: state.projects,
      sessions: state.sessions,
      activeProjectId: state.activeProjectId,
      activeSessionId: state.activeSessionId
    }
    const directory = path.dirname(this.configPath)
    await fs.mkdir(directory, { recursive: true })
    const tempPath = `${this.configPath}.tmp-${process.pid}-${Date.now()}`
    await fs.writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 })
    try {
      await fs.rename(tempPath, this.configPath)
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => {
        // best effort cleanup
      })
      throw error
    }
    await fs.chmod(this.configPath, 0o600).catch(() => {
      // Some filesystems do not support chmod; the write above already set the mode.
    })
  }
}
