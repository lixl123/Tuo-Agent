# Composer 附件按钮改造设计

日期：2027-01-01
状态：待评审
分支：`lixl123/v0.2.2`（工作树 `/Users/long/orca/workspaces/Tuo-Agent/v0.2.2`）

## 意图

对话输入框里的「添加图片」按钮实际上只能加图片。真实场景里，用户要贴的是配置文件、日志、代码片段、Excel、PDF，是任意文件。按钮语义应该从「添加图片」变成「添加附件」，视觉上收敛成一个通用的「+」图标。

## 目标

- 输入框左下角的按钮变成纯「+」图标，点击后可以选择任意文件（图片仍然支持）。
- 附件在缩略图栏里统一展示：图片出缩略图，其他文件出文件图标块（图标 + 文件名 + 大小）。
- 拖拽和粘贴两条入口跟按钮保持一致，都能加非图片文件。
- 非图片文件能真正送进模型，而不只是显示在界面上。

## 非目标

- 不做附件的持久化：附件只在当前输入框有效，发出后清空。
- 不做上传、断点续传、云端存储。
- 不改预览浮层以外的其他交互，不动模型/思考级别切换器。

## 约束

- **pi SDK 的用户消息只支持 `text` 和 `image` 两种内容**（`prompt(text, { images })`、`steer`、`followUp` 都是这个形状），没有 file 内容类型。所以文件必须转成文本或者路径才能进模型，这是整个设计的核心约束。
- **文件操作留在主进程**：拖拽进来的文件用 `webUtils.getPathForFile` 取绝对路径，读文件内容由主进程做，渲染层不直接读磁盘。
- Electron 45，`webUtils.getPathForFile` 自 Electron 29 起可用。
- 代码与标识符用英文，界面文案用中文，`docs/` 正文用中文。

## 方案对比

| 方案 | 做法 | 取舍 |
| --- | --- | --- |
| A 路径引用 | 一律只把绝对路径写进提示词，模型用自带的 Read 工具自己读 | 实现最简单，任意类型都能用；但每次都要多一次工具调用，且模型可能先问一句再读 |
| B 文本内联 | 文本类文件内容直接内联进提示词，二进制拒绝 | 模型直接看到内容；但大文件会撑爆上下文，需要硬上限 |
| C 混合 | 小文本文件内联，大文件和二进制给路径 | 常见场景（贴一段配置或日志）模型立刻看到内容，大文件不炸上下文；实现比 A/B 稍多 |

**选定 C 混合。** 判定规则：文件能无损解码为 UTF-8 且不超过 100 KB 时内联，否则在提示词里给出绝对路径与大小，由模型自行读取。

## 详细设计

### 1. 协议层 `src/shared/protocol.ts`

- 新增 `Attachment` 类型，取代 `ImageAttachment`：

  ```ts
  export interface Attachment {
    id: string
    name: string
    /** 'image' 走 dataUrl 送进模型；'file' 走文本内联或路径引用。 */
    kind: 'image' | 'file'
    mimeType: string
    /** 文件字节数。 */
    size: number
    /** 图片：base64 data URL。 */
    dataUrl?: string
    /** 非图片：绝对路径。 */
    path?: string
  }
  ```

- `PromptRequest.images` 改为 `attachments?: Attachment[]`。
- IPC `pickImages`（`settings:pick-images`）改为 `pickFiles`（`settings:pick-files`）。
- `AgentBridge.pickImages()` 改为 `pickFiles()`；`readClipboardImage()`、`demoImage()` 保留（剪贴板图片仍走原通道）。

### 2. 主进程 `src/main/index.ts`

- `IPC.pickFiles` handler：`dialog.showOpenDialog`，去掉图片 filter，允许多选任意文件。
  - 图片文件（png/jpg/jpeg/gif/webp/bmp）沿用现有逻辑，读成 data URL，`kind: 'image'`。
  - 其他文件：只取路径、文件名、大小、MIME（按扩展名推断，认不出则 `application/octet-stream`），`kind: 'file'`，不读内容。
- 新增 `IPC.readDroppedFiles`（`settings:read-dropped-files`）：接收渲染层传来的绝对路径数组，返回 `Attachment[]`，逻辑与 `pickFiles` 共用一份 `toAttachment(filePath)`。
- `MIME_BY_EXTENSION` 从只含图片扩展名扩成一张常用类型表（文本、代码、json、pdf、office 等），认不出的回落到 `application/octet-stream`。
- 渲染层不读磁盘这条约束对图片也保留：拖拽进来的图片同样交给主进程转 data URL，不再用 `FileReader` 在渲染层解。

### 3. 主进程 `src/main/agent-host.ts`

- `prompt(text, behavior, attachments)` 接附件数组：
  - `kind: 'image'` → 现有的 `toImageContent`，送进 `session.prompt` 的 `images`。
  - `kind: 'file'` → 发送时刻读盘判定：能无损解码 UTF-8 且 ≤ 100 KB → 内容内联；否则 → 路径引用。
- 文本组装：
  - 内联的文件按 `=== 附件: name (路径) ===` 包裹正文内容，一份文件一段。
  - 路径引用的文件在提示词末尾追加一段说明，列出每个文件的绝对路径和大小，并说明「用 Read 工具读取」。
  - 内联与路径引用可以同时存在，顺序按附件加入顺序。
- `steer` / `followUp` 分支同样要带上附件，沿用现有 `this.session.steer(text, images)` 形状；非图片附件走文本拼进 `text`。
- 文件读取失败（文件已被移动或删除）时，路径引用降级为一句「附件已不可读」的提示，不让整条消息失败。

### 4. 渲染层

- `Composer.tsx`
  - 按钮改为纯「+」图标（SVG，12×12），去掉文字 span；`title` / `aria-label` 改为「添加附件」。
  - 点击改为 `window.agent.pickFiles()`。
  - 拖拽：先 `webUtils.getPathForFile` 取路径，再走 `readDroppedFiles` IPC 换附件。
  - 粘贴：保留剪贴板图片；若剪贴板里有文件（部分平台 `clipboard.read()` 能拿到 file 列表），一并接住。
  - 附件列表状态由 `images` 改名为 `attachments`，提交时随 `onSubmit` 一起传。
- `ImageAttachments.tsx` → `Attachments.tsx`，`ImageAttachments.css` → `Attachments.css`
  - 图片条目：保持缩略图 + 名称 + 大小 + 移除按钮，点击开预览浮层。
  - 非图片条目：文件图标（回形针样式 SVG）+ 名称 + 大小 + 移除按钮，不进预览浮层。
- `preload/index.ts`：暴露 `pickFiles()`、`readDroppedFiles(paths)`、`getPathForFile(file)`。
- i18n `i18n/images.ts` → `i18n/attachments.ts`：文案整体从「图片」语义改为「附件」语义，中英文各一份。

## 留给实现者的细节

- 「无损 UTF-8」的判定：用 `Buffer.from(text, 'utf8').toString('utf8')` 与原文比对，或用 `TextDecoder('utf-8', { fatal: true })` 解码，失败即视为二进制。
- 100 KB 上限指文件原始字节数。
- 拖拽时 `webUtils.getPathForFile` 对每个 `File` 调一次，取不到路径的文件跳过并在输入框上方给一条提示。
- 现有 `?demoImage=1` 调试开关保留，继续走 `demoImage()`。

## 验收

- 点「+」能选到 `.md`、`.json`、`.pdf`、`.xlsx` 等非图片文件，缩略图栏出现文件图标块。
- 贴一段小 `.json` 进模型，模型回复里能直接引用文件内容，不需要自己再去读。
- 贴一个 5 MB 的日志文件，模型收到的是绝对路径加大小提示，回复里能说明它需要用 Read 工具读取。
- 拖拽一个 `.ts` 文件到输入框，也能成为附件。
- 图片的原有行为不变：缩略图、预览浮层、粘贴图片、拖拽图片。
