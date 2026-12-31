import { contextBridge, ipcRenderer } from 'electron'
import {
  IPC,
  type AgentState,
  type AgentUiEvent,
  type ImageAttachment,
  type ModelOption,
  type PromptRequest
} from '../shared/protocol.js'

const bridge = {
  prompt(request: PromptRequest): Promise<void> {
    return ipcRenderer.invoke(IPC.prompt, request)
  },
  abort(): Promise<void> {
    return ipcRenderer.invoke(IPC.abort)
  },
  getState(): Promise<AgentState> {
    return ipcRenderer.invoke(IPC.state)
  },
  newSession(): Promise<void> {
    return ipcRenderer.invoke(IPC.newSession)
  },
  pickWorkspace(): Promise<AgentState> {
    return ipcRenderer.invoke(IPC.pickWorkspace)
  },
  listModels(): Promise<ModelOption[]> {
    return ipcRenderer.invoke(IPC.listModels)
  },
  setModel(provider: string, modelId: string): Promise<void> {
    return ipcRenderer.invoke(IPC.setModel, provider, modelId)
  },
  setThinkingLevel(level: string): Promise<void> {
    return ipcRenderer.invoke(IPC.setThinkingLevel, level)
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
  onEvent(listener: (event: AgentUiEvent) => void): () => void {
    const handler = (_e: Electron.IpcRendererEvent, event: AgentUiEvent): void => listener(event)
    ipcRenderer.on(IPC.event, handler)
    return () => ipcRenderer.removeListener(IPC.event, handler)
  }
}

contextBridge.exposeInMainWorld('agent', bridge)
