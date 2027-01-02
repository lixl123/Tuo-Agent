import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import './TerminalView.css'

export interface TerminalViewProps {
  /** The id of the shell process in the main process. */
  sessionId: string
  /** Hidden while another tab is on screen: the shell keeps running. */
  hidden: boolean
}

/** Resolve a CSS custom property to a concrete colour value. */
function colorToken(name: string, fallback: string): string {
  const styles = getComputedStyle(document.documentElement)
  let value = styles.getPropertyValue(name).trim()
  // A token that points at another token: `var(--x)`.
  const alias = /^var\((--[^)]+)\)$/.exec(value)
  if (alias) value = styles.getPropertyValue(alias[1]).trim()
  return value || fallback
}

function terminalTheme(): Record<string, string> {
  return {
    background: colorToken('--ds-bg-base', '#151517'),
    foreground: colorToken('--ds-label-primary', '#ebeef2'),
    cursor: colorToken('--ds-brand', '#4176e6'),
    cursorAccent: colorToken('--ds-bg-base', '#151517'),
    selectionBackground: colorToken('--ds-brand-soft', 'rgba(65, 118, 230, 0.3)'),
    black: colorToken('--ds-neutral-800', '#292929'),
    red: colorToken('--ds-red-400', '#f25a5a'),
    green: colorToken('--ds-green-400', '#4ed17e'),
    yellow: colorToken('--ds-amber-500', '#f59e0b'),
    blue: colorToken('--ds-blue-400', '#60a5fa'),
    magenta: colorToken('--ds-violet-400', '#a78bfa'),
    cyan: colorToken('--ds-file-cyan', '#14829b'),
    white: colorToken('--ds-label-secondary', '#e1e5ee'),
    brightBlack: colorToken('--ds-label-caption', '#adb2b8'),
    brightRed: colorToken('--ds-red-400', '#f25a5a'),
    brightGreen: colorToken('--ds-green-400', '#4ed17e'),
    brightYellow: colorToken('--ds-amber-500', '#f59e0b'),
    brightBlue: colorToken('--ds-blue-400', '#60a5fa'),
    brightMagenta: colorToken('--ds-violet-400', '#a78bfa'),
    brightCyan: colorToken('--ds-file-cyan', '#14829b'),
    brightWhite: colorToken('--ds-label-primary', '#ebeef2')
  }
}

/**
 * One terminal shell tab: an xterm.js terminal wired to the pty in the main
 * process. The connection is one process per session id; hiding the tab only
 * hides the view, the shell keeps running.
 */
export function TerminalView({ sessionId, hidden }: TerminalViewProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const term = new Terminal({
      fontFamily: colorToken('--ds-font-code', 'Menlo, monospace'),
      fontSize: 12.5,
      lineHeight: 1.25,
      cursorBlink: true,
      theme: terminalTheme()
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)

    const refit = (): void => {
      // A hidden tab has no size: fitting would report 0 columns.
      if (host.clientWidth === 0 || host.clientHeight === 0) return
      try {
        fit.fit()
        void window.agent.resizeTerminal(sessionId, term.cols, term.rows)
      } catch {
        /* the terminal is being disposed */
      }
    }

    refit()
    const observer = new ResizeObserver(() => refit())
    observer.observe(host)

    const onDataSubscription = term.onData((data) => {
      void window.agent.writeTerminal(sessionId, data)
    })
    const offData = window.agent.onTerminalData((event) => {
      if (event.id === sessionId) term.write(event.data)
    })
    const offExit = window.agent.onTerminalExit((event) => {
      if (event.id === sessionId) term.write(`\r\n[exited ${event.exitCode}]\r\n`)
    })

    return () => {
      observer.disconnect()
      onDataSubscription.dispose()
      offData()
      offExit()
      term.dispose()
    }
  }, [sessionId])

  // Coming back from another tab: the element changed from `display: none`
  // to a real box, so the ResizeObserver fits the terminal again on its own.
  return (
    <div className="terminal-pane" hidden={hidden}>
      <div className="terminal-host" ref={hostRef} />
    </div>
  )
}
