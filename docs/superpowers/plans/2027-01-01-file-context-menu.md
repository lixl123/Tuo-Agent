# 文件面板右键菜单 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 文件面板的每一行支持右键菜单，提供「打开所在目录」「用默认程序打开」「复制绝对路径」「复制相对路径」。

**Architecture:** 渲染进程用 React 在光标处自绘菜单（沿用 Composer 菜单的形态与 `--ds-*` 设计变量）；菜单项通过新增的 `files:*` IPC 通道交给主进程，主进程先用既有的 `resolveInsideRoot` 校验路径，再执行 `shell.showItemInFolder` / `shell.openPath` / `clipboard.writeText`。渲染进程不碰文件系统与剪贴板。

**Tech Stack:** Electron 45（main = ESM，preload = CJS）、electron-vite 6、React 19、TypeScript 5.9（`strict` + `noUnusedLocals`）。

**Spec:** `docs/superpowers/specs/2027-01-01-file-context-menu-design.md`

## Global Constraints

- 路径校验必须复用 `src/main/project-files.ts` 的 `resolveInsideRoot`：拒绝绝对路径、`..` 穿越、指向项目根外的符号链接。
- 渲染进程不引入任何 Node API；剪贴板与系统动作只在 `src/main/index.ts` 执行。
- 视觉只用 `--ds-*` 变量；不写死颜色。菜单外观对齐既有 `.composer-menu`。
- 新文案进 `src/renderer/src/i18n/files.ts`：`en` 为准，`zh` 必须补齐同样的键。
- 严格 TypeScript：`npm run typecheck` 两个 tsconfig 都要干净。
- 不新增第三方依赖。
- IPC 通道命名沿用 `files:*` 前缀。

## Review Focus

- 目录行与文件行的第一项含义不同：文件行是「打开所在目录」（揭示父目录并选中该文件），目录行是「在文件管理器中打开」（打开该目录本身）。
- 指向项目根外的符号链接行也要能右键，但操作必须失败并给出 `outside`，不能打开根外的路径。
- 项目文件夹在磁盘上消失后右键，必须返回 `not_found` 而不是抛异常或弹出错误框。
- 右键一个文件后立刻切换项目，菜单必须关闭，不能把上一个项目的路径发给新项目。
- 菜单靠近屏幕右下角时必须收边，不能被裁掉。
- 「复制相对路径」复制的是项目内相对路径（`src/app.ts`），不是绝对路径。

---

### Task 1: 协议类型与主进程路径解析

**Files:**
- Modify: `src/shared/protocol.ts`（新增 4 个类型）
- Modify: `src/main/project-files.ts`（新增 `resolveProjectEntry`）
- Modify: `src/main/workspace.ts`（新增 `resolveProjectPath` 方法）
- Test: `scripts/verify-projects.mjs`（新增一节）

**Interfaces:**
- Consumes: `resolveInsideRoot(root, relativePath)` → `{ rootReal, targetReal, relative }`（`src/main/project-files.ts:87`，已存在）；`fileErrorCode(error)` → `FileErrorCode`（同文件 `:119`，已存在）。
- Produces:
  - `src/shared/protocol.ts`：`export interface ResolvedFilePath { absolute: string; isDirectory: boolean; relative: string }`
  - `src/shared/protocol.ts`：`export interface FilePathOutcome extends Partial<ResolvedFilePath> { error?: FileErrorCode }`
  - `src/shared/protocol.ts`：`export interface FilePathRequest { projectId: string; path: string }`
  - `src/shared/protocol.ts`：`export interface FilePathResult { ok: boolean; error?: FileErrorCode }`
  - `src/shared/protocol.ts`：`export interface CopyPathRequest extends FilePathRequest { form: 'absolute' | 'relative' }`
  - `src/main/project-files.ts`：`export async function resolveProjectEntry(root: string, relativePath?: string): Promise<ResolvedFilePath>`，失败时抛 `ProjectFileError`。
  - `src/main/workspace.ts`：`async resolveProjectPath(projectId: string, relativePath?: string): Promise<FilePathOutcome>`。

- [ ] **Step 1: 写失败测试**

在 `scripts/verify-projects.mjs` 的 `section('Project file listing and path validation')` 一节结束后（即 `const listingUnknown = await service2.listProjectFiles(...)` 那几行之后、`// File search for the composer's \`@\` mention menu.` 注释之前）插入：

```js
    section('Resolving project paths for the file context menu')

    const readmeReal = fs.realpathSync(path.join(projectFiles, 'README.md'))
    const resolvedReadme = await service2.resolveProjectPath(filesProject.id, 'README.md')
    check(
      resolvedReadme.error === undefined &&
        resolvedReadme.absolute === readmeReal &&
        resolvedReadme.isDirectory === false &&
        resolvedReadme.relative === 'README.md',
      'a file resolves to its absolute path on disk'
    )

    const srcReal = fs.realpathSync(path.join(projectFiles, 'src'))
    const resolvedSrc = await service2.resolveProjectPath(filesProject.id, 'src')
    check(
      resolvedSrc.error === undefined &&
        resolvedSrc.absolute === srcReal &&
        resolvedSrc.isDirectory === true &&
        resolvedSrc.relative === 'src',
      'a directory resolves to its absolute path and is flagged as a directory'
    )

    const resolvedNested = await service2.resolveProjectPath(filesProject.id, 'src/nested/x.txt')
    check(
      resolvedNested.error === undefined &&
        resolvedNested.relative === 'src/nested/x.txt' &&
        resolvedNested.isDirectory === false,
      'nested relative paths resolve'
    )

    for (const badPath of ['..', '../outside', 'src/../../outside', '/etc', outsideDir, 'escape-link', 'src/escape-dir']) {
      const bad = await service2.resolveProjectPath(filesProject.id, badPath)
      check(
        bad.error === 'outside' && bad.absolute === undefined,
        `path "${badPath}" is rejected as outside the project`
      )
    }

    const resolvedMissing = await service2.resolveProjectPath(filesProject.id, 'nope.txt')
    check(
      resolvedMissing.error === 'not_found' && resolvedMissing.absolute === undefined,
      'a missing file returns not_found'
    )
    const resolvedUnknownProject = await service2.resolveProjectPath('missing-project', 'README.md')
    check(
      resolvedUnknownProject.error === 'not_found' && resolvedUnknownProject.absolute === undefined,
      'an unknown project returns not_found'
    )
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node scripts/verify-projects.mjs`
Expected: FAIL，提示 `service2.resolveProjectPath is not a function`（或 `TypeError`）。

- [ ] **Step 3: 在 `src/shared/protocol.ts` 加类型**

紧跟 `FileSearchResult` 之后（`:351` 附近）插入：

```ts
/** A project path resolved to a concrete location on disk. */
export interface ResolvedFilePath {
  /** Absolute path on disk. */
  absolute: string
  /** True when the path points at a directory. */
  isDirectory: boolean
  /** Path relative to the project root, using `/` separators. */
  relative: string
}

/** Outcome of resolving a project path; `error` is set when it failed. */
export interface FilePathOutcome extends Partial<ResolvedFilePath> {
  error?: FileErrorCode
}

/** A path inside a project, addressed by its relative path. */
export interface FilePathRequest {
  projectId: string
  /** Path relative to the project root, using `/` separators. */
  path: string
}

/** Result of a main-process file action. */
export interface FilePathResult {
  /** True when the action succeeded. */
  ok: boolean
  /** Present when the action failed. */
  error?: FileErrorCode
}

/** Copy a project path to the clipboard, absolute or relative. */
export interface CopyPathRequest extends FilePathRequest {
  /** `absolute` = full path on disk, `relative` = path inside the project. */
  form: 'absolute' | 'relative'
}
```

- [ ] **Step 4: 在 `src/main/project-files.ts` 实现 `resolveProjectEntry`**

改 import 行（`:3`）为：

```ts
import type { FileErrorCode, FileNode, ResolvedFilePath } from '../shared/protocol.js'
```

在 `fileErrorCode` 函数之后（`:126` 之后）插入：

```ts
/**
 * Resolve a relative path inside a project root to an absolute location on
 * disk. The path is validated the same way directory listings are, so
 * absolute paths, `..` traversal and escaping symlinks are rejected. The
 * returned absolute path is the real path, which keeps `/tmp` and
 * `/private/tmp` style differences out of the caller's way.
 */
export async function resolveProjectEntry(
  root: string,
  relativePath = ''
): Promise<ResolvedFilePath> {
  const target = await resolveInsideRoot(root, relativePath)
  let stats
  try {
    stats = await fs.stat(target.targetReal)
  } catch (error) {
    throw mapFsError(error)
  }
  return {
    absolute: target.targetReal,
    isDirectory: stats.isDirectory(),
    relative: target.relative
  }
}
```

- [ ] **Step 5: 在 `src/main/workspace.ts` 实现 `resolveProjectPath`**

改 import 行（`:28`）为：

```ts
import { fileErrorCode, listProjectDirectory, resolveProjectEntry, searchProjectFiles } from './project-files.js'
```

在 `searchProjectFiles` 方法之后（`:545` 之后）插入：

```ts
  /**
   * Resolve a project-relative path to an absolute location on disk. Used by
   * the file pane's context menu, so every path is validated the same way
   * directory listings are.
   */
  async resolveProjectPath(projectId: string, relativePath = ''): Promise<FilePathOutcome> {
    const project = projectId ? this.projects.get(projectId) : undefined
    if (!project) {
      return { error: 'not_found' }
    }
    try {
      const resolved = await resolveProjectEntry(project.path, relativePath)
      return {
        absolute: resolved.absolute,
        isDirectory: resolved.isDirectory,
        relative: resolved.relative
      }
    } catch (error) {
      return { error: fileErrorCode(error) }
    }
  }
```

并在同文件的类型 import 中加入 `FilePathOutcome`（该文件已从 `../shared/protocol.js` import 多个类型，按现有字母序插入 `type FilePathOutcome`）。

- [ ] **Step 6: 运行测试确认通过**

Run: `node scripts/verify-projects.mjs`
Expected: PASS，新的一节全部 `ok`，无 `FAIL`。

- [ ] **Step 7: 提交**

```bash
git add src/shared/protocol.ts src/main/project-files.ts src/main/workspace.ts scripts/verify-projects.mjs
git commit -m "feat: resolve project paths for the file context menu"
```

---

### Task 2: 主进程动作与 preload 桥

**Files:**
- Modify: `src/shared/protocol.ts`（IPC 通道名 + `AgentBridge` 方法）
- Modify: `src/main/index.ts`（3 个 `ipcMain.handle`）
- Modify: `src/preload/index.ts`（3 个桥方法）

**Interfaces:**
- Consumes: `workspace.resolveProjectPath(projectId, relativePath)` → `Promise<FilePathOutcome>`（Task 1）；`shell`、`clipboard`（`electron`，`src/main/index.ts:1` 已 import）。
- Produces:
  - `IPC.showInFolder: 'files:show-in-folder'`
  - `IPC.openWithDefault: 'files:open-with-default'`
  - `IPC.copyPath: 'files:copy-path'`
  - `AgentBridge.showInFolder(request: FilePathRequest): Promise<FilePathResult>`
  - `AgentBridge.openWithDefault(request: FilePathRequest): Promise<FilePathResult>`
  - `AgentBridge.copyPath(request: CopyPathRequest): Promise<FilePathResult>`

- [ ] **Step 1: 写失败测试**

在 `scripts/verify-projects.mjs` 的 Task 1 新增一节**之后**插入一段静态检查，确认三个通道在协议、preload 与主进程里都存在且名字一致：

```js
    section('File context menu IPC surface')

    const protocolSource = fs.readFileSync(path.join(repoRoot, 'src/shared/protocol.ts'), 'utf8')
    const preloadSource = fs.readFileSync(path.join(repoRoot, 'src/preload/index.ts'), 'utf8')
    const mainSource = fs.readFileSync(path.join(repoRoot, 'src/main/index.ts'), 'utf8')
    check(
      protocolSource.includes("showInFolder: 'files:show-in-folder'") &&
        protocolSource.includes("openWithDefault: 'files:open-with-default'") &&
        protocolSource.includes("copyPath: 'files:copy-path'"),
      'the file context menu channels are declared in the protocol'
    )
    check(
      preloadSource.includes('showInFolder(request: FilePathRequest)') &&
        preloadSource.includes('openWithDefault(request: FilePathRequest)') &&
        preloadSource.includes('copyPath(request: CopyPathRequest)'),
      'the preload bridge exposes the file context menu methods'
    )
    check(
      mainSource.includes('IPC.showInFolder') &&
        mainSource.includes('IPC.openWithDefault') &&
        mainSource.includes('IPC.copyPath') &&
        mainSource.includes('shell.showItemInFolder') &&
        mainSource.includes('shell.openPath') &&
        mainSource.includes('clipboard.writeText'),
      'the main process handles the file context menu actions'
    )
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node scripts/verify-projects.mjs`
Expected: FAIL，三条新检查均为 `FAIL`。

- [ ] **Step 3: 在 `src/shared/protocol.ts` 声明通道与桥方法**

在 `IPC` 对象里，紧跟 `searchProjectFiles: 'files:search',` 之后插入：

```ts
  showInFolder: 'files:show-in-folder',
  openWithDefault: 'files:open-with-default',
  copyPath: 'files:copy-path',
```

在 `AgentBridge` 里，紧跟 `searchProjectFiles(request: FileSearchRequest): Promise<FileSearchResult>` 之后插入：

```ts
  /** Reveal a file in the OS file manager, or open a directory. */
  showInFolder(request: FilePathRequest): Promise<FilePathResult>
  /** Open a file with the OS default application. */
  openWithDefault(request: FilePathRequest): Promise<FilePathResult>
  /** Copy a project path (absolute or relative) to the clipboard. */
  copyPath(request: CopyPathRequest): Promise<FilePathResult>
```

- [ ] **Step 4: 在 `src/main/index.ts` 加三个 handler**（已被 spec v1.1 取代）

代码没有把这三个 handler 写死在 `src/main/index.ts`，而是委托给新的 `src/main/file-actions.ts`：主进程只做 IPC 接线，把 `workspace`、`shell`、`clipboard` 注入给 `file-actions.ts` 的 `showInFolder` / `openWithDefault` / `copyPath`，「文件揭示 / 目录打开」这类分支决策才能被无头测试验证。下面这段是最初的写法，保留作对照：

在 `ipcMain.handle(IPC.searchProjectFiles, ...)` 之后（`:179` 附近）插入：

```ts
  ipcMain.handle(IPC.showInFolder, async (_event, request: FilePathRequest) => {
    const resolved = await workspace.resolveProjectPath(request?.projectId, request?.path ?? '')
    if (resolved.error || !resolved.absolute) {
      return { ok: false, error: resolved.error ?? 'not_found' }
    }
    if (resolved.isDirectory) {
      await shell.openPath(resolved.absolute)
    } else {
      shell.showItemInFolder(resolved.absolute)
    }
    return { ok: true }
  })

  ipcMain.handle(IPC.openWithDefault, async (_event, request: FilePathRequest) => {
    const resolved = await workspace.resolveProjectPath(request?.projectId, request?.path ?? '')
    if (resolved.error || !resolved.absolute) {
      return { ok: false, error: resolved.error ?? 'not_found' }
    }
    const failure = await shell.openPath(resolved.absolute)
    if (failure) return { ok: false, error: 'unreadable' }
    return { ok: true }
  })

  ipcMain.handle(IPC.copyPath, async (_event, request: CopyPathRequest) => {
    const resolved = await workspace.resolveProjectPath(request?.projectId, request?.path ?? '')
    if (resolved.error || !resolved.relative) {
      return { ok: false, error: resolved.error ?? 'not_found' }
    }
    clipboard.writeText(request?.form === 'relative' ? resolved.relative : resolved.absolute ?? '')
    return { ok: true }
  })
```

并把 `FilePathRequest`、`CopyPathRequest` 加进该文件从 `../shared/protocol.js` 的类型 import 列表（按现有字母序：`FileListRequest`、`FilePathRequest`、`FileSearchRequest`、`CopyPathRequest`——`CopyPathRequest` 排在 `FileListRequest` 之前）。

- [ ] **Step 5: 在 `src/preload/index.ts` 加三个桥方法**

在 `searchProjectFiles` 桥方法之后（`:59` 附近）插入：

```ts
  showInFolder(request: FilePathRequest): Promise<FilePathResult> {
    return ipcRenderer.invoke(IPC.showInFolder, request)
  },
  openWithDefault(request: FilePathRequest): Promise<FilePathResult> {
    return ipcRenderer.invoke(IPC.openWithDefault, request)
  },
  copyPath(request: CopyPathRequest): Promise<FilePathResult> {
    return ipcRenderer.invoke(IPC.copyPath, request)
  },
```

并把 `type CopyPathRequest`、`type FilePathRequest`、`type FilePathResult` 加进该文件从 `../shared/protocol.js` 的 import 列表（按现有字母序插入）。

- [ ] **Step 6: 运行测试与类型检查确认通过**

Run: `node scripts/verify-projects.mjs`
Expected: PASS，新一节三条全 `ok`。

Run: `npm run typecheck`
Expected: 无输出、退出码 0。

- [ ] **Step 7: 提交**

```bash
git add src/shared/protocol.ts src/main/index.ts src/preload/index.ts scripts/verify-projects.mjs
git commit -m "feat: add file context menu IPC handlers and bridge"
```

---

### Task 3: 渲染层右键菜单

**Files:**
- Create: `src/renderer/src/components/FileContextMenu.tsx`
- Modify: `src/renderer/src/components/FilePane.tsx`
- Modify: `src/renderer/src/i18n/files.ts`
- Modify: `src/renderer/src/styles.css`
- Test: `scripts/verify-ui.mjs`

**Interfaces:**
- Consumes: `window.agent.showInFolder/openWithDefault/copyPath`（Task 2）；`FileNode`（`src/shared/protocol.ts:301`）；`useNamespace(fileStrings)`（`src/renderer/src/i18n/index.tsx:78`）。
- Produces:
  - `src/renderer/src/components/FileContextMenu.tsx`：`export interface FileContextMenuProps { projectId: string; node: FileNode; position: { x: number; y: number }; onClose: () => void }`
  - `src/renderer/src/i18n/files.ts` 新键：`menu.title`、`menu.reveal`、`menu.openFolder`、`menu.openDefault`、`menu.copyAbsolute`、`menu.copyRelative`。
  - CSS 类名：`.file-context-menu`、`.file-context-menu-title`、`.file-context-menu-item`、`.file-context-menu-item.selected`。

- [ ] **Step 1: 写失败测试**

先把 `scripts/verify-ui.mjs` 顶部的 import 改成 `import { execFileSync, spawn } from 'node:child_process'`（剪贴板断言要用 `pbpaste`）。

然后在 `scripts/verify-ui.mjs` 的 `console.log('\nRefresh and collapse file pane')` 之前（即 `check(/B/.test(treeState.appMeta) ...)` 那行之后）插入：

```js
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
```

再补一处「换项目后菜单关闭」的断言，分两处插入 `scripts/verify-ui.mjs`：

第一处，在 `console.log('\nSecond project and session switching')` 那一节里，`check(betaState.fileNames.includes('notes.txt') && ...)` 之后、既有的「切回 alpha」那段点击代码之前，插入：

```js
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('notes.txt'))
    const rect = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 4 }))
  })()`)
  await waitFor(() => cdp.eval(`!!document.querySelector('.file-context-menu')`), 'context menu opens in beta')
```

第二处，在既有的 `await waitFor(() => cdp.eval(`[...document.querySelectorAll('.file-name')].some((e) => e.textContent === 'README.md')`), 'alpha files reloaded')` 之后插入：

```js
  await waitFor(() => cdp.eval(`!document.querySelector('.file-context-menu')`), 'the context menu closes when the project changes')
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run build && node scripts/verify-ui.mjs`
Expected: FAIL，`timed out waiting for context menu opens`（菜单还不存在）。

- [ ] **Step 3: 在 `src/renderer/src/i18n/files.ts` 加文案**

在 `en` 里，紧跟 `'countOne': '1 item',` 之后插入：

```ts
  'menu.title': 'File actions',
  'menu.reveal': 'Open Containing Folder',
  'menu.openFolder': 'Open in File Manager',
  'menu.openDefault': 'Open with Default App',
  'menu.copyAbsolute': 'Copy Absolute Path',
  'menu.copyRelative': 'Copy Relative Path',
```

在 `zh` 里，紧跟 `'countOne': '1 项',` 之后插入：

```ts
  'menu.title': '文件操作',
  'menu.reveal': '打开所在目录',
  'menu.openFolder': '在文件管理器中打开',
  'menu.openDefault': '用默认程序打开',
  'menu.copyAbsolute': '复制绝对路径',
  'menu.copyRelative': '复制相对路径',
```

- [ ] **Step 4: 新建 `src/renderer/src/components/FileContextMenu.tsx`**（滚动监听的写法已被取代）

代码里滚动监听这样找滚动容器：`menuRef.current?.closest('.file-pane')?.querySelector('.file-pane-body')`。下面这段用的 `closest('.file-pane-body')` 永远匹配不到——菜单是滚动容器的兄弟节点，不是它的后代。

内容：

```tsx
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FileNode } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'

export interface FileContextMenuProps {
  projectId: string
  node: FileNode
  /** Where the menu should appear, in viewport coordinates. */
  position: { x: number; y: number }
  onClose: () => void
}

interface MenuItem {
  id: string
  label: string
  run: () => void
}

/**
 * The right-click menu of one file pane row. It is drawn by the renderer so
 * it can follow the app theme and the UI language; every action itself is
 * executed by the main process, which validates the path first.
 */
export function FileContextMenu(props: FileContextMenuProps): React.JSX.Element {
  const { projectId, node, position, onClose } = props
  const t = useNamespace(fileStrings)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [coords, setCoords] = useState(position)
  const [activeIndex, setActiveIndex] = useState(-1)

  const items: MenuItem[] = useMemo(() => {
    const list: MenuItem[] = []
    if (node.kind === 'file') {
      list.push({
        id: 'reveal',
        label: t('menu.reveal'),
        run: () => void window.agent.showInFolder({ projectId, path: node.path })
      })
      list.push({
        id: 'openDefault',
        label: t('menu.openDefault'),
        run: () => void window.agent.openWithDefault({ projectId, path: node.path })
      })
    } else {
      list.push({
        id: 'openFolder',
        label: t('menu.openFolder'),
        run: () => void window.agent.showInFolder({ projectId, path: node.path })
      })
    }
    list.push({
      id: 'copyAbsolute',
      label: t('menu.copyAbsolute'),
      run: () => void window.agent.copyPath({ projectId, path: node.path, form: 'absolute' })
    })
    list.push({
      id: 'copyRelative',
      label: t('menu.copyRelative'),
      run: () => void window.agent.copyPath({ projectId, path: node.path, form: 'relative' })
    })
    return list
  }, [projectId, node.kind, node.path, t])

  // Keep the menu inside the viewport when it is opened near an edge.
  useLayoutEffect(() => {
    const element = menuRef.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    setCoords({
      x: Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8)),
      y: Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8))
    })
  }, [position])

  // Close on Escape, on a click outside the menu, on scroll and on blur. The
  // key handler runs in the capture phase and stops the event, so the
  // composer does not also react to the arrow keys while the menu is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((index) => (index + 1) % items.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        setActiveIndex((index) => (index - 1 + items.length) % items.length)
        return
      }
      if (event.key === 'Enter' && activeIndex >= 0) {
        event.preventDefault()
        event.stopPropagation()
        items[activeIndex]?.run()
        onClose()
      }
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) onClose()
    }
    const onBlur = (): void => onClose()
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [items, activeIndex, onClose])

  // Scroll inside the file pane moves the row under the menu, so close it.
  useEffect(() => {
    const scroller = menuRef.current?.closest('.file-pane-body')
    if (!scroller) return
    scroller.addEventListener('scroll', onClose)
    return () => scroller.removeEventListener('scroll', onClose)
  }, [onClose])

  return (
    <div
      className="file-context-menu"
      ref={menuRef}
      role="menu"
      aria-label={t('menu.title')}
      style={{ left: `${coords.x}px`, top: `${coords.y}px` }}
    >
      <div className="file-context-menu-title">{node.name}</div>
      {items.map((item, index) => (
        <button
          type="button"
          key={item.id}
          role="menuitem"
          className={`file-context-menu-item ${index === activeIndex ? 'selected' : ''}`}
          onClick={() => {
            item.run()
            onClose()
          }}
          onMouseEnter={() => setActiveIndex(index)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
```

- [ ] **Step 5: 在 `src/renderer/src/styles.css` 加样式**（已被 spec v1.1 取代）

样式没有写进 `src/renderer/src/styles.css`，而是单独放在 `src/renderer/src/components/FileContextMenu.css`，由组件自己 `import './FileContextMenu.css'`，跟 `ImageAttachments.css`、`SettingsDialog.css` 同一套约定。下面这段是最初的写法，保留作对照：

在 `.file-row` 那一段（`:2164`）之前插入：

```css
.file-context-menu {
  position: fixed;
  z-index: 60;
  min-width: 180px;
  padding: 4px;
  border: 0.5px solid var(--ds-border-l2);
  border-radius: var(--ds-radius-lg);
  background: var(--ds-bg-menu);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  user-select: none;
}

.file-context-menu-title {
  overflow: hidden;
  padding: 6px 8px;
  border-bottom: 0.5px solid var(--ds-border-l1);
  color: var(--ds-label-caption);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-context-menu-item {
  display: block;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--ds-radius-md);
  background: transparent;
  color: var(--ds-label-secondary);
  cursor: pointer;
  font-family: inherit;
  font-size: 12.5px;
  text-align: left;
}

.file-context-menu-item:hover,
.file-context-menu-item.selected {
  background: var(--ds-brand-soft);
  color: var(--ds-label-primary);
}
```

- [ ] **Step 6: 在 `src/renderer/src/components/FilePane.tsx` 接入右键**

改 import 区（`:1-5`）为：

```tsx
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FileErrorCode, FileNode, Project } from '../../../shared/protocol.js'
import { useNamespace } from '../i18n/index.js'
import { fileStrings } from '../i18n/files.js'
import { FileContextMenu } from './FileContextMenu.js'
import { FileTypeIcon } from './FileTypeIcon.js'
```

在组件内，`const [expanded, setExpanded] = useState<Set<string>>(new Set())` 之后加：

```tsx
  const [menu, setMenu] = useState<{ node: FileNode; x: number; y: number } | null>(null)
```

并在 `toggleDir` 之后加：

```tsx
  const openMenu = useCallback((node: FileNode, event: React.MouseEvent): void => {
    event.preventDefault()
    setMenu({ node, x: event.clientX, y: event.clientY })
  }, [])
```

在「Reload whenever the current project changes」那个 `useEffect` 之后加：

```tsx
  // A menu that stays open across a project switch would point at the old
  // project, so close it when the project changes.
  useEffect(() => {
    setMenu(null)
  }, [projectId])
```

在目录行的 `<button>`（`:179`）上加 `onContextMenu={(event) => openMenu(node, event)}`；在文件行的 `<div>`（`:249`）上加 `onContextMenu={(event) => openMenu(node, event)}`。

在 `</aside>` 之前（`:342` 附近）渲染菜单：

```tsx
      {menu && project ? (
        <FileContextMenu
          projectId={project.id}
          node={menu.node}
          position={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
        />
      ) : null}
```

- [ ] **Step 7: 运行测试确认通过**

Run: `npm run typecheck`
Expected: 无输出、退出码 0。

Run: `npm run build && node scripts/verify-ui.mjs`
Expected: PASS，`File context menu` 一节所有 `ok` 全绿。

- [ ] **Step 8: 提交**

```bash
git add src/renderer/src/components/FileContextMenu.tsx src/renderer/src/components/FilePane.tsx src/renderer/src/i18n/files.ts src/renderer/src/styles.css scripts/verify-ui.mjs
git commit -m "feat: file pane context menu with open in file manager and copy path"
```

---

### Task 4: 文档与整体验证

**Files:**
- Modify: `AGENTS.md`（架构说明与状态清单）

**Interfaces:**
- Consumes: 无新接口。

- [ ] **Step 1: 更新 `AGENTS.md`**

在「### Projects, conversations and the file pane」一节末尾追加一段：

```markdown
- Right-clicking a file or folder row opens a themed context menu (renderer-drawn,
  `files:show-in-folder` / `files:open-with-default` / `files:copy-path`): open the
  containing folder, open the file with the default app, copy the absolute or the
  project-relative path. The main process resolves every path with the same
  `resolveInsideRoot` rules as the listing, so nothing outside the project can be opened.
```

在「## Current state / next steps」的 `Done:` 段落末尾，把

```
right-hand lazily loaded file pane with path validation.
```

改成

```
right-hand lazily loaded file pane with path validation, file pane context menu
(open containing folder, open with default app, copy path).
```

- [ ] **Step 2: 跑全部验证**

Run: `npm run typecheck`
Expected: 无输出、退出码 0。

Run: `node scripts/verify-projects.mjs`
Expected: 全绿，无 `FAIL`。

Run: `npm run build && node scripts/verify-ui.mjs`
Expected: 全绿，无 `FAIL`。

- [ ] **Step 3: 提交**

```bash
git add AGENTS.md
git commit -m "docs: describe the file pane context menu"
```
