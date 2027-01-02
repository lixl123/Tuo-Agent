# Tuo Agent — 基于 pi 的桌面端 Agent

> 面向 agent 的项目说明见 [AGENTS.md](./AGENTS.md)。

一个用 [pi coding agent SDK](https://github.com/earendil-works/pi) 作为内核的桌面应用：
Electron 主进程里**进程内**嵌入 pi 的 `AgentSession`，通过 IPC 把流式事件推给 React 渲染进程。

```
┌──────────────── Electron ────────────────────────────────┐
│  Renderer (React)  ──IPC──▶  Main (Node, ESM)             │
│                                  │                        │
│                    createAgentSession({ cwd })             │
│                    session.prompt / steer / followUp      │
│                    session.subscribe(...)  ──▶ UI 事件流   │
│                    pi 配置：~/.pi/agent (models/auth)      │
└───────────────────────────────────────────────────────────┘
```

## 目录结构

```
src/
  shared/protocol.ts     主进程与渲染进程共享的事件/接口类型
  main/index.ts          Electron 主进程：窗口、IPC、原生对话框
  main/workspace.ts      项目、会话、每会话一个 AgentHost、模型配置
  main/project-store.ts  projects.json 持久化（userData，0600）
  main/project-files.ts  文件栏目录读取与路径越界校验
  main/document-io.ts    项目文本文件读写（UTF-8 校验、BOM/换行保留、原子写、冲突检测）
  main/external-url.ts   外部链接协议白名单与「同页」比较
  main/menu.ts           原生菜单模板（按语言生成）
  main/agent-host.ts     单个 pi 会话封装：事件归一化、prompt/abort 队列语义
  preload/index.ts       contextBridge 暴露的 window.agent 桥
  renderer/src/App.tsx   应用外壳：侧边栏 + 顶栏 + 概览/对话 + 输入区 + 右侧文件栏
  renderer/src/state.ts  事件 → UI 状态 reducer（会话级 + 工作区级）
  renderer/src/document-format.ts    应用内打开的扩展名白名单与编辑器语言（纯函数）
  renderer/src/markdown-renderer.ts  文档视图的 markdown-it 渲染（纯函数）
  renderer/src/document-autosave.ts  文档自动保存状态机（纯函数）
  renderer/src/document-paths.ts     文档内相对路径解析（纯函数）
  renderer/src/components/
    Sidebar.tsx          左侧导航（项目分组、会话列表、插件入口）
    ProjectHome.tsx      首页项目概览与空状态入口
    FilePane.tsx         右侧当前项目文件树（懒加载、刷新、可折叠/拖动）与文档视图切换
    DocumentView.tsx     应用内文档视图（渲染/源码切换、自动保存、冲突提示）
    CodeEditor.tsx       CodeMirror 6 源码编辑器
    FileContextMenu.tsx  文件行右键菜单（自绘、键盘可操作）
    file-action-runner.ts 文件栏 OS 动作的调用与失败日志（渲染进程侧）
    Composer.tsx         DSH 风格输入卡片（附件行 + 输入行 + 发送按钮 + `/` 与 `@` 建议菜单）
    composer-triggers.ts 输入框触发解析、补全插入与技能过滤（纯函数）
    i18n/composer.ts     建议菜单语言包（特性命名空间）
    Hero.tsx             空状态首屏与建议 chips
    ProcessRow.tsx       工具调用步骤行（状态点、参数摘要、输出展开）
    ReasoningRow.tsx     可折叠 thinking 行（流式时右侧渐隐）
    StatsPills.tsx       token / 耗时统计条
    SettingsDialog.tsx   设置弹窗：模型选择 + 思考等级
    ImageAttachments.tsx  图片附件缩略图栏（预览 / 移除）
    Markdown.tsx         轻量 Markdown（标题、列表、代码块、表格）
    i18n/translations.ts 中英文案表（en 为类型基准，zh 必须补全）
    i18n/settings.ts     设置弹窗语言包（特性命名空间）
    i18n/images.ts       图片附件语言包（特性命名空间）
    i18n/index.tsx       I18nProvider / useI18n / useNamespace
scripts/smoke-test.mjs   不开 UI 的冒烟测试
scripts/verify-features.mjs  验证模型切换与图片附件（真实调用 pi）
scripts/verify-projects.mjs  项目存储 / 多会话路由 / 文件路径校验 / 文件搜索的无头验证
scripts/verify-composer.mjs  输入框 `/` 技能与 `@` 文件触发逻辑的无头验证
scripts/verify-document.mjs 文档视图纯函数的无头验证（格式表、markdown 渲染、自动保存、相对路径）
scripts/verify-ui.mjs    基于 CDP 的真实界面冒烟（先 npm run build）
```

## 项目、会话与文件栏

- **项目**：一个项目即一个本地文件夹。通过主进程原生目录选择框添加，列表与选中状态持久化在
  `app.getPath('userData')/projects.json`（0600）。移除项目或会话不会删除磁盘文件夹；文件夹缺失时
  界面给出提示并继续可用。首页（Project overview）展示项目概览，侧边栏按项目分组列出会话。
- **多项目 / 多会话**：每个会话拥有独立的 `AgentHost`，以所属项目文件夹为 cwd；切换项目或会话
  不会中断后台流式输出，侧边栏会话状态点显示运行中。流式事件以 `{ sessionId, projectId, event }`
  信封下发，渲染进程按会话折叠状态；刷新界面可通过状态快照恢复全部项目、会话与运行状态。
- **右侧文件栏**：读取当前项目文件夹，目录优先、懒加载子目录、显示文件大小/扩展名，隐藏
  `.git` / `node_modules` 等噪音目录；刷新按钮、折叠与拖动调宽均可用。所有读取走主进程 IPC，
  主进程用 `path.resolve` / `path.relative` / `realpath` 校验路径在项目根目录内，拒绝绝对路径、
  `..` 越界与指向项目外的符号链接。
- **双击打开文件**：双击文件行，常见文本文件在右侧原地打开（见「应用内文档视图」），其余文件
  仍用系统默认程序打开（与右键菜单里的「用默认程序打开」是同一条 IPC，主进程同样先做路径校验）；
  文件行是按钮，聚焦后按 Enter 同样可以打开。单击不会触发打开，双击目录只会展开一次而不会来回折叠。

## 应用内文档视图

常见文本文件不用离开应用就能读、能改：双击文件栏里的 `.md` / `.markdown` / `.txt` / `.json` /
`.yml` / `.yaml` / `.toml`，右侧文件栏原地切换成文档视图；其余文件仍然交给系统默认程序。

- **渲染与源码**：`.md` / `.markdown` 默认渲染成 HTML（标题、列表、表格、代码块），右上角可在
  「预览 / 编辑」之间切换；其余文档只有源码视图，用 CodeMirror 6 编辑，按扩展名高亮
  （markdown / JSON / YAML / 纯文本）。
- **自动保存**：停手 500 毫秒后自动写回磁盘。同一时刻只有一次写入在途，后续改动由写入循环
  依次带上，不会互相踩。写盘走「同目录临时文件 + rename」的原子替换，并保留原来的权限位、
  UTF-8 BOM 与换行风格。返回文件列表或切换到别的文件时，未落盘的改动会先写出去。
- **冲突提示**：写入时带上读文件时的修改时间与字节数；磁盘上被外部改过（比如 agent 刚重写了
  同一个文件）就拒绝写入，界面给出提示，可以选择「重新加载」或「覆盖写入」。
- **只读场景**：非 UTF-8 文本以只读方式打开——内容按有损解码显示，只供查看；主进程拒绝写入这类
  文件，解码出的替换字符永远不会落盘。超过 2 MB 的文件不进编辑器，只提示原因。
- **图片与链接**：文档里的相对图片按文档所在目录解析，由主进程读成 data URL 加载；文档里的
  http / https / mailto 链接交给系统浏览器，应用窗口本身不导航。
- **面板宽度**：文档视图下右侧栏会自动加宽（打开文档时至少 520 px，拖动上限 720 px；文件树
  的拖动上限是 480 px）；关闭文档后回到打开文档之前的宽度。

## 设置与模型选择

顶栏齿轮按钮打开设置弹窗（DSH 风格）：

- **模型列表**：来自 pi 本机配置的可用模型（`ModelRuntime.getAllAvailable()`），按供应商分组，
  显示名称、id、上下文窗口、思考能力徽标；点击即切换（`session.setModel`）。
- **思考等级**：off / minimal / low / medium / high / xhigh / max（`session.setThinkingLevel`）。
- **搜索过滤**、加载/失败重试、Esc/遮罩关闭；中英文文案各一套。

## 图片附件

- **选择文件**：原生多选对话框 → 读盘 → dataURL（`settings:pick-images`）。
- **粘贴截图**：Ctrl/Cmd+V 时读取系统剪贴板图片（Electron 45 的 W3C clipboard API），文本粘贴不受影响。
- **拖拽投放**：拖入图片文件，渲染进程用 FileReader 转 dataURL。
- **预览与移除**：缩略图栏点击放大预览，× 移除；仅有图片时也可发送。
- **送达模型**：主进程把 dataURL 还原为 pi 的 `ImageContent`（base64），通过
  `session.prompt(text, { images })` 交给模型。

## 输入框技能与文件引用

输入卡片支持两个建议菜单，↑↓ 选择、Enter/Tab 插入、Esc 关闭：

- **`/` 技能菜单**：在消息开头输入 `/` 打开，列出当前会话已加载的技能（`agent:list-skills`
  读取 pi `resourceLoader.getSkills()`，与 pi 展开 `/skill:name` 用的是同一份列表），继续输入可
  按名称/描述过滤。选中后插入 `/skill:<name> `，发送时由 pi 展开为完整技能说明。
- **`@` 项目文件**：在文本开头或空白后输入 `@` 打开，按路径搜索当前项目文件
  （`files:search`，主进程遍历时跳过 `.git` / `node_modules` 等噪音目录与符号链接）。选中后
  插入 `@<相对路径> `，模型可据此用文件工具读取；`@` 前必须是空白或行首，因此邮箱不会误触发。

文档视图里的 `.md` 用 markdown-it 渲染；聊天消息仍然走既有的轻量渲染器（`Markdown.tsx`），
两者互不影响，不要合并。

## 视觉设计（对齐 DeepSeek Harness）

页面样式直接取自 [deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
的开源设计系统，并按其令牌命名重建：

| 维度 | 来源 | 本项目实现 |
|---|---|---|
| 颜色令牌 | `packages/client/ui-theme/src/styles/design-platform.css` | `styles.css` 顶部 `--ds-*` 静态调色板 + 深/浅主题别名 |
| 品牌色 | DeepSeek 蓝 `#5686FE` / `#4176E6` | `--ds-brand`（按钮、状态点、强调） |
| 中性色 | bluish 冷灰阶（50→1000） | 表面、边框、文本四级 |
| 圆角 | `3 / 6 / 9 / 12 / 14 / 20` | `--ds-radius-*`，输入卡片用 20（panel） |
| 字体 | 系统字体栈 + PingFang SC / 微软雅黑；代码用 SF Mono / JetBrains Mono | `--ds-font-text` / `--ds-font-code` |
| 动效 | `0.2s cubic-bezier(0.4,0,0.2,1)` | `--ds-duration` / `--ds-ease` |
| 布局 | 侧栏 + 居中列；对话列宽 748px，输入卡片 820px | `--ds-chat-content-width` / `--ds-composer-card-max-width` |
| 组件 | `AppFrame` / `ChatView` / `MessageItem` / `ReasoningRow` / `InputBar` / `QueueDock` | `Sidebar` / 对话列 / 用户右对齐气泡 / thinking 折叠 / 输入卡片 / 排队坞 |
| 细节 | 0.5px 发丝描边、流程行 4px 间距、assistant 12px 间距、user 气泡 0.702 列宽 | 对应 CSS 规则 |

深色 / 浅色主题可在顶栏切换（`data-ds-theme`）。

## 运行

```bash
npm install
npm run dev          # 开发模式（Vite HMR + Electron）
npm run build        # 构建到 out/
npm run preview      # 预览构建产物
npm run typecheck    # 主进程 + 渲染进程类型检查
npm run package:win  # 打包 Windows 安装包（electron-builder）
npm run package:mac  # 打包 macOS 安装包（electron-builder，输出 release/*.dmg）
node scripts/verify-projects.mjs  # 无头验证新逻辑（无需 API Key）
node scripts/verify-composer.mjs  # 无头验证 `/` 与 `@` 触发逻辑
node scripts/verify-document.mjs  # 无头验证文档视图的纯函数
node scripts/verify-ui.mjs        # 界面冒烟（隔离的临时 userData，不触碰真实项目）
```

冒烟测试（直接跑 SDK，验证模型与鉴权是否可用）：

```bash
node scripts/smoke-test.mjs "用一句话介绍自己"
```

### macOS 安装包打不开（“已损坏，无法打开”）

下载的 App 如果没有被有效签名，macOS 会直接拒绝启动，弹窗显示
**“Tuo Agent” 已损坏，无法打开。你应该将它移到废纸篓。**

原因：没有 Developer ID 证书时 electron-builder 会跳过签名，App 保留的是 Electron
二进制自带的 linker 签名，它没有封装 App 包的资源，`codesign --verify` 报
`code has no resources but signature indicates they must be present`。

打包流程已经修好：`scripts/sign-mac-app.mjs` 作为 electron-builder 的 `afterPack` 钩子，
在没有 Developer ID 证书时会用 ad-hoc 签名补签，保证产物是合法可启动的包。

对已经下载/安装的旧版本，手动修复一次即可：

```bash
node scripts/sign-mac-app.mjs "/Applications/Tuo Agent.app" --strip-quarantine
```

（清掉下载隔离标记并重新签名；之后重新打开应用。首次打开仍可能需要右键 → 打开。）

要彻底免去这一步，需要用 Developer ID 证书签名并做公证，CI 已预留
`MAC_CSC_LINK` / `MAC_CSC_KEY_PASSWORD` / `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` /
`APPLE_TEAM_ID` 这几个密钥。

## 关键设计

- **模型与鉴权**：直接复用你本机 pi 的配置（`~/.pi/agent/models.json`、`auth.json`），
  无需在应用里重复配置密钥。
- **工作目录**：Agent 在“当前项目”的本地文件夹中运行；输入框里的项目 chip 可回到项目概览切换项目。
- **流式渲染**：`message_update` 携带累计消息快照，直接替换渲染；
  `message_end` 是权威结果；`agent_settled` 表示本轮彻底结束（`agent_end` 之后可能还有重试/排队）。
- **排队语义**：Agent 忙碌时再次发送，UI 可选 **follow-up**（本轮结束后处理）或
  **steer**（立即插入当前轮），对应 SDK 的 `session.followUp()` / `session.steer()`。
- **工具调用**：`tool_execution_start/update/end` 渲染为可折叠卡片，展示参数、输出与耗时。
- **安全**：渲染进程 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`，
  只通过 preload 暴露受限的 `window.agent` API。

## 国际化

- 语言包：`src/renderer/src/i18n/translations.ts`，`en` 为类型基准（键集合即 `TranslationKey`），
  `zh` 声明为 `Record<TranslationKey, string>`，漏翻会直接编译报错。
- 特性级文案放在各自的命名空间文件（`i18n/settings.ts`、`i18n/images.ts`、`i18n/workspace.ts`、
  `i18n/files.ts`），经 `useNamespace()` 读取，
  特性并行开发时不会互相改同一个语言包。
- 运行时优先级：`?lang=en|zh` 深链参数 > `localStorage` 用户选择 > 系统语言（`navigator.languages`）。
- 切换器在顶栏右侧（English / 中文），结果写入 `localStorage`，并同步
  `document.documentElement.lang`（zh-CN / en）。
- **原生菜单栏也跟界面语言**：macOS 的应用菜单由主进程按模板生成（`main/menu.ts`），
  渲染层通过 `ui:locale` 把当前语言告诉主进程，切换语言后菜单立即重建。
  每一项都带自己的文案——只用系统角色的菜单项会停在系统语言上。

## 调试开关

| 环境变量 | 作用 |
|---|---|
| `HR_DEBUG_EVENTS=1` | 主进程打印每一条 pi 事件类型 |
| `HR_DEBUG_FILE_ACTIONS=1` | 主进程打印文件栏的打开/定位目标而不真正执行 |
| `HR_SMOKE_PROMPT="..."` | 启动后自动发送一条 prompt，便于无头验证 |
| `HR_LANG=en\|zh` | 强制界面语言（等同 `?lang=` 深链参数） |
| `HR_SEARCH="settings=1&demoImage=1"` | 启动时打开设置弹窗 / 附带一张演示图片 |
| `HR_USER_DATA=/tmp/...` | 临时改写 userData 目录，供自动化冒烟测试隔离使用 |
| `REMOTE_DEBUGGING_PORT=9222` | 暴露渲染进程 CDP（检查/截图界面） |
| `npm run verify:features` | 验证模型列表、模型切换、思考等级与图片附件（真实调用 pi） |
| `node scripts/verify-projects.mjs` | 无头验证项目存储、多会话路由、文件路径校验与文件搜索 |
| `node scripts/verify-composer.mjs` | 无头验证输入框 `/` 技能与 `@` 文件触发逻辑 |
| `node scripts/verify-document.mjs` | 无头验证文档视图的格式表、markdown 渲染、自动保存状态机与相对路径解析 |
| `node scripts/verify-ui.mjs` | 真实界面冒烟（先构建，使用临时 userData） |

## 下一步可扩展方向

- 会话历史持久化与分叉（`SessionManager` 目前使用 `inMemory()`，`AgentSessionRuntime.fork`）
- 文件 Diff 视图（复用 pi 的 `edit-diff` 工具产出）
- MCP 服务器管理（`createMcpExtension` + `DefaultResourceLoader`）
- 多窗口 / 每个窗口独立工作目录
- 打包体积优化（pi SDK 依赖较重，可考虑改为 RPC sidecar 分发）
