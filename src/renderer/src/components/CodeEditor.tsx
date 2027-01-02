import React, { useEffect, useRef } from 'react'
import { basicSetup, EditorView } from 'codemirror'
import { Compartment, EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { json } from '@codemirror/lang-json'
import { yaml } from '@codemirror/lang-yaml'
import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { sql } from '@codemirror/lang-sql'
import { tags } from '@lezer/highlight'
import type { EditorLanguage } from '../document-format.js'

export interface CodeEditorProps {
  value: string
  language: EditorLanguage
  readOnly?: boolean
  onChange: (value: string) => void
}

/** The editor instance plus the compartments it is reconfigured through. */
interface EditorHandle {
  view: EditorView
  theme: Compartment
  language: Compartment
  access: Compartment
}

/**
 * The app's dark palette is the default, so anything but an explicit
 * `light` attribute means dark.
 */
function isDarkTheme(): boolean {
  return document.documentElement.dataset.dsTheme !== 'light'
}

function languageExtension(language: EditorLanguage): Extension {
  switch (language) {
    case 'markdown':
      // GFM base gives us tables, task lists and strikethrough.
      return markdown({ base: markdownLanguage })
    case 'json':
      return json()
    case 'yaml':
      return yaml()
    case 'javascript':
      return javascript()
    case 'jsx':
      return javascript({ jsx: true })
    case 'typescript':
      return javascript({ typescript: true })
    case 'tsx':
      return javascript({ typescript: true, jsx: true })
    case 'html':
      return html()
    case 'css':
      return css()
    case 'sql':
      return sql()
    default:
      return []
  }
}

function accessExtension(readOnly: boolean): Extension {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]
}

function themeExtension(dark: boolean): Extension {
  return EditorView.theme(
    {
      '&': {
        backgroundColor: 'var(--ds-bg-layer-1)',
        color: 'var(--ds-label-primary)',
        fontFamily: 'var(--ds-font-code)',
        fontSize: '13px',
        height: '100%'
      },
      '&.cm-focused': { outline: 'none' },
      '.cm-content': {
        fontFamily: 'var(--ds-font-code)',
        caretColor: 'var(--ds-label-primary)'
      },
      '.cm-scroller': { fontFamily: 'var(--ds-font-code)' },
      '.cm-gutters': {
        backgroundColor: 'var(--ds-bg-layer-1)',
        color: 'var(--ds-label-tertiary)',
        border: 'none'
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'var(--ds-bg-layer-2)',
        color: 'var(--ds-label-secondary)'
      },
      '.cm-activeLine': { backgroundColor: 'var(--ds-bg-layer-2)' },
      // The base theme paints the selection with hardcoded colours through
      // more specific selectors, so match their specificity and win by mount
      // order. The focused rule covers the primary selection layer, the
      // unfocused one keeps the token colour when the editor loses focus.
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
        backgroundColor: 'var(--ds-brand-soft)'
      },
      '& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
        backgroundColor: 'var(--ds-brand-soft)'
      },
      '.cm-foldPlaceholder': {
        backgroundColor: 'var(--ds-bg-layer-2)',
        color: 'var(--ds-label-tertiary)',
        borderColor: 'var(--ds-border-l2)'
      },
      '.cm-tooltip': {
        backgroundColor: 'var(--ds-bg-layer-2)',
        color: 'var(--ds-label-primary)',
        borderColor: 'var(--ds-border-l2)',
        borderStyle: 'solid',
        borderWidth: '1px'
      },
      // The search match needs its own colour, otherwise it is hard to tell
      // apart from the selection. The ink keeps the text readable on amber.
      '.cm-searchMatch': {
        backgroundColor: 'var(--ds-amber-500)',
        color: 'var(--ds-neutral-900)'
      },
      '.cm-specialChar': {
        color: 'var(--ds-danger-fg)'
      },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ds-label-primary)' },
      '.cm-placeholder': { color: 'var(--ds-label-caption)' },
      '.cm-matchingBracket': {
        backgroundColor: 'var(--ds-brand-soft)',
        outline: '1px solid var(--ds-border-l3)'
      }
    },
    { dark }
  )
}

/** Token colours, taken from the app's design tokens only. */
const highlightStyle = HighlightStyle.define([
  {
    tag: tags.heading,
    color: 'var(--ds-brand)',
    fontWeight: 'var(--ds-weight-strong)'
  },
  { tag: tags.strong, color: 'var(--ds-label-primary)', fontWeight: 'var(--ds-weight-strong)' },
  { tag: tags.emphasis, fontStyle: 'italic', color: 'var(--ds-label-secondary)' },
  {
    tag: tags.strikethrough,
    textDecoration: 'line-through',
    color: 'var(--ds-label-tertiary)'
  },
  { tag: tags.link, color: 'var(--ds-file-blue)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--ds-file-cyan)' },
  { tag: tags.monospace, fontFamily: 'var(--ds-font-code)', color: 'var(--ds-file-green)' },
  { tag: tags.comment, color: 'var(--ds-label-caption)', fontStyle: 'italic' },
  { tag: tags.string, color: 'var(--ds-file-green)' },
  { tag: tags.number, color: 'var(--ds-file-amber)' },
  { tag: [tags.bool, tags.null, tags.atom], color: 'var(--ds-file-violet)' },
  {
    tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.definitionKeyword],
    color: 'var(--ds-file-violet)'
  },
  { tag: tags.typeName, color: 'var(--ds-file-cyan)' },
  { tag: tags.propertyName, color: 'var(--ds-file-blue)' },
  { tag: tags.function(tags.variableName), color: 'var(--ds-brand)' },
  { tag: tags.labelName, color: 'var(--ds-file-pink)' },
  { tag: [tags.operator, tags.punctuation], color: 'var(--ds-label-tertiary)' },
  { tag: tags.invalid, color: 'var(--ds-danger-fg)' }
])

/**
 * The source editor of the document view: a CodeMirror 6 instance wired to
 * the app's design tokens. The editor is created once and then only
 * reconfigured — the document is never written to the DOM directly.
 */
export function CodeEditor({
  value,
  language,
  readOnly = false,
  onChange
}: CodeEditorProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const handleRef = useRef<EditorHandle | null>(null)
  const onChangeRef = useRef(onChange)
  const propsRef = useRef({ value, language, readOnly })
  // Set while an external value is pushed in, so that syncing does not look
  // like a user edit to the save-state reducer.
  const applyingExternal = useRef(false)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    propsRef.current = { value, language, readOnly }
  }, [value, language, readOnly])

  // Create the editor once; later prop changes are reconfigured, never rebuilt.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const theme = new Compartment()
    const languageCompartment = new Compartment()
    const access = new Compartment()

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: propsRef.current.value,
        extensions: [
          basicSetup,
          languageCompartment.of(languageExtension(propsRef.current.language)),
          theme.of(themeExtension(isDarkTheme())),
          access.of(accessExtension(propsRef.current.readOnly)),
          // Not a fallback style: this one replaces the default CodeMirror
          // colours, in both light and dark mode.
          syntaxHighlighting(highlightStyle),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged || applyingExternal.current) return
            onChangeRef.current(update.state.doc.toString())
          })
        ]
      })
    })

    handleRef.current = { view, theme, language: languageCompartment, access }

    const observer = new MutationObserver(() => {
      const handle = handleRef.current
      if (!handle) return
      handle.view.dispatch({ effects: handle.theme.reconfigure(themeExtension(isDarkTheme())) })
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ds-theme'] })

    return () => {
      observer.disconnect()
      view.destroy()
      handleRef.current = null
    }
  }, [])

  // Push external value changes into the editor.
  useEffect(() => {
    const handle = handleRef.current
    if (!handle) return
    if (handle.view.state.doc.toString() === value) return
    applyingExternal.current = true
    try {
      handle.view.dispatch({
        changes: { from: 0, to: handle.view.state.doc.length, insert: value }
      })
    } finally {
      applyingExternal.current = false
    }
  }, [value])

  // Reconfigure the language when the opened document changes.
  useEffect(() => {
    const handle = handleRef.current
    if (!handle) return
    handle.view.dispatch({ effects: handle.language.reconfigure(languageExtension(language)) })
  }, [language])

  // Reconfigure read-only access.
  useEffect(() => {
    const handle = handleRef.current
    if (!handle) return
    handle.view.dispatch({ effects: handle.access.reconfigure(accessExtension(readOnly)) })
  }, [readOnly])

  return <div className="code-editor" ref={hostRef} />
}
