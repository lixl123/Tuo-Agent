import path from 'node:path'
import { randomUUID } from 'node:crypto'
import * as pty from 'node-pty'
import type {
  TerminalCreateRequest,
  TerminalCreateResult,
  TerminalDataEvent,
  TerminalExitEvent
} from '../shared/protocol.js'

/** The largest terminal size accepted from the renderer. */
const MAX_TERMINAL_SIDE = 500

/** Resolves a project-relative path; `''` is the project root. */
export type ProjectPathResolver = (
  projectId: string,
  relativePath: string
) => Promise<{ absolute?: string; error?: string }>

export interface TerminalServiceDeps {
  resolveProjectPath: ProjectPathResolver
  emitData: (event: TerminalDataEvent) => void
  emitExit: (event: TerminalExitEvent) => void
  /** The shell to start; defaults to the login shell of the user. */
  shell?: string
}

interface TerminalSession {
  id: string
  projectId: string
  process: pty.IPty
}

/**
 * The shells behind the terminal tabs. One `node-pty` process per tab, with a
 * real pseudo terminal, so line editing, colours and full-screen programs
 * work the way they do in a native terminal.
 *
 * The service knows nothing about Electron: the path resolver and the event
 * sinks are injected, so the module stays testable without a browser process.
 */
export class TerminalService {
  private readonly sessions = new Map<string, TerminalSession>()
  private readonly deps: TerminalServiceDeps

  constructor(deps: TerminalServiceDeps) {
    this.deps = deps
  }

  /** Start a shell in the project folder. */
  async create(request: TerminalCreateRequest): Promise<TerminalCreateResult> {
    const outcome = await this.deps.resolveProjectPath(request?.projectId ?? '', '')
    if (outcome.error || !outcome.absolute) {
      return { ok: false, error: outcome.error ?? 'not_found' }
    }
    const shell = this.deps.shell ?? defaultShell()
    const cols = clampSide(request.cols, 80)
    const rows = clampSide(request.rows, 24)
    let child: pty.IPty
    try {
      child = pty.spawn(shell, shellArgs(shell), {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: outcome.absolute,
        env: terminalEnv()
      })
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }

    const id = randomUUID()
    this.sessions.set(id, { id, projectId: request.projectId, process: child })
    child.onData((data) => this.deps.emitData({ id, data }))
    child.onExit(({ exitCode }) => {
      this.sessions.delete(id)
      this.deps.emitExit({ id, exitCode })
    })
    return { ok: true, id, shell: path.basename(shell) }
  }

  /** Send keystrokes (or pasted text) to the shell. */
  write(id: string, data: string): void {
    this.sessions.get(id)?.process.write(data)
  }

  /** Tell the shell about the new size of its tab. */
  resize(id: string, cols: number, rows: number): void {
    const session = this.sessions.get(id)
    if (!session) return
    try {
      session.process.resize(clampSide(cols, 80), clampSide(rows, 24))
    } catch {
      /* the process may have exited between the check and the resize */
    }
  }

  /** Stop a shell and forget it. */
  dispose(id: string): void {
    const session = this.sessions.get(id)
    if (!session) return
    this.sessions.delete(id)
    try {
      session.process.kill()
    } catch {
      /* already gone */
    }
  }

  /** Stop every shell; used when the app quits. */
  disposeAll(): void {
    for (const id of [...this.sessions.keys()]) this.dispose(id)
  }
}

/** A terminal side as a positive integer, bounded so a bad size cannot break the pty. */
function clampSide(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(MAX_TERMINAL_SIDE, Math.max(1, Math.round(value)))
}

/** The login shell of the user, with the platform's usual fallback. */
export function defaultShell(): string {
  if (process.env.SHELL) return process.env.SHELL
  if (process.platform === 'darwin') return '/bin/zsh'
  if (process.platform === 'win32') return process.env.ComSpec ?? 'cmd.exe'
  return '/bin/bash'
}

function shellArgs(shell: string): string[] {
  // A POSIX shell is started as a login shell, like a terminal app does.
  if (process.platform === 'win32') return []
  const name = path.basename(shell)
  if (name === 'fish') return []
  return ['-l']
}

function terminalEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue
    // Variables that belong to this Electron process, not to the shell.
    if (key === 'NODE_OPTIONS' || key.startsWith('ELECTRON_')) continue
    env[key] = value
  }
  env.TERM = 'xterm-256color'
  env.COLORTERM = 'truecolor'
  return env
}
