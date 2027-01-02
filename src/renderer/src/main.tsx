import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.js'
import { I18nProvider } from './i18n/index.js'
import { ThemeProvider } from './theme.js'
import { EditorPreferencesProvider } from './editor-settings.js'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('Root container not found')

createRoot(container).render(
  <React.StrictMode>
    <I18nProvider>
      <ThemeProvider>
        <EditorPreferencesProvider>
          <App />
        </EditorPreferencesProvider>
      </ThemeProvider>
    </I18nProvider>
  </React.StrictMode>
)
