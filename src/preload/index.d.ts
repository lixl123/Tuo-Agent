import type { AgentBridge } from '../shared/protocol.js'

declare global {
  interface Window {
    agent: AgentBridge
  }
}

export {}
