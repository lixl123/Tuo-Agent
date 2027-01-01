import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { VERSION as PI_VERSION } from '@earendil-works/pi-coding-agent'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AgentHost } from './agent-host.js'
import {
  IPC,
  type AddCustomModelRequest,
  type AgentUiEvent,
  type AppInfo,
  type ImageAttachment,
  type ListProviderModelsRequest,
  type PromptRequest,
  type UpdateInfo
} from '../shared/protocol.js'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const rendererUrl = process.env.ELECTRON_RENDERER_URL

// In a packaged build the icon is embedded in the executable; in dev we point
// Electron at the generated PNG so the window/taskbar shows the app logo.
const devIcon = path.join(currentDir, '../../build/icon.png')

// Electron's own name ("Electron") leaks into the dock, the app menu and the
// window title when running from source. Override it early so the UI shows the
// real product name in dev as well.
app.setName('Tuo Agent')

// The app owns its own config directory so user-added models never rewrite
// the user's `~/.pi/agent` configuration.
const agentHost = new AgentHost({ configDir: () => app.getPath('userData') })
let mainWindow: BrowserWindow | null = null
let workspace = process.cwd()

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 720,
    minHeight: 560,
    backgroundColor: '#11131a',
    title: 'Tuo Agent',
    icon: app.isPackaged ? undefined : devIcon,
    show: false,
    webPreferences: {
      preload: path.join(currentDir, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  // HR_LANG=en|zh forces a locale, HR_SEARCH adds query params (deep links).
  const lang = process.env.HR_LANG
  const extra = process.env.HR_SEARCH
  const params = new URLSearchParams()
  if (lang) params.set('lang', lang)
  if (extra) {
    for (const [key, value] of new URLSearchParams(extra)) params.set(key, value)
  }
  const search = params.toString()

  if (rendererUrl) {
    // In dev the renderer is served by Vite, so the deep links have to be
    // merged into the dev server URL instead of a file path.
    const url = new URL(rendererUrl)
    if (search) {
      for (const [key, value] of new URLSearchParams(search)) url.searchParams.set(key, value)
    }
    void mainWindow.loadURL(url.toString())
  } else {
    void mainWindow.loadFile(path.join(currentDir, '../renderer/index.html'), {
      search: search || undefined
    })
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function sendToRenderer(event: AgentUiEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC.event, event)
  }
}

agentHost.onEvent(sendToRenderer)

function registerIpc(): void {
  ipcMain.handle(IPC.prompt, async (_event, request: PromptRequest) => {
    await agentHost.prompt(
      request?.text ?? '',
      request?.behavior ?? 'followUp',
      request?.images ?? []
    )
  })

  ipcMain.handle(IPC.abort, async () => {
    await agentHost.abort()
  })

  ipcMain.handle(IPC.state, async () => agentHost.state())

  ipcMain.handle(IPC.newSession, async () => {
    await agentHost.start(workspace)
  })

  ipcMain.handle(IPC.pickWorkspace, async () => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Select workspace folder',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return agentHost.state()
    workspace = result.filePaths[0]
    await agentHost.start(workspace)
    return agentHost.state()
  })

  ipcMain.handle(IPC.demoImage, async (): Promise<ImageAttachment | null> => {
    // Dev helper: a generated red PNG so the attachment UI can be exercised
    // without picking a file from disk.
    return {
      id: `demo-${Date.now()}`,
      name: 'demo-red.png',
      mimeType: 'image/png',
      dataUrl: `data:image/png;base64,${DEMO_PNG_BASE64}`
    }
  })

  ipcMain.handle(IPC.appInfo, async (): Promise<AppInfo> => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    pi: PI_VERSION
  }))

  ipcMain.handle(IPC.checkUpdate, async (): Promise<UpdateInfo> => checkForUpdate())

  ipcMain.handle(IPC.listModels, async () => agentHost.listModels())

  ipcMain.handle(IPC.setModel, async (_event, provider: string, modelId: string) => {
    await agentHost.setModel(provider, modelId)
  })

  ipcMain.handle(IPC.setThinkingLevel, async (_event, level: string) => {
    await agentHost.setThinkingLevel(level)
  })

  ipcMain.handle(IPC.listCustomProviders, async () => agentHost.listCustomProviders())

  // The renderer may not talk to the network, so the "add model" form asks
  // the main process to fetch the provider's model list. The API key travels
  // with the request (or is read from the app's own store) and never comes
  // back to the renderer.
  ipcMain.handle(IPC.listProviderModels, async (_event, request: ListProviderModelsRequest) => {
    try {
      return await agentHost.listProviderModels(request)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
    }
  })

  ipcMain.handle(IPC.addCustomModel, async (_event, request: AddCustomModelRequest) => {
    try {
      return await agentHost.addCustomModel(request)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
    }
  })

  ipcMain.handle(IPC.removeCustomModel, async (_event, providerId: string, modelId: string) => {
    return agentHost.removeCustomModel(providerId, modelId)
  })

  ipcMain.handle(IPC.pickImages, async (): Promise<ImageAttachment[]> => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Attach images',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }]
    })
    if (result.canceled) return []

    const attachments: ImageAttachment[] = []
    for (const filePath of result.filePaths) {
      const attachment = await readImageFile(filePath)
      if (attachment) attachments.push(attachment)
    }
    return attachments
  })

  ipcMain.handle(IPC.readClipboardImage, async (): Promise<ImageAttachment | null> => {
    try {
      const items = await clipboard.read()
      for (const item of items) {
        const type = item.types.find((value) => value.startsWith('image/'))
        if (!type) continue
        const payload = await item.getType(type)
        const blob = typeof payload === 'string' ? null : (payload as Blob)
        if (!blob) continue
        const buffer = Buffer.from(await blob.arrayBuffer())
        return {
          id: `clipboard-${Date.now()}`,
          name: `clipboard.${type.split('/')[1] ?? 'png'}`,
          mimeType: type,
          dataUrl: `data:${type};base64,${buffer.toString('base64')}`
        }
      }
    } catch {
      // clipboard access can be denied by the OS
    }
    return null
  })
}

app.whenReady().then(async () => {
  // Windows groups the window under our own taskbar entry (with the app icon).
  app.setAppUserModelId('com.tuoagent.desktop')
  // macOS uses the dock icon for the running app; in dev it still shows the
  // default Electron icon unless we replace it explicitly.
  // (nativeImage cannot read .icns, so the PNG is used here; the bundle patch
  // in scripts/patch-dev-bundle.mjs installs the high-resolution .icns.)
  if (process.platform === 'darwin' && !app.isPackaged) {
    app.dock?.setIcon(devIcon)
  }
  registerIpc()
  createWindow()

  // The agent runs inside the folder the app was started from.
  await agentHost.start(workspace)

  // Optional headless smoke check: HR_SMOKE_PROMPT="..." sends a prompt on startup.
  const smokePrompt = process.env.HR_SMOKE_PROMPT
  if (smokePrompt) {
    setTimeout(() => void agentHost.prompt(smokePrompt), 500)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', async () => {
  await agentHost.stop()
})

/** Where the releases live; the update check reads the newest one. */
const REPO_SLUG = 'lixl123/Tuo-Agent'
const RELEASES_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`
const RELEASES_LIST_API = `https://api.github.com/repos/${REPO_SLUG}/releases?per_page=20`
const RELEASES_PAGE = `https://github.com/${REPO_SLUG}/releases`

/** Strip a leading `v` so `v1.2.3` and `1.2.3` compare the same. */
function normalizeVersion(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/^v/i, '')
  return trimmed.length > 0 ? trimmed : null
}

/** Compare two dotted versions; returns > 0 when `a` is newer than `b`. */
function compareVersions(a: string, b: string): number {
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

/** A release as the GitHub API returns it. */
interface GitHubRelease {
  tag_name?: string
  html_url?: string
  published_at?: string
  draft?: boolean
  prerelease?: boolean
}

const GITHUB_HEADERS = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'Tuo-Agent'
} as const

/**
 * Ask GitHub for the newest published release and compare it with the running
 * version. The renderer may not talk to the network, so this runs here.
 *
 * `/releases/latest` answers 404 when the repository has no published release
 * yet, so a 404 falls back to the release list; an empty list simply means the
 * app is up to date.
 */
async function checkForUpdate(): Promise<UpdateInfo> {
  const current = app.getVersion()

  let payload: GitHubRelease | null = null

  try {
    const response = await fetch(RELEASES_API, { headers: GITHUB_HEADERS })
    if (response.ok) {
      payload = (await response.json()) as GitHubRelease
    } else if (response.status !== 404) {
      throw new Error(`GitHub responded with ${response.status}`)
    }
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : String(error))
  }

  if (payload === null) {
    // No `/releases/latest` (404) — look at the release list instead.
    let list: GitHubRelease[]
    try {
      const response = await fetch(RELEASES_LIST_API, { headers: GITHUB_HEADERS })
      if (!response.ok) {
        throw new Error(`GitHub responded with ${response.status}`)
      }
      list = (await response.json()) as GitHubRelease[]
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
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
      publishedAt: null
    }
  }

  const latest = normalizeVersion(payload.tag_name)
  const url = payload.html_url ?? RELEASES_PAGE

  return {
    current,
    latest,
    hasUpdate: latest !== null && compareVersions(latest, current) > 0,
    url,
    publishedAt: payload.published_at ?? null
  }
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp'
}

/** A 64x64 solid red PNG used by the demo attachment helper. */
const DEMO_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAeUlEQVR4nO3PQQkAMAzAwMqpfz0TMxF7HINABFzm7H7dcEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFDWhBA1rQgBY0oAUNaEEDWtCAFjSgBQ1oQQNa0IAWNKAFj13zk8EPp8weQAAAAABJRU5ErkJggg=='

/** Read an image file from disk into a data URL attachment. */
async function readImageFile(filePath: string): Promise<ImageAttachment | null> {
  try {
    const buffer = await fs.readFile(filePath)
    const mimeType = MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] ?? 'image/png'
    return {
      id: `${Date.now()}-${path.basename(filePath)}`,
      name: path.basename(filePath),
      mimeType,
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`
    }
  } catch {
    return null
  }
}
