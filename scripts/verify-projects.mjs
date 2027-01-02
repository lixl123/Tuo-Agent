/**
 * Headless verification of the project/session/file-pane core. Compiles the
 * main-process modules with tsc into a temp directory and drives them with a
 * fake agent host, so no model API key or Electron window is needed.
 *
 *   node scripts/verify-projects.mjs
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tscBin = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc')

let passed = 0
let failed = 0
const failures = []

function check(condition, label) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${label}`)
  } else {
    failed += 1
    failures.push(label)
    console.log(`  FAIL ${label}`)
  }
}

function section(title) {
  console.log(`\n${title}`)
}

async function rejects(promise, pattern) {
  try {
    await promise
    return false
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return pattern instanceof RegExp ? pattern.test(message) : message.includes(pattern)
  }
}

function waitFor(predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer)
        resolve()
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer)
        reject(new Error('timed out waiting for condition'))
      }
    }, 5)
  })
}

function buildModules(outDir) {
  const args = [
    tscBin,
    path.join(repoRoot, 'src/main/project-store.ts'),
    path.join(repoRoot, 'src/main/project-files.ts'),
    path.join(repoRoot, 'src/main/workspace.ts'),
    path.join(repoRoot, 'src/main/file-actions.ts'),
    path.join(repoRoot, 'src/main/document-io.ts'),
    path.join(repoRoot, 'src/main/external-url.ts'),
    path.join(repoRoot, 'src/main/menu.ts'),
    '--outDir',
    outDir,
    '--rootDir',
    path.join(repoRoot, 'src'),
    '--target',
    'ES2022',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--lib',
    'ES2023,DOM',
    '--types',
    'node',
    '--skipLibCheck',
    '--strict',
    '--esModuleInterop',
    '--allowSyntheticDefaultImports'
  ]
  execFileSync(process.execPath, args, { stdio: 'pipe' })
  fs.writeFileSync(path.join(outDir, 'package.json'), '{"type":"module"}\n')
  writeElectronStub(outDir)
}

/**
 * The compiled main-process modules import `electron` (the proxy aware HTTP
 * transport), which cannot be resolved from a directory outside the
 * repository. A stub with the members that are used keeps the harness
 * headless: the app is never ready, so a request falls back to Node's fetch.
 */
function writeElectronStub(outDir) {
  const stubDir = path.join(outDir, 'node_modules', 'electron')
  fs.mkdirSync(stubDir, { recursive: true })
  fs.writeFileSync(
    path.join(stubDir, 'package.json'),
    JSON.stringify({ name: 'electron', version: '0.0.0', type: 'module', main: 'index.js' })
  )
  fs.writeFileSync(
    path.join(stubDir, 'index.js'),
    [
      'export const app = { isReady: () => false }',
      "export const net = { fetch: async () => { throw new Error('electron.net is unavailable in the headless harness') } }",
      ''
    ].join('\n')
  )
}

class FakeHost {
  constructor(sessionId, projectId) {
    this.sessionId = sessionId
    this.projectId = projectId
    this.listeners = new Set()
    this.cwd = null
    this.started = false
    this.stopped = false
    this.running = false
    this.model = null
    this.thinkingLevel = null
    this.prompts = []
    this.aborts = 0
    this.modelsSet = []
    this.refreshCount = 0
    this.preferredCalls = []
    this.holdPrompt = false
    this.releasePrompt = null
    this.skills = []
  }

  onEvent(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(event) {
    for (const listener of [...this.listeners]) listener(event)
  }

  async start(cwd) {
    this.cwd = cwd
    this.started = true
    this.emit({ type: 'session', model: this.model, thinkingLevel: null, tools: ['read'], cwd })
    this.emit({ type: 'status', running: false })
  }

  async stop() {
    this.stopped = true
  }

  state() {
    return {
      running: this.running,
      model: this.model,
      thinkingLevel: this.thinkingLevel,
      tools: this.started ? ['read'] : [],
      cwd: this.cwd ?? '',
      ready: this.started && !this.stopped,
      error: null,
      modelFallback: null
    }
  }

  async prompt(text, behavior = 'followUp', images = []) {
    this.prompts.push({ text, behavior, images })
    this.running = true
    this.emit({ type: 'status', running: true })
    if (this.holdPrompt) {
      await new Promise((resolve) => {
        this.releasePrompt = resolve
      })
    }
    this.running = false
    this.emit({ type: 'status', running: false })
    this.emit({ type: 'settled', aborted: false })
  }

  release() {
    if (this.releasePrompt) {
      const resolve = this.releasePrompt
      this.releasePrompt = null
      resolve()
    }
  }

  async abort() {
    this.aborts += 1
  }

  listSkills() {
    return this.skills
  }

  async setModel(provider, modelId) {
    this.modelsSet.push(`${provider}/${modelId}`)
    this.model = `${provider}/${modelId}`
  }

  async setThinkingLevel(level) {
    this.thinkingLevel = level
  }

  async refreshProviders() {
    this.refreshCount += 1
  }

  async selectPreferredModel(preferred) {
    this.preferredCalls.push(preferred ?? null)
  }
}

function makeFactory() {
  const hosts = new Map()
  const created = []
  return {
    hosts,
    created,
    createHost(sessionId, projectId) {
      const host = new FakeHost(sessionId, projectId)
      hosts.set(sessionId, host)
      created.push(host)
      return host
    }
  }
}

function makeService(workspaceModule, configDir, factory, events) {
  return new workspaceModule.WorkspaceService({
    configDir: () => configDir,
    createHost: factory.createHost,
    emitAgentEvent: (envelope) => events.agent.push(envelope),
    emitWorkspaceEvent: (event) => events.workspace.push(event)
  })
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tuo-verify-projects-'))
  const outDir = path.join(tempRoot, 'compiled')
  fs.mkdirSync(outDir, { recursive: true })

  try {
    buildModules(outDir)
    const storeModule = await import(
      pathToFileURL(path.join(outDir, 'main/project-store.js')).href
    )
    const filesModule = await import(
      pathToFileURL(path.join(outDir, 'main/project-files.js')).href
    )
    const workspaceModule = await import(
      pathToFileURL(path.join(outDir, 'main/workspace.js')).href
    )
    const fileActionsModule = await import(
      pathToFileURL(path.join(outDir, 'main/file-actions.js')).href
    )
    const externalUrlModule = await import(
      pathToFileURL(path.join(outDir, 'main/external-url.js')).href
    )
    const menuModule = await import(pathToFileURL(path.join(outDir, 'main/menu.js')).href)
    const { isExternalUrl, isSamePage } = externalUrlModule
    const { buildMenuTemplate, localeFromOs, menuLocale } = menuModule
    const { ProjectStore, sanitizeWorkspace } = storeModule
    const { WorkspaceService } = workspaceModule
    const { showInFolder, openWithDefault, copyPath } = fileActionsModule

    /* ------------------------------------------------------------ */
    section('ProjectStore persistence')

    const storeDir = path.join(tempRoot, 'store')
    const store = new ProjectStore(() => storeDir)
    check(store.configPath === path.join(storeDir, 'projects.json'), 'config path is projects.json in userData')

    const empty = await store.load()
    check(
      empty.projects.length === 0 && empty.sessions.length === 0 && empty.activeProjectId === null,
      'missing file loads an empty workspace'
    )

    const now = 1_700_000_000_000
    const state = {
      projects: [
        {
          id: 'p1',
          name: 'Alpha',
          path: path.join(tempRoot, 'alpha'),
          createdAt: now,
          updatedAt: now,
          lastSessionId: 's1'
        }
      ],
      sessions: [
        { id: 's1', projectId: 'p1', title: 'First chat', createdAt: now, updatedAt: now }
      ],
      activeProjectId: 'p1',
      activeSessionId: 's1'
    }
    await store.save(state)
    const mode = fs.statSync(store.configPath).mode & 0o777
    check(mode === 0o600, `projects.json is written with mode 0600 (got ${mode.toString(8)})`)
    const reloaded = await store.load()
    check(
      reloaded.projects.length === 1 &&
        reloaded.projects[0].name === 'Alpha' &&
        reloaded.projects[0].lastSessionId === 's1' &&
        reloaded.sessions.length === 1 &&
        reloaded.sessions[0].title === 'First chat' &&
        reloaded.activeProjectId === 'p1' &&
        reloaded.activeSessionId === 's1',
      'saved workspace round-trips'
    )

    fs.writeFileSync(store.configPath, '{ this is not json')
    const corrupt = await store.load()
    check(corrupt.projects.length === 0 && corrupt.activeProjectId === null, 'corrupt file falls back to empty')

    const repaired = sanitizeWorkspace({
      projects: [
        { id: 'p1', name: '', path: path.join(tempRoot, 'alpha'), createdAt: 1, updatedAt: 2, lastSessionId: 'missing' },
        { id: 'p1', name: 'dup', path: path.join(tempRoot, 'dup'), createdAt: 1, updatedAt: 1 },
        { id: 'p2', name: 'Beta', path: path.join(tempRoot, 'beta'), createdAt: 1, updatedAt: 1 }
      ],
      sessions: [
        { id: 's1', projectId: 'p1', title: 'kept', createdAt: 1, updatedAt: 1 },
        { id: 's2', projectId: 'unknown', title: 'orphan', createdAt: 1, updatedAt: 1 }
      ],
      activeProjectId: 'nope',
      activeSessionId: 's2'
    })
    check(
      repaired.projects.length === 2 &&
        repaired.projects[0].name === 'alpha' &&
        repaired.sessions.length === 1 &&
        repaired.sessions[0].id === 's1' &&
        repaired.activeProjectId === 'p1' &&
        repaired.activeSessionId === 's1' &&
        repaired.projects[0].lastSessionId === 's1',
      'sanitize drops duplicates/orphans and repairs active ids'
    )

    /* ------------------------------------------------------------ */
    section('WorkspaceService: projects, sessions and host routing')

    const projectA = path.join(tempRoot, 'project-a')
    const projectB = path.join(tempRoot, 'project-b')
    const projectC = path.join(tempRoot, 'project-c')
    fs.mkdirSync(projectA, { recursive: true })
    fs.mkdirSync(projectB, { recursive: true })
    fs.mkdirSync(projectC, { recursive: true })

    const configDir = path.join(tempRoot, 'config')
    const events1 = { agent: [], workspace: [] }
    const factory1 = makeFactory()
    const service1 = makeService(workspaceModule, configDir, factory1, events1)

    await service1.init()
    const initial = await service1.getSnapshot()
    check(
      initial.projects.length === 0 && initial.sessions.length === 0 && initial.activeSessionId === null,
      'fresh workspace starts empty'
    )

    const addedA = await service1.addProject(projectA)
    check(
      addedA.projects.length === 1 &&
        addedA.projects[0].name === 'project-a' &&
        addedA.projects[0].path === projectA &&
        addedA.projects[0].missing === false,
      'addProject creates a project named after the folder'
    )
    check(
      addedA.sessions.length === 1 &&
        addedA.activeSessionId === addedA.sessions[0].id &&
        addedA.activeProjectId === addedA.projects[0].id,
      'addProject creates and selects an initial conversation'
    )
    const sessionA1 = addedA.sessions[0].id
    const hostA1 = factory1.hosts.get(sessionA1)
    check(
      Boolean(hostA1) && hostA1.started && hostA1.cwd === projectA,
      'the initial conversation gets its own host started in the project folder'
    )
    check(
      events1.agent.some((e) => e.sessionId === sessionA1 && e.event.type === 'session'),
      'agent events are wrapped with the session id envelope'
    )
    check(
      (fs.statSync(path.join(configDir, 'projects.json')).mode & 0o777) === 0o600,
      'workspace state is persisted in projects.json with mode 0600'
    )
    check(
      await rejects(service1.addProject(path.join(tempRoot, 'does-not-exist')), 'does not exist'),
      'adding a missing folder fails with a readable error'
    )

    const withNewSession = await service1.createSession(addedA.projects[0].id)
    check(
      withNewSession.sessions.length === 2 &&
        withNewSession.activeSessionId !== sessionA1 &&
        withNewSession.sessions.filter((s) => s.projectId === addedA.projects[0].id).length === 2,
      'createSession adds a second conversation to the project'
    )
    const sessionA2 = withNewSession.activeSessionId
    const hostA2 = factory1.hosts.get(sessionA2)
    check(
      hostA2 && hostA2 !== hostA1 && hostA2.cwd === projectA && hostA2.started,
      'every conversation owns a separate host with the project folder as cwd'
    )

    hostA2.skills = [{ name: 'demo-skill', description: 'Demo', path: '/tmp/demo/SKILL.md' }]
    const skillsA2 = await service1.listSkills(sessionA2)
    check(
      skillsA2.length === 1 && skillsA2[0].name === 'demo-skill' && skillsA2[0].description === 'Demo',
      'listSkills returns the skills loaded by that session host'
    )
    check(
      (await service1.listSkills('missing-session')).length === 0,
      'listSkills returns an empty list for an unknown session'
    )

    // Prompt routing and auto title.
    hostA2.holdPrompt = true
    const promptA2 = service1.prompt(sessionA2, { text: 'Hello world\nsecond line' })
    await waitFor(() => hostA2.prompts.length === 1)
    check(hostA2.prompts[0].text === 'Hello world\nsecond line', 'prompt is routed to the selected session host')
    check(hostA1.prompts.length === 0, 'the other session host receives no prompt')
    const afterTitle = await service1.getSnapshot()
    check(
      afterTitle.sessions.find((s) => s.id === sessionA2)?.title === 'Hello world',
      'the first prompt derives a conversation title'
    )
    check(
      events1.agent.some((e) => e.sessionId === sessionA2 && e.event.type === 'status' && e.event.running),
      'streaming status events carry the session id'
    )

    const stateWhileRunning = await service1.getState(sessionA2)
    check(stateWhileRunning.running === true, 'running state is visible in the snapshot while streaming')
    check((await service1.getState(sessionA1)).running === false, 'the idle session keeps its own state')

    await service1.abort(sessionA1)
    check(hostA1.aborts === 1 && hostA2.aborts === 0, 'abort targets only the requested session')

    await service1.setModel(sessionA2, 'tuo-kimi', 'kimi-k2.6')
    check(
      hostA2.modelsSet.includes('tuo-kimi/kimi-k2.6') && hostA1.modelsSet.length === 0,
      'model switching is isolated per session'
    )
    await service1.setThinkingLevel(sessionA1, 'high')
    check(
      hostA1.thinkingLevel === 'high' && hostA2.thinkingLevel === null,
      'thinking level is isolated per session'
    )

    // Switching project while A2 is still streaming must not interrupt it.
    hostA1.holdPrompt = true
    const promptA1 = service1.prompt(sessionA1, { text: 'background work' })
    await waitFor(() => hostA1.prompts.length === 1 && hostA1.running)
    const addedB = await service1.addProject(projectB)
    const projectBId = addedB.projects.find((p) => p.path === projectB).id
    const sessionB1 = addedB.activeSessionId
    const hostB1 = factory1.hosts.get(sessionB1)
    check(
      addedB.activeProjectId === projectBId && hostB1?.cwd === projectB && hostB1.started,
      'adding a second project switches to it and starts its host in that folder'
    )
    check(hostA1.stopped === false && hostA1.state().running === true, 'the first project keeps running in the background')
    const snapshotWhileA1Runs = await service1.getSnapshot()
    check(
      snapshotWhileA1Runs.sessions.find((s) => s.id === sessionA1)?.state.running === true &&
        snapshotWhileA1Runs.sessions.find((s) => s.id === sessionB1)?.state.running === false,
      'snapshot exposes per-session running state across projects'
    )
    hostA1.emit({ type: 'message_end', id: 'm1', role: 'assistant', text: 'done' })
    check(
      events1.agent.at(-1)?.sessionId === sessionA1 &&
        events1.agent.at(-1)?.projectId === addedA.projects[0].id,
      'background events keep the right session and project ids'
    )
    hostA1.release()
    await promptA1
    hostA2.release()
    await promptA2

    // Reload: restore projects, conversation list, active selection and titles.
    const events2 = { agent: [], workspace: [] }
    const factory2 = makeFactory()
    const service2 = makeService(workspaceModule, configDir, factory2, events2)
    await service2.init()
    const restored = await service2.getSnapshot()
    check(
      restored.projects.length === 2 &&
        restored.sessions.length === 3 &&
        restored.activeProjectId === projectBId &&
        restored.activeSessionId === sessionB1,
      'a new service restores projects, conversations and the active selection'
    )
    check(
      restored.sessions.find((s) => s.id === sessionA2)?.title === 'Hello world',
      'conversation titles persist across restarts'
    )
    check(
      factory2.created.length === 1 && factory2.created[0].cwd === projectB && factory2.created[0].sessionId === sessionB1,
      'only the restored active session starts a host eagerly'
    )
    const projectAId = restored.projects.find((p) => p.path === projectA).id
    const selectedA = await service2.selectProject(projectAId)
    check(
      selectedA.activeProjectId === projectAId && selectedA.activeSessionId === sessionA2,
      'selecting a project returns to its last selected conversation'
    )
    const hostARestored = factory2.hosts.get(sessionA2)
    check(hostARestored?.started && hostARestored.cwd === projectA, 'the lazily restored conversation starts in its folder')

    // Rename project/conversation.
    const renamed = await service2.renameProject(projectAId, 'Alpha Renamed')
    check(renamed.projects.find((p) => p.id === projectAId)?.name === 'Alpha Renamed', 'renameProject updates the name')
    const renamedSession = await service2.renameSession(sessionA1, 'Renamed chat')
    check(
      renamedSession.sessions.find((s) => s.id === sessionA1)?.title === 'Renamed chat',
      'renameSession updates the title'
    )
    check(await rejects(service2.renameProject(projectAId, '   '), 'cannot be empty'), 'empty project names are rejected')
    check(await rejects(service2.renameSession(sessionA1, ''), 'cannot be empty'), 'empty conversation names are rejected')

    // Delete conversation: host stops, folder untouched.
    await service2.selectSession(sessionA1)
    const hostBeforeDelete = factory2.hosts.get(sessionA1)
    const afterDeleteA1 = await service2.deleteSession(sessionA1)
    check(
      hostBeforeDelete?.stopped === true &&
        !afterDeleteA1.sessions.some((s) => s.id === sessionA1) &&
        afterDeleteA1.activeSessionId === sessionA2,
      'deleting the active conversation stops its host and selects another one'
    )
    check(fs.existsSync(projectA), 'deleting a conversation never touches the project folder')

    // Deleting the last conversation auto-creates a fresh one.
    await service2.selectProject(projectBId)
    const projectBSession = (await service2.getSnapshot()).activeSessionId
    const afterDeleteLast = await service2.deleteSession(projectBSession)
    const remainingB = afterDeleteLast.sessions.filter((s) => s.projectId === projectBId)
    check(
      remainingB.length === 1 && remainingB[0].id !== projectBSession && afterDeleteLast.activeSessionId === remainingB[0].id,
      'deleting the last conversation of a project creates a fresh one'
    )
    check(fs.existsSync(projectB), 'the project folder still exists after deleting its last conversation')

    // Duplicate add selects existing project.
    const dup = await service2.addProject(projectA)
    check(dup.projects.length === 2 && dup.activeProjectId === projectAId, 'adding an existing folder selects its project')

    // Remove project: never deletes files.
    const afterRemoveA = await service2.removeProject(projectAId)
    check(
      afterRemoveA.projects.length === 1 &&
        afterRemoveA.projects[0].id === projectBId &&
        !afterRemoveA.sessions.some((s) => s.projectId === projectAId),
      'removeProject drops the project and its conversations'
    )
    check(fs.existsSync(projectA), 'removeProject never deletes the folder on disk')
    check(afterRemoveA.activeProjectId === projectBId, 'removing the active project switches to a remaining project')

    // Missing folder: graceful degradation.
    const addedC = await service2.addProject(projectC)
    const projectCId = addedC.projects.find((p) => p.path === projectC).id
    const sessionC = addedC.activeSessionId
    fs.rmSync(projectC, { recursive: true, force: true })
    const missingSnapshot = await service2.getSnapshot()
    check(
      missingSnapshot.projects.find((p) => p.id === projectCId)?.missing === true,
      'a deleted project folder is reported as missing instead of crashing'
    )
    const eventsBeforeC = events2.agent.length
    await service2.prompt(sessionC, { text: 'hello' })
    check(
      events2.agent.slice(eventsBeforeC).some(
        (e) => e.sessionId === sessionC && e.event.type === 'error' && /not available/.test(e.event.message)
      ),
      'prompting a missing project reports a readable error on that session'
    )
    const missingFiles = await service2.listProjectFiles({ projectId: projectCId, path: '' })
    check(missingFiles.error === 'not_found' && missingFiles.entries.length === 0, 'listing a missing project returns not_found')
    const missingSearch = await service2.searchProjectFiles({ projectId: projectCId, query: '' })
    check(
      missingSearch.error === 'not_found' && missingSearch.entries.length === 0,
      'searching a missing project returns not_found'
    )
    fs.mkdirSync(projectC, { recursive: true })
    const reselectC = await service2.selectSession(sessionC)
    check(
      reselectC.projects.find((p) => p.id === projectCId)?.missing === false &&
        factory2.hosts.get(sessionC)?.started === true &&
        factory2.hosts.get(sessionC)?.cwd === projectC,
      'restoring the folder lets the session start again'
    )

    // User-added model store is shared across hosts.
    const addedModel = await service2.addCustomModel({
      preset: 'minimax',
      apiKey: 'test-key',
      model: { id: 'MiniMax-M2.1' }
    })
    const modelHost = factory2.hosts.get(sessionC)
    check(
      addedModel.length === 1 &&
        addedModel[0].hasApiKey === true &&
        addedModel[0].models[0].id === 'MiniMax-M2.1' &&
        modelHost.refreshCount >= 1 &&
        modelHost.preferredCalls.some((call) => call?.modelId === 'MiniMax-M2.1'),
      'adding a model syncs the store and selects it on the active host'
    )
    const models = await service2.listModels()
    check(models.length === 1 && models[0].provider === 'tuo-minimax', 'listModels exposes only user-added models')
    const removedModel = await service2.removeCustomModel('tuo-minimax', 'MiniMax-M2.1')
    check(removedModel.length === 0 && modelHost.refreshCount >= 2, 'removing a model syncs the store and hosts')

    /* ------------------------------------------------------------ */
    section('Project file listing and path validation')

    const projectFiles = path.join(tempRoot, 'files-project')
    const outsideDir = path.join(tempRoot, 'outside')
    fs.mkdirSync(path.join(projectFiles, 'src', 'nested'), { recursive: true })
    fs.mkdirSync(path.join(projectFiles, 'docs'), { recursive: true })
    fs.mkdirSync(path.join(projectFiles, '.git'), { recursive: true })
    fs.mkdirSync(path.join(projectFiles, 'node_modules', 'pkg'), { recursive: true })
    fs.mkdirSync(outsideDir, { recursive: true })
    fs.writeFileSync(path.join(projectFiles, 'README.md'), 'hello world')
    fs.writeFileSync(path.join(projectFiles, 'src', 'app.ts'), 'export const x = 1\n')
    fs.writeFileSync(path.join(projectFiles, 'src', 'nested', 'x.txt'), 'x')
    fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'secret')
    fs.writeFileSync(path.join(projectFiles, '.git', 'config'), 'hidden')
    fs.writeFileSync(path.join(projectFiles, 'node_modules', 'pkg', 'index.js'), 'hidden')
    fs.symlinkSync('src', path.join(projectFiles, 'inside-link'))
    fs.symlinkSync(outsideDir, path.join(projectFiles, 'escape-link'))
    fs.symlinkSync(path.join(outsideDir, 'missing'), path.join(projectFiles, 'broken-link'))
    fs.symlinkSync(outsideDir, path.join(projectFiles, 'src', 'escape-dir'))

    await service2.addProject(projectFiles)
    const filesProject = (await service2.getSnapshot()).projects.find((p) => p.path === projectFiles)
    const listingRoot = await service2.listProjectFiles({ projectId: filesProject.id, path: '' })
    const names = listingRoot.entries.map((entry) => entry.name)
    check(listingRoot.error === undefined, 'root directory lists without error')
    check(names.includes('src') && names.includes('docs') && names.includes('README.md'), 'root listing contains real entries')
    check(!names.includes('.git') && !names.includes('node_modules'), 'noise directories (.git, node_modules) are hidden')
    const dirs = listingRoot.entries.filter((entry) => entry.kind === 'directory').map((e) => e.name)
    const files = listingRoot.entries.filter((entry) => entry.kind === 'file').map((e) => e.name)
    check(
      listingRoot.entries.findIndex((entry) => entry.kind === 'directory') === 0 &&
        listingRoot.entries.slice(0, dirs.length).every((entry) => entry.kind === 'directory') &&
        listingRoot.entries.slice(dirs.length).every((entry) => entry.kind === 'file'),
      'directories are sorted before files'
    )
    check(
      dirs.indexOf('src') > dirs.indexOf('docs') && dirs.indexOf('inside-link') < dirs.indexOf('src'),
      'entries are sorted by name within each group'
    )
    const readme = listingRoot.entries.find((entry) => entry.name === 'README.md')
    check(readme?.kind === 'file' && readme.size === 11 && readme.extension === 'md', 'files expose size and extension')
    const srcNode = listingRoot.entries.find((entry) => entry.name === 'src')
    check(srcNode?.kind === 'directory' && srcNode.path === 'src', 'nested entries use relative paths')
    const escapeNode = listingRoot.entries.find((entry) => entry.name === 'escape-link')
    check(
      escapeNode?.symlink === true && escapeNode.kind === 'file' && escapeNode.size === undefined,
      'symlinks pointing outside the root are not followed while listing'
    )
    check(
      listingRoot.entries.every((entry) => entry.name !== 'secret.txt'),
      'outside files never leak into the root listing'
    )
    check(
      files.includes('broken-link') && files.includes('escape-link'),
      'escaped and broken symlinks are shown as plain non-expandable entries'
    )

    const listingSrc = await service2.listProjectFiles({ projectId: filesProject.id, path: 'src' })
    check(
      listingSrc.path === 'src' &&
        listingSrc.entries[0].name === 'nested' &&
        listingSrc.entries[0].kind === 'directory' &&
        listingSrc.entries.slice(1).every((entry) => entry.kind === 'file') &&
        listingSrc.entries.some((entry) => entry.name === 'app.ts') &&
        listingSrc.entries.some((entry) => entry.name === 'escape-dir' && entry.symlink === true),
      'lazy subdirectory listing works and keeps directories first'
    )
    const listingNested = await service2.listProjectFiles({ projectId: filesProject.id, path: 'src/nested' })
    check(
      listingNested.entries.length === 1 && listingNested.entries[0].path === 'src/nested/x.txt',
      'nested relative paths are built correctly'
    )
    const listingInsideLink = await service2.listProjectFiles({ projectId: filesProject.id, path: 'inside-link' })
    check(
      listingInsideLink.error === undefined &&
        listingInsideLink.entries.some((entry) => entry.name === 'app.ts'),
      'a symlink that stays inside the project can be expanded'
    )

    for (const badPath of ['..', '../outside', 'src/../../outside', '/etc', outsideDir, 'C:\\Windows', 'src/escape-dir']) {
      const result = await service2.listProjectFiles({ projectId: filesProject.id, path: badPath })
      check(
        result.error === 'outside' && result.entries.length === 0,
        `path "${badPath}" is rejected as outside the project`
      )
    }
    const traversalWithBackslash = await service2.listProjectFiles({
      projectId: filesProject.id,
      path: 'src\\..\\..\\outside'
    })
    check(traversalWithBackslash.error === 'outside', 'backslash traversal is rejected as outside')

    const listingEscape = await service2.listProjectFiles({ projectId: filesProject.id, path: 'escape-link' })
    check(listingEscape.error === 'outside', 'expanding an escaping symlink is rejected')
    const listingMissing = await service2.listProjectFiles({ projectId: filesProject.id, path: 'nope' })
    check(listingMissing.error === 'not_found', 'missing subfolder returns not_found')
    const listingFile = await service2.listProjectFiles({ projectId: filesProject.id, path: 'README.md' })
    check(listingFile.error === 'not_directory', 'listing a file returns not_directory')
    const listingUnknown = await service2.listProjectFiles({ projectId: 'missing-project', path: '' })
    check(listingUnknown.error === 'not_found', 'unknown project returns not_found')

    section('Document read and write')

    const docProject = path.join(tempRoot, 'doc-project')
    fs.mkdirSync(path.join(docProject, 'docs'), { recursive: true })
    fs.writeFileSync(path.join(docProject, 'plain.md'), '# Title\n\nBody text.\n')
    fs.writeFileSync(path.join(docProject, 'docs', 'crlf.md'), 'a\r\nb\r\n')
    fs.writeFileSync(path.join(docProject, 'bom.md'), '\ufeff# BOM\n')
    fs.writeFileSync(path.join(docProject, 'binary.md'), Buffer.from([0xff, 0xfe, 0x00, 0x01]))
    fs.writeFileSync(path.join(docProject, 'huge.md'), 'x'.repeat(3 * 1024 * 1024))
    fs.writeFileSync(path.join(docProject, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    fs.writeFileSync(path.join(docProject, 'twice.md'), 'one\n')
    fs.mkdirSync(path.join(docProject, 'folder.png'), { recursive: true })
    fs.chmodSync(path.join(docProject, 'plain.md'), 0o600)

    await service2.addProject(docProject)
    const docProjectId = (await service2.getSnapshot()).projects.find((p) => p.path === docProject).id

    const readPlain = await service2.readProjectDocument(docProjectId, 'plain.md')
    check(readPlain.ok && readPlain.text === '# Title\n\nBody text.\n', 'a markdown file reads back verbatim')
    check(readPlain.size === 20 && typeof readPlain.modifiedAt === 'string', 'the read result carries size and mtime')
    check(readPlain.eol === '\n' && readPlain.bom === false, 'a unix file reports LF and no BOM')

    const readCrlf = await service2.readProjectDocument(docProjectId, 'docs/crlf.md')
    check(readCrlf.eol === '\r\n', 'a CRLF file reports CRLF as its line ending')

    const readBom = await service2.readProjectDocument(docProjectId, 'bom.md')
    check(readBom.bom === true && readBom.text === '# BOM\n', 'a BOM file reports the BOM and strips it from the text')

    const readBinary = await service2.readProjectDocument(docProjectId, 'binary.md')
    check(
      readBinary.notUtf8 === true && typeof readBinary.text === 'string',
      'a non-UTF-8 file is reported and decoded for display only'
    )

    const readHuge = await service2.readProjectDocument(docProjectId, 'huge.md')
    check(readHuge.tooLarge === true && readHuge.text === undefined, 'a file over 2 MB is refused')

    const readOutside = await service2.readProjectDocument(docProjectId, '../outside.md')
    check(readOutside.ok === false && readOutside.error === 'outside', 'reading outside the project is refused')
    const readMissing = await service2.readProjectDocument(docProjectId, 'nope.md')
    check(readMissing.ok === false && readMissing.error === 'not_found', 'reading a missing file reports not_found')

    const writePlain = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'plain.md',
      text: '# New\n',
      expectedModifiedAt: readPlain.modifiedAt,
      expectedSize: readPlain.size
    })
    check(writePlain.ok && fs.readFileSync(path.join(docProject, 'plain.md'), 'utf8') === '# New\n', 'a write with the current mtime lands on disk')

    const staleWrite = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'plain.md',
      text: '# Stale\n',
      expectedModifiedAt: readPlain.modifiedAt,
      expectedSize: readPlain.size
    })
    check(staleWrite.conflict === true && fs.readFileSync(path.join(docProject, 'plain.md'), 'utf8') === '# New\n', 'a write with a stale mtime is refused and the file is untouched')

    const staleSizeWrite = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'plain.md',
      text: '# Stale\n',
      expectedModifiedAt: writePlain.modifiedAt,
      expectedSize: 999999
    })
    check(staleSizeWrite.conflict === true, 'a write with a stale size is refused')

    const writeCrlf = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'docs/crlf.md',
      text: 'x\ny\n',
      expectedModifiedAt: readCrlf.modifiedAt,
      expectedSize: readCrlf.size,
      eol: '\r\n'
    })
    check(writeCrlf.ok && fs.readFileSync(path.join(docProject, 'docs', 'crlf.md'), 'utf8') === 'x\r\ny\r\n', 'a write keeps the CRLF line endings')

    const writeBom = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'bom.md',
      text: '# New BOM\n',
      expectedModifiedAt: readBom.modifiedAt,
      expectedSize: readBom.size,
      bom: true
    })
    const bomBytes = fs.readFileSync(path.join(docProject, 'bom.md'))
    check(writeBom.ok && bomBytes[0] === 0xef && bomBytes[1] === 0xbb && bomBytes[2] === 0xbf, 'a write keeps the UTF-8 BOM')

    const plainMode = fs.statSync(path.join(docProject, 'plain.md')).mode & 0o777
    check(plainMode === 0o600, 'a write keeps the file permission bits')

    // Two saves in a row: the second one relies on the size the first write
    // reported, so the write result has to carry the new size.
    const readTwice = await service2.readProjectDocument(docProjectId, 'twice.md')
    const saveTwiceOne = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'twice.md',
      text: 'two\n',
      expectedModifiedAt: readTwice.modifiedAt,
      expectedSize: readTwice.size
    })
    const saveTwiceTwo = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'twice.md',
      text: 'three\n',
      expectedModifiedAt: saveTwiceOne.modifiedAt,
      expectedSize: saveTwiceOne.size
    })
    check(
      saveTwiceOne.ok === true && saveTwiceOne.size === 4 &&
        saveTwiceTwo.ok === true && saveTwiceTwo.conflict !== true &&
        fs.readFileSync(path.join(docProject, 'twice.md'), 'utf8') === 'three\n',
      'two saves in a row succeed when the second uses the size the first write reported'
    )

    const writeDirectory = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'folder.png',
      text: 'x'
    })
    check(
      writeDirectory.ok === false && writeDirectory.error === 'not_directory',
      'writing to a directory is refused'
    )

    const image = await service2.readProjectImage(docProjectId, 'logo.png')
    check(image.ok && image.dataUrl?.startsWith('data:image/png;base64,'), 'an image reads back as a data URL')
    const notImage = await service2.readProjectImage(docProjectId, 'plain.md')
    check(notImage.ok === false, 'a non-image file is not served as an image')
    const imageDirectory = await service2.readProjectImage(docProjectId, 'folder.png')
    check(
      imageDirectory.ok === false && imageDirectory.error === 'not_directory',
      'a directory is not served as an image'
    )

    section('Resolving project paths for the file context menu')

    const readmeReal = fs.realpathSync(path.join(projectFiles, 'README.md'))
    const resolvedReadme = await service2.resolveProjectPath(filesProject.id, 'README.md')
    check(
      resolvedReadme.error === undefined &&
        resolvedReadme.absolute === readmeReal &&
        resolvedReadme.isDirectory === false &&
        resolvedReadme.relative === 'README.md',
      'a file resolves to its absolute path on disk'
    )

    const srcReal = fs.realpathSync(path.join(projectFiles, 'src'))
    const resolvedSrc = await service2.resolveProjectPath(filesProject.id, 'src')
    check(
      resolvedSrc.error === undefined &&
        resolvedSrc.absolute === srcReal &&
        resolvedSrc.isDirectory === true &&
        resolvedSrc.relative === 'src',
      'a directory resolves to its absolute path and is flagged as a directory'
    )

    const resolvedNested = await service2.resolveProjectPath(filesProject.id, 'src/nested/x.txt')
    check(
      resolvedNested.error === undefined &&
        resolvedNested.relative === 'src/nested/x.txt' &&
        resolvedNested.isDirectory === false,
      'nested relative paths resolve'
    )

    for (const badPath of ['..', '../outside', 'src/../../outside', '/etc', outsideDir, 'escape-link', 'src/escape-dir']) {
      const bad = await service2.resolveProjectPath(filesProject.id, badPath)
      check(
        bad.error === 'outside' && bad.absolute === undefined,
        `path "${badPath}" is rejected as outside the project`
      )
    }

    const resolvedMissing = await service2.resolveProjectPath(filesProject.id, 'nope.txt')
    check(
      resolvedMissing.error === 'not_found' && resolvedMissing.absolute === undefined,
      'a missing file returns not_found'
    )
    const resolvedUnknownProject = await service2.resolveProjectPath('missing-project', 'README.md')
    check(
      resolvedUnknownProject.error === 'not_found' && resolvedUnknownProject.absolute === undefined,
      'an unknown project returns not_found'
    )

    // File search for the composer's `@` mention menu.
    const searchAll = await service2.searchProjectFiles({ projectId: filesProject.id, query: '' })
    const searchPaths = searchAll.entries.map((entry) => entry.path)
    check(
      searchAll.error === undefined &&
        searchPaths.includes('README.md') &&
        searchPaths.includes('src/app.ts') &&
        searchPaths.includes('src/nested/x.txt'),
      'file search lists project files with relative paths'
    )
    check(
      searchAll.entries.every((entry) => entry.kind === 'file') &&
        searchPaths.every((entry) => !entry.includes('node_modules') && !entry.startsWith('.git')),
      'file search only returns real files and hides noise folders'
    )
    check(
      searchPaths.every((entry) => !entry.startsWith('inside-link') && !entry.startsWith('escape-link')),
      'file search skips symlinks so it never leaves the project'
    )
    const searchApp = await service2.searchProjectFiles({ projectId: filesProject.id, query: 'app' })
    check(searchApp.entries[0]?.path === 'src/app.ts', 'file search ranks a file-name prefix match first')
    const searchReadme = await service2.searchProjectFiles({ projectId: filesProject.id, query: 'readme' })
    check(searchReadme.entries[0]?.path === 'README.md', 'file search is case-insensitive')
    const searchFolder = await service2.searchProjectFiles({ projectId: filesProject.id, query: 'nested' })
    check(
      searchFolder.entries.some((entry) => entry.path === 'src/nested/x.txt'),
      'file search matches folder names in the path'
    )
    const searchFuzzy = await service2.searchProjectFiles({ projectId: filesProject.id, query: 'srx' })
    check(
      searchFuzzy.entries.some((entry) => entry.path === 'src/nested/x.txt'),
      'file search supports subsequence matches'
    )
    const searchLimited = await service2.searchProjectFiles({
      projectId: filesProject.id,
      query: '',
      limit: 1
    })
    check(
      searchLimited.entries.length === 1 && searchLimited.truncated === true,
      'file search honors the limit and reports truncation'
    )
    const searchNone = await service2.searchProjectFiles({
      projectId: filesProject.id,
      query: 'zzz-no-such-file'
    })
    check(
      searchNone.entries.length === 0 && searchNone.truncated === false,
      'file search returns no entries for an unmatched query'
    )
    const searchUnknown = await service2.searchProjectFiles({ projectId: 'missing-project', query: '' })
    check(
      searchUnknown.error === 'not_found' && searchUnknown.entries.length === 0,
      'file search on an unknown project returns not_found'
    )

    const secretDir = path.join(projectFiles, 'secret-dir')
    fs.mkdirSync(secretDir)
    fs.writeFileSync(path.join(secretDir, 'inside.txt'), 'nope')
    fs.chmodSync(secretDir, 0o000)
    try {
      if (typeof process.getuid === 'function' && process.getuid() !== 0) {
        const denied = await service2.listProjectFiles({ projectId: filesProject.id, path: 'secret-dir' })
        check(denied.error === 'denied', 'unreadable folder returns denied')
      } else {
        console.log('  skip denied test (running as root)')
      }
    } finally {
      fs.chmodSync(secretDir, 0o755)
    }

    // Direct module check: resolveInsideRoot rejects absolute paths even before listing.
    let directRejected = false
    try {
      await filesModule.resolveInsideRoot(projectFiles, path.join(outsideDir, 'secret.txt'))
    } catch (error) {
      directRejected = filesModule.fileErrorCode(error) === 'outside'
    }
    check(directRejected, 'resolveInsideRoot rejects absolute paths')

    section('File context menu IPC surface')

    const protocolSource = fs.readFileSync(path.join(repoRoot, 'src/shared/protocol.ts'), 'utf8')
    const preloadSource = fs.readFileSync(path.join(repoRoot, 'src/preload/index.ts'), 'utf8')
    const mainSource = fs.readFileSync(path.join(repoRoot, 'src/main/index.ts'), 'utf8')
    check(
      protocolSource.includes("showInFolder: 'files:show-in-folder'") &&
        protocolSource.includes("openWithDefault: 'files:open-with-default'") &&
        protocolSource.includes("copyPath: 'files:copy-path'") &&
        protocolSource.includes('showInFolder(request: FilePathRequest)') &&
        protocolSource.includes('openWithDefault(request: FilePathRequest)') &&
        protocolSource.includes('copyPath(request: CopyPathRequest)'),
      'the file context menu channels are declared in the protocol'
    )
    check(
      preloadSource.includes('showInFolder(request: FilePathRequest)') &&
        preloadSource.includes('openWithDefault(request: FilePathRequest)') &&
        preloadSource.includes('copyPath(request: CopyPathRequest)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.showInFolder, request)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.openWithDefault, request)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.copyPath, request)'),
      'the preload bridge exposes the file context menu methods'
    )
    check(
      mainSource.includes('IPC.showInFolder') &&
        mainSource.includes('IPC.openWithDefault') &&
        mainSource.includes('IPC.copyPath') &&
        mainSource.includes('shell.showItemInFolder') &&
        mainSource.includes('shell.openPath') &&
        mainSource.includes('clipboard.writeText'),
      'the main process handles the file context menu actions'
    )

    section('Document IPC surface')

    // The sources are already loaded above, so they are reused here.
    check(
      protocolSource.includes("readProjectFile: 'files:read'") &&
        protocolSource.includes("writeProjectFile: 'files:write'") &&
        protocolSource.includes("readProjectImage: 'files:read-image'") &&
        protocolSource.includes('readProjectFile(request: FileReadRequest)') &&
        protocolSource.includes('writeProjectFile(request: FileWriteRequest)') &&
        protocolSource.includes('readProjectImage(request: FileImageRequest)'),
      'the document channels are declared in the protocol'
    )
    check(
      preloadSource.includes('readProjectFile(request: FileReadRequest)') &&
        preloadSource.includes('writeProjectFile(request: FileWriteRequest)') &&
        preloadSource.includes('readProjectImage(request: FileImageRequest)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.readProjectFile, request)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.writeProjectFile, request)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.readProjectImage, request)'),
      'the preload bridge exposes the document methods'
    )
    check(
      mainSource.includes('IPC.readProjectFile') &&
        mainSource.includes('IPC.writeProjectFile') &&
        mainSource.includes('IPC.readProjectImage'),
      'the main process handles the document channels'
    )

    section('External URL allowlist')

    // The allowlist is the only thing standing between a URL and the OS
    // browser, so it is checked by behaviour instead of by reading the source.
    check(isExternalUrl('https://example.com/a'), 'an https URL may be opened externally')
    check(isExternalUrl('http://example.com'), 'an http URL may be opened externally')
    check(isExternalUrl('mailto:someone@example.com'), 'a mailto URL may be opened externally')
    check(!isExternalUrl('file:///etc/passwd'), 'a file URL is never opened externally')
    check(!isExternalUrl('javascript:alert(1)'), 'a javascript URL is never opened externally')
    check(!isExternalUrl('data:text/html,<script>'), 'a data URL is never opened externally')
    check(!isExternalUrl('not a url'), 'a malformed URL is never opened externally')
    check(
      mainSource.includes("from './external-url.js'") && mainSource.includes('isExternalUrl(url)'),
      'the window open handler goes through the allowlist'
    )

    section('Same page navigation')

    // A reload of the page that is already open has to stay possible (the
    // Vite dev client does a full reload when HMR cannot patch), while a
    // remote page must never take over the window.
    check(
      isSamePage('http://localhost:5173/', 'http://localhost:5173/'),
      'a reload of the same URL is the same page'
    )
    check(
      isSamePage('http://localhost:5173/#top', 'http://localhost:5173/'),
      'a fragment does not make a new page'
    )
    check(
      isSamePage('http://localhost:5173', 'http://localhost:5173/'),
      'a missing trailing slash does not make a new page'
    )
    check(
      !isSamePage('https://example.com/', 'http://localhost:5173/'),
      'a remote page is not the same page'
    )
    check(
      !isSamePage('http://localhost:5173/other', 'http://localhost:5173/'),
      'another path is not the same page'
    )
    check(
      !isSamePage('http://localhost:5173/', ''),
      'an unreadable current URL is not the same page'
    )

    section('File context menu actions')

    // The actions are driven with fakes, so the behaviour is checked for real
    // instead of by reading the source.
    const actionCalls = { openPath: [], showItemInFolder: [], writeText: [] }
    const actionDeps = {
      resolveProjectPath: (projectId, relativePath) =>
        service2.resolveProjectPath(projectId, relativePath),
      openPath: async (target) => {
        actionCalls.openPath.push(target)
        return ''
      },
      showItemInFolder: (target) => {
        actionCalls.showItemInFolder.push(target)
      },
      writeText: (text) => {
        actionCalls.writeText.push(text)
      }
    }
    const resetActionCalls = () => {
      actionCalls.openPath.length = 0
      actionCalls.showItemInFolder.length = 0
      actionCalls.writeText.length = 0
    }

    resetActionCalls()
    const revealFile = await showInFolder(
      { projectId: filesProject.id, path: 'README.md' },
      actionDeps
    )
    check(
      revealFile.ok === true &&
        actionCalls.showItemInFolder.length === 1 &&
        actionCalls.showItemInFolder[0] === readmeReal &&
        actionCalls.openPath.length === 0,
      'a file is revealed with showItemInFolder and is not opened'
    )

    resetActionCalls()
    const revealDirectory = await showInFolder(
      { projectId: filesProject.id, path: 'src' },
      actionDeps
    )
    check(
      revealDirectory.ok === true &&
        actionCalls.openPath.length === 1 &&
        actionCalls.openPath[0] === srcReal &&
        actionCalls.showItemInFolder.length === 0,
      'a directory is opened itself and is not revealed as a file'
    )

    resetActionCalls()
    const openedFile = await openWithDefault(
      { projectId: filesProject.id, path: 'README.md' },
      actionDeps
    )
    check(
      openedFile.ok === true &&
        actionCalls.openPath.length === 1 &&
        actionCalls.openPath[0] === readmeReal &&
        actionCalls.showItemInFolder.length === 0,
      'opening a file uses the OS default application'
    )

    const failingDeps = {
      ...actionDeps,
      openPath: async (target) => {
        actionCalls.openPath.push(target)
        return 'no application for this file'
      }
    }
    resetActionCalls()
    const failedOpen = await openWithDefault(
      { projectId: filesProject.id, path: 'README.md' },
      failingDeps
    )
    check(
      failedOpen.ok === false && failedOpen.error === 'unreadable',
      'a file the OS cannot open is reported as unreadable'
    )
    resetActionCalls()
    const failedReveal = await showInFolder({ projectId: filesProject.id, path: 'src' }, failingDeps)
    check(
      failedReveal.ok === false && failedReveal.error === 'unreadable',
      'a directory the OS cannot open is reported as unreadable'
    )

    resetActionCalls()
    const copyAbsolute = await copyPath(
      { projectId: filesProject.id, path: 'README.md', form: 'absolute' },
      actionDeps
    )
    check(
      copyAbsolute.ok === true &&
        actionCalls.writeText.length === 1 &&
        actionCalls.writeText[0] === readmeReal,
      'copying the absolute path puts the realpath on the clipboard'
    )

    resetActionCalls()
    const copyRelative = await copyPath(
      { projectId: filesProject.id, path: 'src/app.ts', form: 'relative' },
      actionDeps
    )
    check(
      copyRelative.ok === true &&
        actionCalls.writeText.length === 1 &&
        actionCalls.writeText[0] === 'src/app.ts',
      'copying the relative path puts the project-relative path on the clipboard'
    )

    resetActionCalls()
    const copyRoot = await copyPath({ projectId: filesProject.id, path: '', form: 'relative' }, actionDeps)
    check(
      copyRoot.ok === true &&
        actionCalls.writeText.length === 1 &&
        actionCalls.writeText[0] === path.basename(fs.realpathSync(projectFiles)),
      'copying the project root copies the project folder name instead of an empty path'
    )

    resetActionCalls()
    const unknownProject = await showInFolder(
      { projectId: 'missing-project', path: 'README.md' },
      actionDeps
    )
    check(
      unknownProject.ok === false && unknownProject.error === 'not_found',
      'an unknown project is reported as not_found'
    )

    resetActionCalls()
    const outsidePath = await showInFolder(
      { projectId: filesProject.id, path: '../outside/secret.txt' },
      actionDeps
    )
    check(
      outsidePath.ok === false && outsidePath.error === 'outside',
      'a path outside the project is rejected as outside'
    )
    check(
      actionCalls.openPath.length === 0 &&
        actionCalls.showItemInFolder.length === 0 &&
        actionCalls.writeText.length === 0,
      'a rejected path never reaches the OS'
    )

    resetActionCalls()
    const copyOutside = await copyPath(
      { projectId: filesProject.id, path: '../outside/secret.txt', form: 'absolute' },
      actionDeps
    )
    check(
      copyOutside.ok === false &&
        copyOutside.error === 'outside' &&
        actionCalls.writeText.length === 0,
      'copying a path outside the project writes nothing to the clipboard'
    )

    section('Application menu')

    const menuOptions = { appName: 'Tuo Agent', isMac: true, onOpenRepository: () => {} }
    const zhMenu = buildMenuTemplate('zh', menuOptions)
    const enMenu = buildMenuTemplate('en', menuOptions)

    check(localeFromOs('zh-CN') === 'zh', 'a Chinese OS locale maps to the Chinese menu')
    check(localeFromOs('zh-Hans-CN') === 'zh', 'a Chinese script variant maps to the Chinese menu')
    check(localeFromOs('en-US') === 'en', 'an English OS locale maps to the English menu')
    check(localeFromOs('de-DE') === 'en', 'an unsupported OS locale falls back to English')
    check(menuLocale('zh') === 'zh' && menuLocale('fr') === 'en', 'an unknown locale falls back to English')

    const zhView = zhMenu.find((menu) => menu.label === '视图')
    const zhViewLabels = (zhView?.submenu ?? []).filter((item) => item.label).map((item) => item.label)
    check(
      zhViewLabels.includes('重新加载') &&
        zhViewLabels.includes('强制重新加载') &&
        zhViewLabels.includes('开发者工具') &&
        zhViewLabels.includes('实际大小') &&
        zhViewLabels.includes('放大') &&
        zhViewLabels.includes('缩小'),
      'the Chinese view menu is translated'
    )
    const enView = enMenu.find((menu) => menu.label === 'View')
    const enViewLabels = (enView?.submenu ?? []).filter((item) => item.label).map((item) => item.label)
    const compiledMenu = fs.readFileSync(path.join(outDir, 'main/menu.js'), 'utf8')
    check(
      enViewLabels.includes('Reload') &&
        enViewLabels.includes('Force Reload') &&
        enViewLabels.includes('Toggle Developer Tools'),
      'the English view menu is translated'
    )
    check(
      zhMenu.slice(1).every((menu) => ['文件', '编辑', '视图', '窗口', '帮助'].includes(menu.label)),
      'every Chinese menu title is translated'
    )
    check(
      (zhView?.submenu ?? []).filter((item) => item.role === 'togglefullscreen').length === 0,
      'the view menu leaves the full screen entry to macOS, which adds its own'
    )
    const windowsView = buildMenuTemplate('zh', { ...menuOptions, isMac: false }).find(
      (menu) => menu.label === '视图'
    )
    check(
      (windowsView?.submenu ?? []).filter((item) => item.role === 'togglefullscreen').length === 1,
      'the other platforms get their own full screen entry'
    )

    // The role items keep their behaviour but carry a label, so the menu
    // reads in the interface's language and not in the system's.
    const zhEdit = zhMenu.find((menu) => menu.label === '编辑')
    const zhEditLabels = (zhEdit?.submenu ?? []).filter((item) => item.label).map((item) => item.label)
    check(
      zhEditLabels.includes('撤销') &&
        zhEditLabels.includes('拷贝') &&
        zhEditLabels.includes('粘贴') &&
        zhEditLabels.includes('全选') &&
        (zhEdit?.submenu ?? []).some((item) => item.role === 'copy'),
      'the edit menu is translated and keeps its roles'
    )
    const zhAppMenu = zhMenu[0]
    const zhAppLabels = (zhAppMenu?.submenu ?? []).filter((item) => item.label).map((item) => item.label)
    check(
      zhAppLabels.includes('关于 Tuo Agent') &&
        zhAppLabels.includes('服务') &&
        zhAppLabels.includes('隐藏 Tuo Agent') &&
        zhAppLabels.includes('退出 Tuo Agent') &&
        (zhAppMenu?.submenu ?? []).some((item) => item.role === 'quit'),
      'the application menu is translated and keeps its roles'
    )
    const zhWindow = zhMenu.find((menu) => menu.label === '窗口')
    const zhWindowLabels = (zhWindow?.submenu ?? []).filter((item) => item.label).map((item) => item.label)
    check(
      zhWindowLabels.includes('最小化') &&
        zhWindowLabels.includes('缩放') &&
        zhWindowLabels.includes('前置全部窗口'),
      'the window menu is translated and keeps its roles'
    )
    const enEdit = enMenu.find((menu) => menu.label === 'Edit')
    const enEditLabels = (enEdit?.submenu ?? []).filter((item) => item.label).map((item) => item.label)
    check(
      enEditLabels.includes('Undo') && enEditLabels.includes('Copy') && enEditLabels.includes('Select All'),
      'the English edit menu is translated as well'
    )

    const windowsMenu = buildMenuTemplate('zh', { ...menuOptions, isMac: false })
    check(
      !windowsMenu.some((menu) => menu.label === '窗口') &&
        windowsMenu.some((menu) => menu.label === '文件'),
      'the window menu is macOS only'
    )

    await service2.dispose()

    console.log(`\nResult: ${passed} passed, ${failed} failed`)
    if (failed > 0) {
      console.error('Failed checks:\n' + failures.map((line) => `  - ${line}`).join('\n'))
      process.exitCode = 1
    }
  } finally {
    // Restore permissions before cleanup in case a test failed mid-way.
    try {
      const secretDir = path.join(tempRoot, 'files-project', 'secret-dir')
      if (fs.existsSync(secretDir)) fs.chmodSync(secretDir, 0o755)
    } catch {
      // ignore
    }
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
