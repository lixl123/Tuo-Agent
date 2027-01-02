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

/** A failed compile, carrying the compiler diagnostics. */
class CompileError extends Error {
  constructor(diagnostics) {
    super(diagnostics)
    this.name = 'CompileError'
  }
}

function buildModules(outDir) {
  const args = [
    tscBin,
    path.join(repoRoot, 'src/renderer/src/document-format.ts'),
    path.join(repoRoot, 'src/renderer/src/markdown-renderer.ts'),
    path.join(repoRoot, 'src/renderer/src/document-autosave.ts'),
    path.join(repoRoot, 'src/renderer/src/document-paths.ts'),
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
  try {
    execFileSync(process.execPath, args, { stdio: 'pipe' })
  } catch (error) {
    // Report the compiler diagnostics instead of the raw buffer.
    const diagnostics = [
      error.stdout ? error.stdout.toString() : '',
      error.stderr ? error.stderr.toString() : ''
    ]
      .join('')
      .trim()
    throw new CompileError(diagnostics || 'tsc failed without diagnostics')
  }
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
    const { documentDirectory, isExternalReference, resolveDocumentRelativePath } =
      await import(pathToFileURL(path.join(outDir, 'renderer/src/document-paths.js')).href)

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
    const started = documentSaveReducer(edited, { type: 'save-started', text: '# B\n' })
    check(started.status === 'saving', 'saving is its own state')
    check(started.pendingText === '# B\n', 'the save remembers the text it is writing')
    const succeeded = documentSaveReducer(started, {
      type: 'save-succeeded',
      text: '# B\n',
      modifiedAt: '2027-01-02T00:01:00.000Z',
      size: 5
    })
    check(
      succeeded.status === 'saved' && succeeded.baseline === '# B\n',
      'a successful save updates the baseline'
    )
    check(!hasPendingChanges(succeeded), 'a saved document has no pending changes')
    check(succeeded.pendingText === undefined, 'a finished save clears the in-flight text')

    // The user keeps typing while the write is in flight: the tail is not on
    // disk, so the document stays dirty.
    const editedAgain = documentSaveReducer(succeeded, { type: 'edited', text: '# C\n' })
    const savingAgain = documentSaveReducer(editedAgain, { type: 'save-started', text: '# C\n' })
    const typedDuringSave = documentSaveReducer(savingAgain, { type: 'edited', text: '# C\nD\n' })
    const partial = documentSaveReducer(typedDuringSave, {
      type: 'save-succeeded',
      text: '# C\n',
      modifiedAt: '2027-01-02T00:01:30.000Z',
      size: 5
    })
    check(partial.status === 'dirty', 'text typed during a save leaves the document dirty')
    check(partial.baseline === '# C\n', 'the baseline is the text that was written')
    check(hasPendingChanges(partial), 'text typed during a save stays pending')

    const conflicted = documentSaveReducer(savingAgain, { type: 'save-conflict' })
    check(
      conflicted.status === 'conflict' && hasPendingChanges(conflicted),
      'a conflict keeps the pending changes'
    )
    check(conflicted.pendingText === undefined, 'a conflict clears the in-flight text')
    const saveFailed = documentSaveReducer(savingAgain, {
      type: 'save-failed',
      error: 'unreadable'
    })
    check(
      saveFailed.status === 'error' && saveFailed.error === 'unreadable',
      'a failed save keeps the error'
    )
    check(saveFailed.pendingText === undefined, 'a failed save clears the in-flight text')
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

    section('Document relative paths')

    check(documentDirectory('docs/guide.md') === 'docs', 'the directory of a document is its folder')
    check(documentDirectory('guide.md') === '', 'a document in the project root has no folder')
    check(
      resolveDocumentRelativePath('docs', 'diagram.png') === 'docs/diagram.png',
      'a relative reference resolves against the folder of the document'
    )
    check(
      resolveDocumentRelativePath('docs', './diagram.png') === 'docs/diagram.png',
      'a leading dot segment is dropped'
    )
    check(
      resolveDocumentRelativePath('docs', '../shared/diagram.png') === 'shared/diagram.png',
      'a parent segment walks up inside the project'
    )
    check(
      resolveDocumentRelativePath('docs', '../../diagram.png') === null,
      'a reference that leaves the project root is refused'
    )
    check(
      resolveDocumentRelativePath('', 'diagram.png') === 'diagram.png',
      'a document in the project root resolves against the root'
    )
    check(
      resolveDocumentRelativePath('docs', '/diagram.png') === null,
      'a root-relative reference is refused'
    )
    check(
      resolveDocumentRelativePath('docs', 'https://example.com/a.png') === null,
      'a reference with a protocol is refused'
    )
    check(
      resolveDocumentRelativePath('docs', 'notes:2024/a.png') === 'docs/notes:2024/a.png',
      'a colon inside a relative path does not make it an URL'
    )
    check(
      isExternalReference('https://example.com/a.png') &&
        isExternalReference('data:image/png;base64,AA') &&
        isExternalReference('file:///etc/passwd'),
      'the known protocols are recognised as URLs'
    )
    check(
      !isExternalReference('./diagram.png') && !isExternalReference('notes:2024/a.png'),
      'a relative path is not an URL, even with a colon in it'
    )
    check(
      resolveDocumentRelativePath('docs', 'my%20image.png') === 'docs/my image.png',
      'a percent-encoded reference is decoded'
    )

    console.log(`\nResult: ${passed} passed, ${failed} failed`)
    if (failed > 0) {
      console.error('Failed checks:\n' + failures.map((line) => `  - ${line}`).join('\n'))
      process.exitCode = 1
    }
  } catch (error) {
    if (error instanceof CompileError) {
      console.error(`\nThe document modules failed to compile:\n${error.message}`)
      process.exitCode = 1
      return
    }
    throw error
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
