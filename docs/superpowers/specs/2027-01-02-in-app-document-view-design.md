# 应用内文档视图设计（双击直接打开 md）

- 版本：1.4
- 状态：待评审
- 最后更新：2027-01-02

> 1.0 初稿。组件选型依据 2027-01-02 的开源组件调研：CodeMirror 6（MIT，实测 gzip 216 KB）+ markdown-it 15.3（MIT，gzip 42 KB）。排除 Monaco（unpacked 80 MB、需打包 worker、无 markdown 预览）、Toast UI（npm 已 deprecated）、Milkdown / ByteMD（无源码模式或上游停滞）、md-editor-rt（多 22 个依赖且自带视觉）。
>
> 1.1 修订：并入 builder check 的核对结果——面板宽度受 `styles.css` 里 `38vw` 的封顶限制，文档模式需要同时放开这一层；宽度与模式的状态归属定在 `App.tsx` / `FilePane.tsx` 之间；markdown-it 输出的类名改由 renderer 规则直接挂上既有的 `.md-*`；主题属性是 `data-ds-theme`（不是 `data-theme`）；冲突判定统一到毫秒精度的 mtime 并加 `expectedSize`；图片相对路径以 md 文件所在目录为基准；去掉 `@types/markdown-it`（markdown-it 15 自带类型）。
>
> 1.2 修订：写计划时定下两处与 1.1 的差异——`document-io.ts` 改为直接用 `node:fs/promises`（与 `project-files.ts` 一致，不注入 fs 依赖，无头测试用真实临时目录）；`FileWriteRequest` 增加 `bom` 与 `eol`，由渲染层把读文件时拿到的 BOM/行尾原样带回去。
>
> 1.3 修订：`FileWriteResult` 增加 `size`（写回后磁盘上的字节数）。渲染层下一次保存的 `expectedSize` 必须用它，不能用读文件时的旧大小，也不能自己按字符数算——CRLF 文件的字节数算不对。
>
> 1.4 修订：自动保存的基线语义定死——`save-started` 带上待写文本、`save-succeeded` 带上**实际写出去的那份文本**，reducer 以写出的文本为新 baseline；写入期间新敲的内容不在 baseline 里，保存完成后状态仍是 `dirty`，防抖保存会自己再跑一轮。（旧写法「保存成功后比较 `state.text` 与新 baseline 再 dispatch `edited`」永远不触发：两者恒等，会把没落盘的字静默丢掉。）

## 1. 意图

文件面板（`FilePane`）现在只能浏览目录，双击文件把文件**交给系统默认程序**打开。对 `.md` 来说，这意味着：

- 跳出应用，落到另一个编辑器或浏览器；
- 看不到排版后的样子，只有源码；
- 应用本身是 agent 工作台——agent 刚改过的 `README.md` / `docs/design.md`，用户想读的时候读不到。

本设计让常见文本文件**在应用内打开**：双击即在右侧文件栏原地切换成文档视图，`.md` 默认渲染、可切源码，改动自动保存回磁盘。

## 2. 目标与非目标

**目标**

- 双击白名单扩展名的文件（`.md` `.markdown` `.txt` `.json` `.yml` `.yaml` `.toml`），右侧文件栏**原地切换**成文档视图（不是新窗口、不是主区域标签页）。
- `.md` 默认渲染视图，顶栏可切「源码」；其余文本文件只有等宽源码视图。
- 源码编辑用 CodeMirror 6，渲染用 markdown-it；两者都吃现有 `--ds-*` 设计变量，深浅主题自动跟随。
- 编辑后**自动保存**：停止输入约 500 ms 落盘一次；切换文件、切换项目、面板卸载前强制落一次。
- 写盘前检测磁盘上的文件是否在读取之后被改过（agent 或其他程序写的）。**被改过就拒绝写入**并提示，交给用户选「重新加载」或「覆盖」。
- 文档模式下文件面板可以拖得更宽（上限 480 px → 720 px），文件树模式维持原上限。
- 其余文件类型双击行为不变，仍交给系统默认程序；文档视图头部保留「用默认程序打开」作为逃生口。

**非目标**

- 不做多标签页、不做多文档并排。
- 不做语法服务、自动补全、跳转定义。
- 不做 `.toml` 语法高亮（CodeMirror 6 没有官方 TOML 语言包，`.toml` 走纯文本等宽视图）。
- 不做源码与渲染的滚动同步。
- 不做 Git 差异视图、不做图片预览窗口。
- 不支持非 UTF-8 编码的文件（见 §5.2），这类文件只读打开并提示。

**反目标**

- 不引入 DOMPurify：markdown-it 默认 `html: false` 已经挡住 raw HTML 与 `javascript:` 链接。
- 不引入 Monaco、Toast UI、md-editor-rt、highlight.js。
- 不让渲染进程碰文件系统或任何 Node API。
- 不改现有聊天消息用的轻量 `Markdown.tsx` 渲染器。

## 3. 约束

来自 `AGENTS.md`：

- 渲染进程是沙箱的，文件读写必须走 `src/main/index.ts` 的 IPC，并在 `src/shared/protocol.ts` 里声明类型。
- 视觉只用 `--ds-*` 变量，不写死颜色。
- 文案进功能命名空间 `src/renderer/src/i18n/files.ts`，`en` 为准，`zh` 必须补齐同样的键。
- 严格 TypeScript，`npm run typecheck` 两个 tsconfig 都要干净。

来自既有实现：

- 路径必须过 `src/main/project-files.ts` 的 `resolveInsideRoot`（拒绝绝对路径、`..` 穿越、指向项目根外的符号链接）。读写文件走同一条校验，不新开通道。
- 新 IPC 通道沿用 `files:*` 前缀。
- `src/renderer/index.html` 已有 CSP：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;`。
  - `style-src 'unsafe-inline'` 允许 CodeMirror 通过 `style-mod` 注入 `<style>`，不需要 nonce。
  - `img-src 'self' data:` 已经挡住远程图片（没有 IP 泄漏），但也意味着 md 里的相对路径图片不会自动加载——见 §5.3。
- agent 会写项目里的文件，而编辑器也会写同一个文件。**冲突检测是必需项**，不是锦上添花。

## 4. 方案对比

### 4.1 编辑器组件

| 方案 | 做法 | 取舍 |
|---|---|---|
| A **（采用）** CodeMirror 6 + markdown-it | 自己写一个 ~40 行的 `useCodeMirror` hook，源码态用 CodeMirror，渲染态用 markdown-it | 依赖最少（5 个运行时包 + 1 个类型包），主题完全走 `--ds-*`，防抖→IPC 链路自己可控；代价是要自己写「预览/源码」切换与保存状态 UI |
| B md-editor-rt | 现成的 React 组件，内部就是 CodeMirror 6 + markdown-it | 省事；代价是多 22 个依赖、自带工具栏与预览样式，跟本应用设计系统不一定合得来、后续改动受限 |
| C Monaco Editor | VS Code 同款 | 体积（unpacked 80 MB）、5 个 worker 打包、TOML 完全不支持、markdown 只有高亮没预览，全部与本项目形态相斥 |
| D 不引入编辑器 | 沿用现有 `Markdown.tsx` 只做渲染预览，编辑仍交给系统默认程序 | 不满足「可编辑自动保存」 |

选 A。理由与调研一致：CodeMirror 6 是纯 DOM，不需要 worker 或 WASM，与 `sandbox: true` 天然吻合；它的主题机制能直接写 `var(--ds-*)`，不需要像 Monaco 那样先 `getComputedStyle` 取色再注册主题。

### 4.2 Markdown 渲染器

| 方案 | 取舍 |
|---|---|
| **markdown-it 15.3（采用）** | 表格 / 链接 / 图片 / 有序列表 / 引用 / 围栏代码 / 删除线全内置；默认 `html: false` + `validateLink` 挡住 XSS；42 KB gzip |
| marked 18.4 | 默认**不安全**——raw HTML 与 `javascript:` href 原样输出，且它的 `sanitize` 选项早在 v8 就被移除，要用必须外接 DOMPurify |
| react-markdown / remark 系 | 默认不放行 raw HTML，但 `rehype-sanitize` 的默认 schema 会把 `data:image` 一并删掉；Vite 下有已知解析问题 |

选 markdown-it，并且**不打开 `html` 选项**，因此不需要 DOMPurify。

### 4.3 保存冲突

| 方案 | 取舍 |
|---|---|
| **阻止保存并提示（采用）** | 写入前比对 mtime，发现外部改动就拒绝写入，提示「重新加载 / 覆盖」；不丢 agent 的成果，也不悄悄覆盖用户 |
| 直接覆盖 | 简单，但会把 agent 刚写的内容抹掉 |
| 自动重新加载丢弃编辑 | 不丢 agent 成果，但用户自己的未保存编辑会消失 |

## 5. 设计

### 5.1 协议与 IPC

`src/shared/protocol.ts` 新增：

```ts
/** 读取项目内的一个文本文件。 */
export interface FileReadRequest {
  projectId: string
  /** 项目内的相对路径，`/` 分隔。 */
  path: string
}

/** 一个文本文件的内容与编辑器需要的元信息。 */
export interface FileReadResult {
  ok: boolean
  /** 文件内容（UTF-8 解码后的文本）。 */
  text?: string
  /** 磁盘上的字节数。 */
  size?: number
  /** 最后修改时间（ISO 字符串），保存时用来检测外部改动。 */
  modifiedAt?: string
  /** 文件带 UTF-8 BOM。 */
  bom?: boolean
  /** 文件的主导换行符，写回时保持不变。 */
  eol?: '\n' | '\r\n'
  /** 文件超过可打开的大小上限，只读或拒绝打开。 */
  tooLarge?: boolean
  /** 文件不是合法的 UTF-8，只能只读打开。 */
  notUtf8?: boolean
  error?: FileErrorCode
}

/** 写回项目内的一个文本文件。 */
export interface FileWriteRequest {
  projectId: string
  path: string
  /** 新的文件内容（不含 BOM）。 */
  text: string
  /** 编辑器读取时拿到的修改时间；主进程据此判断文件是否被外部改过。 */
  expectedModifiedAt?: string
  /** 编辑器读取时拿到的字节数，一并参与冲突判定。 */
  expectedSize?: number
  /** 文件带 UTF-8 BOM；写回时补上。 */
  bom?: boolean
  /** 文件的主导换行符；写回时统一成它。 */
  eol?: '\n' | '\r\n'
}

export interface FileWriteResult {
  ok: boolean
  error?: FileErrorCode
  /** 文件在读取之后被外部改过，本次写入被拒绝。 */
  conflict?: boolean
  /** 写入成功后的修改时间。 */
  modifiedAt?: string
  /** 写入成功后的字节数；下一次保存拿它当 `expectedSize`。 */
  size?: number
}
```

IPC 通道：

- `IPC.readProjectFile: 'files:read'`
- `IPC.writeProjectFile: 'files:write'`

`AgentBridge` 增加 `readProjectFile(request)` / `writeProjectFile(request)` 两个方法；`src/preload/index.d.ts` 同步。

读图片（§5.3 的相对路径图片）复用 `files:read` 的结果里的 `text`？不行——图片是二进制。所以另加一条：

- `IPC.readProjectImage: 'files:read-image'`，返回 `{ ok, dataUrl?, error? }`，只接受图片扩展名与 ≤ 1 MB 的文件。

### 5.2 主进程

新建 `src/main/document-io.ts`，只做纯逻辑，风格对齐 `src/main/project-files.ts`（直接用 `node:fs/promises`，**不 import electron**，无头测试用真实临时目录即可）：

```ts
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
export const MAX_IMAGE_BYTES = 1024 * 1024

export function normalizeMtime(mtimeMs: number): string
export async function readProjectDocument(root: string, relativePath: string): Promise<FileReadResult>
export async function writeProjectDocument(root: string, request: FileWriteRequest): Promise<FileWriteResult>
export async function readProjectImage(root: string, relativePath: string): Promise<FileImageResult>
```

这三个函数都以**项目根目录 + 相对路径**为入参，内部用 `resolveProjectEntry` 做路径校验；`workspace.ts` 负责把 `projectId` 解析成项目根目录后再调用。

`readProjectDocument(request, deps)`：

1. `resolveProjectPath` 解析路径（越界 / 不存在 → 对应错误码）。
2. `stat` 取大小；超过上限（**2 MB**）→ 返回 `tooLarge: true`，不给内容。读完之后再核对一次实际读到的字节数——文件可能在 `stat` 与 `readFile` 之间变大。
3. `readFile` 读成 Buffer，用 `new TextDecoder('utf-8', { fatal: true })` 严格解码。**解码失败 → 返回 `notUtf8: true`**，只读打开，不允许编辑（避免用 U+FFFD 回写把文件改坏）。
4. 去掉 BOM（记 `bom`），统计 CRLF 与 LF 的数量，多的那个作为 `eol`。
5. 返回 `text`、`size`、`modifiedAt`（`stat.mtimeMs` 的 ISO 串）、`bom`、`eol`。

**mtime 的归一化**：`stat.mtimeMs` 可能带亚毫秒小数，而 `toISOString()` 只到毫秒。统一用一个 `normalizeMtime(mtimeMs) => new Date(Math.trunc(mtimeMs)).toISOString()`，读、写、比较三处都用它——否则同一次写入后紧接着的第二次保存会误报冲突。

`writeProjectDocument(request, deps)`：

1. 再次 `resolveProjectPath`（**写盘必须重新校验**，不信任渲染层缓存的绝对路径）。
2. `stat` 取当前 mtime 与大小；与 `expectedModifiedAt` / `expectedSize` 任一不一致 → 返回 `conflict: true`，**不写**。目标是目录 → `not_directory`（与读路径一致）。
3. 内容按请求里的 `bom` 与 `eol` 还原（渲染层读文件时拿到这两个值，写回时原样带回去：行尾统一成原文件的主导换行符，带 BOM 的文件补回 BOM）。
4. `writeAtomic`：在同目录写临时文件（`.<name>.tuo-tmp-<随机后缀>`），把原文件的 `mode` 带过去，再 `rename` 覆盖原文件。同目录保证 rename 是同一文件系统内的原子操作；临时文件失败时清理。临时名带随机后缀，免得覆盖项目里本来就有的同名文件，也免得两次并发写抢同一个路径。
5. 返回新的 `modifiedAt`（同一个归一化函数）和写回后的字节数 `size`——渲染层下一次保存的 `expectedSize` 用它，否则第二次保存会被误判成冲突。

冲突检测用 mtime（毫秒精度）+ 字节数，不引入内容哈希（那要求每次保存都全量读一遍磁盘）。

### 5.3 渲染进程

**文件面板状态机**（`FilePane.tsx`）：

- 视图状态从单一文件树扩成两种：`tree`（现状）与 `document`（新）。这两个状态**留在 `FilePane` 内部**（它们决定面板里渲染什么）。
- 双击文件行（或 Enter）时按扩展名分流：
  - 在白名单内 → 切到 `document` 视图，调用 `files:read`；
  - 不在白名单内 → 保持现状，调用 `files:open-with-default`。
- 目录行的展开行为不变。
- 文档视图头部有「返回」按钮，回到文件树（清掉文档状态）。
- 切换项目时文档视图关闭，回到文件树。
- 面板**宽度相关的状态住在 `App.tsx`**：`FilePane` 通过新增的 `onModeChange(mode: 'tree' | 'document')` 回调把模式告诉 `App`，由 `App` 决定宽度上限与 CSS 变量。理由：宽度常量（`FILE_PANE_MAX` 等）本来就在 `App.tsx`，让模式回到那儿可以避免两处各存一份宽度规则。

**白名单**（`.md` `.markdown` `.txt` `.json` `.yml` `.yaml` `.toml`）。判定只看小写扩展名；`.md` 之外的类型一律等宽源码视图。

**新组件 `src/renderer/src/components/DocumentView.tsx`**：

- 属性：`projectId`、`path`、`node`、`onBack`。
- 头部：文件名（可加相对路径）、`.md` 的「渲染 / 源码」切换、「用默认程序打开」、返回按钮、保存状态。
- 主体两种：
  - **渲染态**：markdown-it 渲染出的 HTML。`html: false`（不解析 raw HTML），`linkify: true`，`typographer: false`（保持中文标点原样）。
  - **源码态**：CodeMirror 6。

**渲染态的类名**：既有 `.md-*` 规则是按类名写的（`.md-code` 在 `<pre>` 上、`.md-inline-code` 在 `<code>` 上），markdown-it 输出的是裸标签，CSS 没法直接套。所以给 markdown-it 加 renderer 规则，在输出时**直接挂上现有类名**：`fence` → `<pre class="md-code">`、`code_inline` → `<code class="md-inline-code">`、标题 → `<h3 class="md-heading level-N">`、无序/有序列表 → `<ul class="md-list">`、表格 → `<table class="md-table">`（外层 `<div class="md-table-wrap">`）、段落 → `<p class="md-paragraph">`。这样既有一批 CSS 原样生效，也不用复制一份样式。

**CodeMirror 接入**（`src/renderer/src/components/CodeEditor.tsx`，自写 hook，不引 `@uiw/react-codemirror`）：

- 语言：`.md` → `@codemirror/lang-markdown`（GFM 表格需要 `markdown({ base: markdownLanguage })`，具体导出名实现时以包源码为准）、`.json` → `@codemirror/lang-json`、`.yml`/`.yaml` → `@codemirror/lang-yaml`、其余 → 无语言包（纯文本）。
- 主题：`EditorView.theme({...})` + `HighlightStyle.define([...])` + `syntaxHighlighting(...)`，颜色全部写 `var(--ds-*)`；放进一个 `Compartment`，监听 `document.documentElement.dataset.dsTheme` 变化时 `reconfigure`，深浅主题跟随。**注意属性名是 `data-ds-theme`**（`theme.tsx` 写的是 `dataset.dsTheme`，CSS 选择器是 `:root[data-ds-theme='dark']`），不是 `data-theme`。用 `MutationObserver` 观察该属性。
- 外部换文件时用 `view.dispatch({ changes: { from: 0, to: doc.length, insert: newText } })` 回灌内容，不直接改 DOM。

**自动保存**：

- CodeMirror 的 `updateListener` → `onChange(text)` → 组件内 `useState` 保存草稿并标记 dirty。
- `useEffect` 里做 500 ms 防抖 → `window.agent.writeProjectFile({ projectId, path, text, expectedModifiedAt })`。
- 保存的基线是**实际写出去的那份文本**：发起写请求时把待写文本交给 `save-started`，写回来时把同一份文本交给 `save-succeeded`，reducer 用它做新 baseline。
  - 写入期间新敲的字不在写出去的那份文本里，所以 `state.text !== baseline`，保存完成后状态保持 `dirty`，头部显示「有未保存的改动」，防抖保存会自己再跑一轮把新内容存下去。
  - 不需要「保存后再比较一次、再 dispatch `edited`」那套补救：那样比的是同一份文本，永远相等，会把没落盘的字静默丢掉。
- 保存成功：更新 `modifiedAt` 与写回后的字节数，基线换成写出去的文本；编辑器当前文本与它相同时头部显示「已保存」，不同时显示「有未保存的改动」。
- 返回 `conflict`：头部显示冲突横幅与两个按钮——
  - 「重新加载」：重新 `files:read`，丢弃本地草稿；
  - 「覆盖」：不带 `expectedModifiedAt` 再写一次。
- 其他失败：显示错误文案，保留草稿不丢。
- 切换文件、切换项目、组件卸载前 `flush` 一次（把 pending 的防抖计时器立刻触发）。
- 保存请求并发控制：同一时刻只发一个写请求，后来的编辑排队合并成一次写。

**渲染态的图片**（我的取舍，实现时如不需要可去掉）：md 里指向项目内文件的相对路径图片，CSP 与渲染层 origin 都不会自动加载。做法是给 markdown-it 加一条 image rule：**相对路径以 md 文件所在目录为基准**（不是项目根），拼成项目内相对路径后调 `files:read-image` 取 data URL 塞进 `src`；远程图片保持 CSP 现状（不加载，显示 alt 文本）。图片大小上限 1 MB，扩展名限 `png jpg jpeg gif webp svg`。

**链接点击**：渲染态里点链接不能让窗口导航走。在容器上拦截 click，只放行 `http:` `https:` `mailto:`，用 `window.open(url, '_blank')` 触发主进程既有的 `setWindowOpenHandler`（→ `shell.openExternal`）。主进程那一侧也补一层同样的协议白名单（现在是无条件 `openExternal`，本次顺手收紧）。

**文件面板宽度**：`App.tsx` 的宽度上限按视图模式区分——文件树模式 480 px，文档模式 720 px。进入文档模式时若当前宽度 < 520 px，自动拉到 520 px 并记住（文档要能读，280 px 太窄）；宽度仍可继续拖到 720 px。切回文件树时宽度回到文件树上限内的原值。

两处限制都要放开，否则 720 px 根本到不了：

- **CSS 层**：`styles.css` 的栅格是 `min(var(--file-pane-width, 280px), 38vw)`，`38vw` 的封顶会盖掉任何更大的宽度（1200 px 窗口下只有 456 px）。改成 `min(var(--file-pane-width, 280px), var(--file-pane-max, 38vw))`，由 `App.tsx` 在文档模式下把 `--file-pane-max` 设成 `56vw`，文件树模式保持 `38vw`。
- **TS 层**：`App.tsx` 的 `FILE_PANE_MAX`（480）按模式取：文件树 480、文档 720。存储仍是一个键 `tuo-agent.file-pane-width`（存原始像素值），按当前模式各自 clamp；拖动时的上限也跟着当前模式走。

### 5.4 i18n

`src/renderer/src/i18n/files.ts` 新增键（`en` 与 `zh` 同时补）：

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

### 5.5 依赖

新增运行时依赖（全部 MIT）：

```
codemirror@^6.0.2               # 元包：basicSetup + EditorView + EditorState
@codemirror/lang-markdown@^6.5.3
@codemirror/lang-json@^6.0.2
@codemirror/lang-yaml@^6.1.4
markdown-it@^15.3.0             # 自带类型（dist/markdown-it.d.cts），不需要 @types
```

不引入：`@types/markdown-it`（markdown-it 15 自带类型，同时装会撞重复标识符）、`@uiw/react-codemirror`、`@codemirror/language-data`、`monaco-editor`、`marked`、`react-markdown`、`dompurify`、`highlight.js`。

### 5.6 样式

- 渲染态复用现有 `.md-*` 类名（`.md-heading` `.md-paragraph` `.md-list` `.md-code` `.md-inline-code` `.md-strong` `.md-table*`），markdown-it 输出的标签用一层选择器映射到这些类名，视觉与聊天消息一致。
- 新增 `.doc-view` / `.doc-head` / `.doc-body` / `.doc-status` / `.doc-conflict` 等类，只用 `--ds-*` 变量。
- CodeMirror 编辑器背景、边框、选区、token 颜色全部写 `var(--ds-*)`；不引入 `@codemirror/theme-one-dark`，深浅两套靠 `EditorView.theme` 的 `dark` 选项与 CSS 变量切换。

### 5.7 验证

- `scripts/verify-projects.mjs` 增加一节 `Document read and write`：
  - 读普通文本文件：内容、`size`、`modifiedAt`、`eol` 正确；
  - 带 BOM 的文件：`bom` 为真，写回后 BOM 仍在；
  - CRLF 文件：写回后行尾仍是 CRLF；
  - `..` 穿越与绝对路径 → `outside`；不存在的文件 → `not_found`；
  - 非 UTF-8 文件 → `notUtf8`；
  - 超过 2 MB → `tooLarge`；
  - 写盘：mtime 一致 → 成功；`expectedModifiedAt` 过期 → `conflict` 且磁盘内容未变；
  - 写盘保留原文件权限位。
- `scripts/verify-ui.mjs` 增加一步：
  - 双击 `README.md` → 断言文档视图出现且渲染出标题；
  - 切到源码 → 断言 CodeMirror 编辑区存在；
  - 改内容 → 等自动保存 → 断言磁盘文件已更新；
  - 外部改写文件后再触发保存 → 断言冲突横幅出现。
- `npm run typecheck` 必须干净。

## 6. 留给实现的部分

- markdown-it 的插件取舍：任务列表（`- [ ]`）与脚注是否支持（前者有维护中的 `@hackmd/markdown-it-task-lists`，后者 `markdown-it-footnote`）。
- CodeMirror 的 `basicSetup` 是否精简（默认带 HTML 标签补全，对 markdown 无用）。
- 图片 data URL 的缓存策略（同一张图反复出现时的缓存）。
- 自动保存的防抖时长最终值（暂定 500 ms）。
- 文档视图头部是否显示文件大小与修改时间。
- 冲突提示的具体文案与按钮顺序。
