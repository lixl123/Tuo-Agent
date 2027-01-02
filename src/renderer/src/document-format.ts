/**
 * Extensions the app opens in its own document view: text files, source
 * code, configuration and data. Everything else (images, archives, binaries)
 * is still handed to the OS default application.
 */
export const DOCUMENT_EXTENSIONS: readonly string[] = [
  // Markdown and plain documentation
  'md',
  'markdown',
  'mdx',
  'txt',
  'text',
  'rst',
  'adoc',
  'log',
  // Data and configuration
  'json',
  'jsonc',
  'json5',
  'yml',
  'yaml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'properties',
  'env',
  'xml',
  'xsd',
  'xsl',
  'xslt',
  'dtd',
  'csv',
  'tsv',
  // Web
  'html',
  'htm',
  'xhtml',
  'css',
  'scss',
  'sass',
  'less',
  'styl',
  'vue',
  'svelte',
  'hbs',
  'ejs',
  'jsp',
  'jspf',
  'jspx',
  'tag',
  'tags',
  // JavaScript / TypeScript
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'tsx',
  'mts',
  'cts',
  // Everything else that is source code
  'py',
  'pyw',
  'pyi',
  'rb',
  'php',
  'go',
  'rs',
  'java',
  'kt',
  'kts',
  'scala',
  'groovy',
  'gradle',
  'swift',
  'c',
  'h',
  'cc',
  'cpp',
  'cxx',
  'hpp',
  'hh',
  'cs',
  'lua',
  'dart',
  'r',
  'pl',
  'pm',
  'ex',
  'exs',
  'erl',
  'hrl',
  'clj',
  'cljs',
  'cljc',
  'fs',
  'fsx',
  'vb',
  'asm',
  's',
  'mm',
  'sh',
  'bash',
  'zsh',
  'fish',
  'bat',
  'cmd',
  'ps1',
  'psm1',
  'sql',
  'graphql',
  'gql',
  'proto',
  'tex',
  'bib',
  'diff',
  'patch',
  'mk'
]

/**
 * Text files that carry no extension: dotfiles, build scripts and license
 * files a project always has. Matching is on the whole name.
 */
export const DOCUMENT_FILENAMES: readonly string[] = [
  'dockerfile',
  'makefile',
  'gnumakefile',
  'rakefile',
  'gemfile',
  'procfile',
  'license',
  'licence',
  'readme',
  'changelog',
  'authors',
  'notice',
  '.gitignore',
  '.gitattributes',
  '.dockerignore',
  '.npmrc',
  '.nvmrc',
  '.editorconfig',
  '.prettierrc',
  '.eslintrc',
  '.env'
]

export function isDocumentExtension(extension: string): boolean {
  return DOCUMENT_EXTENSIONS.includes(extension.toLowerCase())
}

/** True when a file row opens in the in-app document view. */
export function isDocumentFile(name: string, extension: string): boolean {
  return isDocumentExtension(extension) || DOCUMENT_FILENAMES.includes(name.toLowerCase())
}

export function isMarkdownExtension(extension: string): boolean {
  const lower = extension.toLowerCase()
  return lower === 'md' || lower === 'markdown' || lower === 'mdx'
}

/** The CodeMirror language the document view edits an extension with. */
export type EditorLanguage =
  | 'markdown'
  | 'json'
  | 'yaml'
  | 'javascript'
  | 'jsx'
  | 'typescript'
  | 'tsx'
  | 'html'
  | 'css'
  | 'sql'
  | 'text'

export function editorLanguageFor(extension: string): EditorLanguage {
  const lower = extension.toLowerCase()
  if (lower === 'md' || lower === 'markdown' || lower === 'mdx') return 'markdown'
  if (lower === 'json' || lower === 'jsonc' || lower === 'json5') return 'json'
  if (lower === 'yml' || lower === 'yaml') return 'yaml'
  if (lower === 'js' || lower === 'mjs' || lower === 'cjs') return 'javascript'
  if (lower === 'jsx') return 'jsx'
  if (lower === 'ts' || lower === 'mts' || lower === 'cts') return 'typescript'
  if (lower === 'tsx') return 'tsx'
  if (lower === 'html' || lower === 'htm' || lower === 'xhtml') return 'html'
  if (lower === 'css' || lower === 'scss' || lower === 'sass' || lower === 'less' || lower === 'styl') {
    return 'css'
  }
  if (lower === 'sql') return 'sql'
  return 'text'
}
