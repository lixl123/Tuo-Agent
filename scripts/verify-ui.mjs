/**
 * UI smoke test: builds nothing itself, launches the built Electron app with an
 * isolated user-data directory and a remote-debugging port, then drives the
 * real renderer over CDP to check the project module, multi-session sidebar
 * and right-hand file pane.
 *
 *   npm run build
 *   node scripts/verify-ui.mjs
 *
 * All folders it creates live in a temp directory and are removed afterwards.
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.HR_UI_SMOKE_PORT ?? 9333)
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tuo-ui-smoke-'))
const userData = path.join(tempRoot, 'user-data')
const alpha = path.join(tempRoot, 'alpha')
const beta = path.join(tempRoot, 'beta')
const screenshotPath = path.join(os.tmpdir(), 'tuo-ui-smoke.png')
const homeScreenshotPath = path.join(os.tmpdir(), 'tuo-ui-home.png')

if (!fs.existsSync(path.join(repoRoot, 'out/renderer/index.html'))) {
  console.error('Build the app first: npm run build')
  process.exit(1)
}

fs.mkdirSync(path.join(alpha, 'src', 'utils'), { recursive: true })
fs.mkdirSync(path.join(alpha, 'docs'), { recursive: true })
fs.mkdirSync(path.join(alpha, '.git'), { recursive: true })
fs.mkdirSync(path.join(alpha, 'node_modules', 'pkg'), { recursive: true })
fs.mkdirSync(path.join(alpha, '.pi', 'skills', 'demo-skill'), { recursive: true })
fs.writeFileSync(
  path.join(alpha, '.pi', 'skills', 'demo-skill', 'SKILL.md'),
  '---\nname: demo-skill\ndescription: Demo skill for the composer menu\n---\n\nRun the demo.\n'
)
fs.writeFileSync(path.join(alpha, 'README.md'), '# Alpha\n\nHello world.\n')
fs.writeFileSync(path.join(alpha, 'src', 'app.ts'), 'export const answer = 42\n')
fs.writeFileSync(path.join(alpha, 'src', 'utils', 'helper.ts'), 'export const helper = true\n')
// A very long file name: the context menu must not take its width from it.
const longFileName = `${'long-file-name-'.repeat(16)}payload.ts`
fs.writeFileSync(path.join(alpha, 'src', longFileName), 'export const long = true\n')
// The document fixtures live in `alpha/docs`: the markdown file points at the
// image with a relative path, which is resolved against the directory of the
// document and not against the project root.
// The second link is relative: it has nothing to open, so a click on it
// must say so instead of passing in silence.
fs.writeFileSync(
  path.join(alpha, 'docs', 'guide.md'),
  '# Guide\n\nSee [the manual](https://example.com/manual) and [the notes](./notes.txt).\n'
)
fs.writeFileSync(path.join(alpha, 'docs', 'notes.txt'), 'plain notes\n')
// A file that is not valid UTF-8: 0xe9 in front of a line break is an
// unfinished sequence. It opens read-only, with a lossy decoding.
fs.writeFileSync(
  path.join(alpha, 'docs', 'latin.txt'),
  Buffer.from([0x6c, 0x61, 0x74, 0x69, 0x6e, 0xe9, 0x0a])
)
// A document that is deleted while it is being edited: every write fails,
// so going back has to offer a way out.
fs.writeFileSync(path.join(alpha, 'docs', 'scratch.txt'), 'scratch\n')
// The fixture image and its data URL: the check compares the whole payload
// and not just the prefix.
const diagramBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
const diagramDataUrl = diagramBytes.toString('base64')
fs.writeFileSync(path.join(alpha, 'docs', 'diagram.png'), diagramBytes)
// A binary file in the project root: double clicking it hands it to the OS
// default application (it is not a text document), and a SQL file, so the
// smoke test can open a code file in the document view.
fs.writeFileSync(path.join(alpha, 'logo.png'), diagramBytes)
fs.writeFileSync(path.join(alpha, 'src', 'query.sql'), 'select 1 from dual;\n')
// A JSON file tall enough to be higher than the window: the editor has to
// scroll inside the document body instead of taking height from the strip.
fs.writeFileSync(
  path.join(alpha, 'src', 'big.json'),
  JSON.stringify(
    { items: Array.from({ length: 400 }, (_, i) => ({ index: i, label: `item-${i}` })) },
    null,
    2
  ) + '\n'
)
fs.writeFileSync(path.join(alpha, '.git', 'config'), 'hidden')
fs.writeFileSync(path.join(alpha, 'node_modules', 'pkg', 'index.js'), 'hidden')

fs.mkdirSync(path.join(beta, 'lib'), { recursive: true })
fs.writeFileSync(path.join(beta, 'notes.txt'), 'beta notes\n')
fs.writeFileSync(path.join(beta, 'lib', 'main.py'), 'print("beta")\n')

let passed = 0
let failed = 0
function check(condition, label) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${label}`)
  } else {
    failed += 1
    console.log(`  FAIL ${label}`)
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Wait until the clipboard holds the expected text (macOS only). */
async function waitForClipboard(expected, timeoutMs = 5000) {
  const started = Date.now()
  let last = ''
  while (Date.now() - started < timeoutMs) {
    last = execFileSync('pbpaste', { encoding: 'utf8' }).trim()
    if (last === expected) return last
    await sleep(120)
  }
  return last
}

const electronBin =
  process.platform === 'darwin'
    ? path.join(repoRoot, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
    : process.platform === 'win32'
      ? path.join(repoRoot, 'node_modules/electron/dist/electron.exe')
      : path.join(repoRoot, 'node_modules/electron/dist/electron')
if (!fs.existsSync(electronBin)) {
  console.error('Electron binary is missing. Run: node node_modules/electron/install.js')
  process.exit(1)
}
const child = spawn(electronBin, ['.'], {
  cwd: repoRoot,
  env: {
    ...process.env,
    REMOTE_DEBUGGING_PORT: String(port),
    HR_USER_DATA: userData,
    HR_LANG: 'en',
    // The main process logs the file actions instead of opening them, so the
    // check never launches another application.
    HR_DEBUG_FILE_ACTIONS: '1'
  },
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe']
})
let logs = ''
child.stdout.on('data', (chunk) => {
  logs += chunk.toString()
})
child.stderr.on('data', (chunk) => {
  logs += chunk.toString()
})

class Cdp {
  constructor(url) {
    this.url = url
    this.id = 0
    this.pending = new Map()
    this.exceptions = []
  }

  async connect() {
    this.ws = new WebSocket(this.url)
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve
      this.ws.onerror = reject
    })
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(msg.params?.exceptionDetails?.text ?? 'exception')
      }
    }
  }

  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
    if (result.exceptionDetails) {
      throw new Error(
        `eval failed: ${result.exceptionDetails.text} ${JSON.stringify(result.exceptionDetails.exception?.description ?? '')}`
      )
    }
    return result.result?.value
  }

  async screenshot(targetPath) {
    const result = await this.send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(targetPath, Buffer.from(result.data, 'base64'))
  }

  /**
   * A real click with the mouse: one press/release pair at the given point.
   */
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1
    })
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1
    })
  }

  /**
   * Type a text into the focused element with real key events: one key press
   * and one key release per character.
   */
  async typeText(text) {
    for (const character of text) {
      await this.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        text: character,
        unmodifiedText: character,
        key: character
      })
      await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: character })
    }
  }

  /**
   * A real double click with the mouse: two press/release pairs at the same
   * point, the second one with clickCount 2, which is what makes the browser
   * raise the `dblclick` event.
   */
  async doubleClick(x, y) {
    for (const clickCount of [1, 2]) {
      await this.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x,
        y,
        button: 'left',
        clickCount
      })
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x,
        y,
        button: 'left',
        clickCount
      })
    }
  }

  close() {
    this.ws.close()
  }
}

async function waitFor(fn, label, timeoutMs = 8000) {
  const started = Date.now()
  let last
  while (Date.now() - started < timeoutMs) {
    try {
      last = await fn()
      if (last) return last
    } catch (error) {
      last = error.message
    }
    await sleep(120)
  }
  throw new Error(`timed out waiting for ${label} (last: ${JSON.stringify(last)})`)
}

/** Wait until the main process logged the given line. */
async function waitForLog(needle, timeoutMs = 8000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (logs.includes(needle)) return true
    await sleep(120)
  }
  return false
}

async function main() {
  const targets = await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      const list = await response.json()
      return list.find((entry) => entry.type === 'page') ? list : null
    } catch {
      return null
    }
  }, 'CDP target')
  const page = targets.find((entry) => entry.type === 'page')
  const cdp = new Cdp(page.webSocketDebuggerUrl)
  await cdp.connect()
  await cdp.send('Runtime.enable')
  await cdp.send('Page.enable')
  // The window does not always come up focused: another application may own
  // the focus of the machine. The renderer only reacts to focus while the
  // window has it — the composer menus stay closed otherwise — so the page
  // is brought to the front before anything is driven.
  await cdp.send('Page.bringToFront')
  await cdp.eval(`window.focus()`)

  await waitFor(() => cdp.eval(`document.readyState === 'complete' && !!document.querySelector('.frame')`), 'app ready')
  await waitFor(() => cdp.eval(`!!document.querySelector('.home-empty')`), 'empty home')

  console.log('\nInitial empty state')
  const emptyState = await cdp.eval(`({
    empty: !!document.querySelector('.home-empty'),
    title: document.querySelector('.home-empty-title')?.textContent ?? '',
    hasAdd: [...document.querySelectorAll('.home-empty button')].some((b) => b.textContent.includes('Add project')),
    fileHint: document.querySelector('.file-pane-placeholder')?.textContent ?? '',
    projects: document.querySelectorAll('.project-group').length,
    lang: document.documentElement.lang
  })`)
  check(emptyState.empty && /No projects yet/.test(emptyState.title), 'empty state explains there are no projects')
  check(emptyState.hasAdd, 'empty state offers an Add project button')
  check(/Select a project/.test(emptyState.fileHint), 'file pane shows a placeholder without a project')
  check(emptyState.projects === 0, 'sidebar starts with no projects')
  check(emptyState.lang === 'en', 'HR_LANG=en is applied')

  console.log('\nAdding a project')
  await cdp.eval(`window.agent.addProject(${JSON.stringify(alpha)})`)
  await waitFor(
    () => cdp.eval(`document.querySelectorAll('.project-group').length === 1 && document.querySelectorAll('.project-card').length === 1`),
    'project card'
  )
  const homeState = await cdp.eval(`({
    cardName: document.querySelector('.project-card-name')?.textContent ?? '',
    cardPath: document.querySelector('.project-card-path')?.textContent ?? '',
    cardCount: document.querySelector('.project-card-count')?.textContent ?? '',
    cardSessions: [...document.querySelectorAll('.project-card-session')].map((e) => e.textContent),
    sidebarName: document.querySelector('.project-name')?.textContent ?? '',
    sidebarPaths: [...document.querySelectorAll('.project-path')].map((e) => e.textContent),
    sidebarSessions: [...document.querySelectorAll('.session-title')].map((e) => e.textContent)
  })`)
  check(homeState.cardName === 'alpha', 'project card shows the folder basename as name')
  check(homeState.cardPath === alpha, 'project card shows the local folder path')
  check(/1 conversation/.test(homeState.cardCount), 'project card shows the conversation count')
  check(homeState.cardSessions.length === 1 && /New conversation/.test(homeState.cardSessions[0]), 'project starts with one conversation')
  check(homeState.sidebarName === 'alpha', 'sidebar lists the project')
  check(homeState.sidebarPaths.includes(alpha), 'sidebar shows the project path')
  check(homeState.sidebarSessions.length === 1, 'sidebar groups conversations under the project')
  await sleep(150)
  await cdp.screenshot(homeScreenshotPath)

  console.log('\nOpening the project into chat')
  await cdp.eval(`document.querySelector('.home-card-action.primary').click()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.composer-card') && document.querySelector('.file-pane-project')?.textContent === 'alpha'`), 'chat view')
  await waitFor(() => cdp.eval(`document.querySelectorAll('.file-row').length > 0`), 'file tree loaded')
  const chatState = await cdp.eval(`({
    fileRows: [...document.querySelectorAll('.file-row')].map((e) => e.textContent),
    fileNames: [...document.querySelectorAll('.file-name')].map((e) => e.textContent),
    rowKinds: [...document.querySelectorAll('.file-row')].map((e) => (e.classList.contains('file-row-dir') ? 'dir' : 'file')),
    composerChips: [...document.querySelectorAll('.composer-chip')].map((e) => e.textContent),
    hero: !!document.querySelector('.hero'),
    sessionSelected: document.querySelectorAll('.session-row.selected').length
  })`)
  const stripState = await cdp.eval(`({
    dot: !!document.querySelector('.status-dot'),
    title: !!document.querySelector('.top-strip-title'),
    path: !!document.querySelector('.top-strip-path'),
    tabs: [...document.querySelectorAll('.doc-tab')].map((tab) => tab.querySelector('.doc-tab-name')?.textContent ?? '')
  })`)
  check(
    !stripState.dot && !stripState.title && !stripState.path,
    'the top strip shows no status dot, status title or project path'
  )
  check(
    stripState.tabs.length === 1 && stripState.tabs[0] === 'New conversation',
    `the top strip shows the conversation tab before any document is opened (${stripState.tabs.join(', ')})`
  )
  check(chatState.sessionSelected === 1, 'sidebar highlights the active conversation')
  check(chatState.fileNames.includes('src') && chatState.fileNames.includes('docs') && chatState.fileNames.includes('README.md'), 'file pane lists the project folder')
  check(!chatState.fileNames.includes('.git') && !chatState.fileNames.includes('node_modules'), 'file pane hides .git and node_modules')
  const firstFileRow = chatState.rowKinds.indexOf('file')
  check(
    firstFileRow > 0 && chatState.rowKinds.slice(0, firstFileRow).every((kind) => kind === 'dir'),
    'directories are listed before files'
  )
  check(/MB|KB|B|README|MD/.test(chatState.fileRows.find((t) => t.includes('README.md'))), 'file rows show size/type metadata')
  check(chatState.composerChips.some((chip) => chip.includes('alpha')), 'composer workspace chip shows the project')
  check(chatState.hero, 'empty conversation shows the hero')

  console.log('\nComposer `/` skill menu and `@` file mention menu')
  const setComposerValue = (text, cursorPos = text.length) => `(() => {
    const input = document.querySelector('.composer-input')
    input.focus()
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(input, ${JSON.stringify(text)})
    input.setSelectionRange(${cursorPos}, ${cursorPos})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`
  const pressComposerKey = (key) => `(() => {
    const input = document.querySelector('.composer-input')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))
  })()`

  await cdp.eval(setComposerValue('/demo'))
  await waitFor(
    () => cdp.eval(`[...document.querySelectorAll('.composer-menu-item')].some((e) => e.textContent.includes('/skill:demo-skill'))`),
    'skill menu lists the project skill'
  )
  const skillMenu = await cdp.eval(`({
    title: document.querySelector('.composer-menu-title')?.textContent ?? '',
    items: [...document.querySelectorAll('.composer-menu-item')].map((e) => e.textContent)
  })`)
  check(/Skills/.test(skillMenu.title), 'typing `/` at the start opens the skill menu')
  check(skillMenu.items.length === 1 && skillMenu.items[0].includes('Demo skill for the composer menu'), 'the skill menu filters by the typed query')

  await cdp.eval(pressComposerKey('Escape'))
  await waitFor(() => cdp.eval(`!document.querySelector('.composer-menu')`), 'Escape closes the skill menu')

  await cdp.eval(setComposerValue('/demox'))
  await sleep(60)
  await cdp.eval(setComposerValue('/demo'))
  await waitFor(
    () => cdp.eval(`[...document.querySelectorAll('.composer-menu-item')].some((e) => e.textContent.includes('/skill:demo-skill'))`),
    'skill menu reopened'
  )
  await cdp.eval(pressComposerKey('Enter'))
  await waitFor(() => cdp.eval(`document.querySelector('.composer-input')?.value === '/skill:demo-skill '`), 'skill insertion')
  const skillValue = await cdp.eval(`({ value: document.querySelector('.composer-input').value, menu: !!document.querySelector('.composer-menu') })`)
  check(skillValue.value === '/skill:demo-skill ', 'Enter inserts the `/skill:name ` command')
  check(!skillValue.menu, 'the skill menu closes after inserting')

  await cdp.eval(setComposerValue('@app'))
  await waitFor(
    () => cdp.eval(`[...document.querySelectorAll('.composer-menu-item')].some((e) => e.textContent.includes('src/app.ts'))`),
    'file menu lists matching project files'
  )
  const fileMenu = await cdp.eval(`({
    title: document.querySelector('.composer-menu-title')?.textContent ?? '',
    items: [...document.querySelectorAll('.composer-menu-item')].map((e) => e.textContent)
  })`)
  check(/Project files/.test(fileMenu.title), 'typing `@` opens the project file menu')
  check(fileMenu.items[0].includes('src/app.ts'), 'file search ranks the matching file first')
  check(!fileMenu.items.some((item) => item.includes('.git') || item.includes('node_modules')), 'file menu hides noise folders')

  await cdp.eval(pressComposerKey('Enter'))
  await waitFor(() => cdp.eval(`document.querySelector('.composer-input')?.value === '@src/app.ts '`), 'file insertion')
  const fileValue = await cdp.eval(`({ value: document.querySelector('.composer-input').value, menu: !!document.querySelector('.composer-menu') })`)
  check(fileValue.value === '@src/app.ts ', 'Enter inserts the `@relative/path ` mention')
  check(!fileValue.menu, 'the file menu closes after inserting')

  await cdp.eval(setComposerValue(''))
  await sleep(80)

  console.log('\nLazy loading folders')
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-dir')].find((el) => el.textContent.includes('src'))
    row.click()
  })()`)
  await waitFor(() => cdp.eval(`[...document.querySelectorAll('.file-name')].some((e) => e.textContent === 'app.ts')`), 'src expanded')
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-dir')].find((el) => el.textContent.includes('utils'))
    row.click()
  })()`)
  await waitFor(() => cdp.eval(`[...document.querySelectorAll('.file-name')].some((e) => e.textContent === 'helper.ts')`), 'utils expanded')
  const treeState = await cdp.eval(`({
    names: [...document.querySelectorAll('.file-name')].map((e) => e.textContent),
    appMeta: [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('app.ts'))?.querySelector('.file-meta')?.textContent ?? '',
    helperMeta: [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('helper.ts'))?.querySelector('.file-meta')?.textContent ?? ''
  })`)
  check(treeState.names.includes('app.ts') && treeState.names.includes('helper.ts'), 'nested folders expand lazily')
  check(/B/.test(treeState.appMeta) && /TS/.test(treeState.appMeta), `file meta shows size and extension (${treeState.appMeta})`)

  console.log('\nDouble click opens a file with the default app')
  // The main process logs the open target instead of launching an
  // application (HR_DEBUG_FILE_ACTIONS=1), so the check is safe here. The
  // file is a PNG: binary files are not documents and go to the OS.
  const appRowPoint = await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('logo.png'))
    const rect = row.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })()`)
  await cdp.doubleClick(appRowPoint.x, appRowPoint.y)
  const appOpened = await waitForLog('[file-action] open')
  check(appOpened, 'a double click asks the main process to open the file')
  check(
    logs.includes(path.join(alpha, 'logo.png')),
    `the double click targets the file that was clicked (${path.join(alpha, 'logo.png')})`
  )

  // A single click must not open anything.
  const openedBefore = (logs.match(/\[file-action\] open/g) ?? []).length
  const helperRowPoint = await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('logo.png'))
    const rect = row.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })()`)
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: helperRowPoint.x,
    y: helperRowPoint.y,
    button: 'left',
    clickCount: 1
  })
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: helperRowPoint.x,
    y: helperRowPoint.y,
    button: 'left',
    clickCount: 1
  })
  await sleep(400)
  const openedAfter = (logs.match(/\[file-action\] open/g) ?? []).length
  check(openedAfter === openedBefore, 'a single click does not open the file')

  // The keyboard equivalent: Enter on a focused file row opens it once.
  const openedBeforeEnter = (logs.match(/\[file-action\] open/g) ?? []).length
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('logo.png'))
    row.focus()
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })()`)
  const helperOpened = await waitForLog(path.join(alpha, 'logo.png'))
  await sleep(300)
  const openedAfterEnter = (logs.match(/\[file-action\] open/g) ?? []).length
  check(helperOpened, 'Enter on a focused file row opens the file')
  check(openedAfterEnter === openedBeforeEnter + 1, 'Enter opens the file exactly once')

  // A double click on a folder expands it once instead of toggling it twice.
  const docsRowPoint = await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-dir')].find((el) => el.textContent.includes('docs'))
    const rect = row.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })()`)
  await cdp.doubleClick(docsRowPoint.x, docsRowPoint.y)
  await sleep(400)
  const docsExpanded = await cdp.eval(
    `[...document.querySelectorAll('.file-name')].some((e) => e.textContent === 'guide.md')`
  )
  check(docsExpanded, 'a double click on a folder expands it once')

  console.log('\nFile context menu')
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('app.ts'))
    const rect = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 4 }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu opens')
  const fileMenuState = await cdp.eval(`({
    title: document.querySelector('.file-context-menu-title')?.textContent ?? '',
    items: [...document.querySelectorAll('.file-context-menu-item')].map((e) => e.textContent)
  })`)
  check(fileMenuState.title.includes('app.ts'), 'the context menu names the file it acts on')
  check(fileMenuState.items.some((item) => item.includes('Open Containing Folder')), 'a file menu offers "Open Containing Folder"')
  check(fileMenuState.items.some((item) => item.includes('Open with Default App')), 'a file menu offers "Open with Default App"')
  check(fileMenuState.items.some((item) => item.includes('Copy Relative Path')), 'a file menu offers "Copy Relative Path"')
  await cdp.screenshot(path.join(os.tmpdir(), 'tuo-ui-file-menu.png'))

  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'Escape closes the context menu')

  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-dir')].find((el) => el.textContent.includes('src'))
    const rect = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 4 }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'directory context menu opens')
  const dirMenuState = await cdp.eval(`({
    items: [...document.querySelectorAll('.file-context-menu-item')].map((e) => e.textContent)
  })`)
  check(dirMenuState.items.some((item) => item.includes('Open in File Manager')), 'a folder menu offers "Open in File Manager"')
  check(!dirMenuState.items.some((item) => item.includes('Open with Default App')), 'a folder menu does not offer "Open with Default App"')
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'Escape closes the folder menu')

  const copied = await cdp.eval(`(async () => {
    const snapshot = await window.agent.getSnapshot()
    return window.agent.copyPath({ projectId: snapshot.activeProjectId, path: 'src/app.ts', form: 'relative' })
  })()`)
  check(copied.ok === true, 'copying a relative path succeeds')
  if (process.platform === 'darwin') {
    const pastedRelative = execFileSync('pbpaste', { encoding: 'utf8' }).trim()
    check(pastedRelative === 'src/app.ts', `the clipboard holds the project-relative path (${pastedRelative})`)
  }

  const copiedOutside = await cdp.eval(`(async () => {
    const snapshot = await window.agent.getSnapshot()
    return window.agent.copyPath({ projectId: snapshot.activeProjectId, path: '../outside', form: 'relative' })
  })()`)
  check(copiedOutside.ok === false && copiedOutside.error === 'outside', 'copying a path outside the project is refused')

  const copiedAbsolute = await cdp.eval(`(async () => {
    const snapshot = await window.agent.getSnapshot()
    return window.agent.copyPath({ projectId: snapshot.activeProjectId, path: 'src/app.ts', form: 'absolute' })
  })()`)
  check(copiedAbsolute.ok === true, 'copying an absolute path succeeds')
  if (process.platform === 'darwin') {
    const pastedAbsolute = execFileSync('pbpaste', { encoding: 'utf8' }).trim()
    check(pastedAbsolute.endsWith('/src/app.ts'), `the clipboard holds the absolute path (${pastedAbsolute})`)
  }

  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('app.ts'))
    const rect = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: window.innerWidth - 2, clientY: window.innerHeight - 2 }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'edge context menu opens')
  const edgeMenu = await cdp.eval(`(() => {
    const rect = document.querySelector('.file-context-menu').getBoundingClientRect()
    return { right: rect.right, bottom: rect.bottom, width: window.innerWidth, height: window.innerHeight }
  })()`)
  check(
    edgeMenu.right <= edgeMenu.width && edgeMenu.bottom <= edgeMenu.height,
    'the context menu stays inside the window when it is opened at an edge'
  )
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'Escape closes the edge menu')

  console.log('\nA long file name does not widen the context menu')
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('long-file-name-'))
    const rect = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: window.innerWidth - 2, clientY: rect.top + 4 }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu opens for the long name')
  const longNameMenu = await cdp.eval(`(() => {
    const menu = document.querySelector('.file-context-menu')
    const title = document.querySelector('.file-context-menu-title')
    const rect = menu.getBoundingClientRect()
    return {
      right: rect.right,
      width: rect.width,
      windowWidth: window.innerWidth,
      titleLength: title.textContent.length,
      titleOverflow: title.scrollWidth - title.clientWidth
    }
  })()`)
  check(
    longNameMenu.right <= longNameMenu.windowWidth,
    `a long file name keeps the menu inside the window (${longNameMenu.right} <= ${longNameMenu.windowWidth})`
  )
  check(longNameMenu.width <= 320, `the menu width is capped (${longNameMenu.width} <= 320)`)
  check(longNameMenu.titleOverflow > 0, 'the long title is ellipsised instead of widening the menu')
  check(longNameMenu.titleLength > 100, 'the long name really is long')
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'Escape closes the long-name menu')

  console.log('\nContext menu actions and close paths')
  const openFileMenu = `(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('app.ts'))
    const rect = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 4 }))
  })()`

  // The menu listens for `keydown` on the window in the capture phase, so a
  // key event dispatched on the document with `bubbles: true` reaches it.
  const pressMenuKey = async (key) => {
    const prevented = await cdp.eval(`(() => {
      const event = new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })
      document.dispatchEvent(event)
      return event.defaultPrevented
    })()`)
    // The menu re-registers its handler after every state change, so give
    // the renderer a moment before the next key is pressed.
    await sleep(120)
    return prevented
  }
  const menuSelection = `(() => {
    const items = [...document.querySelectorAll('.file-context-menu-item')]
    return {
      index: items.findIndex((item) => item.classList.contains('selected')),
      count: items.length,
      labels: items.map((item) => item.textContent)
    }
  })()`
  const selectedIndex = async () => (await cdp.eval(menuSelection)).index
  /** Poll until the highlighted item is the expected one, or give up. */
  const waitForIndex = async (expected, timeoutMs = 1500) => {
    const started = Date.now()
    let index = -1
    while (Date.now() - started < timeoutMs) {
      index = await selectedIndex()
      if (index === expected) return index
      await sleep(60)
    }
    return index
  }
  /** Close the menu and open a fresh one, so a step starts from scratch. */
  const reopenMenu = async () => {
    await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'the menu is closed before the step')
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await cdp.eval(openFileMenu)
      if (await cdp.eval(`!!document.querySelector('.file-context-menu')`)) return
      await sleep(120)
    }
  }
  /** Highlight one item the way a mouse would, to fix the start of a step. */
  const hoverItem = async (index) => {
    await cdp.eval(`(() => {
      const item = [...document.querySelectorAll('.file-context-menu-item')][${index}]
      if (!item) return
      item.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, cancelable: true }))
    })()`)
    await sleep(120)
  }

  // Clicking the item itself must reach the bridge. The copy action is the
  // safe one to click: the open actions would launch other applications.
  await cdp.eval(openFileMenu)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu opens for the copy action')
  if (process.platform === 'darwin') {
    execFileSync('pbcopy', { input: 'tuo-ui-sentinel' })
  }
  await cdp.eval(`(() => {
    const item = [...document.querySelectorAll('.file-context-menu-item')].find((e) => e.textContent.includes('Copy Relative Path'))
    item.click()
  })()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'the menu closes after an action')
  if (process.platform === 'darwin') {
    const pastedFromMenu = await waitForClipboard('src/app.ts')
    check(pastedFromMenu === 'src/app.ts', `the menu item copies the project-relative path (${pastedFromMenu})`)
  }

  // The keyboard path: the arrow keys move the highlight and Enter runs the
  // highlighted item.
  let freshMenu = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await reopenMenu()
    freshMenu = await cdp.eval(menuSelection)
    if (freshMenu.count === 4 && freshMenu.index === -1) break
  }
  check(freshMenu.count === 4, `the file menu offers four items (${freshMenu.count})`)
  check(freshMenu.index === -1, 'nothing is highlighted when the menu opens')

  // The arrow keys move the highlight. Every step fixes its own start — a
  // fresh menu, or the item the step starts from — so a stray mouse event
  // cannot move the highlight, and a step that did not land is retried.
  const keyboardSteps = [
    { label: 'ArrowDown highlights the first item', from: -1, key: 'ArrowDown', expected: 0 },
    { label: 'ArrowDown moves to the next item', from: 0, key: 'ArrowDown', expected: 1 },
    { label: 'ArrowUp moves to the previous item', from: 1, key: 'ArrowUp', expected: 0 },
    { label: 'ArrowUp wraps around to the last item', from: 0, key: 'ArrowUp', expected: 3 },
    { label: 'ArrowDown wraps around to the first item', from: 3, key: 'ArrowDown', expected: 0 },
    {
      label: 'ArrowUp with nothing highlighted starts at the last item',
      from: -1,
      key: 'ArrowUp',
      expected: 3
    }
  ]
  let arrowConsumed = false
  for (const step of keyboardSteps) {
    let landed = false
    for (let attempt = 0; attempt < 3 && !landed; attempt += 1) {
      await reopenMenu()
      if (step.from >= 0) {
        await hoverItem(step.from)
      } else if ((await selectedIndex()) !== -1) {
        continue
      }
      const consumed = await pressMenuKey(step.key)
      arrowConsumed = arrowConsumed || consumed
      landed = (await waitForIndex(step.expected)) === step.expected
    }
    check(landed, step.label)
  }
  check(arrowConsumed, 'the menu consumes the arrow key')

  // Enter runs the highlighted item. The last one copies the relative path.
  let enterRan = false
  for (let attempt = 0; attempt < 3 && !enterRan; attempt += 1) {
    await reopenMenu()
    const labels = (await cdp.eval(menuSelection)).labels
    if (!labels[3].includes('Copy Relative Path')) break
    await hoverItem(3)
    if (process.platform === 'darwin') {
      execFileSync('pbcopy', { input: 'tuo-ui-sentinel' })
    }
    await pressMenuKey('Enter')
    const closed = await cdp.eval(`!document.querySelector('.file-context-menu')`)
    if (process.platform !== 'darwin') {
      enterRan = closed
      break
    }
    enterRan = closed && (await waitForClipboard('src/app.ts', 2000)) === 'src/app.ts'
  }
  check(enterRan, 'Enter runs the highlighted item and copies the project-relative path')

  await cdp.eval(openFileMenu)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu reopens')
  await cdp.eval(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'an outside click closes the context menu')

  await cdp.eval(openFileMenu)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu reopens for the scroll check')
  await cdp.eval(`(() => {
    const scroller = document.querySelector('.file-pane-body')
    scroller.scrollTop += 200
    scroller.dispatchEvent(new Event('scroll'))
  })()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'scrolling the file tree closes the context menu')

  await cdp.eval(openFileMenu)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu reopens for the blur check')
  await cdp.eval(`window.dispatchEvent(new Event('blur'))`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'the window blur closes the context menu')

  // A smaller window must not leave the menu hanging outside of it.
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('app.ts'))
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: window.innerWidth - 2, clientY: window.innerHeight - 2 }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu opens for the resize check')
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 900,
    height: 600,
    deviceScaleFactor: 1,
    mobile: false
  })
  await sleep(300)
  // The emulated viewport change does not always reach the renderer as a
  // resize event, so ask for one: the menu re-clamps itself on it.
  await cdp.eval(`window.dispatchEvent(new Event('resize'))`)
  await sleep(150)
  const resizedMenu = await cdp.eval(`(() => {
    const rect = document.querySelector('.file-context-menu')?.getBoundingClientRect()
    return { right: rect?.right ?? 0, bottom: rect?.bottom ?? 0, width: window.innerWidth, height: window.innerHeight }
  })()`)
  check(
    resizedMenu.right > 0 && resizedMenu.right <= resizedMenu.width && resizedMenu.bottom <= resizedMenu.height,
    `the context menu stays inside the window after a resize (${resizedMenu.right} <= ${resizedMenu.width})`
  )
  await cdp.send('Emulation.clearDeviceMetricsOverride')
  await sleep(200)
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'Escape closes the menu after the resize check')

  console.log('\nRefresh and collapse file pane')
  await cdp.eval(`document.querySelector('.file-pane-actions .icon-button').click()`)
  await waitFor(() => cdp.eval(`[...document.querySelectorAll('.file-name')].some((e) => e.textContent === 'helper.ts')`), 'refresh reloads expanded dirs')
  await cdp.eval(`document.querySelectorAll('.file-pane-actions .icon-button')[1].click()`)
  await waitFor(() => cdp.eval(`document.querySelector('.frame').classList.contains('file-collapsed')`), 'file pane collapsed')
  const reopenVisible = await cdp.eval(`[...document.querySelectorAll('.strip-button')].some((b) => b.textContent.includes('Files'))`)
  check(reopenVisible, 'collapsed file pane can be reopened from the top strip')
  await cdp.eval(`[...document.querySelectorAll('.strip-button')].find((b) => b.textContent.includes('Files')).click()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.frame').classList.contains('file-collapsed')`), 'file pane reopened')

  console.log('\nDocument view')
  const guidePath = path.join(alpha, 'docs', 'guide.md')
  /**
   * Ask the file pane for a width and measure what it really gets. The grid
   * animates the width and React writes the variable again, so the request is
   * repeated until the pane settles at the width the mode allows.
   */
  const measurePane = async (requested) => {
    const previous = await cdp.eval(`(() => {
      const frame = document.querySelector('.frame')
      const previous = frame.style.getPropertyValue('--file-pane-width')
      frame.style.setProperty('--file-pane-width', ${JSON.stringify(requested)})
      return previous
    })()`)
    let metrics = { width: 0, max: '', viewport: 0, allowed: 0 }
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await cdp.eval(
        `document.querySelector('.frame').style.setProperty('--file-pane-width', ${JSON.stringify(requested)})`
      )
      await sleep(150)
      metrics = await cdp.eval(`(() => {
        const frame = document.querySelector('.frame')
        return {
          width: document.querySelector('.file-pane')?.getBoundingClientRect().width ?? 0,
          max: getComputedStyle(frame).getPropertyValue('--file-pane-max').trim(),
          viewport: window.innerWidth
        }
      })()`)
      // The pane may only grow as far as the mode allows.
      metrics.allowed = Math.min(
        parseFloat(requested),
        (parseFloat(metrics.max) / 100) * metrics.viewport
      )
      if (Math.abs(metrics.width - metrics.allowed) <= 1) break
    }
    await cdp.eval(
      `document.querySelector('.frame').style.setProperty('--file-pane-width', ${JSON.stringify(previous)})`
    )
    return metrics
  }
  /** The point of a file row in the tree, or null when it is not listed. */
  const fileRowPoint = async (name) =>
    cdp.eval(`(() => {
      const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes(${JSON.stringify(name)}))
      if (!row) return null
      const rect = row.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })()`)
  /** Expand the folder of the tree when the file is not listed yet. */
  const ensureListed = async (name) => {
    if (await fileRowPoint(name)) return
    const folder = await cdp.eval(`(() => {
      const row = [...document.querySelectorAll('.file-row-dir')].find((el) => el.textContent.includes('docs'))
      if (!row || row.classList.contains('open')) return null
      const rect = row.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })()`)
    if (!folder) return
    await cdp.doubleClick(folder.x, folder.y)
    await waitFor(() => fileRowPoint(name), 'the file row is listed')
  }
  /** Open a file of the tree with a real double click. */
  const openDocument = async (name) => {
    await ensureListed(name)
    const point = await fileRowPoint(name)
    if (!point) throw new Error(`the file row ${name} is not listed`)
    await cdp.doubleClick(point.x, point.y)
  }
  /** Close the document that is on screen, through the tab of its own. */
  const closeTab = async () => {
    await cdp.eval(`(() => {
      const button = document.querySelector('.doc-tab-file.active .doc-tab-close')
      if (!button) throw new Error('the open document has no tab to close')
      button.click()
    })()`)
  }
  /** Click the button of the mode toggle that carries the given label. */
  const clickMode = async (label) => {
    await cdp.eval(`(() => {
      const button = [...document.querySelectorAll('.doc-mode-toggle button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})
      if (!button) throw new Error(${JSON.stringify(`the mode toggle has no ${label} button`)})
      button.click()
    })()`)
  }
  /** Put the caret into the editor with a real click on its last line. */
  const focusEditor = async () => {
    const point = await cdp.eval(`(() => {
      const lines = document.querySelectorAll('.cm-content .cm-line')
      const last = lines[lines.length - 1] ?? document.querySelector('.cm-content')
      if (!last) return null
      const rect = last.getBoundingClientRect()
      return { x: rect.left + 2, y: rect.top + rect.height / 2 }
    })()`)
    if (!point) throw new Error('the editor has no line to click')
    await cdp.click(point.x, point.y)
    const focused = await cdp.eval(`document.activeElement?.classList.contains('cm-content') ?? false`)
    if (!focused) {
      console.log('  note: the click did not focus the editor, focusing it directly')
      await cdp.eval(`document.querySelector('.cm-content')?.focus()`)
    }
  }
  /**
   * Type a marker into the editor and wait until it shows up in the text.
   * The text is inserted with real key events; the text insertion command is
   * the fallback for the case where the key events do not reach the editor.
   */
  const typeIntoEditor = async (marker) => {
    const editorText = () => cdp.eval(`document.querySelector('.cm-content')?.textContent ?? ''`)
    await cdp.typeText(marker)
    if (!(await editorText()).includes(marker)) {
      console.log('  note: the key events did not reach the editor, inserting the text directly')
      await cdp.send('Input.insertText', { text: marker })
    }
    await waitFor(async () => (await editorText()).includes(marker), 'the typed text reaches the editor')
  }
  /** The save state of the open document, as the document view exposes it. */
  const saveStatus = () =>
    cdp.eval(`(() => {
      const status = document.querySelector('.doc-view')?.dataset.status
      if (status === 'idle' || status === 'saved') return 'Saved'
      if (status === 'dirty' || status === 'conflict') return 'Unsaved changes'
      if (status === 'saving') return 'Saving…'
      if (status === 'error') return 'Could not save the file'
      return ''
    })()`)
  /** Wait until the document has been read: the status is only shown then. */
  const waitForLoaded = async () => {
    await waitFor(async () => (await saveStatus()) === 'Saved', 'the document is loaded')
  }

  // The file tree does not give the pane the width it asks for: the grid
  // caps it at the share of the window the tree gets.
  const treePane = await measurePane('4000px')
  check(
    Math.abs(treePane.width - treePane.allowed) <= 1,
    `the file tree caps the pane at its share of the window (${treePane.width.toFixed(0)}px)`
  )
  await openDocument('guide.md')
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view')`), 'document view opened')
  // The document opens in the centre column, behind a tab of its own.
  const tabState = await cdp.eval(`(() => {
    const tabs = [...document.querySelectorAll('.doc-tab')]
    const fileTab = document.querySelector('.doc-tab-file')
    return {
      count: tabs.length,
      names: tabs.map((tab) => tab.querySelector('.doc-tab-name')?.textContent ?? ''),
      active: fileTab?.classList.contains('active') ?? false,
      inCentre: !!document.querySelector('.center-document .doc-view'),
      inStrip: !!document.querySelector('.top-strip .doc-tabs')
    }
  })()`)
  check(tabState.count === 2, `the tab bar holds the conversation and the document (${tabState.count} tabs)`)
  check(tabState.active, 'the tab of the document that was opened is active')
  check(tabState.inCentre, 'the document opens in the centre column')
  check(tabState.inStrip, 'the tab bar lives in the top strip, next to the sidebar toggle')
  check(tabState.names[0] === 'New conversation', `the conversation tab carries the session name (${tabState.names[0]})`)
  // The document actions leave out the open-with-default button and the saved label.
  const stripActions = await cdp.eval(`(() => {
    const actions = document.querySelector('.top-strip-actions')
    const buttons = [...(actions?.querySelectorAll('button') ?? [])].map((b) => b.textContent.trim())
    return { text: actions?.textContent ?? '', buttons }
  })()`)
  check(
    !stripActions.buttons.some((label) => /Open with Default App/i.test(label)) &&
      !/Saved/i.test(stripActions.text),
    `the document actions carry no open-with-default button and no saved text (${stripActions.buttons.join(', ')})`
  )
  // The top strip stays one height on every tab: the document actions live in
  // the strip itself instead of a header row of their own.
  const stripHeightOnDocument = await cdp.eval(`document.querySelector('.top-strip')?.getBoundingClientRect().height ?? 0`)
  const stripHeightOnChat = await (async () => {
    await cdp.eval(`document.querySelector('.doc-tab-chat').click()`)
    await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the chat tab shows the conversation')
    const height = await cdp.eval(`document.querySelector('.top-strip')?.getBoundingClientRect().height ?? 0`)
    await cdp.eval(`document.querySelector('.doc-tab-file .doc-tab-label').click()`)
    await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view')`), 'the document tab shows the document again')
    return height
  })()
  check(
    Math.abs(stripHeightOnDocument - stripHeightOnChat) < 0.5,
    `the top strip keeps the same height when switching tabs (${stripHeightOnDocument} / ${stripHeightOnChat})`
  )
  // The body of the document is rendered once the file has been read.
  await waitForLoaded()
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-rendered')`), 'the document is rendered')

  const rendered = await cdp.eval(`(() => {
    const link = document.querySelector('.doc-rendered a')
    return {
      heading: document.querySelector('.doc-rendered h1')?.textContent ?? '',
      href: link?.getAttribute('href') ?? '',
      toggle: !!document.querySelector('.doc-mode-toggle')
    }
  })()`)
  check(rendered.heading.includes('Guide'), 'the rendered markdown shows the heading')
  check(rendered.href === 'https://example.com/manual', `the link keeps its href (${rendered.href})`)
  check(rendered.toggle, 'the document view offers the preview and the source mode')

  // A link must open in the system browser, never in the app window. The
  // check proves that the renderer hands the URL to `window.open` and that
  // the app window does not navigate. The main process that turns the URL
  // into a system browser window is not covered here: the browser is stubbed
  // out so the check does not open a window on the machine.
  const linkClick = await cdp.eval(`(() => {
    const opened = []
    const original = window.open
    window.open = (url) => {
      opened.push(url)
      return null
    }
    const before = location.href
    document
      .querySelector('.doc-rendered a')
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const after = location.href
    window.open = original
    return { before, after, opened }
  })()`)
  check(linkClick.before === linkClick.after, 'a link in the document does not navigate the app window')
  check(
    linkClick.opened.some((url) => url.startsWith('https://example.com/manual')),
    'a link in the document opens in the system browser'
  )

  // A relative link has nothing to open. The click must not pass in silence.
  await cdp.eval(`(() => {
    const link = [...document.querySelectorAll('.doc-rendered a')].find((a) => a.getAttribute('href') === './notes.txt')
    if (!link) throw new Error('the document has no relative link')
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-notice')`), 'a relative link says it cannot be opened')
  const deadLinkNotice = await cdp.eval(`document.querySelector('.doc-notice')?.textContent ?? ''`)
  check(
    /cannot be opened/i.test(deadLinkNotice),
    `a relative link is refused with a notice (${deadLinkNotice})`
  )

  await clickMode('Edit')
  await waitFor(() => cdp.eval(`!!document.querySelector('.cm-editor')`), 'the source editor opens')
  const source = await cdp.eval(`({
    host: !!document.querySelector('.code-editor'),
    text: document.querySelector('.cm-content')?.textContent ?? ''
  })`)
  check(source.host, 'the document view mounts the code editor')
  check(source.text.includes('Guide'), 'the source editor shows the text of the file')

  await focusEditor()
  await typeIntoEditor('smokeedit')
  await waitFor(async () => (await saveStatus()) === 'Unsaved changes', 'the document turns dirty')
  await waitFor(async () => (await saveStatus()) === 'Saved', 'the document is saved again')
  check(
    fs.readFileSync(guidePath, 'utf8').includes('smokeedit'),
    'the edit reaches the file on disk'
  )

  // The file changes on disk while the editor holds it: the next save must be
  // refused instead of overwriting the change.
  fs.writeFileSync(
    guidePath,
    '# Guide\n\nSee [the manual](https://example.com/manual).\n\n![diagram](./diagram.png)\n\nThe file changed on disk.\n'
  )
  await sleep(80)
  await typeIntoEditor('conflictmark')
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-conflict')`), 'the conflict banner appears')
  const conflict = await cdp.eval(`({
    text: document.querySelector('.doc-conflict-text')?.textContent ?? '',
    buttons: [...document.querySelectorAll('.doc-conflict button')].map((b) => b.textContent.trim())
  })`)
  check(/changed on disk/i.test(conflict.text), 'the conflict banner explains what happened')
  check(conflict.buttons.includes('Reload from disk'), 'the conflict banner offers a reload')
  check(conflict.buttons.includes('Overwrite'), 'the conflict banner offers an overwrite')
  check(
    fs.readFileSync(guidePath, 'utf8').includes('The file changed on disk.'),
    'the refused save leaves the file on disk alone'
  )

  // Reload the document from disk, then open it again: the relative image
  // path is resolved against the directory of the document.
  await cdp.eval(`(() => {
    const button = [...document.querySelectorAll('.doc-conflict button')].find((b) => b.textContent.trim() === 'Reload from disk')
    button.click()
  })()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-conflict')`), 'the conflict banner is gone')
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the document closes')
  // The document tab goes away, the conversation tab stays on the bar.
  await waitFor(
    () => cdp.eval(`document.querySelectorAll('.doc-tab-file').length === 0 && document.querySelectorAll('.doc-tab-chat').length === 1`),
    'the document tab leaves the bar and the conversation tab stays'
  )
  await openDocument('guide.md')
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view')`), 'the document opens again')
  await waitForLoaded()
  const imageSrc = await waitFor(async () => {
    const src = await cdp.eval(`document.querySelector('.doc-rendered img')?.getAttribute('src') ?? ''`)
    return src.startsWith('data:image/png;base64,') ? src : false
  }, 'the relative image is inlined')
  // The whole payload is checked: the four bytes of the fixture image, not
  // just the prefix of the data URL.
  check(
    imageSrc === `data:image/png;base64,${diagramDataUrl}`,
    `a relative image path is inlined as a data URL (${imageSrc})`
  )

  // An edit that has not been saved yet must survive the way back to the
  // tree: the document is flushed to disk before it goes away.
  await clickMode('Edit')
  await waitFor(() => cdp.eval(`!!document.querySelector('.cm-content')`), 'the source editor is back')
  await focusEditor()
  await typeIntoEditor('flushmark')
  await waitFor(async () => (await saveStatus()) === 'Unsaved changes', 'the document turns dirty again')
  // The edit must still be unsaved when the document is closed: the flush on
  // unmount is the path under test, not the automatic save.
  check(
    (await saveStatus()) === 'Unsaved changes',
    'the edit is still unsaved when the document is closed'
  )
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the document closes with the pending edit')
  await openDocument('guide.md')
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view')`), 'the document opens after the edit')
  await waitForLoaded()
  await clickMode('Edit')
  await waitFor(() => cdp.eval(`!!document.querySelector('.cm-content')`), 'the source editor is back')
  const reopened = await cdp.eval(`document.querySelector('.cm-content')?.textContent ?? ''`)
  check(reopened.includes('flushmark'), 'the pending edit is flushed to disk before the document closes')
  check(
    fs.readFileSync(guidePath, 'utf8').includes('flushmark'),
    'the pending edit reaches the file on disk'
  )

  // Leaving a tab flushes the pending edit of the document that goes away:
  // the chat tab takes its place.
  await clickMode('Edit')
  await waitFor(() => cdp.eval(`!!document.querySelector('.cm-content')`), 'the source editor is back')
  await focusEditor()
  await typeIntoEditor('switchmark')
  await waitFor(async () => (await saveStatus()) === 'Unsaved changes', 'the document turns dirty again')
  await cdp.eval(`document.querySelector('.doc-tab-chat').click()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the document leaves the centre column')
  await waitFor(() => cdp.eval(`!!document.querySelector('.composer-card')`), 'the chat is back')
  check(
    fs.readFileSync(guidePath, 'utf8').includes('switchmark'),
    'the pending edit reaches the file on disk when the tab is left'
  )
  // The document is still on the bar: its tab waits for the user.
  const tabList = await cdp.eval(`[...document.querySelectorAll('.doc-tab-file .doc-tab-name')].map((e) => e.textContent)`)
  check(tabList.includes('guide.md'), 'the tab of the document stays on the bar')
  await openDocument('guide.md')
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view')`), 'the document opens again')
  await waitForLoaded()

  // A plain text document has no preview: it is only edited as source.
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the document closes')
  await openDocument('notes.txt')
  await waitForLoaded()
  await waitFor(() => cdp.eval(`!!document.querySelector('.cm-content')`), 'the text document opens in the editor')
  const textDocument = await cdp.eval(`({
    toggle: !!document.querySelector('.doc-mode-toggle'),
    text: document.querySelector('.cm-content')?.textContent ?? ''
  })`)
  check(textDocument.text.includes('plain notes'), 'a text document opens in the editor')
  check(!textDocument.toggle, 'a text document has no preview mode')

  // A file that is not valid UTF-8 opens read-only: the text is on screen,
  // and it cannot be edited.
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the text document closes')
  await openDocument('latin.txt')
  await waitFor(
    () => cdp.eval(`!!document.querySelector('.doc-notice') && !!document.querySelector('.cm-content')`),
    'the non-UTF-8 document opens'
  )
  const readOnly = await cdp.eval(`({
    notice: document.querySelector('.doc-notice')?.textContent ?? '',
    text: document.querySelector('.cm-content')?.textContent ?? '',
    editable: document.querySelector('.cm-content')?.getAttribute('contenteditable') ?? null
  })`)
  check(/not UTF-8/i.test(readOnly.notice), 'a non-UTF-8 file says it cannot be edited')
  check(readOnly.text.includes('latin'), 'a non-UTF-8 file shows its text')
  check(readOnly.editable === 'false', 'a non-UTF-8 file is shown read-only')

  // The file is deleted while it is being edited: every write fails, so
  // going back has to offer a way out instead of doing nothing.
  const scratchPath = path.join(alpha, 'docs', 'scratch.txt')
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the read-only document closes')
  await openDocument('scratch.txt')
  await waitForLoaded()
  await focusEditor()
  await typeIntoEditor('lostedit')
  fs.rmSync(scratchPath)
  await closeTab()
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-notice-error')`), 'going back says the file could not be saved')
  const closeFailed = await cdp.eval(`({
    text: document.querySelector('.doc-notice-error .doc-notice-text')?.textContent ?? '',
    buttons: [...document.querySelectorAll('.doc-notice-error button')].map((b) => b.textContent.trim())
  })`)
  check(/could not be saved/i.test(closeFailed.text), 'the document stays open and says why')
  check(
    closeFailed.buttons.includes('Discard changes and close'),
    'the document offers to discard the changes and close'
  )
  await cdp.eval(`(() => {
    const button = [...document.querySelectorAll('.doc-notice-error button')].find((b) => b.textContent.trim() === 'Discard changes and close')
    button.click()
  })()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'discarding the changes closes the document')
  check(!fs.existsSync(scratchPath), 'the discarded edit is not written to the disk')

  // The tree still lists the file that is gone: opening it fails, and the
  // document view says what went wrong instead of showing a generic message.
  await openDocument('scratch.txt')
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-error')`), 'the missing document reports the error')
  const readError = await cdp.eval(`document.querySelector('.doc-error')?.textContent ?? ''`)
  check(/does not exist/i.test(readError), `a missing document says it does not exist (${readError})`)
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the missing document closes')

  // Source code is text too: a `.ts` or `.sql` file opens in the document
  // view and is edited there, not handed to the OS default application.
  console.log('\nCode files in the document view')
  const appPoint = await fileRowPoint('app.ts')
  if (!appPoint) throw new Error('the file row app.ts is not listed')
  await cdp.doubleClick(appPoint.x, appPoint.y)
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view .cm-content')`), 'the typescript file opens in the document view')
  const codeDocument = await cdp.eval(`({
    tab: document.querySelector('.doc-tab-file.active .doc-tab-name')?.textContent ?? '',
    text: document.querySelector('.cm-content')?.textContent ?? ''
  })`)
  check(codeDocument.tab === 'app.ts', `a source file opens behind its own tab (${codeDocument.tab})`)
  check(
    codeDocument.text.includes('export const answer = 42'),
    'the source file opens in the editor'
  )
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the source file closes')

  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('query.sql'))
    if (!row) throw new Error('the file row query.sql is not listed')
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view .cm-content')`), 'the sql file opens in the document view')
  const sqlDocument = await cdp.eval(`({
    tab: document.querySelector('.doc-tab-file.active .doc-tab-name')?.textContent ?? '',
    text: document.querySelector('.cm-content')?.textContent ?? ''
  })`)
  check(sqlDocument.tab === 'query.sql', `a sql file opens in the document view (${sqlDocument.tab})`)
  check(sqlDocument.text.includes('select 1 from dual'), 'the sql file shows its text')
  check(
    !logs.includes(path.join(alpha, 'src', 'query.sql')),
    'a code file is not handed to the OS default application'
  )
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the sql file closes')

  // A tall json document must not squeeze the top strip: the editor scrolls
  // inside the body and the tab bar keeps its height.
  const bigJsonPoint = await fileRowPoint('big.json')
  if (!bigJsonPoint) throw new Error('the file row big.json is not listed')
  await cdp.doubleClick(bigJsonPoint.x, bigJsonPoint.y)
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-view .cm-content')`), 'the big json opens in the document view')
  await sleep(200)
  const tallDocument = await cdp.eval(`(() => {
    const strip = document.querySelector('.top-strip').getBoundingClientRect().height
    const tabs = document.querySelector('.doc-tabs').getBoundingClientRect().height
    const tab = document.querySelector('.doc-tab-file').getBoundingClientRect().height
    const scroller = document.querySelector('.cm-scroller')
    return {
      strip,
      tabs,
      tab,
      scrollable: scroller ? scroller.scrollHeight > scroller.clientHeight + 1 : false
    }
  })()`)
  check(Math.abs(tallDocument.strip - 44) < 0.5, `a tall json keeps the top strip at 44px (${tallDocument.strip})`)
  check(
    Math.abs(tallDocument.tabs - 43.5) < 1 && Math.abs(tallDocument.tab - 43.5) < 1,
    `the tabs keep their height on a tall json (${tallDocument.tabs} / ${tallDocument.tab})`
  )
  check(tallDocument.scrollable, 'the editor scrolls inside the document body')
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the big json closes')

  // Auto-save can be turned off in the editor settings: the document then
  // keeps its edit until it is saved by hand — the save button, or Cmd/Ctrl+S.
  console.log('\nManual save with auto-save off')
  /** Open the editor category of the settings dialog. */
  const openEditorSettings = async () => {
    await cdp.eval(`document.querySelector('.sidebar-settings').click()`)
    await waitFor(() => cdp.eval(`!!document.querySelector('.settings-dialog')`), 'settings dialog')
    await cdp.eval(`(() => {
      const item = [...document.querySelectorAll('.settings-nav-item')].find((el) => el.textContent.trim() === 'Editor')
      if (!item) throw new Error('the settings dialog has no Editor category')
      item.click()
    })()`)
    await waitFor(() => cdp.eval(`!!document.querySelector('.settings-pane-body .settings-switch-input')`), 'editor panel')
  }
  /** Flip the auto-save switch of the editor settings. */
  const setAutoSave = async (enabled) => {
    await openEditorSettings()
    const checked = await cdp.eval(`document.querySelector('.settings-pane-body .settings-switch-input')?.checked ?? null`)
    if (checked !== enabled) {
      await cdp.eval(`document.querySelector('.settings-pane-body .settings-switch-input').click()`)
    }
    await cdp.eval(`document.querySelector('.settings-close').click()`)
    await waitFor(() => cdp.eval(`!document.querySelector('.settings-dialog')`), 'settings dialog closed')
  }
  await openEditorSettings()
  check(
    (await cdp.eval(`document.querySelector('.settings-pane-body .settings-switch-input')?.checked ?? false`)) === true,
    'auto-save is on by default'
  )
  await setAutoSave(false)
  await openDocument('guide.md')
  await waitForLoaded()
  await clickMode('Edit')
  await waitFor(() => cdp.eval(`!!document.querySelector('.cm-content')`), 'the source editor is back')
  await focusEditor()
  await typeIntoEditor('manualsave')
  await waitFor(async () => (await saveStatus()) === 'Unsaved changes', 'the document turns dirty')
  await sleep(900)
  check(
    (await saveStatus()) === 'Unsaved changes',
    'with auto-save off the edit is not written on its own'
  )
  check(
    !fs.readFileSync(guidePath, 'utf8').includes('manualsave'),
    'with auto-save off the file on disk is left alone'
  )
  const saveButton = await cdp.eval(`(() => {
    const button = document.querySelector('.doc-save')
    return { present: !!button, label: button?.textContent.trim() ?? '', disabled: button?.disabled ?? null }
  })()`)
  check(saveButton.present && !saveButton.disabled, `the manual save button is offered (${saveButton.label})`)
  await cdp.eval(`document.querySelector('.doc-save').click()`)
  await waitFor(async () => (await saveStatus()) === 'Saved', 'the save button writes the document')
  check(
    fs.readFileSync(guidePath, 'utf8').includes('manualsave'),
    'the save button writes the edit to the file on disk'
  )
  await focusEditor()
  await typeIntoEditor('shortcutmark')
  await waitFor(async () => (await saveStatus()) === 'Unsaved changes', 'the document turns dirty again')
  await cdp.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, ctrlKey: true, bubbles: true, cancelable: true }))`)
  await waitFor(async () => (await saveStatus()) === 'Saved', 'Cmd/Ctrl+S writes the document')
  check(
    fs.readFileSync(guidePath, 'utf8').includes('shortcutmark'),
    'Cmd/Ctrl+S writes the edit to the file on disk'
  )
  await closeTab()
  await waitFor(() => cdp.eval(`!document.querySelector('.doc-view')`), 'the document closes')
  await setAutoSave(true)
  check(
    (await cdp.eval(`localStorage.getItem('tuo-agent.editor-autosave')`)) === '1',
    'the auto-save preference is stored'
  )

  // The tab bar ends with an icon-only "+" that opens a menu: a new
  // conversation or a terminal shell in the project folder.
  console.log('\nTabs: new conversation and terminal shell')
  /** The centre of the "+" button of the tab bar. */
  const addButtonPoint = () =>
    cdp.eval(`(() => {
      const button = document.querySelector('.doc-tab-add')
      const rect = button.getBoundingClientRect()
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    })()`)
  /** Open the "+" menu and click one of its items. */
  const pickAddItem = async (label) => {
    const point = await addButtonPoint()
    await cdp.click(point.x, point.y)
    await waitFor(() => cdp.eval(`!!document.querySelector('.doc-tab-add-menu')`), 'the add menu opens')
    await cdp.eval(`(() => {
      const item = [...document.querySelectorAll('.doc-tab-add-item')].find((b) => new RegExp(${JSON.stringify(label)}, 'i').test(b.textContent))
      if (!item) throw new Error('the add menu has no ' + ${JSON.stringify(label)})
      item.click()
    })()`)
  }
  const addButton = await cdp.eval(`(() => {
    const button = document.querySelector('.doc-tab-add')
    return { present: !!button, text: button?.textContent.trim() ?? '', label: button?.getAttribute('aria-label') ?? '' }
  })()`)
  check(
    addButton.present && addButton.text === '',
    `the tab bar ends with an icon-only add button (${addButton.label})`
  )

  const addPoint = await addButtonPoint()
  await cdp.click(addPoint.x, addPoint.y)
  await waitFor(() => cdp.eval(`!!document.querySelector('.doc-tab-add-menu')`), 'the add menu opens')
  const addMenuItems = await cdp.eval(
    `[...document.querySelectorAll('.doc-tab-add-item')].map((b) => b.textContent.trim())`
  )
  check(
    addMenuItems.some((label) => /New conversation/i.test(label)) &&
      addMenuItems.some((label) => /Terminal shell/i.test(label)),
    `the add menu offers a new conversation and a terminal shell (${addMenuItems.join(', ')})`
  )

  // "New conversation" creates a session and brings the chat tab back.
  const sessionIds = () =>
    cdp.eval(`(async () => (await window.agent.getSnapshot()).sessions.map((s) => s.id))()`)
  const sessionsBefore = await sessionIds()
  await cdp.eval(`(() => {
    const item = [...document.querySelectorAll('.doc-tab-add-item')].find((b) => /New conversation/i.test(b.textContent))
    item.click()
  })()`)
  const createdSessionId = await waitFor(async () => {
    const ids = await sessionIds()
    return ids.find((id) => !sessionsBefore.includes(id)) ?? false
  }, 'a new conversation is created')
  await waitFor(
    () => cdp.eval(`!document.querySelector('.doc-tab-add-menu') && !!document.querySelector('.doc-tab-chat.active')`),
    'the new conversation is on screen in the chat tab'
  )
  check(Boolean(createdSessionId), 'the add menu opens a new conversation')
  // The other checks count the sessions of the projects: drop the extra one.
  await cdp.eval(`window.agent.deleteSession(${JSON.stringify(createdSessionId)})`)
  await waitFor(async () => (await sessionIds()).length === sessionsBefore.length, 'the extra conversation is removed')

  // "Terminal shell" opens a shell in the project folder behind a tab.
  await pickAddItem('Terminal shell')
  await waitFor(() => cdp.eval(`!!document.querySelector('.terminal-pane:not([hidden]) .xterm')`), 'the terminal tab opens')
  await sleep(600)
  const terminalState = await cdp.eval(`({
    active: document.querySelector('.doc-tab-terminal.active .doc-tab-name')?.textContent ?? '',
    exit: document.querySelector('.terminal-pane:not([hidden])')?.getBoundingClientRect().height ?? 0,
    prompt: document.querySelector('.xterm-rows')?.textContent ?? ''
  })`)
  check(terminalState.active.length > 0, `the terminal tab carries the shell name (${terminalState.active})`)
  check(terminalState.exit > 200, `the terminal fills the centre column (${Math.round(terminalState.exit)}px)`)
  check(
    terminalState.prompt.includes(path.basename(alpha)),
    'the shell starts in the project folder'
  )

  // Typing into the terminal runs a command and shows its output.
  const terminalPoint = await cdp.eval(`(() => {
    const rect = document.querySelector('.terminal-pane:not([hidden])').getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + 80 }
  })()`)
  await cdp.click(terminalPoint.x, terminalPoint.y)
  await cdp.typeText('echo TERMINAL_SMOKE')
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
    text: '\r'
  })
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13
  })
  await waitFor(
    () => cdp.eval(`(document.querySelector('.xterm-rows')?.textContent ?? '').includes('TERMINAL_SMOKE')`),
    'the terminal shows the output of the command'
  )
  check(true, 'a command typed into the terminal runs and prints its output')

  // Switching to another tab hides the terminal but keeps the shell alive.
  await cdp.eval(`document.querySelector('.doc-tab-chat').click()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.terminal-pane:not([hidden])')`), 'the terminal tab is hidden')
  const hiddenTerminal = await cdp.eval(`(() => {
    const pane = document.querySelector('.terminal-pane')
    return { present: !!pane, hidden: pane?.hasAttribute('hidden') ?? false, rows: document.querySelector('.xterm-rows')?.textContent ?? '' }
  })()`)
  check(
    hiddenTerminal.present && hiddenTerminal.hidden && hiddenTerminal.rows.includes('TERMINAL_SMOKE'),
    'the shell keeps running while its tab is hidden'
  )
  await cdp.eval(`document.querySelector('.doc-tab-terminal .doc-tab-label').click()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.terminal-pane:not([hidden]) .xterm')`), 'the terminal tab is back')
  check(
    (await cdp.eval(`document.querySelector('.xterm-rows')?.textContent ?? ''`)).includes('TERMINAL_SMOKE'),
    'the terminal history survives the tab switch'
  )

  // Closing the tab stops the shell and drops the pane.
  await cdp.eval(`document.querySelector('.doc-tab-terminal.active .doc-tab-close').click()`)
  await waitFor(
    () => cdp.eval(`!document.querySelector('.terminal-pane') && !!document.querySelector('.doc-tab-chat.active')`),
    'closing the terminal tab drops the shell'
  )
  check(true, 'closing the terminal tab stops the shell')

  console.log('\nSecond project and session switching')
  await cdp.eval(`window.agent.addProject(${JSON.stringify(beta)})`)
  await waitFor(
    () => cdp.eval(`document.querySelectorAll('.project-group').length === 2 && document.querySelector('.file-pane-project')?.textContent === 'beta'`),
    'second project active'
  )
  // The tree of the other project must be gone before the new one is
  // checked: `notes.txt` is listed by both projects now.
  await waitFor(
    () => cdp.eval(`(() => {
      const names = [...document.querySelectorAll('.file-name')].map((e) => e.textContent)
      return names.includes('lib') && !names.includes('README.md')
    })()`),
    'beta files loaded'
  )
  const betaState = await cdp.eval(`({
    fileNames: [...document.querySelectorAll('.file-name')].map((e) => e.textContent),
    projectNames: [...document.querySelectorAll('.project-name')].map((e) => e.textContent),
    sessionTitles: [...document.querySelectorAll('.session-title')].map((e) => e.textContent)
  })`)
  check(betaState.projectNames.includes('alpha') && betaState.projectNames.includes('beta'), 'sidebar shows both projects')
  check(betaState.fileNames.includes('notes.txt') && betaState.fileNames.includes('lib') && !betaState.fileNames.includes('README.md'), 'switching project refreshes the file pane')

  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('notes.txt'))
    const rect = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 4 }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu opens in beta')

  // The project switch is programmatic on purpose: clicking the sidebar
  // would close the menu through the window-level pointerdown handler
  // before the project changed, so the effect in FilePane would not be
  // covered by the assertion below.
  const projectIds = await cdp.eval(`(async () => {
    const snapshot = await window.agent.getSnapshot()
    return {
      alpha: snapshot.projects.find((project) => project.name === 'alpha')?.id ?? '',
      beta: snapshot.projects.find((project) => project.name === 'beta')?.id ?? ''
    }
  })()`)
  await cdp.eval(`window.agent.selectProject(${JSON.stringify(projectIds.alpha)}).then((snapshot) => snapshot.activeProjectId)`)
  await waitFor(() => cdp.eval(`document.querySelector('.file-pane-project')?.textContent === 'alpha'`), 'back to alpha')
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'the context menu closes when the project changes')

  // The closed menu must not come back with the project: the stale menu
  // state is dropped by the project effect in FilePane.
  await cdp.eval(`window.agent.selectProject(${JSON.stringify(projectIds.beta)}).then((snapshot) => snapshot.activeProjectId)`)
  await waitFor(() => cdp.eval(`document.querySelector('.file-pane-project')?.textContent === 'beta'`), 'back to beta')
  check(
    await cdp.eval(`!document.querySelector('.file-context-menu')`),
    'the closed menu does not reappear when the project comes back'
  )

  await cdp.eval(`(() => {
    const select = [...document.querySelectorAll('.project-select')].find((el) => el.textContent.includes('alpha'))
    select.click()
  })()`)
  await waitFor(() => cdp.eval(`document.querySelector('.file-pane-project')?.textContent === 'alpha'`), 'back to alpha')
  await waitFor(() => cdp.eval(`[...document.querySelectorAll('.file-name')].some((e) => e.textContent === 'README.md')`), 'alpha files reloaded')
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'the context menu stays closed after the sidebar switch')

  await cdp.eval(`(() => {
    const group = [...document.querySelectorAll('.project-group')].find((el) => el.querySelector('.project-name')?.textContent === 'alpha')
    group.querySelector('.project-actions .icon-button').click()
  })()`)
  await waitFor(
    () => cdp.eval(`(() => {
      const group = [...document.querySelectorAll('.project-group')].find((el) => el.querySelector('.project-name')?.textContent === 'alpha')
      return group.querySelectorAll('.session-row').length === 2
    })()`),
    'second alpha session'
  )
  const sessionState = await cdp.eval(`({
    titles: [...document.querySelectorAll('.session-title')].map((e) => e.textContent),
    selected: [...document.querySelectorAll('.session-row.selected .session-title')].map((e) => e.textContent)
  })`)
  check(sessionState.titles.filter((t) => t === 'New conversation').length === 3, 'a project can hold multiple conversations')
  const snapshotAfterSession = await cdp.eval(`(async () => {
    const snap = await window.agent.getSnapshot()
    return { activeSessionId: snap.activeSessionId, sessions: snap.sessions.map((s) => ({ id: s.id, title: s.title, running: s.state.running })) }
  })()`)
  check(snapshotAfterSession.sessions.length === 3, 'snapshot contains sessions for both projects')
  check(snapshotAfterSession.sessions.find((s) => s.id === snapshotAfterSession.activeSessionId)?.title === '', 'new conversation has no title yet')

  console.log('\nRename conversation via inline editor')
  await cdp.eval(`(() => {
    const row = document.querySelector('.session-row.selected')
    row.querySelector('.session-actions .icon-button').click()
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.session-edit')`), 'session rename input')
  await cdp.eval(`(() => {
    const input = document.querySelector('.session-edit')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(input, 'Renamed chat')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await sleep(80)
  await cdp.eval(`(() => {
    const input = document.querySelector('.session-edit')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })()`)
  await waitFor(
    () => cdp.eval(`[...document.querySelectorAll('.session-title')].some((e) => e.textContent === 'Renamed chat')`),
    'session renamed'
  )
  check(
    await cdp.eval(`[...document.querySelectorAll('.session-title')].some((e) => e.textContent === 'Renamed chat')`),
    'inline rename updates the sidebar'
  )
  check(
    (await cdp.eval(`document.querySelector('.doc-tab-chat .doc-tab-name')?.textContent ?? ''`)) === 'Renamed chat',
    'the conversation tab follows the renamed session'
  )

  console.log('\nSettings dialog regression check')
  await cdp.eval(`document.querySelector('.sidebar-settings').click()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.settings-dialog')`), 'settings dialog')
  const settingsText = await cdp.eval(`document.querySelector('.settings-dialog')?.innerText ?? ''`)
  check(
    /General/.test(settingsText) && /Appearance/.test(settingsText) && /Editor/.test(settingsText) && /Model/.test(settingsText),
    'settings dialog keeps its four categories'
  )
  await cdp.eval(`(() => {
    const item = [...document.querySelectorAll('.settings-nav-item')].find((el) => el.textContent.trim() === 'Model')
    item.click()
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.settings-custom-provider, .settings-state')`), 'model panel')
  const modelText = await cdp.eval(`document.querySelector('.settings-pane-body')?.innerText ?? ''`)
  check(/My models/.test(modelText) && /Add model/.test(modelText), 'model panel renders user-added models section')
  await cdp.eval(`document.querySelector('.settings-close').click()`)
  await waitFor(() => cdp.eval(`!document.querySelector('.settings-dialog')`), 'settings dialog closed')

  console.log('\nScreenshot')
  await cdp.screenshot(screenshotPath)
  console.log(`  saved ${homeScreenshotPath}`)
  console.log(`  saved ${screenshotPath}`)

  console.log('\nReload restores state from snapshot')
  await cdp.eval(`location.reload()`)
  await waitFor(() => cdp.eval(`document.readyState === 'complete' && !!document.querySelector('.frame') && document.querySelectorAll('.project-group').length === 2`), 'reloaded app')
  await waitFor(() => cdp.eval(`!!document.querySelector('.composer-card') && document.querySelector('.file-pane-project')?.textContent === 'alpha'`), 'reloaded chat view')
  const reloaded = await cdp.eval(`({
    projects: [...document.querySelectorAll('.project-name')].map((e) => e.textContent),
    sessions: [...document.querySelectorAll('.session-title')].map((e) => e.textContent),
    activeTitle: document.querySelector('.session-row.selected .session-title')?.textContent ?? '',
    files: [...document.querySelectorAll('.file-name')].map((e) => e.textContent),
    project: document.querySelector('.file-pane-project')?.textContent ?? ''
  })`)
  check(reloaded.projects.includes('alpha') && reloaded.projects.includes('beta'), 'reload restores both projects')
  check(reloaded.sessions.includes('Renamed chat'), 'reload restores conversation titles')
  check(reloaded.activeTitle === 'Renamed chat', 'reload restores the selected conversation')
  check(reloaded.files.includes('README.md'), 'reload refreshes the file pane for the active project')
  check(reloaded.project === 'alpha', 'reload restores the active project')

  console.log('\nNarrow window layout')
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 760,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false
  })
  await sleep(200)
  const narrow = await cdp.eval(`({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    filePane: document.querySelector('.file-pane')?.getBoundingClientRect().width ?? 0,
    center: document.querySelector('.center')?.getBoundingClientRect().width ?? 0
  })`)
  check(narrow.scrollWidth <= narrow.innerWidth + 1, `narrow window has no horizontal overflow (${narrow.scrollWidth} <= ${narrow.innerWidth})`)
  check(narrow.center > 150 && narrow.filePane > 100, 'narrow window keeps center and file pane usable')
  await cdp.send('Emulation.clearDeviceMetricsOverride')

  console.log('\nMissing folder degradation in UI')
  fs.rmSync(beta, { recursive: true, force: true })
  await cdp.eval(`(() => {
    const select = [...document.querySelectorAll('.project-select')].find((el) => el.textContent.includes('beta'))
    select.click()
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.project-missing-banner') || !!document.querySelector('.file-pane-error')`), 'missing folder UI')
  const missing = await cdp.eval(`({
    banner: document.querySelector('.project-missing-banner')?.textContent ?? '',
    fileError: document.querySelector('.file-pane-error')?.textContent ?? '',
    badge: document.querySelectorAll('.project-missing-badge').length,
    badgeText: document.querySelector('.project-missing-badge')?.title ?? ''
  })`)
  check(/does not exist|not exist/.test(missing.banner + missing.fileError), 'missing folder shows a readable message')
  check(missing.badge >= 1, 'sidebar marks the missing project')

  const exceptions = cdp.exceptions
  check(exceptions.length === 0, `no uncaught renderer exceptions (${exceptions.join('; ')})`)

  cdp.close()
  console.log(`\nResult: ${passed} passed, ${failed} failed`)
  if (failed > 0) process.exitCode = 1
}

async function cleanup() {
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    try {
      child.kill('SIGTERM')
    } catch {
      // ignore
    }
  }
  await sleep(500)
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    // already gone
  }
  fs.rmSync(tempRoot, { recursive: true, force: true })
}

main()
  .catch((error) => {
    console.error('\nUI smoke crashed:', error)
    console.error('Electron logs:\n' + logs.slice(-2000))
    process.exitCode = 1
  })
  .finally(async () => {
    await cleanup()
  })
