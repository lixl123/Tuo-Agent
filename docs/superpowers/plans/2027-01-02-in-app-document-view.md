# 应用内文档视图 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 双击项目里的常见文本文件（`.md` `.markdown` `.txt` `.json` `.yml` `.yaml` `.toml`）时，右侧文件栏原地切换成文档视图：`.md` 默认渲染、可切源码，改动自动保存回磁盘，磁盘被外部改动时阻止写入并提示。

**Architecture:** 渲染进程用 CodeMirror 6 做源码编辑、markdown-it 做渲染，两者都在右侧文件栏内；文件读写全部走新增的 `files:read` / `files:write` / `files:read-image` IPC，主进程复用 `resolveInsideRoot` 的路径校验，主进程模块 `document-io.ts` 负责解码、BOM/行尾保真、原子写与冲突判定。渲染层的纯逻辑（扩展名判定、markdown 渲染与类名映射、自动保存状态机）拆成三个独立模块，用无头脚本验证。

**Tech Stack:** Electron 45（main = ESM，preload = CJS）、electron-vite 6、React 19、TypeScript 5.9（`strict` + `noUnusedLocals`）、CodeMirror 6（`codemirror` + `@codemirror/lang-markdown` / `lang-json` / `lang-yaml`）、markdown-it 15。

**Spec:** `docs/superpowers/specs/2027-01-02-in-app-document-view-design.md`

## Global Constraints

- 路径校验必须复用 `src/main/project-files.ts` 的 `resolveInsideRoot`（经 `resolveProjectEntry`）：拒绝绝对路径、`..` 穿越、指向项目根外的符号链接。**写盘前必须重新校验**，不信任渲染层缓存的路径。
- 渲染进程是沙箱的：不碰 fs、不碰任何 Node API。文件读写只经 `src/main/index.ts` 的 IPC，类型声明在 `src/shared/protocol.ts`。
- 新 IPC 通道沿用 `files:*` 前缀：`files:read`、`files:write`、`files:read-image`。
- 视觉只用 `--ds-*` 变量，不写死颜色。CodeMirror 的主题也用 `var(--ds-*)`，不引主题包。
- 文案进 `src/renderer/src/i18n/files.ts`：`en` 为准，`zh` 必须补齐同样的键。
- 严格 TypeScript：`npm run typecheck` 两个 tsconfig 都要干净。
- 新依赖只有 `codemirror`、`@codemirror/lang-markdown`、`@codemirror/lang-json`、`@codemirror/lang-yaml`、`markdown-it`，全部 MIT。不装 `@types/markdown-it`（markdown-it 15 自带类型）。不装 `@uiw/react-codemirror`、`monaco-editor`、`marked`、`dompurify`、`highlight.js`。
- 现有 `src/renderer/src/components/Markdown.tsx`（聊天消息用的轻量渲染器）**不动**，文档渲染另用 markdown-it。
- 现有 `.md-*` CSS 类名不动，markdown-it 通过 renderer 规则直接挂上这些类名。
- mtime 比较统一用 `new Date(Math.trunc(mtimeMs)).toISOString()`（毫秒精度），读、写、比较三处一致。
- 文档模式下文件面板宽度上限 720 px，文件树模式仍是 480 px；CSS 的 `38vw` 封顶在文档模式要放开。

## Review Focus

- **agent 在文档打开期间改了同一个文件**：保存必须报冲突并给出「重新加载 / 覆盖」，绝不能把 agent 的改动覆盖掉。（Task 1 冲突用例 + Task 7 UI 用例）
- **文件是 CRLF 行尾或带 UTF-8 BOM**：自动保存写回后行尾与 BOM 必须原样保留，不能整文件改成 LF 或吃掉 BOM。（Task 1 用例）
- **文件不是合法 UTF-8，或超过 2 MB**：只能只读打开，绝不能把 U+FFFD 或截断内容写回磁盘。（Task 1 用例）
- **切换文件 / 切换项目 / 关闭面板时还有未保存的编辑**：必须先落盘，不能静默丢掉。（Task 3 状态机用例 + Task 7 UI 用例）
- **md 里的相对路径图片**：基准是 md 文件所在目录，不是项目根。（Task 7 UI 用例）
- **渲染态里点链接**：不能让窗口导航走；只放行 `http:` `https:` `mailto:`。（Task 2 主进程白名单 + Task 7 UI 用例）
- **面板宽度**：文档模式能拖到 720 px，文件树模式仍 ≤ 480 px；CSS 的 `38vw` 封顶不能挡住文档模式。（Task 6 UI 用例）

---

### Task 1: 协议类型与主进程文档读写模块

**Files:**
- Modify: `src/shared/protocol.ts`（新增 5 个类型、3 个 IPC 通道、3 个桥方法）
- Create: `src/main/document-io.ts`
- Modify: `src/main/workspace.ts`（新增 3 个方法）
- Test: `scripts/verify-projects.mjs`（`buildModules` 增加编译目标；新增一节 `Document read and write`）

**Interfaces:**
- Consumes: `resolveProjectEntry(root, relativePath)` → `Promise<ResolvedFilePath>`（`src/main/project-files.ts:134`，已存在）；`fileErrorCode(error)` → `FileErrorCode`（同文件 `:119`，已存在）；`ProjectFileError`（同文件 `:24`，已存在）。
- Produces:
  - `src/shared/protocol.ts`：`export interface FileReadRequest { projectId: string; path: string }`
  - `src/shared/protocol.ts`：`export interface FileReadResult { ok: boolean; text?: string; size?: number; modifiedAt?: string; bom?: boolean; eol?: '\n' | '\r\n'; tooLarge?: boolean; notUtf8?: boolean; error?: FileErrorCode }`
  - `src/shared/protocol.ts`：`export interface FileWriteRequest { projectId: string; path: string; text: string; expectedModifiedAt?: string; expectedSize?: number; bom?: boolean; eol?: '\n' | '\r\n' }`
  - `src/shared/protocol.ts`：`export interface FileWriteResult { ok: boolean; error?: FileErrorCode; conflict?: boolean; modifiedAt?: string; size?: number }`
  - `src/shared/protocol.ts`：`export interface FileImageRequest { projectId: string; path: string }`
  - `src/shared/protocol.ts`：`export interface FileImageResult { ok: boolean; dataUrl?: string; error?: FileErrorCode }`
  - `src/shared/protocol.ts`：`IPC.readProjectFile: 'files:read'`、`IPC.writeProjectFile: 'files:write'`、`IPC.readProjectImage: 'files:read-image'`
  - `src/main/document-io.ts`：`export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024`、`export const MAX_IMAGE_BYTES = 1024 * 1024`
  - `src/main/document-io.ts`：`export function normalizeMtime(mtimeMs: number): string`
  - `src/main/document-io.ts`：`export async function readProjectDocument(root: string, relativePath: string): Promise<FileReadResult>`
  - `src/main/document-io.ts`：`export async function writeProjectDocument(root: string, request: FileWriteRequest): Promise<FileWriteResult>`
  - `src/main/document-io.ts`：`export async function readProjectImage(root: string, relativePath: string): Promise<FileImageResult>`
  - `src/main/workspace.ts`：`async readProjectDocument(projectId: string, relativePath: string): Promise<FileReadResult>`、`async writeProjectDocument(projectId: string, request: FileWriteRequest): Promise<FileWriteResult>`、`async readProjectImage(projectId: string, relativePath: string): Promise<FileImageResult>`

- [ ] **Step 1: 写失败测试**

在 `scripts/verify-projects.mjs` 的 `buildModules(outDir)` 的 `args` 数组里，紧跟 `path.join(repoRoot, 'src/main/file-actions.ts'),` 之后加一行：

```js
    path.join(repoRoot, 'src/main/document-io.ts'),
```

然后在 `section('Resolving project paths for the file context menu')` 这一节**之前**插入新的一节（新建一个独立项目目录，别复用 `files-project`）：

```js
    section('Document read and write')

    const docProject = path.join(tempRoot, 'doc-project')
    fs.mkdirSync(path.join(docProject, 'docs'), { recursive: true })
    fs.writeFileSync(path.join(docProject, 'plain.md'), '# Title\n\nBody text.\n')
    fs.writeFileSync(path.join(docProject, 'docs', 'crlf.md'), 'a\r\nb\r\n')
    fs.writeFileSync(path.join(docProject, 'bom.md'), '﻿# BOM\n')
    fs.writeFileSync(path.join(docProject, 'binary.md'), Buffer.from([0xff, 0xfe, 0x00, 0x01]))
    fs.writeFileSync(path.join(docProject, 'huge.md'), 'x'.repeat(3 * 1024 * 1024))
    fs.writeFileSync(path.join(docProject, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    fs.writeFileSync(path.join(docProject, 'twice.md'), 'one\n')
    fs.mkdirSync(path.join(docProject, 'folder.png'), { recursive: true })
    fs.chmodSync(path.join(docProject, 'plain.md'), 0o600)

    await service2.addProject(docProject)
    const docProjectId = (await service2.getSnapshot()).projects.find((p) => p.path === docProject).id

    const readPlain = await service2.readProjectDocument(docProjectId, 'plain.md')
    check(readPlain.ok && readPlain.text === '# Title\n\nBody text.\n', 'a markdown file reads back verbatim')
    check(readPlain.size === 20 && typeof readPlain.modifiedAt === 'string', 'the read result carries size and mtime')
    check(readPlain.eol === '\n' && readPlain.bom === false, 'a unix file reports LF and no BOM')

    const readCrlf = await service2.readProjectDocument(docProjectId, 'docs/crlf.md')
    check(readCrlf.eol === '\r\n', 'a CRLF file reports CRLF as its line ending')

    const readBom = await service2.readProjectDocument(docProjectId, 'bom.md')
    check(readBom.bom === true && readBom.text === '# BOM\n', 'a BOM file reports the BOM and strips it from the text')

    const readBinary = await service2.readProjectDocument(docProjectId, 'binary.md')
    check(readBinary.notUtf8 === true && readBinary.text === undefined, 'a non-UTF-8 file is reported, not decoded')

    const readHuge = await service2.readProjectDocument(docProjectId, 'huge.md')
    check(readHuge.tooLarge === true && readHuge.text === undefined, 'a file over 2 MB is refused')

    const readOutside = await service2.readProjectDocument(docProjectId, '../outside.md')
    check(readOutside.ok === false && readOutside.error === 'outside', 'reading outside the project is refused')
    const readMissing = await service2.readProjectDocument(docProjectId, 'nope.md')
    check(readMissing.ok === false && readMissing.error === 'not_found', 'reading a missing file reports not_found')

    const writePlain = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'plain.md',
      text: '# New\n',
      expectedModifiedAt: readPlain.modifiedAt,
      expectedSize: readPlain.size
    })
    check(writePlain.ok && fs.readFileSync(path.join(docProject, 'plain.md'), 'utf8') === '# New\n', 'a write with the current mtime lands on disk')

    const staleWrite = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'plain.md',
      text: '# Stale\n',
      expectedModifiedAt: readPlain.modifiedAt,
      expectedSize: readPlain.size
    })
    check(staleWrite.conflict === true && fs.readFileSync(path.join(docProject, 'plain.md'), 'utf8') === '# New\n', 'a write with a stale mtime is refused and the file is untouched')

    const staleSizeWrite = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'plain.md',
      text: '# Stale\n',
      expectedModifiedAt: writePlain.modifiedAt,
      expectedSize: 999999
    })
    check(staleSizeWrite.conflict === true, 'a write with a stale size is refused')

    const writeCrlf = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'docs/crlf.md',
      text: 'x\ny\n',
      expectedModifiedAt: readCrlf.modifiedAt,
      expectedSize: readCrlf.size,
      eol: '\r\n'
    })
    check(writeCrlf.ok && fs.readFileSync(path.join(docProject, 'docs', 'crlf.md'), 'utf8') === 'x\r\ny\r\n', 'a write keeps the CRLF line endings')

    const writeBom = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'bom.md',
      text: '# New BOM\n',
      expectedModifiedAt: readBom.modifiedAt,
      expectedSize: readBom.size,
      bom: true
    })
    const bomBytes = fs.readFileSync(path.join(docProject, 'bom.md'))
    check(writeBom.ok && bomBytes[0] === 0xef && bomBytes[1] === 0xbb && bomBytes[2] === 0xbf, 'a write keeps the UTF-8 BOM')

    const plainMode = fs.statSync(path.join(docProject, 'plain.md')).mode & 0o777
    check(plainMode === 0o600, 'a write keeps the file permission bits')

    // 两次连续保存：第二次用第一次写回结果里的 size。
    const readTwice = await service2.readProjectDocument(docProjectId, 'twice.md')
    const saveTwiceOne = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'twice.md',
      text: 'two\n',
      expectedModifiedAt: readTwice.modifiedAt,
      expectedSize: readTwice.size
    })
    const saveTwiceTwo = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'twice.md',
      text: 'three\n',
      expectedModifiedAt: saveTwiceOne.modifiedAt,
      expectedSize: saveTwiceOne.size
    })
    check(
      saveTwiceOne.ok === true && saveTwiceOne.size === 4 &&
        saveTwiceTwo.ok === true && saveTwiceTwo.conflict !== true,
      'two saves in a row succeed when the second uses the size the first write reported'
    )

    const writeDirectory = await service2.writeProjectDocument(docProjectId, {
      projectId: docProjectId,
      path: 'folder.png',
      text: 'x'
    })
    check(writeDirectory.ok === false && writeDirectory.error === 'not_directory', 'writing to a directory is refused')

    const image = await service2.readProjectImage(docProjectId, 'logo.png')
    check(image.ok && image.dataUrl?.startsWith('data:image/png;base64,'), 'an image reads back as a data URL')
    const notImage = await service2.readProjectImage(docProjectId, 'plain.md')
    check(notImage.ok === false, 'a non-image file is not served as an image')
    const imageDirectory = await service2.readProjectImage(docProjectId, 'folder.png')
    check(imageDirectory.ok === false && imageDirectory.error === 'not_directory', 'a directory is not served as an image')
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node scripts/verify-projects.mjs`
Expected: FAIL —— `service2.readProjectDocument is not a function`（新方法还不存在）。

- [ ] **Step 3: 在 `src/shared/protocol.ts` 加类型与通道**

在 `CopyPathRequest` 之后追加上面 Interfaces 里列的 5 个接口（`FileReadRequest`、`FileReadResult`、`FileWriteRequest`、`FileWriteResult`、`FileImageRequest`、`FileImageResult` —— 共 6 个，注释风格与既有类型一致，中文注释写「读一个项目内文本文件的结果」这类即可）。

`IPC` 对象里，在 `copyPath: 'files:copy-path',` 之后加：

```ts
  readProjectFile: 'files:read',
  writeProjectFile: 'files:write',
  readProjectImage: 'files:read-image',
```

`AgentBridge` 接口里同样位置加三个方法签名：

```ts
  readProjectFile(request: FileReadRequest): Promise<FileReadResult>
  writeProjectFile(request: FileWriteRequest): Promise<FileWriteResult>
  readProjectImage(request: FileImageRequest): Promise<FileImageResult>
```

- [ ] **Step 4: 新建 `src/main/document-io.ts`**

按 `src/main/project-files.ts` 的风格写（直接用 `node:fs/promises`，不 import electron；路径校验复用 `resolveProjectEntry`）：

```ts
import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  FileErrorCode,
  FileImageResult,
  FileReadResult,
  FileWriteRequest,
  FileWriteResult
} from '../shared/protocol.js'
import { fileErrorCode, resolveProjectEntry } from './project-files.js'

export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
export const MAX_IMAGE_BYTES = 1024 * 1024

const IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml'
}
```

- `normalizeMtime(mtimeMs: number): string` → `new Date(Math.trunc(mtimeMs)).toISOString()`。
- `readProjectDocument(root, relativePath)`：
  1. `await resolveProjectEntry(root, relativePath)`；抛错就 `return { ok: false, error: fileErrorCode(error) }`。
  2. 目标是目录 → `return { ok: false, error: 'not_directory' }`。
  3. `fs.stat` 取 `size`；`size > MAX_DOCUMENT_BYTES` → `return { ok: true, size, tooLarge: true }`。
  4. `fs.readFile` 取 Buffer；读到的字节数再核对一次（文件可能在 `stat` 与 `readFile` 之间变大），超过上限 → `return { ok: true, size: buffer.byteLength, tooLarge: true }`。再用 `new TextDecoder('utf-8', { fatal: true }).decode(buffer)` 解码；抛错 → `return { ok: true, size, notUtf8: true }`。
  5. Buffer 以 `0xef 0xbb 0xbf` 开头 → `bom = true`，解码前先切掉这 3 个字节（切完再解码，避免 `fatal` 之外的 BOM 残留）。
  6. 数行尾：`text.split('\r\n').length - 1` 是 CRLF 数，`text.replace(/\r\n/g, '').split('\n').length - 1` 是裸 LF 数；CRLF 更多 → `eol = '\r\n'`，否则 `'\n'`。
  7. 返回 `{ ok: true, text, size, modifiedAt: normalizeMtime(stats.mtimeMs), bom, eol }`。
- `writeProjectDocument(root, request)`：
  1. `await resolveProjectEntry(root, request.path)`；抛错 → `{ ok: false, error: fileErrorCode(error) }`。
  2. 目标是目录 → `{ ok: false, error: 'not_directory' }`（与读路径一致）。
  3. `fs.stat` 取 `mtimeMs`、`size`、`mode`。
  4. `request.expectedModifiedAt` 存在且 `normalizeMtime(mtimeMs) !== request.expectedModifiedAt` → `{ ok: false, conflict: true }`；`request.expectedSize` 存在且 `size !== request.expectedSize` → 同样返回 `{ ok: false, conflict: true }`。
  5. 正文：`request.text.replace(/\r\n/g, '\n').replace(/\n/g, request.eol ?? '\n')`；`request.bom` 为真时前面拼 `\ufeff`。
  6. 原子写：在**同一目录**写临时文件 `path.join(dir, '.' + name + '.tuo-tmp-' + randomUUID())`（临时名带随机后缀，免得覆盖项目里本来就有的同名文件，也免得两次并发写抢同一个路径），用 `fs.writeFile(temp, content, { mode })` 带原权限位（`writeFile` 会按 umask 屏蔽 mode，写完再 `chmod` 一次还原），再 `fs.rename(temp, absolute)` 覆盖原文件；任何一步失败都要 `fs.unlink(temp)` 清临时文件（用 try/catch 包住）。
  7. 写完再 `fs.stat` 取新的 `mtimeMs` 与 `size`，返回 `{ ok: true, modifiedAt: normalizeMtime(newMtime), size: newSize }`。
- `readProjectImage(root, relativePath)`：
  1. `resolveProjectEntry` 校验路径；目标是目录 → `{ ok: false, error: 'not_directory' }`。
  2. 按扩展名查 `IMAGE_MIME_TYPES`；查不到 → `{ ok: false, error: 'unreadable' }`。
  3. `fs.stat` 大小 > `MAX_IMAGE_BYTES` → `{ ok: false, error: 'unreadable' }`。
  4. 读 Buffer，返回 `{ ok: true, dataUrl: 'data:' + mime + ';base64,' + buffer.toString('base64') }`。

- [ ] **Step 5: 在 `src/main/workspace.ts` 加三个方法**

在 `resolveProjectPath` 方法之后加三个方法。文件顶部 import 时把三个函数**改名导入**避免与同名方法冲突：

```ts
import {
  readProjectDocument as readDocument,
  readProjectImage as readImage,
  writeProjectDocument as writeDocument
} from './document-io.js'
```

方法体：先 `this.projects.get(projectId)` 拿项目，**项目不存在返回 `{ ok: false, error: 'not_found' }`**；有项目就调对应的 io 函数，把抛出的错误转成 `{ ok: false, error: fileErrorCode(error) }`。`writeProjectDocument(projectId, request)` 用 `request.path` 作为相对路径。

- [ ] **Step 6: 运行测试确认通过**

Run: `node scripts/verify-projects.mjs`
Expected: PASS —— 新一节所有 `ok` 全部打印 `ok`，末尾 `failed` 计数为 0。

- [ ] **Step 7: 类型检查**

Run: `npm run typecheck`
Expected: 无输出、退出码 0。

- [ ] **Step 8: 提交**

```bash
git add src/shared/protocol.ts src/main/document-io.ts src/main/workspace.ts scripts/verify-projects.mjs
git commit -m "feat: read and write project documents with conflict detection"
```

---

### Task 2: IPC 接线、preload 桥与外链协议白名单

**Files:**
- Modify: `src/main/index.ts`（3 个 `ipcMain.handle`；`setWindowOpenHandler` 收紧；`will-navigate` 只拦跨页导航）
- Create: `src/main/external-url.ts`（外链白名单 + 同页判定，不 import electron，可被无头脚本直接 import）
- Modify: `src/preload/index.ts`（3 个桥方法；桥对象用 `satisfies AgentBridge` 钉住）
- Test: `scripts/verify-projects.mjs`（新增 `Document IPC surface`、`External URL allowlist`、`Same page navigation` 三节）

`src/preload/index.d.ts` 不需要改：该文件只有 `declare global { interface Window { agent: AgentBridge } }`，三个方法由 Task 1 的 `AgentBridge` 声明，渲染层已经能调用。

> 白名单用行为断言验证，不用源码 grep。`isExternalUrl` 放在独立模块里，无头脚本直接 import 它并逐条断言放行/拒绝的协议。

**Interfaces:**
- Consumes: Task 1 的 `IPC.readProjectFile` / `IPC.writeProjectFile` / `IPC.readProjectImage`、`FileReadRequest` / `FileWriteRequest` / `FileImageRequest`、`workspace.readProjectDocument` / `workspace.writeProjectDocument` / `workspace.readProjectImage`。
- Produces: `window.agent.readProjectFile(request: FileReadRequest): Promise<FileReadResult>`、`window.agent.writeProjectFile(request: FileWriteRequest): Promise<FileWriteResult>`、`window.agent.readProjectImage(request: FileImageRequest): Promise<FileImageResult>`；`src/main/external-url.ts` 里导出的 `isExternalUrl(url: string): boolean`（只放行 `http:` `https:` `mailto:`）。

- [ ] **Step 1: 写失败测试**

在 `scripts/verify-projects.mjs` 的 `buildModules(outDir)` 的 `args` 里加上 `src/main/external-url.ts` 并在 `main()` 里 import它，然后在 `section('File context menu IPC surface')` 之后插入：

```js
    section('Document IPC surface')

    // protocolSource / preloadSource / mainSource 已在上一节读入，这里复用。
    check(
      protocolSource.includes("readProjectFile: 'files:read'") &&
        protocolSource.includes("writeProjectFile: 'files:write'") &&
        protocolSource.includes("readProjectImage: 'files:read-image'") &&
        protocolSource.includes('readProjectFile(request: FileReadRequest)') &&
        protocolSource.includes('writeProjectFile(request: FileWriteRequest)') &&
        protocolSource.includes('readProjectImage(request: FileImageRequest)'),
      'the document channels are declared in the protocol'
    )
    check(
      preloadSource.includes('readProjectFile(request: FileReadRequest)') &&
        preloadSource.includes('writeProjectFile(request: FileWriteRequest)') &&
        preloadSource.includes('readProjectImage(request: FileImageRequest)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.readProjectFile, request)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.writeProjectFile, request)') &&
        preloadSource.includes('ipcRenderer.invoke(IPC.readProjectImage, request)'),
      'the preload bridge exposes the document methods'
    )
    check(
      mainSource.includes('IPC.readProjectFile') &&
        mainSource.includes('IPC.writeProjectFile') &&
        mainSource.includes('IPC.readProjectImage'),
      'the main process handles the document channels'
    )

    section('External URL allowlist')

    // 白名单是唯一挡在 URL 与系统浏览器之间的东西，所以按行为断言，不看源码。
    check(isExternalUrl('https://example.com/a'), 'an https URL may be opened externally')
    check(isExternalUrl('http://example.com'), 'an http URL may be opened externally')
    check(isExternalUrl('mailto:someone@example.com'), 'a mailto URL may be opened externally')
    check(!isExternalUrl('file:///etc/passwd'), 'a file URL is never opened externally')
    check(!isExternalUrl('javascript:alert(1)'), 'a javascript URL is never opened externally')
    check(!isExternalUrl('data:text/html,<script>'), 'a data URL is never opened externally')
    check(!isExternalUrl('not a url'), 'a malformed URL is never opened externally')
    check(
      mainSource.includes("from './external-url.js'") && mainSource.includes('isExternalUrl(url)'),
      'the window open handler goes through the allowlist'
    )

    section('Same page navigation')

    // 同一页面的重载要放行（dev 的 HMR 全量刷新），跨页导航要拒绝。
    check(isSamePage('http://localhost:5173/', 'http://localhost:5173/'), 'a reload of the same URL is the same page')
    check(isSamePage('http://localhost:5173/#top', 'http://localhost:5173/'), 'a fragment does not make a new page')
    check(isSamePage('http://localhost:5173', 'http://localhost:5173/'), 'a missing trailing slash does not make a new page')
    check(!isSamePage('https://example.com/', 'http://localhost:5173/'), 'a remote page is not the same page')
    check(!isSamePage('http://localhost:5173/other', 'http://localhost:5173/'), 'another path is not the same page')
    check(!isSamePage('http://localhost:5173/', ''), 'an unreadable current URL is not the same page')
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node scripts/verify-projects.mjs`
Expected: FAIL —— 「the document channels are declared in the protocol」等断言不成立。

- [ ] **Step 3: 在 `src/main/index.ts` 接线**

import 区加 `type FileImageRequest`、`type FileReadRequest`、`type FileWriteRequest`。

在既有 `IPC.copyPath` 的 `ipcMain.handle` 之后加三个 handler：

```ts
  ipcMain.handle(IPC.readProjectFile, (_event, request: FileReadRequest) =>
    workspace.readProjectDocument(request?.projectId ?? '', request?.path ?? '')
  )
  ipcMain.handle(IPC.writeProjectFile, (_event, request: FileWriteRequest) =>
    workspace.writeProjectDocument(request?.projectId ?? '', request ?? { projectId: '', path: '', text: '' })
  )
  ipcMain.handle(IPC.readProjectImage, (_event, request: FileImageRequest) =>
    workspace.readProjectImage(request?.projectId ?? '', request?.path ?? '')
  )
```

把 `setWindowOpenHandler` 改成先过白名单：

```ts
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
```

同窗口导航（`location.href = ...` 或没被拦住的 `<a>`）也要挡住：被导航到的页面会带着 preload，也就带着项目文件读写 IPC。
但**不能一刀切**：渲染进程侧的 `location.reload()`（Vite dev client 在 HMR 改不动时会做一次全量刷新）
也会触发 `will-navigate`，一刀切会把 dev 的全量刷新静默取消。所以只拦「目标 URL 与当前页面 URL 不同」的导航。

```ts
  mainWindow.webContents.on('will-navigate', (event) => {
    if (!isSamePage(event.url, currentUrl())) {
      event.preventDefault()
    }
  })
```

`isExternalUrl` 与 `isSamePage` 都放在新模块 `src/main/external-url.ts`（不 import electron，纯函数，无头脚本可直接 import）：

```ts
/** Only these protocols may be handed to the OS browser. */
export function isExternalUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol
    return protocol === 'http:' || protocol === 'https:' || protocol === 'mailto:'
  } catch {
    return false
  }
}

/** The identity of a page: the URL without its fragment and without a trailing slash. */
export function pageKey(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    const key = parsed.toString()
    return key.endsWith('/') ? key.slice(0, -1) : key
  } catch {
    return url.trim()
  }
}

/** True when the navigation only reloads the page that is already open. */
export function isSamePage(target: string, current: string): boolean {
  if (!current) return false
  return pageKey(target) === pageKey(current)
}
```

`src/main/index.ts` 从这个模块 import，不再自己留一份。

- [ ] **Step 4: 在 `src/preload/index.ts` 加桥方法**

```ts
  readProjectFile(request: FileReadRequest): Promise<FileReadResult> {
    return ipcRenderer.invoke(IPC.readProjectFile, request)
  },
  writeProjectFile(request: FileWriteRequest): Promise<FileWriteResult> {
    return ipcRenderer.invoke(IPC.writeProjectFile, request)
  },
  readProjectImage(request: FileImageRequest): Promise<FileImageResult> {
    return ipcRenderer.invoke(IPC.readProjectImage, request)
  }
```

import 区要补 `FileImageRequest` / `FileImageResult` / `FileReadRequest` / `FileReadResult` / `FileWriteRequest` / `FileWriteResult`。

桥对象用 `satisfies AgentBridge` 钉住，运行时桥与渲染层看到的接口一旦漂移，编译期就报错：

```ts
const bridge = {
  // ...
} satisfies AgentBridge
```

`src/preload/index.d.ts` 不改：三个方法由 Task 1 的 `AgentBridge` 声明，渲染层已经能调用。

- [ ] **Step 5: 运行测试确认通过**

Run: `node scripts/verify-projects.mjs`
Expected: PASS —— 新两节全 `ok`。

- [ ] **Step 6: 类型检查**

Run: `npm run typecheck`
Expected: 退出码 0。

- [ ] **Step 7: 提交**

```bash
git add src/main/index.ts src/main/external-url.ts src/preload/index.ts scripts/verify-projects.mjs
git commit -m "feat: expose the document IPC channels through the preload bridge"
```

---

### Task 3: 渲染层纯模块（格式判定 / markdown 渲染 / 自动保存状态机）

**Files:**
- Create: `src/renderer/src/document-format.ts`
- Create: `src/renderer/src/markdown-renderer.ts`
- Create: `src/renderer/src/document-autosave.ts`
- Create: `scripts/verify-document.mjs`
- Modify: `package.json`（加 `verify:document` 脚本）

**Interfaces:**
- Consumes: Task 1 的 `FileReadResult`、`FileWriteResult`（类型）。
- Produces:
  - `src/renderer/src/document-format.ts`：`export const DOCUMENT_EXTENSIONS: readonly string[]`、`export function isDocumentExtension(extension: string): boolean`、`export function isMarkdownExtension(extension: string): boolean`、`export function editorLanguageFor(extension: string): 'markdown' | 'json' | 'yaml' | 'text'`
  - `src/renderer/src/markdown-renderer.ts`：`export function renderMarkdown(text: string): string`
  - `src/renderer/src/document-autosave.ts`：`export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'error'`、`export interface DocumentSaveState`、`export type DocumentSaveAction`、`export function documentSaveReducer(state: DocumentSaveState, action: DocumentSaveAction): DocumentSaveState`、`export function hasPendingChanges(state: DocumentSaveState): boolean`

- [ ] **Step 1: 写失败测试（新建 `scripts/verify-document.mjs`）**

照 `scripts/verify-composer.mjs` 的骨架写：同样的 `check` / `section` / 计数结构，同样的 `tsc` 编译调用。**唯一差别**：编译产物要能解析 `markdown-it`，所以在 `buildModule` 之后加一行——把仓库的 `node_modules` 软链到编译目录里：

```js
  fs.symlinkSync(path.join(repoRoot, 'node_modules'), path.join(outDir, 'node_modules'), 'dir')
```

（Node 的 ESM 解析从编译产物所在目录逐级向上找 `node_modules`，软链后就能找到仓库里的包。）

编译目标（三个文件一次编译）：

```js
    path.join(repoRoot, 'src/renderer/src/document-format.ts'),
    path.join(repoRoot, 'src/renderer/src/markdown-renderer.ts'),
    path.join(repoRoot, 'src/renderer/src/document-autosave.ts'),
```

`--module NodeNext --moduleResolution NodeNext --target ES2022 --lib ES2023 --strict --skipLibCheck --esModuleInterop --allowSyntheticDefaultImports`，`outDir` 下写 `{"type":"module"}` 的 package.json（照 `verify-composer.mjs`；`--esModuleInterop` 是必需的，markdown-it 的 CJS 类型声明用默认导入）。

测试内容（导入编译后的 `renderer/src/document-format.js` 等）：

```js
    section('Document file formats')

    check(DOCUMENT_EXTENSIONS.includes('md') && DOCUMENT_EXTENSIONS.includes('toml'), 'the document extension list covers markdown and toml')
    check(isDocumentExtension('md') && isDocumentExtension('MD'), 'markdown extensions are recognised case-insensitively')
    check(!isDocumentExtension('ts') && !isDocumentExtension(''), 'source files are not document extensions')
    check(isMarkdownExtension('md') && isMarkdownExtension('markdown'), 'markdown extensions are recognised')
    check(editorLanguageFor('md') === 'markdown', 'markdown files use the markdown language')
    check(editorLanguageFor('json') === 'json', 'json files use the json language')
    check(editorLanguageFor('yml') === 'yaml' && editorLanguageFor('yaml') === 'yaml', 'yaml files use the yaml language')
    check(editorLanguageFor('toml') === 'text' && editorLanguageFor('txt') === 'text', 'toml and txt fall back to plain text')

    section('Markdown rendering')

    const html = renderMarkdown('# Title\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n`code` and **bold**\n')
    check(html.includes('class="md-heading level-1"'), 'headings carry the existing md-heading class')
    check(html.includes('class="md-list"'), 'lists carry the existing md-list class')
    check(html.includes('class="md-table-wrap"') && html.includes('class="md-table"'), 'tables carry the existing md-table classes')
    check(html.includes('class="md-inline-code"'), 'inline code carries the existing md-inline-code class')
    check(html.includes('class="md-strong"'), 'bold text carries the existing md-strong class')
    check(html.includes('class="md-paragraph"'), 'paragraphs carry the existing md-paragraph class')
    check(renderMarkdown('<script>alert(1)</script>').includes('&lt;script&gt;'), 'raw HTML is not parsed')
    check(!renderMarkdown('[x](javascript:alert(1))').includes('href="javascript:'), 'javascript links are not rendered as links')

    section('Autosave state machine')

    const loaded = documentSaveReducer(
      { status: 'idle', text: '', baseline: '', bom: false, eol: '\n' },
      { type: 'loaded', text: '# A\n', baseline: '# A\n', modifiedAt: '2027-01-02T00:00:00.000Z', size: 5, bom: false, eol: '\n' }
    )
    check(loaded.status === 'idle' && loaded.modifiedAt === '2027-01-02T00:00:00.000Z', 'loading a file starts idle with its mtime')
    const edited = documentSaveReducer(loaded, { type: 'edited', text: '# B\n' })
    check(edited.status === 'dirty' && hasPendingChanges(edited), 'an edit marks the document dirty')
    const started = documentSaveReducer(edited, { type: 'save-started', text: '# B\n' })
    check(started.status === 'saving', 'saving is its own state')
    check(started.pendingText === '# B\n', 'the save remembers the text it is writing')
    const succeeded = documentSaveReducer(started, { type: 'save-succeeded', text: '# B\n', modifiedAt: '2027-01-02T00:01:00.000Z', size: 5 })
    check(succeeded.status === 'saved' && succeeded.baseline === '# B\n', 'a successful save updates the baseline')
    check(!hasPendingChanges(succeeded), 'a saved document has no pending changes')
    check(succeeded.pendingText === undefined, 'a finished save clears the in-flight text')
    const editedAgain = documentSaveReducer(succeeded, { type: 'edited', text: '# C\n' })
    const savingAgain = documentSaveReducer(editedAgain, { type: 'save-started', text: '# C\n' })
    const typedDuringSave = documentSaveReducer(savingAgain, { type: 'edited', text: '# C\nD\n' })
    const partial = documentSaveReducer(typedDuringSave, { type: 'save-succeeded', text: '# C\n', modifiedAt: '2027-01-02T00:01:30.000Z', size: 5 })
    check(partial.status === 'dirty', 'text typed during a save leaves the document dirty')
    check(partial.baseline === '# C\n', 'the baseline is the text that was written')
    check(hasPendingChanges(partial), 'text typed during a save stays pending')
    const conflicted = documentSaveReducer(savingAgain, { type: 'save-conflict' })
    check(conflicted.status === 'conflict' && hasPendingChanges(conflicted), 'a conflict keeps the pending changes')
    check(conflicted.pendingText === undefined, 'a conflict clears the in-flight text')
    const saveFailed = documentSaveReducer(savingAgain, { type: 'save-failed', error: 'unreadable' })
    check(saveFailed.status === 'error' && saveFailed.error === 'unreadable', 'a failed save keeps the error')
    check(saveFailed.pendingText === undefined, 'a failed save clears the in-flight text')
    const reloaded = documentSaveReducer(conflicted, { type: 'reloaded', text: '# C\n', baseline: '# C\n', modifiedAt: '2027-01-02T00:02:00.000Z', size: 5 })
    check(reloaded.status === 'idle' && reloaded.text === '# C\n', 'reloading from disk replaces the text and clears the conflict')
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node scripts/verify-document.mjs`
Expected: FAIL —— 编译报错（三个模块还不存在）。

- [ ] **Step 3: 写 `src/renderer/src/document-format.ts`**

```ts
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
```

- [ ] **Step 4: 写 `src/renderer/src/markdown-renderer.ts`**

```ts
import MarkdownIt from 'markdown-it'

const renderer = new MarkdownIt({ html: false, linkify: true, typographer: false, breaks: false })
```

然后给 `renderer.renderer.rules` 挂上类名（用 `renderer.renderer.rules.xxx = (tokens, idx, options, env, self) => ...`）：

- `heading_open` → `<h${token.tag.slice(1)} class="md-heading level-${token.tag.slice(1)}">`
- `paragraph_open` → `<p class="md-paragraph">`
- `bullet_list_open` / `ordered_list_open` → `<ul class="md-list">` / `<ol class="md-list">`
- `code_inline` → `<code class="md-inline-code">` + `escapeHtml(tokens[idx].content)` + `</code>`
- `fence` → `<pre class="md-code"><code>` + 转义后的内容 + `</code></pre>`
- `strong_open` → `<strong class="md-strong">`
- `table_open` → `<div class="md-table-wrap"><table class="md-table">`
- `table_close` → `</table></div>`

（`escapeHtml` 用 `renderer.utils.escapeHtml`。）

导出：

```ts
export function renderMarkdown(text: string): string {
  return renderer.render(text ?? '')
}
```

- [ ] **Step 5: 写 `src/renderer/src/document-autosave.ts`**

```ts
import type { FileErrorCode } from '../../shared/protocol.js'

export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'error'

export interface DocumentSaveState {
  status: SaveStatus
  /** The text in the editor right now. */
  text: string
  /** The text as it was last read from or written to disk. */
  baseline: string
  /** The text handed to the write that is currently in flight. */
  pendingText?: string
  /** The mtime of the file as last read or written. */
  modifiedAt?: string
  /** The size in bytes of the file as last read or written. */
  size?: number
  /** Whether the file starts with a UTF-8 BOM. */
  bom: boolean
  /** The dominant line ending of the file. */
  eol: '\n' | '\r\n'
  /** The error code of the last failed save. */
  error?: FileErrorCode
}

export type DocumentSaveAction =
  | { type: 'loaded'; text: string; baseline: string; modifiedAt: string; size: number; bom: boolean; eol: '\n' | '\r\n' }
  | { type: 'edited'; text: string }
  | { type: 'save-started'; text: string }
  | { type: 'save-succeeded'; text: string; modifiedAt: string; size: number }
  | { type: 'save-conflict' }
  | { type: 'save-failed'; error: FileErrorCode }
  | { type: 'reloaded'; text: string; baseline: string; modifiedAt: string; size: number }
```

reducer 语义（逐条对上测试）：

- `loaded` / `reloaded` → `status: 'idle'`，`text` 与 `baseline` 都设为传入值，`modifiedAt`/`size` 更新，`bom`/`eol` 保留原值（`loaded` 传新值，`reloaded` 保留），`error` 与 `pendingText` 清空。
  - 注意 `reloaded` 不带 `bom`/`eol`，实现里沿用 state 里已有的值。
- `edited` → `status: 'dirty'`，`text` 更新；`text === baseline` 时回到 `'idle'`。
- `save-started` → `status: 'saving'`，`pendingText` 记下**这次要写出去的文本**。
- `save-succeeded` → `baseline = action.text`（**实际写出去的那份**，不是编辑器当前文本），`pendingText` 清空，`modifiedAt`/`size` 更新；`status` 按 `state.text === action.text` 决定：相等 → `'saved'`，不等 → `'dirty'`（写入期间又打了字，那部分还没落盘，防抖保存会再跑一轮）。
- `save-conflict` → `status: 'conflict'`，`pendingText` 清空。
- `save-failed` → `status: 'error'`，`error` 记下，`pendingText` 清空。
- `hasPendingChanges(state)` → `state.text !== state.baseline`。

- [ ] **Step 6: 运行测试确认通过**

Run: `node scripts/verify-document.mjs`
Expected: PASS —— 三节全 `ok`。

- [ ] **Step 7: 加 npm 脚本**

`package.json` 的 `scripts` 里加：

```json
    "verify:document": "node scripts/verify-document.mjs",
```

- [ ] **Step 8: 类型检查并提交**

Run: `npm run typecheck` → 退出码 0。

```bash
git add src/renderer/src/document-format.ts src/renderer/src/markdown-renderer.ts src/renderer/src/document-autosave.ts scripts/verify-document.mjs package.json
git commit -m "feat: add the document format, markdown rendering and autosave helpers"
```

---

### Task 4: CodeMirror 编辑器组件

**Files:**
- Create: `src/renderer/src/components/CodeEditor.tsx`
- Modify: `package.json`（加 5 个运行时依赖）

**Interfaces:**
- Consumes: Task 3 的 `editorLanguageFor`（不需要，直接用 `language` prop）。
- Produces: `src/renderer/src/components/CodeEditor.tsx` 导出 `export interface CodeEditorProps { value: string; language: 'markdown' | 'json' | 'yaml' | 'text'; readOnly?: boolean; onChange: (value: string) => void }` 与 `export function CodeEditor(props: CodeEditorProps): React.JSX.Element`。

- [ ] **Step 1: 装依赖**

```bash
npm install codemirror@^6.0.2 @codemirror/lang-markdown@^6.5.3 @codemirror/lang-json@^6.0.2 @codemirror/lang-yaml@^6.1.4 markdown-it@^15.3.0
```

Expected: `package.json` 的 `dependencies` 里出现这 5 个包；`npm ls markdown-it` 报 15.3.x。**不装** `@types/markdown-it`。

- [ ] **Step 2: 写 `src/renderer/src/components/CodeEditor.tsx`**

要点（实现者按此写，不必逐行照抄）：

- `import { basicSetup, EditorState, EditorView, Compartment } from 'codemirror'`，`import { markdown } from '@codemirror/lang-markdown'`，`import { json } from '@codemirror/lang-json'`，`import { yaml } from '@codemirror/lang-yaml'`。
- 语言扩展：`markdown` → `markdown({ base: markdownLanguage })`（GFM 表格；`markdownLanguage` 从 `@codemirror/lang-markdown` 导出，若该包版本未导出则退回 `markdown()` 默认 CommonMark）；`json` → `json()`；`yaml` → `yaml()`；`text` → `[]`。
- 主题：`EditorView.theme({ '&': { backgroundColor: 'var(--ds-bg-layer-1)', color: 'var(--ds-label-primary)' }, '.cm-content': { fontFamily: 'var(--ds-font-code)' }, '.cm-gutters': { backgroundColor: 'var(--ds-bg-layer-1)', color: 'var(--ds-label-tertiary)' }, '&.cm-focused': { outline: 'none' } }, { dark: isDark })`；`HighlightStyle.define([...])` 的 token 颜色全部用 `var(--ds-*)`；用 `syntaxHighlighting(highlightStyle)`。
- 深浅主题：`document.documentElement.dataset.dsTheme` 是 `'dark'` 时 `dark: true`。用 `MutationObserver` 观察 `document.documentElement` 的 `attributes`（`attributeFilter: ['data-ds-theme']`），变化时 `view.dispatch({ effects: themeCompartment.reconfigure(...) })`。
- 初始化：`useEffect` 里 `new EditorView({ parent: hostRef.current, state: EditorState.create({ doc: value, extensions: [...] }) })`；`extensions` 里放 `basicSetup`、语言扩展、主题 compartment、`EditorView.updateListener.of((update) => { if (update.docChanged) onChangeRef.current(update.state.doc.toString()) })`。
- `onChange` 用 `useRef` 存最新值，避免因为回调身份变化重建编辑器。
- 外部值回灌：`useEffect` 监听 `value`，与编辑器当前文档不同才 `view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })`（**不能直接改 DOM**）。
- `readOnly` 通过 `EditorState.readOnly.of(readOnly)` 与 `EditorView.editable.of(!readOnly)` 控制，放进一个 compartment，`readOnly` 变化时 reconfigure。
- 卸载时 `view.destroy()`。
- 组件渲染：`<div className="code-editor" ref={hostRef} />`。

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck`
Expected: 退出码 0（`noUnusedLocals` 会抓出没用的 import，注意 `markdownLanguage` 是否真的被用到）。

- [ ] **Step 4: 提交**

```bash
git add package.json package-lock.json src/renderer/src/components/CodeEditor.tsx
git commit -m "feat: add the CodeMirror 6 editor component"
```

---

### Task 5: 文档视图组件

**Files:**
- Create: `src/renderer/src/components/DocumentView.tsx`
- Create: `src/renderer/src/components/DocumentView.css`
- Modify: `src/renderer/src/i18n/files.ts`（新增文案）

**Interfaces:**
- Consumes: Task 1 的 `FileReadResult` / `FileWriteResult` / `FileReadRequest` 等类型；Task 2 的 `window.agent.readProjectFile` / `writeProjectFile` / `readProjectImage`；Task 3 的 `renderMarkdown`、`documentSaveReducer`、`documentSaveReducer` 的 action；Task 4 的 `CodeEditor`；Task 3 的 `isMarkdownExtension`、`editorLanguageFor`。
- Produces: `src/renderer/src/components/DocumentView.tsx` 导出

```ts
export interface DocumentViewProps {
  projectId: string
  /** Project-relative path of the open document. */
  path: string
  /** File name shown in the header. */
  name: string
  /** Extension without the dot, lowercased. */
  extension: string
  /** Called when the user goes back to the file tree. */
  onBack: () => void
  /** Called when the user asks the OS to open the file. */
  onOpenDefault: () => void
}

export function DocumentView(props: DocumentViewProps): React.JSX.Element
```

**自动保存的时序（实现者照此实现，别改语义）：**

1. 打开文件：`useEffect` 里 `window.agent.readProjectFile({ projectId, path })`；`ok` 且有 `text` → `dispatch({ type: 'loaded', ... })`；`tooLarge` → 显示 `doc.tooLarge`；`notUtf8` → 显示 `doc.notUtf8` 且**只读**；`error` → 显示对应错误文案。
2. 编辑：`CodeEditor` 的 `onChange` → `dispatch({ type: 'edited', text })`。
3. 自动保存：`useEffect` 依赖 `state.status === 'dirty'` 与 `state.text`，起一个 500 ms 的定时器；定时器到点 → `dispatch({ type: 'save-started', text: state.text })` 并调 `window.agent.writeProjectFile({ projectId, path, text: state.text, expectedModifiedAt: state.modifiedAt, expectedSize: state.size, bom: state.bom, eol: state.eol })`。其中 `state.modifiedAt` 与 `state.size` 始终是**上一次读或写的结果**（写的结果见第 4 条），不能一直拿打开文件时的旧值。
   - `save-started` 与 `save-succeeded` 都要带上**这次写出去的文本**（`save-started` 带上 `state.text`，`save-succeeded` 带上写请求发出去的那份 `text`）。reducer 以这份文本为新 baseline，写入期间新敲的字符因此不会被误判成已保存。
4. 保存结果：`ok` → `dispatch({ type: 'save-succeeded', text: writtenText, modifiedAt: result.modifiedAt, size: result.size })`；`conflict` → `dispatch({ type: 'save-conflict' })`；其他 → `dispatch({ type: 'save-failed', error: result.error })`。
   - `writtenText`：这次写请求实际发出去的文本（发起写请求时记下的那份，不是写回来时编辑器里的文本）。
   - `result.size`：主进程写回后磁盘上的字节数（`FileWriteResult.size`）。**下一次保存的 `expectedSize` 用它**。
   - **不要**在渲染层自己算字节数：`TextEncoder` 那套对 CRLF 文件算不对，会把下一次保存变成假冲突。
   - **必须更新 `modifiedAt`**（用主进程返回的值），否则第二次保存必然误报冲突。
5. 冲突 UI：`status === 'conflict'` 时在头部下方显示一条 `.doc-conflict` 横条，文案 `doc.conflict`，两个按钮：`doc.reload`（重新 `readProjectFile` 并 `dispatch({ type: 'reloaded', ... })`）与 `doc.overwrite`（再调一次 `writeProjectFile`，**不带** `expectedModifiedAt` / `expectedSize`）。
6. 卸载 / 切换文件：`useEffect` 的 cleanup 里，如果 `state.text !== state.baseline`，**同步触发一次保存**（用一个 `flushRef` 记住最新的 save 函数；cleanup 里调用它）。切换项目由 `FilePane` 卸载本组件触发，同样走到 cleanup。
7. 并发控制：同一时刻只允许一个写请求在飞——用 `savingRef` 标记；保存期间又发生编辑，等这次保存结束后再触发一次保存。实现方式：reducer 以**实际写出去的文本**为新 baseline，写入期间新敲的内容不在 baseline 里，所以 `save-succeeded` 后 `state.text !== baseline`，reducer 直接给出 `status: 'dirty'`，防抖保存会自己再跑一轮把新内容存下去（**不需要**在渲染层再比较再 dispatch `edited`）。

**渲染态的细节：**

- `renderMarkdown(state.text)` 的结果用 `dangerouslySetInnerHTML` 放进 `.doc-rendered`。
- 图片：渲染后 `useEffect` 遍历容器里的 `img`，把 `src` 是相对路径的（不含 `:`、不以 `data:` 开头）按**md 文件所在目录**拼成项目内相对路径，调 `window.agent.readProjectImage({ projectId, path })` 拿到 `dataUrl` 后把 `img.src` 换成它；失败则把 `img` 换成 alt 文本。
  - 拼路径：`const dir = path.split('/').slice(0, -1).join('/')`，再 `dir ? dir + '/' + src : src`，并把 `..` 段去掉（`normalizeRelative`）。
- 链接：给容器加 `onClick`，`event.target` 是 `<a>` 时 `preventDefault()`，用 `new URL(href)` 检查协议是 `http:` / `https:` / `mailto:` 才 `window.open(href, '_blank')`（主进程的 `setWindowOpenHandler` 会转给系统浏览器）；其他协议一律忽略。

**头部与状态：**

- 头部：返回按钮（`doc.back`）、文件名、可选相对路径、`.md` 时的「渲染 / 源码」切换按钮（`doc.preview` / `doc.edit`）、`doc.openDefault` 按钮、右侧保存状态（`doc.saved` / `doc.saving` / `doc.unsaved` / `doc.saveFailed`）。
- `.md` 默认渲染态（`mode` state 初值 `'rendered'`），非 md 只有源码态。
- 切到源码态时把 `state.text` 交给 `CodeEditor`，`onChange` 回写。

- [ ] **Step 2: 写 `src/renderer/src/components/DocumentView.css`**

只用 `--ds-*` 变量。需要的类：`.doc-view`（flex 纵向、占满面板）、`.doc-head`（一行，头部可拖动窗口？不拖）、`.doc-head-title`、`.doc-head-actions`、`.doc-mode-toggle`、`.doc-status`、`.doc-conflict`（一条警告条）、`.doc-body`（可滚动）、`.doc-rendered`（渲染态容器，padding）、`.doc-source`（源码态容器）、`.code-editor`（CodeMirror 宿主，`.cm-editor` 撑满高度）、`.doc-too-large`、`.doc-error`。

渲染态里 `h1`/`h2` 等标签要沿用 `.md-heading` 的视觉；markdown-it 输出的是 `<h1 class="md-heading level-1">`，既有 `.md-heading.level-1` 规则直接生效。

- [ ] **Step 3: 写文案**

`src/renderer/src/i18n/files.ts` 的 `en` 与 `zh` 同时补（`en` 为准，`zh` 必须覆盖同样的键）：

| key | en | zh |
|---|---|---|
| `doc.back` | Back to files | 返回文件列表 |
| `doc.edit` | Edit | 编辑 |
| `doc.preview` | Preview | 预览 |
| `doc.openDefault` | Open with Default App | 用默认程序打开 |
| `doc.saved` | Saved | 已保存 |
| `doc.saving` | Saving… | 保存中… |
| `doc.unsaved` | Unsaved changes | 有未保存的改动 |
| `doc.saveFailed` | Could not save the file | 文件保存失败 |
| `doc.conflict` | This file changed on disk. | 该文件在磁盘上已被改动。 |
| `doc.reload` | Reload from disk | 重新加载 |
| `doc.overwrite` | Overwrite | 覆盖写入 |
| `doc.tooLarge` | This file is too large to open here. | 文件太大，无法在此打开。 |
| `doc.notUtf8` | This file is not UTF-8 text and cannot be edited. | 该文件不是 UTF-8 文本，无法编辑。 |
| `doc.binary` | This file cannot be opened in the app. | 该文件无法在应用内打开。 |
| `doc.imageMissing` | Image not found | 图片找不到 |

- [ ] **Step 4: 类型检查**

Run: `npm run typecheck`
Expected: 退出码 0。

- [ ] **Step 5: 提交**

```bash
git add src/renderer/src/components/DocumentView.tsx src/renderer/src/components/DocumentView.css src/renderer/src/i18n/files.ts
git commit -m "feat: add the in-app document view with autosave and conflict handling"
```

---

### Task 6: 文件面板分流与面板宽度模式

**Files:**
- Modify: `src/renderer/src/components/FilePane.tsx`
- Modify: `src/renderer/src/App.tsx`
- Modify: `src/renderer/src/styles.css`
- Test: `scripts/verify-ui.mjs`（Task 7 一并加；本任务先做手动/类型检查）

**Interfaces:**
- Consumes: Task 3 的 `isDocumentExtension`；Task 5 的 `DocumentView` 及其 props。
- Produces: `src/renderer/src/components/FilePane.tsx` 的 props 增加 `onModeChange?: (mode: 'tree' | 'document') => void`；`src/renderer/src/App.tsx` 内部状态 `filePaneMode: 'tree' | 'document'`、常量 `FILE_PANE_MAX_TREE = 480`、`FILE_PANE_MAX_DOCUMENT = 720`、`FILE_PANE_DOCUMENT_MIN = 520`。

- [ ] **Step 1: `FilePane.tsx` 加视图状态与分流**

- 新增状态：`const [documentPath, setDocumentPath] = useState<string | null>(null)`（`null` = 文件树视图）。
- `openNode`（双击 / Enter 的处理函数）改成按扩展名分流：

```ts
  const openNode = useCallback(
    (node: FileNode): void => {
      if (!projectId) return
      if (isDocumentExtension(node.extension ?? '')) {
        setDocumentPath(node.path)
        onModeChange?.('document')
        return
      }
      runFileAction(window.agent.openWithDefault({ projectId, path: node.path }))
    },
    [projectId, onModeChange]
  )
```

- 面板主体按状态二选一渲染：文件树（现有 JSX）或 `<DocumentView projectId={projectId} path={documentPath} name={...} extension={...} onBack={...} onOpenDefault={...} />`。
- `onBack`：清空 `documentPath`，`onModeChange?.('tree')`。
- `onOpenDefault`：`runFileAction(window.agent.openWithDefault({ projectId, path: documentPath }))`。
- **切换项目时**（已有的 `useEffect` 依赖 `projectId`）一并清空 `documentPath` 并回调 `onModeChange?.('tree')`。
- 文档视图里的文件名与扩展名从 `documentPath` 切出来（`name` = 最后一段，`extension` = `path.extname` 去点后小写）。

- [ ] **Step 2: `App.tsx` 加模式状态与宽度规则**

- 新增状态：`const [filePaneMode, setFilePaneMode] = useState<'tree' | 'document'>('tree')`。
- 常量：

```ts
const FILE_PANE_MAX_TREE = 480
const FILE_PANE_MAX_DOCUMENT = 720
const FILE_PANE_DOCUMENT_MIN = 520
```

- `readStoredFileWidth()` 改成接受上限参数：`readStoredFileWidth(max: number)`，默认值仍是 480（读到的原始值 clamp 到 `[FILE_PANE_MIN, max]`）。
- `fileWidth` 的初值用 `readStoredFileWidth(FILE_PANE_MAX_TREE)`。
- `useEffect` 监听 `filePaneMode`：进入 `document` 模式时若 `fileWidth < FILE_PANE_DOCUMENT_MIN` → `setFileWidth(FILE_PANE_DOCUMENT_MIN)`；切回 `tree` 时 `setFileWidth((w) => Math.min(w, FILE_PANE_MAX_TREE))`。
- `startResize` 的上限改成按模式取：`Math.min(filePaneMode === 'document' ? FILE_PANE_MAX_DOCUMENT : FILE_PANE_MAX_TREE, ...)`，依赖数组加上 `filePaneMode`。
- `<FilePane ... onModeChange={setFilePaneMode} />`。
- `.frame` 的 style 里同时给 `--file-pane-max`：`'--file-pane-max': filePaneMode === 'document' ? '56vw' : '38vw'`。

- [ ] **Step 3: `styles.css` 放开宽度封顶**

把 4 处 `min(var(--file-pane-width, 280px), 38vw)` 改成 `min(var(--file-pane-width, 280px), var(--file-pane-max, 38vw))`（`styles.css:257`、`:264`、`:411`、`:419`）。

- [ ] **Step 4: 类型检查**

Run: `npm run typecheck`
Expected: 退出码 0。

- [ ] **Step 5: 提交**

```bash
git add src/renderer/src/components/FilePane.tsx src/renderer/src/App.tsx src/renderer/src/styles.css
git commit -m "feat: open text documents in the file pane and widen it for reading"
```

---

### Task 7: 界面冒烟验证

**Files:**
- Modify: `scripts/verify-ui.mjs`

**Interfaces:**
- Consumes: Task 6 的 `.doc-view` / `.doc-rendered` / `.code-editor` 等 DOM 结构与 Task 5 的行为。
- Produces: 无新接口；`scripts/verify-ui.mjs` 多一节 `Document view`。

- [ ] **Step 1: 写 UI 断言**

在 `scripts/verify-ui.mjs` 里，把 fixture 里的 `alpha` 项目补上文档与图片（`alpha` 目录在文件顶部创建）：

```js
fs.writeFileSync(path.join(alpha, 'docs', 'guide.md'), '# Guide\n\nSee [the manual](https://example.com/manual).\n')
fs.writeFileSync(path.join(alpha, 'docs', 'notes.txt'), 'plain notes\n')
fs.writeFileSync(path.join(alpha, 'docs', 'diagram.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
```

在既有的文件栏断言之后加一节：

```js
  console.log('\nDocument view')
  // 打开 docs/guide.md
  await cdp.eval(`(() => {
    const row = [...document.querySelectorAll('.file-row-file')].find((el) => el.textContent.includes('guide.md'))
    if (!row) return false
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    return true
  })()`)
```

（如果既有的行点击辅助函数已经能定位元素，就复用它，不要新写一套。）

断言：

1. 等待 `.doc-view` 出现：`await waitFor(() => cdp.eval('!!document.querySelector(".doc-view")'), 'document view opened')`。
2. 渲染态有标题：`.doc-rendered h1` 的文本包含 `Guide`。
3. 切到源码态：点 `.doc-mode-toggle` 里的「编辑」按钮 → 等待 `.cm-editor` 出现 → 断言 `.cm-content` 里含 `Guide`。
4. 改内容并等自动保存：往 CodeMirror 里输入文本。做法：用 `Runtime.evaluate` 调用 `view.dispatch` 不方便，改为**直接改 DOM 之外的路**——用键盘事件：
   - `cdp.eval` 拿到 `.cm-content` 的坐标，`cdp.doubleClick(x, y)` 定位光标；
   - `cdp.send('Input.dispatchKeyEvent', ...)` 输入若干字符（例如 `'\nEDITED'`）；
   - 等待 `.doc-status` 的文本变成「已保存」/`Saved`（轮询 `waitFor`）。
   - 然后在 Node 侧读 `path.join(alpha, 'docs', 'guide.md')` 的内容，断言含 `EDITED`。
5. 冲突：Node 侧改写 `alpha/docs/guide.md`（`fs.writeFileSync`）成别的内容 → 在编辑器里再输入一个字符 → 等 `.doc-conflict` 出现 → 断言冲突条里同时有「重新加载」和「覆盖写入」两个按钮。
6. 相对路径图片：在 `alpha/docs/guide.md` 里加一行 `![diagram](./diagram.png)`（Node 侧写文件前先准备好），重新打开该文件 → 断言 `.doc-rendered img` 的 `src` 以 `data:image/png;base64,` 开头。
7. 链接协议：断言渲染态里的 `<a>` 的 `href` 是 `https://example.com/manual`，且点击它不会让 `location.href` 变化（点击后 `location.href` 仍是 `file://` 或 `http://localhost:*`）。
8. **未保存的编辑不能丢**：改内容后（状态为 dirty）立刻点「返回」回到文件树 → 再双击同一个文件打开 → 断言编辑器里的内容仍含刚才输入的字符（说明卸载前的 flush 生效了）。
9. **文档模式的面板宽度**：把 `--file-pane-width` 设为 `600px`（`document.querySelector('.frame').style.setProperty('--file-pane-width', '600px')`）→ 断言 `.file-pane` 的 `getBoundingClientRect().width` 大于 480（说明 `38vw` 的封顶在文档模式下已经放开）。

- [ ] **Step 2: 构建并运行**

Run: `npm run build && node scripts/verify-ui.mjs`
Expected: 新一节全 `ok`，脚本末尾打印通过数且失败数为 0。

若第 4 步的键盘输入在当前 CDP 封装里不稳定，退而求其次：用 `cdp.eval` 在页面里取到编辑器实例不可行时，改为**断言自动保存的副作用**——即只验证「改文件 → 状态变 dirty → 定时器触发 write IPC」。实现上可以在 `DocumentView` 里挂一个 `window.__tuoDocumentDebug` 调试对象（只在 `HR_DEBUG_FILE_ACTIONS=1` 时挂），暴露 `state` 与 `flush()`，UI 测试调 `window.__tuoDocumentDebug.flush()`。**优先用真实键盘输入**，调试钩子只是退路。

- [ ] **Step 3: 提交**

```bash
git add scripts/verify-ui.mjs
git commit -m "test: cover the in-app document view in the UI smoke test"
```

---

### Task 8: 文档更新

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md`

**Interfaces:**
- Consumes: Task 1–7 的实际实现。
- Produces: 无代码接口。

- [ ] **Step 1: 更新 `README.md`**

- 「目录结构」一节补上新文件：`main/document-io.ts`、`renderer/src/components/DocumentView.tsx`、`renderer/src/components/CodeEditor.tsx`、`renderer/src/document-format.ts`、`renderer/src/markdown-renderer.ts`、`renderer/src/document-autosave.ts`、`scripts/verify-document.mjs`。
- 「项目、会话与文件栏」一节后面加一节 **「应用内文档视图」**：双击常见文本文件在右侧原地打开；`.md` 默认渲染可切源码；编辑后自动保存；磁盘被外部改动时阻止写入并提示；非 UTF-8 与超过 2 MB 的文件只读；其余文件仍交给系统默认程序。
- 「输入框技能与文件引用」之后补一句：`.md` 的渲染用 markdown-it，聊天消息仍用既有的轻量渲染器。

- [ ] **Step 2: 更新 `AGENTS.md`**

- 「Architecture」代码块里补新模块与新组件。
- 「Projects, conversations and the file pane」一节补一段 **「Document view」**：说明白名单扩展名、CodeMirror 6 + markdown-it、500 ms 防抖自动保存、冲突检测用 mtime + size、路径校验复用 `resolveInsideRoot`、新 IPC 通道名。
- 「Conventions」一节补：渲染层新增的 markdown-it 与 CodeMirror 依赖都是 MIT；不要动聊天用的 `Markdown.tsx`。
- 「Current state / next steps」的 Done 一栏加上「应用内文档视图（md 渲染/源码切换、自动保存、冲突提示）」；Not done 一栏把「deliverables/diff panel」留着。

- [ ] **Step 3: 提交**

```bash
git add README.md AGENTS.md
git commit -m "docs: describe the in-app document view"
```

---

## 执行顺序与依赖

```
Task 1 (协议 + 主进程读写)  ──┬─► Task 2 (IPC 接线 + preload)
                               └─► Task 5 (文档视图组件) ◄── Task 3 (纯模块) ◄── Task 4 (CodeMirror)
                                                              │
Task 3 ──► Task 6 (面板分流 + 宽度) ◄── Task 5
Task 6 ──► Task 7 (UI 冒烟)
Task 7 ──► Task 8 (文档)
```

Task 1 与 Task 3 之间没有依赖，可以并行；Task 4 只依赖 npm 装包，最早就能做。
