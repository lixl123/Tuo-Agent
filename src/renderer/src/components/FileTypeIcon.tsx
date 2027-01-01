import type { JSX, ReactNode } from 'react'

type Glyph =
  | 'generic'
  | 'coffee'
  | 'code'
  | 'tag'
  | 'style'
  | 'braces'
  | 'sliders'
  | 'database'
  | 'doc'
  | 'image'
  | 'archive'
  | 'binary'
  | 'terminal'
  | 'font'
  | 'media'

type Tone = 'orange' | 'amber' | 'blue' | 'cyan' | 'green' | 'violet' | 'pink' | 'red' | 'slate'

interface FileType {
  glyph: Glyph
  tone: Tone
}

const GENERIC: FileType = { glyph: 'generic', tone: 'slate' }

/** Maps a lowercase extension (without the dot) to a glyph and tone. */
const FILE_TYPES: Record<string, FileType> = {
  // Java / JVM
  java: { glyph: 'coffee', tone: 'orange' },
  class: { glyph: 'binary', tone: 'violet' },
  jar: { glyph: 'archive', tone: 'amber' },
  war: { glyph: 'archive', tone: 'amber' },
  ear: { glyph: 'archive', tone: 'amber' },
  jsp: { glyph: 'tag', tone: 'red' },
  jspf: { glyph: 'tag', tone: 'red' },
  jspx: { glyph: 'tag', tone: 'red' },
  tag: { glyph: 'tag', tone: 'red' },
  tags: { glyph: 'tag', tone: 'red' },

  // Web templates
  html: { glyph: 'tag', tone: 'orange' },
  htm: { glyph: 'tag', tone: 'orange' },
  xhtml: { glyph: 'tag', tone: 'orange' },
  hbs: { glyph: 'tag', tone: 'orange' },
  ejs: { glyph: 'tag', tone: 'orange' },
  vue: { glyph: 'tag', tone: 'green' },
  svelte: { glyph: 'tag', tone: 'orange' },

  // JavaScript / TypeScript
  js: { glyph: 'code', tone: 'amber' },
  mjs: { glyph: 'code', tone: 'amber' },
  cjs: { glyph: 'code', tone: 'amber' },
  jsx: { glyph: 'code', tone: 'amber' },
  ts: { glyph: 'code', tone: 'blue' },
  tsx: { glyph: 'code', tone: 'blue' },

  // Other languages
  py: { glyph: 'code', tone: 'green' },
  rb: { glyph: 'code', tone: 'red' },
  php: { glyph: 'code', tone: 'violet' },
  go: { glyph: 'code', tone: 'cyan' },
  rs: { glyph: 'code', tone: 'orange' },
  kt: { glyph: 'code', tone: 'violet' },
  kts: { glyph: 'code', tone: 'violet' },
  scala: { glyph: 'code', tone: 'red' },
  groovy: { glyph: 'code', tone: 'cyan' },
  swift: { glyph: 'code', tone: 'orange' },
  c: { glyph: 'code', tone: 'slate' },
  h: { glyph: 'code', tone: 'slate' },
  cc: { glyph: 'code', tone: 'slate' },
  cpp: { glyph: 'code', tone: 'slate' },
  hpp: { glyph: 'code', tone: 'slate' },
  cs: { glyph: 'code', tone: 'violet' },
  lua: { glyph: 'code', tone: 'blue' },
  dart: { glyph: 'code', tone: 'cyan' },

  // Stylesheets
  css: { glyph: 'style', tone: 'pink' },
  scss: { glyph: 'style', tone: 'pink' },
  sass: { glyph: 'style', tone: 'pink' },
  less: { glyph: 'style', tone: 'pink' },
  styl: { glyph: 'style', tone: 'pink' },

  // Data / config
  json: { glyph: 'braces', tone: 'amber' },
  jsonc: { glyph: 'braces', tone: 'amber' },
  json5: { glyph: 'braces', tone: 'amber' },
  xml: { glyph: 'tag', tone: 'violet' },
  xsd: { glyph: 'tag', tone: 'violet' },
  xsl: { glyph: 'tag', tone: 'violet' },
  xslt: { glyph: 'tag', tone: 'violet' },
  wsdl: { glyph: 'tag', tone: 'violet' },
  dtd: { glyph: 'tag', tone: 'violet' },
  yml: { glyph: 'sliders', tone: 'cyan' },
  yaml: { glyph: 'sliders', tone: 'cyan' },
  toml: { glyph: 'sliders', tone: 'cyan' },
  properties: { glyph: 'sliders', tone: 'cyan' },
  ini: { glyph: 'sliders', tone: 'cyan' },
  conf: { glyph: 'sliders', tone: 'cyan' },
  cfg: { glyph: 'sliders', tone: 'cyan' },
  env: { glyph: 'sliders', tone: 'cyan' },

  // Database
  sql: { glyph: 'database', tone: 'cyan' },
  db: { glyph: 'database', tone: 'cyan' },
  sqlite: { glyph: 'database', tone: 'cyan' },

  // Documents
  md: { glyph: 'doc', tone: 'blue' },
  mdx: { glyph: 'doc', tone: 'blue' },
  markdown: { glyph: 'doc', tone: 'blue' },
  rst: { glyph: 'doc', tone: 'blue' },
  txt: { glyph: 'doc', tone: 'slate' },
  log: { glyph: 'doc', tone: 'slate' },
  pdf: { glyph: 'doc', tone: 'red' },
  doc: { glyph: 'doc', tone: 'blue' },
  docx: { glyph: 'doc', tone: 'blue' },
  xls: { glyph: 'doc', tone: 'green' },
  xlsx: { glyph: 'doc', tone: 'green' },
  csv: { glyph: 'doc', tone: 'green' },
  ppt: { glyph: 'doc', tone: 'orange' },
  pptx: { glyph: 'doc', tone: 'orange' },

  // Images
  png: { glyph: 'image', tone: 'green' },
  jpg: { glyph: 'image', tone: 'green' },
  jpeg: { glyph: 'image', tone: 'green' },
  gif: { glyph: 'image', tone: 'green' },
  webp: { glyph: 'image', tone: 'green' },
  bmp: { glyph: 'image', tone: 'green' },
  ico: { glyph: 'image', tone: 'green' },
  avif: { glyph: 'image', tone: 'green' },
  svg: { glyph: 'image', tone: 'violet' },
  psd: { glyph: 'image', tone: 'blue' },

  // Archives
  zip: { glyph: 'archive', tone: 'amber' },
  tar: { glyph: 'archive', tone: 'amber' },
  gz: { glyph: 'archive', tone: 'amber' },
  tgz: { glyph: 'archive', tone: 'amber' },
  bz2: { glyph: 'archive', tone: 'amber' },
  xz: { glyph: 'archive', tone: 'amber' },
  '7z': { glyph: 'archive', tone: 'amber' },
  rar: { glyph: 'archive', tone: 'amber' },

  // Shell scripts
  sh: { glyph: 'terminal', tone: 'green' },
  bash: { glyph: 'terminal', tone: 'green' },
  zsh: { glyph: 'terminal', tone: 'green' },
  fish: { glyph: 'terminal', tone: 'green' },
  bat: { glyph: 'terminal', tone: 'green' },
  cmd: { glyph: 'terminal', tone: 'green' },
  ps1: { glyph: 'terminal', tone: 'blue' },

  // Fonts and media
  ttf: { glyph: 'font', tone: 'violet' },
  otf: { glyph: 'font', tone: 'violet' },
  woff: { glyph: 'font', tone: 'violet' },
  woff2: { glyph: 'font', tone: 'violet' },
  eot: { glyph: 'font', tone: 'violet' },
  mp3: { glyph: 'media', tone: 'pink' },
  wav: { glyph: 'media', tone: 'pink' },
  flac: { glyph: 'media', tone: 'pink' },
  ogg: { glyph: 'media', tone: 'pink' },
  mp4: { glyph: 'media', tone: 'pink' },
  mov: { glyph: 'media', tone: 'pink' },
  webm: { glyph: 'media', tone: 'pink' },
  mkv: { glyph: 'media', tone: 'pink' },
  avi: { glyph: 'media', tone: 'pink' }
}

const GLYPHS: Record<Glyph, ReactNode> = {
  generic: (
    <>
      <path d="M3.5 2.2h5.4l3.6 3.6v8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1Z" />
      <path d="M8.9 2.2v3.6h3.6" />
    </>
  ),
  coffee: (
    <>
      <path d="M3 5.2h8v4.2a2.8 2.8 0 0 1-2.8 2.8H5.8A2.8 2.8 0 0 1 3 9.4Z" />
      <path d="M11 6.2h1a1.7 1.7 0 0 1 0 3.4h-1" />
      <path d="M5.2 2v1.3M8 2v1.3M10.8 2v1.3" />
      <path d="M3.4 13.6h8.2" />
    </>
  ),
  code: (
    <>
      <path d="M5.4 4.6 2.6 8l2.8 3.4" />
      <path d="M10.6 4.6 13.4 8l-2.8 3.4" />
      <path d="M9 3.6 7 12.4" />
    </>
  ),
  tag: (
    <>
      <path d="M6.2 4.4 2.8 8l3.4 3.6" />
      <path d="M9.8 4.4 13.2 8l-3.4 3.6" />
    </>
  ),
  style: (
    <>
      <path d="M6.3 3.4 5.1 12.6" />
      <path d="M10.9 3.4 9.7 12.6" />
      <path d="M3.4 6.1h9.2" />
      <path d="M3.4 9.9h9.2" />
    </>
  ),
  braces: (
    <>
      <path d="M6.2 3.2c-1 0-1.8.7-1.8 1.8v1.5c0 1-.5 1.5-1.4 1.5.9 0 1.4.5 1.4 1.5v1.5c0 1.1.8 1.8 1.8 1.8" />
      <path d="M9.8 3.2c1 0 1.8.7 1.8 1.8v1.5c0 1 .5 1.5 1.4 1.5-.9 0-1.4.5-1.4 1.5v1.5c0 1.1-.8 1.8-1.8 1.8" />
    </>
  ),
  sliders: (
    <>
      <path d="M2.6 4.4h1.8M7.8 4.4h5.6" />
      <circle cx="6.1" cy="4.4" r="1.3" />
      <path d="M2.6 8h5.4M11.4 8h2" />
      <circle cx="9.7" cy="8" r="1.3" />
      <path d="M2.6 11.6h1.8M7.8 11.6h5.6" />
      <circle cx="6.1" cy="11.6" r="1.3" />
    </>
  ),
  database: (
    <>
      <ellipse cx="8" cy="4.2" rx="4.6" ry="1.7" />
      <path d="M3.4 4.2v7.5c0 .9 2.1 1.7 4.6 1.7s4.6-.8 4.6-1.7V4.2" />
      <path d="M3.4 7.9c0 .9 2.1 1.7 4.6 1.7s4.6-.8 4.6-1.7" />
    </>
  ),
  doc: (
    <>
      <path d="M3.5 2.2h5.4l3.6 3.6v8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1Z" />
      <path d="M8.9 2.2v3.6h3.6" />
      <path d="M5.3 8.1h5.4M5.3 10.6h5.4" />
    </>
  ),
  image: (
    <>
      <rect x="2.2" y="3" width="11.6" height="10" rx="1.6" />
      <circle cx="5.7" cy="6.4" r="1.2" />
      <path d="M2.8 11.6 6 8.5l2.5 2.3 1.7-1.5 3 2.7" />
    </>
  ),
  archive: (
    <>
      <path d="M2.4 5.2 8 2.4l5.6 2.8v5.6L8 13.6l-5.6-2.8Z" />
      <path d="M2.4 5.2 8 8l5.6-2.8" />
      <path d="M8 8v5.6" />
    </>
  ),
  binary: (
    <>
      <rect x="4.3" y="4.3" width="7.4" height="7.4" rx="1.2" />
      <path d="M6.4 1.9v2.4M9.6 1.9v2.4M6.4 11.7v2.4M9.6 11.7v2.4M1.9 6.4h2.4M1.9 9.6h2.4M11.7 6.4h2.4M11.7 9.6h2.4" />
    </>
  ),
  terminal: (
    <>
      <path d="M3.2 4.3 6.8 8l-3.6 3.7" />
      <path d="M8.4 11.7h4.4" />
    </>
  ),
  font: (
    <>
      <path d="M3.8 12.6 8 3.4l4.2 9.2" />
      <path d="M5.2 9.8h5.6" />
    </>
  ),
  media: (
    <>
      <circle cx="8" cy="8" r="5.6" />
      <path d="M6.6 5.4 10.8 8l-4.2 2.6Z" />
    </>
  )
}

export interface FileTypeIconProps {
  /** Lowercase extension without the dot, as reported by the main process. */
  extension?: string
}

/**
 * Line icon for a file row in the right-hand file pane. The glyph and tint are
 * chosen from the file extension; unknown or missing extensions fall back to
 * the neutral document icon.
 */
export function FileTypeIcon({ extension }: FileTypeIconProps): JSX.Element {
  const type = extension ? (FILE_TYPES[extension.toLowerCase()] ?? GENERIC) : GENERIC
  return (
    <svg
      className={`file-icon file-tone-${type.tone}`}
      data-file-glyph={type.glyph}
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {GLYPHS[type.glyph]}
    </svg>
  )
}
