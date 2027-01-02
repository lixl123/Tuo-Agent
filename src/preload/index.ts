import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC,
  type AddCustomModelRequest,
  type AgentBridge,
  type AgentEventEnvelope,
  type AgentState,
  type AppInfo,
  type AppSnapshot,
  type CopyPathRequest,
  type CustomProvider,
  type FileCreateRequest,
  type FileCreateResult,
  type FileImageRequest,
  type FileImageResult,
  type FileListRequest,
  type FileListResult,
  type FilePathRequest,
  type FilePathResult,
  type FileReadRequest,
  type FileReadResult,
  type FileSearchRequest,
  type FileSearchResult,
  type FileWriteRequest,
  type FileWriteResult,
  type ImageAttachment,
  type ListProviderModelsRequest,
  type ModelOption,
  type PromptRequest,
  type ProviderModelInfo,
  type ProviderUsage,
  type SkillOption,
  type TerminalCreateRequest,
  type TerminalCreateResult,
  type TerminalDataEvent,
  type TerminalExitEvent,
  type UpdateInfo,
  type UpdateProgress,
  type WindowState,
  type WorkspaceEvent
} from '../shared/protocol.js'

// The bridge is pinned to the interface the renderer sees, so a missing or
// mistyped method fails the build instead of failing at runtime.
const bridge = {
  // The platform is a constant of the host, so the renderer can read it
  // synchronously and adapt the chrome before the first paint.
  platform: process.platform,
  getSnapshot(): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.snapshot)
  },
  pickProjectFolder(): Promise<AppSnapshot | null> {
    return ipcRenderer.invoke(IPC.pickProjectFolder)
  },
  addProject(folderPath: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.addProject, folderPath)
  },
  removeProject(projectId: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.removeProject, projectId)
  },
  renameProject(projectId: string, name: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.renameProject, projectId, name)
  },
  selectProject(projectId: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.selectProject, projectId)
  },
  createSession(projectId: string, title?: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.createSession, projectId, title)
  },
  renameSession(sessionId: string, title: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.renameSession, sessionId, title)
  },
  deleteSession(sessionId: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.deleteSession, sessionId)
  },
  selectSession(sessionId: string): Promise<AppSnapshot> {
    return ipcRenderer.invoke(IPC.selectSession, sessionId)
  },
  listProjectFiles(request: FileListRequest): Promise<FileListResult> {
    return ipcRenderer.invoke(IPC.listProjectFiles, request)
  },
  searchProjectFiles(request: FileSearchRequest): Promise<FileSearchResult> {
    return ipcRenderer.invoke(IPC.searchProjectFiles, request)
  },
  createProjectEntry(request: FileCreateRequest): Promise<FileCreateResult> {
    return ipcRenderer.invoke(IPC.createProjectEntry, request)
  },
  showInFolder(request: FilePathRequest): Promise<FilePathResult> {
    return ipcRenderer.invoke(IPC.showInFolder, request)
  },
  openWithDefault(request: FilePathRequest): Promise<FilePathResult> {
    return ipcRenderer.invoke(IPC.openWithDefault, request)
  },
  copyPath(request: CopyPathRequest): Promise<FilePathResult> {
    return ipcRenderer.invoke(IPC.copyPath, request)
  },
  readProjectFile(request: FileReadRequest): Promise<FileReadResult> {
    return ipcRenderer.invoke(IPC.readProjectFile, request)
  },
  writeProjectFile(request: FileWriteRequest): Promise<FileWriteResult> {
    return ipcRenderer.invoke(IPC.writeProjectFile, request)
  },
  readProjectImage(request: FileImageRequest): Promise<FileImageResult> {
    return ipcRenderer.invoke(IPC.readProjectImage, request)
  },
  createTerminal(request: TerminalCreateRequest): Promise<TerminalCreateResult> {
    return ipcRenderer.invoke(IPC.createTerminal, request)
  },
  writeTerminal(id: string, data: string): Promise<void> {
    return ipcRenderer.invoke(IPC.writeTerminal, id, data)
  },
  resizeTerminal(id: string, cols: number, rows: number): Promise<void> {
    return ipcRenderer.invoke(IPC.resizeTerminal, id, cols, rows)
  },
  disposeTerminal(id: string): Promise<void> {
    return ipcRenderer.invoke(IPC.disposeTerminal, id)
  },
  onTerminalData(listener: (event: TerminalDataEvent) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, event: TerminalDataEvent): void =>
      listener(event)
    ipcRenderer.on(IPC.terminalData, handler)
    return () => ipcRenderer.removeListener(IPC.terminalData, handler)
  },
  onTerminalExit(listener: (event: TerminalExitEvent) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, event: TerminalExitEvent): void =>
      listener(event)
    ipcRenderer.on(IPC.terminalExit, handler)
    return () => ipcRenderer.removeListener(IPC.terminalExit, handler)
  },
  prompt(sessionId: string, request: PromptRequest): Promise<void> {
    return ipcRenderer.invoke(IPC.prompt, sessionId, request)
  },
  abort(sessionId: string): Promise<void> {
    return ipcRenderer.invoke(IPC.abort, sessionId)
  },
  getState(sessionId?: string): Promise<AgentState> {
    return ipcRenderer.invoke(IPC.state, sessionId)
  },
  listSkills(sessionId: string): Promise<SkillOption[]> {
    return ipcRenderer.invoke(IPC.listSkills, sessionId)
  },
  setModel(sessionId: string, provider: string, modelId: string): Promise<void> {
    return ipcRenderer.invoke(IPC.setModel, sessionId, provider, modelId)
  },
  setThinkingLevel(sessionId: string, level: string): Promise<void> {
    return ipcRenderer.invoke(IPC.setThinkingLevel, sessionId, level)
  },
  listModels(): Promise<ModelOption[]> {
    return ipcRenderer.invoke(IPC.listModels)
  },
  listCustomProviders(): Promise<CustomProvider[]> {
    return ipcRenderer.invoke(IPC.listCustomProviders)
  },
  listProviderUsage(): Promise<ProviderUsage[]> {
    return ipcRenderer.invoke(IPC.providerUsage)
  },
  listProviderModels(request: ListProviderModelsRequest): Promise<ProviderModelInfo[]> {
    return ipcRenderer.invoke(IPC.listProviderModels, request)
  },
  addCustomModel(request: AddCustomModelRequest): Promise<CustomProvider[]> {
    return ipcRenderer.invoke(IPC.addCustomModel, request)
  },
  removeCustomModel(providerId: string, modelId: string): Promise<CustomProvider[]> {
    return ipcRenderer.invoke(IPC.removeCustomModel, providerId, modelId)
  },
  pickImages(): Promise<ImageAttachment[]> {
    return ipcRenderer.invoke(IPC.pickImages)
  },
  readClipboardImage(): Promise<ImageAttachment | null> {
    return ipcRenderer.invoke(IPC.readClipboardImage)
  },
  demoImage(): Promise<ImageAttachment | null> {
    return ipcRenderer.invoke(IPC.demoImage)
  },
  appInfo(): Promise<AppInfo> {
    return ipcRenderer.invoke(IPC.appInfo)
  },
  checkUpdate(): Promise<UpdateInfo> {
    return ipcRenderer.invoke(IPC.checkUpdate)
  },
  downloadUpdate(): Promise<string> {
    return ipcRenderer.invoke(IPC.downloadUpdate)
  },
  cancelUpdateDownload(): Promise<boolean> {
    return ipcRenderer.invoke(IPC.cancelUpdateDownload)
  },
  installUpdate(filePath: string): Promise<void> {
    return ipcRenderer.invoke(IPC.installUpdate, filePath)
  },
  getWindowState(): Promise<WindowState> {
    return ipcRenderer.invoke(IPC.windowState)
  },
  setLocale(locale: string): Promise<void> {
    return ipcRenderer.invoke(IPC.setLocale, locale)
  },
  onWindowState(listener: (state: WindowState) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, state: WindowState): void => listener(state)
    ipcRenderer.on(IPC.windowState, handler)
    return () => ipcRenderer.removeListener(IPC.windowState, handler)
  },
  onUpdateEvent(listener: (progress: UpdateProgress) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, progress: UpdateProgress): void =>
      listener(progress)
    ipcRenderer.on(IPC.updateEvent, handler)
    return () => ipcRenderer.removeListener(IPC.updateEvent, handler)
  },
  onEvent(listener: (event: AgentEventEnvelope) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, event: AgentEventEnvelope): void =>
      listener(event)
    ipcRenderer.on(IPC.event, handler)
    return () => ipcRenderer.removeListener(IPC.event, handler)
  },
  onWorkspaceEvent(listener: (event: WorkspaceEvent) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, event: WorkspaceEvent): void => listener(event)
    ipcRenderer.on(IPC.workspaceEvent, handler)
    return () => ipcRenderer.removeListener(IPC.workspaceEvent, handler)
  }
} satisfies AgentBridge

contextBridge.exposeInMainWorld('agent', bridge)
