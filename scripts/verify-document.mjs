/**
 * Headless verification of the document view helpers: the file format table,
 * the markdown renderer, the autosave state machine and the document file
 * I/O of the main process. Compiles the modules with tsc and checks their
 * behaviour.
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
    path.join(repoRoot, 'src/main/document-io.ts'),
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
    'ES2023,DOM',
    '--types',
    'node',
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
      isDocumentFile,
      isMarkdownExtension,
      editorLanguageFor
    } = format
    const { renderMarkdown } = markdown
    const { documentSaveReducer, hasPendingChanges, writeExpectations } = autosave
    const { documentDirectory, isExternalReference, resolveDocumentRelativePath } =
      await import(pathToFileURL(path.join(outDir, 'renderer/src/document-paths.js')).href)

    section('Document file formats')

    check(
      DOCUMENT_EXTENSIONS.includes('md') && DOCUMENT_EXTENSIONS.includes('toml'),
      'the document extension list covers markdown and toml'
    )
    check(
      DOCUMENT_EXTENSIONS.includes('js') &&
        DOCUMENT_EXTENSIONS.includes('mjs') &&
        DOCUMENT_EXTENSIONS.includes('sql') &&
        DOCUMENT_EXTENSIONS.includes('ts') &&
        DOCUMENT_EXTENSIONS.includes('java') &&
        DOCUMENT_EXTENSIONS.includes('py') &&
        DOCUMENT_EXTENSIONS.includes('sh'),
      'the document extension list covers source code files too'
    )
    check(
      isDocumentExtension('md') && isDocumentExtension('MD'),
      'markdown extensions are recognised case-insensitively'
    )
    check(
      isDocumentExtension('js') && isDocumentExtension('mjs') && isDocumentExtension('SQL'),
      'script and sql extensions open in the document view'
    )
    check(
      !isDocumentExtension('png') && !isDocumentExtension('zip') && !isDocumentExtension(''),
      'images, archives and unknown extensions are not document extensions'
    )
    check(
      isDocumentFile('Dockerfile', '') && isDocumentFile('Makefile', '') && isDocumentFile('.env', ''),
      'extensionless text files are recognised by name'
    )
    check(
      !isDocumentFile('photo.png', 'png') && !isDocumentFile('archive.zip', 'zip'),
      'binary files stay out of the document view'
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
      editorLanguageFor('js') === 'javascript' && editorLanguageFor('mjs') === 'javascript',
      'javascript files use the javascript language'
    )
    check(
      editorLanguageFor('ts') === 'typescript' && editorLanguageFor('tsx') === 'tsx',
      'typescript files use the typescript language'
    )
    check(
      editorLanguageFor('html') === 'html' && editorLanguageFor('css') === 'css',
      'html and css files use their own languages'
    )
    check(editorLanguageFor('sql') === 'sql', 'sql files use the sql language')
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
    check(
      renderMarkdown('5. five\n6. six\n').includes('<ol class="md-list" start="5">'),
      'an ordered list keeps the number it starts at'
    )
    check(
      renderMarkdown('0. zero\n').includes('<ol class="md-list" start="0">'),
      'an ordered list that starts at 0 keeps that start'
    )
    check(
      !renderMarkdown('1. one\n').includes('start='),
      'an ordered list that starts at 1 has no start attribute'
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
      size: 5,
      bom: true,
      eol: '\r\n'
    })
    check(
      reloaded.status === 'idle' && reloaded.text === '# C\n',
      'reloading from disk replaces the text and clears the conflict'
    )
    check(
      conflicted.bom === false && conflicted.eol === '\n',
      'the document before the reload has no BOM and LF line endings'
    )
    check(
      reloaded.bom === true && reloaded.eol === '\r\n',
      'reloading takes the BOM and the line ending of the file that was read, not of the one it replaces'
    )

    check(
      writeExpectations({ modifiedAt: '2027-01-02T00:02:00.000Z', size: 0 }, false).expectedSize === 0,
      'an empty file still carries its size expectation'
    )
    check(
      writeExpectations({ modifiedAt: '', size: 12 }, false).expectedModifiedAt === '',
      'a missing mtime is sent as it is, so the save is refused instead of skipping the check'
    )
    const forced = writeExpectations({ modifiedAt: '2027-01-02T00:02:00.000Z', size: 12 }, true)
    check(
      forced.expectedModifiedAt === undefined && forced.expectedSize === undefined,
      'an overwrite carries no expectation'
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

    section('Document read and write')

    const { readProjectDocument, writeProjectDocument, normalizeMtime } = await import(
      pathToFileURL(path.join(outDir, 'main/document-io.js')).href
    )
    const project = path.join(tempRoot, 'project')
    fs.mkdirSync(project, { recursive: true })
    // `latin.txt` holds bytes that are not valid UTF-8: 0xe9 followed by a
    // line break is an unfinished sequence, and 0xff never occurs in UTF-8.
    const latinBytes = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a, 0xff, 0xfe, 0x0a])
    fs.writeFileSync(path.join(project, 'latin.txt'), latinBytes)
    fs.writeFileSync(path.join(project, 'empty.txt'), '')
    fs.writeFileSync(path.join(project, 'note.md'), '# Note\n')

    const readLatin = await readProjectDocument(project, 'latin.txt')
    check(
      readLatin.ok && readLatin.notUtf8 === true && typeof readLatin.text === 'string',
      'a non-UTF-8 file is reported as such and still decoded for display'
    )
    check(
      typeof readLatin.text === 'string' &&
        readLatin.text.startsWith('caf') &&
        readLatin.text.includes('\ufffd'),
      'the decoding of a non-UTF-8 file keeps the valid bytes and replaces the invalid ones'
    )
    const writeLatin = await writeProjectDocument(project, { path: 'latin.txt', text: 'plain\n' })
    check(
      writeLatin.ok === false && writeLatin.error === 'unreadable' && writeLatin.conflict !== true,
      'writing a non-UTF-8 file is refused'
    )
    check(
      fs.readFileSync(path.join(project, 'latin.txt')).equals(latinBytes),
      'the refused write leaves the bytes on disk alone'
    )

    const readNote = await readProjectDocument(project, 'note.md')
    const writeNote = await writeProjectDocument(project, {
      path: 'note.md',
      text: '# New\n',
      expectedModifiedAt: readNote.modifiedAt,
      expectedSize: readNote.size
    })
    check(
      writeNote.ok && fs.readFileSync(path.join(project, 'note.md'), 'utf8') === '# New\n',
      'a write with the current mtime and size lands on disk'
    )
    const noteStats = fs.statSync(path.join(project, 'note.md'))
    check(
      writeNote.size === noteStats.size && writeNote.modifiedAt === normalizeMtime(noteStats.mtimeMs),
      'the write reports the size and mtime the file really has afterwards'
    )

    const readAgain = await readProjectDocument(project, 'note.md')
    const statsAfterRead = fs.statSync(path.join(project, 'note.md'))
    check(
      readAgain.size === statsAfterRead.size &&
        readAgain.modifiedAt === normalizeMtime(statsAfterRead.mtimeMs),
      'the read reports the size and mtime the file has once it has been read'
    )

    const readEmpty = await readProjectDocument(project, 'empty.txt')
    check(readEmpty.ok && readEmpty.text === '' && readEmpty.size === 0, 'an empty file reads back as empty')
    await writeProjectDocument(project, { path: 'empty.txt', text: 'grown\n' })
    const staleSize = await writeProjectDocument(project, {
      path: 'empty.txt',
      text: 'x\n',
      expectedSize: 0
    })
    check(
      staleSize.ok === false && staleSize.conflict === true &&
        fs.readFileSync(path.join(project, 'empty.txt'), 'utf8') === 'grown\n',
      'a size expectation of 0 is enforced: the write to a file that is no longer empty is refused'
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
