import { useEffect } from 'react'

/**
 * The platform never changes, so it is written to the document element once,
 * before the first render.
 */
document.documentElement.dataset.platform = window.agent.platform

/**
 * Mirror the window state onto the document element so the CSS can adapt the
 * chrome to it. macOS draws its traffic lights over the top-left corner of the
 * window, which is where the sidebar header lives; in fullscreen the buttons
 * disappear and the corner becomes usable again.
 */
export function useWindowState(): void {
  useEffect(() => {
    const apply = (fullscreen: boolean): void => {
      document.documentElement.dataset.fullscreen = fullscreen ? 'true' : 'false'
    }
    // The window opens maximized, not fullscreen, so start from that and let
    // the main process correct it when the user toggles fullscreen.
    apply(false)
    const unsubscribe = window.agent.onWindowState((state) => apply(state.fullscreen))
    void window.agent.getWindowState().then((state) => apply(state.fullscreen))
    return unsubscribe
  }, [])
}
