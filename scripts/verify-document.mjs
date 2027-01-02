/**
 * Headless verification of the document view helpers: the file format table,
 * the markdown renderer and the autosave state machine. Compiles the pure
 * modules with tsc and checks their behaviour.
 *
 *   node scripts/verify-document.mjs
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tscBin = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc')

let passed = 0
let failed = 0
const failures = []

function check(condition, label) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${label}`)
  } else {
    failed += 1
    failures.push(label)
    console.log(`  FAIL ${label}`)
  }
}

function section(label) {
  console.log(`\n${label}`)
}

function buildModules(outDir) {
  const args = [
    tscBin,
    path.join(repoRoot, 'src/renderer/src/document-format.ts'),
    path.join(repoRoot, 'src/renderer/src/markdown-renderer.ts'),
    path.join(repoRoot, 'src/renderer/src/document-autosave.ts'),
    '--outDir',
    outDir,
    '--rootDir',
    path.join(repoRoot, 'src'),
    '--target',
    'ES2022',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--lib',
    'ES2023',
    '--skipLibCheck',
    '--strict',
    '--esModuleInterop',
    '--allowSyntheticDefaultImports'
  ]
  execFileSync(process.execPath, args, { stdio: 'pipe' })
  fs.writeFileSync(path.join(outDir, 'package.json'), '{"type":"module"}\n')
  // The compiled renderer imports `markdown-it`; Node resolves packages from
  // the compiled file's directory upwards, so the repository's modules are
  // linked into the output directory.
  fs.symlinkSync(
    path.join(repoRoot, 'node_modules'),
    path.join(outDir, 'node_modules'),
    'dir'
  )
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tuo-verify-document-'))
  const outDir = path.join(tempRoot, 'compiled')
  fs.mkdirSync(outDir, { recursive: true })

  try {
    buildModules(outDir)
    const format = await import(
      pathToFileURL(path.join(outDir, 'renderer/src/document-format.js')).href
    )
    const markdown = await import(
      pathToFileURL(path.join(outDir, 'renderer/src/markdown-renderer.js')).href
    )
    const autosave = await import(
      pathToFileURL(path.join(outDir, 'renderer/src/document-autosave.js')).href
    )
    const {
      DOCUMENT_EXTENSIONS,
      isDocumentExtension,
      isMarkdownExtension,
      editorLanguageFor
    } = format
    const { renderMarkdown } = markdown
    const { documentSaveReducer, hasPendingChanges } = autosave

    section('Document file formats')

    check(
      DOCUMENT_EXTENSIONS.includes('md') && DOCUMENT_EXTENSIONS.includes('toml'),
      'the document extension list covers markdown and toml'
    )
    check(
      isDocumentExtension('md') && isDocumentExtension('MD'),
      'markdown extensions are recognised case-insensitively'
    )
    check(
      !isDocumentExtension('ts') && !isDocumentExtension(''),
      'source files are not document extensions'
    )
    check(
      isMarkdownExtension('md') && isMarkdownExtension('markdown'),
      'markdown extensions are recognised'
    )
    check(editorLanguageFor('md') === 'markdown', 'markdown files use the markdown language')
    check(editorLanguageFor('json') === 'json', 'json files use the json language')
    check(
      editorLanguageFor('yml') === 'yaml' && editorLanguageFor('yaml') === 'yaml',
      'yaml files use the yaml language'
    )
    check(
      editorLanguageFor('toml') === 'text' && editorLanguageFor('txt') === 'text',
      'toml and txt fall back to plain text'
    )

    section('Markdown rendering')

    const html = renderMarkdown(
      '# Title\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n`code` and **bold**\n'
    )
    check(html.includes('class="md-heading level-1"'), 'headings carry the existing md-heading class')
    check(html.includes('class="md-list"'), 'lists carry the existing md-list class')
    check(
      html.includes('class="md-table-wrap"') && html.includes('class="md-table"'),
      'tables carry the existing md-table classes'
    )
    check(html.includes('class="md-inline-code"'), 'inline code carries the existing md-inline-code class')
    check(html.includes('class="md-strong"'), 'bold text carries the existing md-strong class')
    check(html.includes('class="md-paragraph"'), 'paragraphs carry the existing md-paragraph class')
    check(
      renderMarkdown('<script>alert(1)</script>').includes('&lt;script&gt;'),
      'raw HTML is not parsed'
    )
    check(
      !renderMarkdown('[x](javascript:alert(1))').includes('href="javascript:'),
      'javascript links are not rendered as links'
    )

    section('Autosave state machine')

    const loaded = documentSaveReducer(
      { status: 'idle', text: '', baseline: '', bom: false, eol: '\n' },
      {
        type: 'loaded',
        text: '# A\n',
        baseline: '# A\n',
        modifiedAt: '2027-01-02T00:00:00.000Z',
        size: 5,
        bom: false,
        eol: '\n'
      }
    )
    check(
      loaded.status === 'idle' && loaded.modifiedAt === '2027-01-02T00:00:00.000Z',
      'loading a file starts idle with its mtime'
    )
    const edited = documentSaveReducer(loaded, { type: 'edited', text: '# B\n' })
    check(edited.status === 'dirty' && hasPendingChanges(edited), 'an edit marks the document dirty')
    const started = documentSaveReducer(edited, { type: 'save-started' })
    check(started.status === 'saving', 'saving is its own state')
    const succeeded = documentSaveReducer(started, {
      type: 'save-succeeded',
      modifiedAt: '2027-01-02T00:01:00.000Z',
      size: 5
    })
    check(
      succeeded.status === 'saved' && succeeded.baseline === '# B\n',
      'a successful save updates the baseline'
    )
    check(!hasPendingChanges(succeeded), 'a saved document has no pending changes')
    const conflicted = documentSaveReducer(started, { type: 'save-conflict' })
    check(
      conflicted.status === 'conflict' && hasPendingChanges(conflicted),
      'a conflict keeps the pending changes'
    )
    const saveFailed = documentSaveReducer(started, { type: 'save-failed', error: 'unreadable' })
    check(
      saveFailed.status === 'error' && saveFailed.error === 'unreadable',
      'a failed save keeps the error'
    )
    const reloaded = documentSaveReducer(conflicted, {
      type: 'reloaded',
      text: '# C\n',
      baseline: '# C\n',
      modifiedAt: '2027-01-02T00:02:00.000Z',
      size: 5
    })
    check(
      reloaded.status === 'idle' && reloaded.text === '# C\n',
      'reloading from disk replaces the text and clears the conflict'
    )

    console.log(`\nResult: ${passed} passed, ${failed} failed`)
    if (failed > 0) {
      console.error('Failed checks:\n' + failures.map((line) => `  - ${line}`).join('\n'))
      process.exitCode = 1
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
