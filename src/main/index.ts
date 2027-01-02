import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell } from 'electron'
import { VERSION as PI_VERSION } from '@earendil-works/pi-coding-agent'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AgentHost } from './agent-host.js'
import { TerminalService } from './terminal.js'
import { isExternalUrl, isSamePage } from './external-url.js'
import { WorkspaceService } from './workspace.js'
import {
  copyPath,
  openWithDefault,
  showInFolder,
  type FileActionDeps
} from './file-actions.js'
import {
  cancelUpdateDownload,
  checkForUpdate,
  downloadUpdate,
  installUpdate
} from './update.js'
import {
  buildMenuTemplate,
  localeFromOs,
  menuLocale,
  type MenuLocale
} from './menu.js'
import {
  IPC,
  type AddCustomModelRequest,
  type AppInfo,
  type CopyPathRequest,
  type FileCreateRequest,
  type FileImageRequest,
  type FileListRequest,
  type FilePathRequest,
  type FilePathResult,
  type FileReadRequest,
  type FileSearchRequest,
  type FileWriteRequest,
  type ImageAttachment,
  type ListProviderModelsRequest,
  type PromptRequest,
  type TerminalCreateRequest,
  type UpdateInfo,
  type WindowState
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

// Test/dev override so automated smoke runs never touch the real user data.
const userDataOverride = process.env.HR_USER_DATA
if (userDataOverride) {
  app.setPath('userData', path.resolve(userDataOverride))
}

// Optional CDP endpoint for inspecting or screenshotting the renderer in dev.
const debuggingPort = process.env.REMOTE_DEBUGGING_PORT
if (debuggingPort) {
  app.commandLine.appendSwitch('remote-debugging-port', debuggingPort)
}

const configDir = (): string => app.getPath('userData')

// The app owns its own config directory so projects, sessions and user-added
// models never rewrite the user's `~/.pi/agent` configuration.
const workspace = new WorkspaceService({
  configDir,
  createHost: () => new AgentHost({ configDir }),
  emitAgentEvent: (envelope) => sendToRenderer(IPC.event, envelope),
  emitWorkspaceEvent: (event) => sendToRenderer(IPC.workspaceEvent, event)
})
let mainWindow: BrowserWindow | null = null

// The shells behind the terminal tabs. One pty per tab, started in the
// project folder the tab was opened in.
const terminals = new TerminalService({
  resolveProjectPath: (projectId, relativePath) =>
    workspace.resolveProjectPath(projectId, relativePath),
  emitData: (event) => sendToRenderer(IPC.terminalData, event),
  emitExit: (event) => sendToRenderer(IPC.terminalExit, event)
})

// The file actions need the OS services; they are injected here so that this
// module stays the only place that knows about Electron.
//
// HR_DEBUG_FILE_ACTIONS=1 logs the target instead of opening it, so a
// headless UI check can assert on the action without launching an application.
const debugFileActions = process.env.HR_DEBUG_FILE_ACTIONS === '1'
const fileActionDeps: FileActionDeps = {
  resolveProjectPath: (projectId, relativePath) =>
    workspace.resolveProjectPath(projectId, relativePath),
  openPath: (target) => {
    if (debugFileActions) {
      console.log('[file-action] open', target)
      return Promise.resolve('')
    }
    return shell.openPath(target)
  },
  showItemInFolder: (target) => {
    if (debugFileActions) {
      console.log('[file-action] reveal', target)
      return
    }
    shell.showItemInFolder(target)
  },
  writeText: (text) => clipboard.writeText(text)
}

/**
 * Build the native application menu in the given locale. The menu the
 * operating system can label itself (the edit, application and window menus)
 * is built from roles, so macOS shows it in the system's language; the rest
 * is translated in `menu.ts`.
 */
function applyApplicationMenu(locale: MenuLocale): void {
  const template = buildMenuTemplate(locale, {
    appName: app.getName(),
    isMac: process.platform === 'darwin',
    onOpenRepository: () => {
      void shell.openExternal('https://github.com/lixl123/Tuo-Agent')
    }
  })
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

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
    // No separate title bar row: on macOS the native traffic lights float
    // over the top-left corner of the app (the sidebar header) instead of
    // sitting in their own strip above it. The other platforms keep the
    // native frame.
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 18, y: 16 }
        }
      : {}),
    webPreferences: {
      preload: path.join(currentDir, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    // Fill the screen, but stay out of the native fullscreen mode: the macOS
    // menu bar and the Dock stay visible, and the window keeps the title bar.
    mainWindow?.maximize()
    mainWindow?.show()
  })

  // macOS draws the traffic lights over the top-left corner of the window, so
  // the renderer has to know when the window enters or leaves fullscreen:
  // in fullscreen the buttons are hidden and the corner can be used again.
  const pushWindowState = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    sendToRenderer(IPC.windowState, {
      fullscreen: mainWindow.isFullScreen(),
      platform: process.platform
    })
  }
  mainWindow.on('enter-full-screen', pushWindowState)
  mainWindow.on('leave-full-screen', pushWindowState)

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // A reload of the page that is already open must stay possible (the Vite
  // dev client does a full reload when HMR cannot patch), but a remote page
  // must never take over the window: it would run with the preload bridge and
  // with it the project file IPC. So only a navigation to a different URL is
  // refused; links meant for a browser go through the window open handler.
  const currentUrl = (): string => {
    try {
      return mainWindow?.webContents.getURL() ?? ''
    } catch {
      return ''
    }
  }
  mainWindow.webContents.on('will-navigate', (event) => {
    if (!isSamePage(event.url, currentUrl())) {
      event.preventDefault()
    }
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

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

function registerIpc(): void {
  // --- projects & sessions -------------------------------------------
  ipcMain.handle(IPC.snapshot, async () => workspace.getSnapshot())

  ipcMain.handle(IPC.pickProjectFolder, async () => {
    const result = await dialog.showOpenDialog(mainWindow ?? undefined!, {
      title: 'Add project folder',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return workspace.addProject(result.filePaths[0])
  })

  ipcMain.handle(IPC.addProject, async (_event, folderPath: string) => {
    try {
      return await workspace.addProject(folderPath)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
    }
  })

  ipcMain.handle(IPC.removeProject, async (_event, projectId: string) => {
    return workspace.removeProject(projectId)
  })

  ipcMain.handle(IPC.renameProject, async (_event, projectId: string, name: string) => {
    try {
      return await workspace.renameProject(projectId, name)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
    }
  })

  ipcMain.handle(IPC.selectProject, async (_event, projectId: string) => {
    return workspace.selectProject(projectId)
  })

  ipcMain.handle(IPC.createSession, async (_event, projectId: string, title?: string) => {
    return workspace.createSession(projectId, title)
  })

  ipcMain.handle(IPC.renameSession, async (_event, sessionId: string, title: string) => {
    try {
      return await workspace.renameSession(sessionId, title)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
    }
  })

  ipcMain.handle(IPC.deleteSession, async (_event, sessionId: string) => {
    return workspace.deleteSession(sessionId)
  })

  ipcMain.handle(IPC.selectSession, async (_event, sessionId: string) => {
    return workspace.selectSession(sessionId)
  })

  ipcMain.handle(IPC.listProjectFiles, async (_event, request: FileListRequest) => {
    return workspace.listProjectFiles(request)
  })

  ipcMain.handle(IPC.searchProjectFiles, async (_event, request: FileSearchRequest) => {
    return workspace.searchProjectFiles(request)
  })

  ipcMain.handle(IPC.createProjectEntry, async (_event, request: FileCreateRequest) => {
    return workspace.createProjectEntry(request)
  })

  ipcMain.handle(
    IPC.showInFolder,
    async (_event, request: FilePathRequest): Promise<FilePathResult> =>
      showInFolder(request, fileActionDeps)
  )

  ipcMain.handle(
    IPC.openWithDefault,
    async (_event, request: FilePathRequest): Promise<FilePathResult> =>
      openWithDefault(request, fileActionDeps)
  )

  ipcMain.handle(
    IPC.copyPath,
    async (_event, request: CopyPathRequest): Promise<FilePathResult> =>
      copyPath(request, fileActionDeps)
  )

  ipcMain.handle(IPC.readProjectFile, (_event, request: FileReadRequest) =>
    workspace.readProjectDocument(request?.projectId ?? '', request?.path ?? '')
  )
  ipcMain.handle(IPC.writeProjectFile, (_event, request: FileWriteRequest) =>
    workspace.writeProjectDocument(
      request?.projectId ?? '',
      request ?? { projectId: '', path: '', text: '' }
    )
  )
  ipcMain.handle(IPC.readProjectImage, (_event, request: FileImageRequest) =>
    workspace.readProjectImage(request?.projectId ?? '', request?.path ?? '')
  )

  // --- terminal shells -----------------------------------------------
  ipcMain.handle(IPC.createTerminal, (_event, request: TerminalCreateRequest) =>
    terminals.create(request ?? { projectId: '', cols: 80, rows: 24 })
  )

  ipcMain.handle(IPC.writeTerminal, (_event, id: string, data: string) => {
    terminals.write(id, typeof data === 'string' ? data : '')
  })

  ipcMain.handle(IPC.resizeTerminal, (_event, id: string, cols: number, rows: number) => {
    terminals.resize(id, cols, rows)
  })

  ipcMain.handle(IPC.disposeTerminal, (_event, id: string) => {
    terminals.dispose(id)
  })

  // --- agent sessions ------------------------------------------------
  ipcMain.handle(IPC.prompt, async (_event, sessionId: string, request: PromptRequest) => {
    await workspace.prompt(sessionId, request ?? { text: '' })
  })

  ipcMain.handle(IPC.listSkills, async (_event, sessionId: string) =>
    workspace.listSkills(sessionId)
  )

  ipcMain.handle(IPC.abort, async (_event, sessionId: string) => {
    await workspace.abort(sessionId)
  })

  ipcMain.handle(IPC.state, async (_event, sessionId?: string) => workspace.getState(sessionId))

  ipcMain.handle(IPC.setModel, async (_event, sessionId: string, provider: string, modelId: string) => {
    await workspace.setModel(sessionId, provider, modelId)
  })

  ipcMain.handle(IPC.setThinkingLevel, async (_event, sessionId: string, level: string) => {
    await workspace.setThinkingLevel(sessionId, level)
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

  ipcMain.handle(IPC.downloadUpdate, async (): Promise<string> => {
    const info = await checkForUpdate()
    if (!info.hasUpdate || info.asset === null) {
      throw new Error('There is no downloadable update for this platform.')
    }
    return downloadUpdate(info.asset, (progress) => sendToRenderer(IPC.updateEvent, progress))
  })

  ipcMain.handle(IPC.cancelUpdateDownload, async (): Promise<boolean> =>
    cancelUpdateDownload()
  )

  ipcMain.handle(IPC.installUpdate, async (_event, filePath: string): Promise<void> =>
    installUpdate(filePath)
  )

  ipcMain.handle(IPC.windowState, async (): Promise<WindowState> => ({
    fullscreen: mainWindow?.isFullScreen() ?? false,
    platform: process.platform
  }))

  // The interface language is the one the user picked in the settings, so the
  // native menu follows it instead of the operating system's language.
  ipcMain.handle(IPC.setLocale, async (_event, locale: string) => {
    applyApplicationMenu(menuLocale(typeof locale === 'string' ? locale : ''))
  })

  ipcMain.handle(IPC.listModels, async () => workspace.listModels())

  ipcMain.handle(IPC.listCustomProviders, async () => workspace.listCustomProviders())

  ipcMain.handle(IPC.providerUsage, async () => workspace.listProviderUsage())

  // The renderer may not talk to the network, so the "add model" form asks
  // the main process to fetch the provider's model list. The API key travels
  // with the request (or is read from the app's own store) and never comes
  // back to the renderer.
  ipcMain.handle(IPC.listProviderModels, async (_event, request: ListProviderModelsRequest) => {
    try {
      return await workspace.listProviderModels(request)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
    }
  })

  ipcMain.handle(IPC.addCustomModel, async (_event, request: AddCustomModelRequest) => {
    try {
      return await workspace.addCustomModel(request)
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : String(error))
    }
  })

  ipcMain.handle(IPC.removeCustomModel, async (_event, providerId: string, modelId: string) => {
    return workspace.removeCustomModel(providerId, modelId)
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
  // The native menu is built before the window opens, so it starts in the
  // operating system's language. The renderer tells us the language the user
  // picked in the interface, and the menu is rebuilt in that language.
  applyApplicationMenu(localeFromOs(app.getLocale()))
  // macOS uses the dock icon for the running app; in dev it still shows the
  // default Electron icon unless we replace it explicitly.
  // (nativeImage cannot read .icns, so the PNG is used here; the bundle patch
  // in scripts/patch-dev-bundle.mjs installs the high-resolution .icns.)
  if (process.platform === 'darwin' && !app.isPackaged) {
    app.dock?.setIcon(devIcon)
  }
  registerIpc()
  // Restore projects and the selected session before the window loads, so the
  // renderer's first snapshot already has the saved workspace.
  await workspace.init()
  createWindow()

  // Optional headless smoke check: HR_SMOKE_PROMPT="..." sends a prompt on startup.
  // When no project exists yet, the folder the app was started from is added.
  const smokePrompt = process.env.HR_SMOKE_PROMPT
  if (smokePrompt) {
    setTimeout(() => {
      void (async () => {
        let snapshot = await workspace.getSnapshot()
        if (!snapshot.activeSessionId) {
          try {
            snapshot = await workspace.addProject(process.cwd())
          } catch {
            return
          }
        }
        if (snapshot.activeSessionId) {
          await workspace.prompt(snapshot.activeSessionId, { text: smokePrompt })
        }
      })()
    }, 500)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', async () => {
  terminals.disposeAll()
  await workspace.dispose()
})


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
