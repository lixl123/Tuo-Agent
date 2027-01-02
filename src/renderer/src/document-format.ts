/** Extensions the app opens in its own document view. */
export const DOCUMENT_EXTENSIONS: readonly string[] = [
  'md',
  'markdown',
  'txt',
  'json',
  'yml',
  'yaml',
  'toml'
]

export function isDocumentExtension(extension: string): boolean {
  return DOCUMENT_EXTENSIONS.includes(extension.toLowerCase())
}

export function isMarkdownExtension(extension: string): boolean {
  const lower = extension.toLowerCase()
  return lower === 'md' || lower === 'markdown'
}

/** The CodeMirror language for a document extension. */
export function editorLanguageFor(extension: string): 'markdown' | 'json' | 'yaml' | 'text' {
  const lower = extension.toLowerCase()
  if (lower === 'md' || lower === 'markdown') return 'markdown'
  if (lower === 'json') return 'json'
  if (lower === 'yml' || lower === 'yaml') return 'yaml'
  return 'text'
}
