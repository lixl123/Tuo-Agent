import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

/** How the document view saves and closes an edited file. */
export interface EditorPreferences {
  /**
   * Write an edit back to the file automatically, half a second after the
   * last keystroke. Turned off, the document keeps the edit until the user
   * saves it by hand (the save button, or Cmd/Ctrl+S).
   */
  autoSave: boolean
}

interface EditorPreferencesContextValue extends EditorPreferences {
  setAutoSave: (enabled: boolean) => void
}

const AUTO_SAVE_KEY = 'tuo-agent.editor-autosave'

const EditorPreferencesContext = createContext<EditorPreferencesContextValue | null>(null)

/** Auto-save is on until the user turns it off. */
function readAutoSave(): boolean {
  const stored = localStorage.getItem(AUTO_SAVE_KEY)
  if (stored === '0') return false
  if (stored === '1') return true
  return true
}

/** The editor preferences, shared by the document view and its settings. */
export function EditorPreferencesProvider({
  children
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [autoSave, setAutoSaveState] = useState(readAutoSave)

  useEffect(() => {
    localStorage.setItem(AUTO_SAVE_KEY, autoSave ? '1' : '0')
  }, [autoSave])

  const setAutoSave = useCallback((enabled: boolean): void => {
    setAutoSaveState(enabled)
  }, [])

  const value = useMemo<EditorPreferencesContextValue>(
    () => ({ autoSave, setAutoSave }),
    [autoSave, setAutoSave]
  )

  return (
    <EditorPreferencesContext.Provider value={value}>
      {children}
    </EditorPreferencesContext.Provider>
  )
}

export function useEditorPreferences(): EditorPreferencesContextValue {
  const context = useContext(EditorPreferencesContext)
  if (!context) throw new Error('useEditorPreferences must be used inside <EditorPreferencesProvider>')
  return context
}
