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
  main/index.ts          Electron 主进程：窗口、IPC、工作目录
  main/agent-host.ts     pi 会话封装：事件归一化、prompt/abort 队列语义
  preload/index.ts       contextBridge 暴露的 window.agent 桥
  renderer/src/App.tsx   应用外壳：侧边栏 + 顶栏 + 对话区 + 输入区
  renderer/src/state.ts  事件 → UI 状态 reducer
  renderer/src/components/
    Sidebar.tsx          左侧导航（工作区、会话、插件入口）
    Composer.tsx         DSH 风格输入卡片（附件行 + 输入行 + 发送按钮）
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
```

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
```

冒烟测试（直接跑 SDK，验证模型与鉴权是否可用）：

```bash
node scripts/smoke-test.mjs "用一句话介绍自己"
```

## 关键设计

- **模型与鉴权**：直接复用你本机 pi 的配置（`~/.pi/agent/models.json`、`auth.json`），
  无需在应用里重复配置密钥。
- **工作目录**：Agent 在“Workspace”文件夹中运行，点顶栏 `Workspace…` 可切换目录。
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
- 特性级文案放在各自的命名空间文件（`i18n/settings.ts`、`i18n/images.ts`），经 `useNamespace()` 读取，
  特性并行开发时不会互相改同一个语言包。
- 运行时优先级：`?lang=en|zh` 深链参数 > `localStorage` 用户选择 > 系统语言（`navigator.languages`）。
- 切换器在顶栏右侧（English / 中文），结果写入 `localStorage`，并同步
  `document.documentElement.lang`（zh-CN / en）。

## 调试开关

| 环境变量 | 作用 |
|---|---|
| `HR_DEBUG_EVENTS=1` | 主进程打印每一条 pi 事件类型 |
| `HR_SMOKE_PROMPT="..."` | 启动后自动发送一条 prompt，便于无头验证 |
| `HR_LANG=en\|zh` | 强制界面语言（等同 `?lang=` 深链参数） |
| `HR_SEARCH="settings=1&demoImage=1"` | 启动时打开设置弹窗 / 附带一张演示图片 |
| `npm run verify:features` | 验证模型列表、模型切换、思考等级与图片附件（真实调用 pi） |

## 下一步可扩展方向

- 会话列表 / 分叉（`SessionManager`、`AgentSessionRuntime.switchSession/fork`）
- 文件树与 Diff 视图（复用 pi 的 `edit-diff` 工具产出）
- MCP 服务器管理（`createMcpExtension` + `DefaultResourceLoader`）
- 多窗口 / 每个窗口独立工作目录
- 打包体积优化（pi SDK 依赖较重，可考虑改为 RPC sidecar 分发）
