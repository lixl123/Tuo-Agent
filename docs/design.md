# hr-agent 桌面端设计文档

## 1. 文档说明

| 项目 | 内容 |
|---|---|
| 文档状态 | 草案，待评审 |
| 版本 | v0.1 |
| 对应代码版本 | 0.1.0（尚未建库） |
| 最后更新 | 2026-12-26 |
| 适用读者 | 参与实现与验收的开发者 |

### 1.1 读者读完后能做什么

读完这份文档，开发者可以独立完成三件事。

第一，写出 `agent-core` 的 Agent Loop，并把每一步的状态变化映射到前端事件。

第二，实现权限求值模块，让工具调用在默认拒绝的策略下正常工作。

第三，按第 14 章的里程碑顺序排期，并判断每个里程碑是否达到验收标准。

### 1.2 术语约定

本文中的 harness 指模型之外的运行时，包含工具调用、上下文管理、权限审批、会话存储和事件分发，不包含模型本身。

| 术语 | 含义 |
|---|---|
| Run | 一次用户输入引发的完整处理过程，从发出用户消息到模型给出最终答复 |
| Turn | Run 内的一次模型请求与工具执行，往返多次组成一个 Run |
| Step | 一个 Turn 内的单个动作，包含模型输出和一次工具调用 |
| Tool Call | 模型请求执行的一个工具调用 |
| Session | 一组连续的对话与工具记录，对应前端左侧列表中的一项 |
| Workspace | 一个会话的工作目录，是文件类工具的唯一允许根路径 |
| Provider | 模型服务提供方，例如 OpenAI、Anthropic |
| MCP Server | 通过 Model Context Protocol 接入的外部工具服务 |

## 2. 背景与目标

### 2.1 要解决的问题

桌面端 AI 工具目前存在三个常见问题。

第一，流式输出经常中断后无法恢复，长会话会丢失上下文。

第二，工具执行缺少细粒度权限，模型可以任意读写文件或执行命令。

第三，模型协议、会话记录和界面逻辑耦合在一起，换一个模型提供方就要重写一部分界面代码。

本项目用统一的 Rust 内核加薄桌面壳的结构，把这三点一次解决。

### 2.2 目标

- 桌面应用支持多会话、多模型并行运行，一个会话的运行不影响其他会话。
- 模型接入层统一各家 API 的差异，上层代码只面对一种事件格式。
- 工具默认拒绝，按规则逐条放行，所有高风险操作都需要人工确认。
- 内核不依赖界面，可单独编译为 CLI 或作为 IDE 插件运行。
- macOS 优先，Windows 与 Linux 在内核稳定后再适配。

### 2.3 不做的事

- 不做模型训练、权重部署或本地推理。
- 不做多人协作与云端账号体系。
- 不做通用自动化编排引擎，第一版只提供单 Agent 多步执行。
- 不在第一版内置插件市场。

### 2.4 关键约束

- 界面层用 Web 技术实现，通过 Tauri 2 调用 Rust。
- 模型走云端 API，密钥保存在 macOS 钥匙串。
- 所有网络与文件操作在 Rust 侧完成，界面层不直接访问网络。

## 3. 总体架构

### 3.1 分层

```text
┌───────────────────────────────────────────────────────────────┐
│ apps/desktop                                                  │
│  Vue 3 + TypeScript 界面        │  Tauri 2 壳：窗口、命令、事件  │
└───────────────┬───────────────────────────────┬───────────────┘
                │ invoke 命令                   │ emit 事件
┌───────────────▼───────────────────────────────▼───────────────┐
│ agent-core                                                    │
│  会话与 Run 管理 │ Agent Loop │ 上下文预算 │ 事件总线 │ 取消控制 │
├───────────────┬───────────────┬───────────────┬───────────────┤
│ providers     │ tools         │ mcp           │ permissions   │
│ 云 API 适配    │ 内置工具       │ MCP 客户端     │ 规则求值与审批 │
├───────────────┼───────────────┼───────────────┼───────────────┤
│ tasks         │ runtime       │ logs          │ storage       │
│ 任务队列       │ 运行环境管理   │ 日志采集       │ 会话与索引     │
├───────────────┴───────────────┴───────────────┴───────────────┤
│ secrets                                                          │
│ macOS 钥匙串                                                      │
└──────────────────────────────────────────────────────────────────┘
```

### 3.2 进程与线程模型

整个应用只有一个进程，内部按职责分成三类执行单元。

界面线程只做渲染。它不阻塞等待模型返回，所有耗时结果通过事件到达。

Agent Run 每个占一个 Tokio 任务。Run 之间的数据完全隔离，共享的只有事件总线和存储连接。

工具执行在 Run 任务内通过 `tokio::spawn` 派生。子进程类工具由 `tokio::process` 管理进程组，取消时终止整个进程组。

### 3.3 数据流

一次用户发送的完整路径如下。

1. 界面调用 `message.send`，参数是会话 ID 和文本。
2. 壳层校验会话存在，把用户消息写入 SQLite。
3. 壳层派生一个 Run 任务，任务从存储读取消息历史。
4. Run 任务组装请求，调用 Provider 的流式接口。
5. Provider 事件经归一化后变成 Agent 事件，写入事件总线。
6. 事件总线把 Agent 事件广播给界面，同时异步落盘。
7. 若模型请求了工具调用，Run 任务先走权限求值，再执行工具。
8. 需要人工确认时，Run 任务挂起并发出 `permission.requested`。
9. 界面弹出确认框，调用 `permission.resolve` 唤醒 Run 任务。
10. 工具结果写回上下文，Run 任务继续下一次模型请求，直到模型不再请求工具。

### 3.4 关键设计取舍

界面层与内核之间只传序列化数据，不传 Rust 对象。这样界面层可以独立热更新，也可以换成别的前端框架。

事件总线用广播通道（broadcast），每个订阅者拿到全量历史，不存在漏收事件的问题。界面晚于事件到达时，会先调用一次快照命令补齐状态。

权限判定放在执行工具之前，且不在界面层。这样即使界面被绕过，规则依然生效。

### 3.5 任务队列

界面发起的所有长任务都进同一个队列，不直接占用界面线程。

```text
┌──────────────┐   submit    ┌───────────────┐   spawn    ┌──────────────┐
│  界面层       │ ──────────► │  任务队列      │ ──────────► │  Tokio 任务   │
│  发起任务     │             │  优先级、串行键 │             │  执行体       │
└──────────────┘             └───────┬───────┘             └──────┬───────┘
       ▲                            │                            │
       │      progress / log        │                            │
       └────────────────────────────┴────────────────────────────┘
                            事件总线广播
```

队列条目包含任务类型、所属实例、串行键、状态、进度与取消令牌。

串行键决定并发规则。同一实例的写类任务共用一个键，排队执行。不同实例的键不同，可以并行。索引构建与只读检索不占写类键。

任务执行体统一走一个外壳，负责三件事。第一是发进度事件，界面按这个更新进度条。第二是把执行体打印的日志转成事件。第三是响应取消令牌，中断后不写半成品。

任务状态机如下。

```text
queued ──► running ──► succeeded
   │           │
   │           ├───► failed
   │           │
   └───────────┴───► cancelled
```

### 3.6 运行环境管理

需要拉起外部服务进程时，走一个独立的运行环境管理器。它管进程，不管模型。

```text
┌──────────────┐
│  运行环境管理器 │
└──────┬───────┘
       │ 1. 准备目录（从模板复制，排除产物目录）
       │ 2. 改写配置（端口、缓存、配置注入）
       │ 3. 增量部署（只拷变化文件）
       │ 4. 拉起进程（前台模式，捕获标准输出）
       │ 5. 健康检查（轮询探活地址）
       ▼
┌──────────────┐        stdout / 日志文件
│  外部服务进程 │ ──────────────────────┐
└──────────────┘                        ▼
                                  ┌──────────────┐
                                  │   日志采集器   │
                                  └──────┬───────┘
                                         │ 事件
                                         ▼
                                  事件总线 ──► 界面日志面板
```

五个步骤各有独立阶段事件，界面按阶段显示进度。任一步失败要给出失败阶段与错误原文。

进程停止分两级。先通过 shutdown 端口发停止信号，等超时后终止整个进程组。第二级是必需的，有些应用有非守护线程会让 JVM 在收到停止信号后继续存活。

日志采集分两类来源。进程标准输出用管道读取。日志文件用轮询检测文件大小增长，读取增量字节并记录偏移量。macOS 没有原生文件变更通知，轮询间隔取 500 毫秒。

目录准备这一步最容易踩坑。模板目录往往带着上一个实例的运行产物，直接复制会带上几百 MB 的垃圾。复制时必须排除 `logs`、`work`、`temp`、`webapps` 这几类目录。

配置注入这一步的产物部署目录与源目录必须分离。源目录是只读的构建产物，部署目录是可写的运行现场。

配置内容以源目录里的文件为准，不在部署目录另存一份。数据库连接这类环境配置通常就放在源目录的约定位置，跟着版本走。部署只做拷贝与转换，不生成新的配置值。

反过来，打包给外部环境时要排除环境相关文件。本地改过的数据库连接与许可证不应该跟着代码走。

健康检查用 HTTP 探活地址轮询，路径与应用实际提供的入口一致。超时要区分两种情况。连不上说明进程没起来。连得上但返回非 200 说明应用初始化失败，此时进程标准输出里的异常栈才是根因。

运行环境管理器的具体配置项、模板路径与端口分配策略，见 `docs/hrp-harness-requirements.md` 第 7.7 节。

## 4. 工程结构

### 4.1 目录

```text
hr-agent/
├── Cargo.toml
├── crates/
│   ├── protocol/           # 前后端共享的事件与命令类型
│   ├── agent-core/         # Agent Loop、会话、Run、上下文预算
│   ├── providers/          # 模型适配层
│   ├── tools/              # 内置工具
│   ├── mcp/                # MCP 客户端管理
│   ├── permissions/        # 权限规则与审批
│   ├── storage/            # SQLite 读写
│   ├── secrets/            # 钥匙串访问
│   ├── tasks/              # 任务队列、进度、取消
│   ├── runtime/            # 运行环境管理：进程、端口、部署
│   └── logs/               # 日志采集：标准输出与文件增量
├── apps/
│   └── desktop/            # Tauri 2 应用
│       ├── src-tauri/      # Rust 壳层
│       └── ui/             # Vue 3 + TypeScript 界面
├── docs/
│   └── design.md
└── scripts/
```

### 4.2 crate 职责与依赖

```text
protocol  ←── agent-core ←── providers
    ↑            ↑              ↑
    │            ├── tools ─── permissions
    │            ├── mcp
    │            ├── storage
    │            ├── secrets
    │            ├── tasks ─── runtime ─── logs
    │            └──（三个新 crate 互不依赖，只共享 protocol）
    └──（apps/desktop 依赖以上全部）
```

`protocol` 不依赖任何内部 crate，只依赖 `serde` 和 `ts-rs`。这样类型定义可以单独导出成 TypeScript 文件。

`agent-core` 不依赖界面框架，也不依赖具体 Provider 实现。Provider 通过 trait 注入。

`apps/desktop` 是唯一允许同时依赖所有 crate 的地方。

### 4.3 依赖清单

| crate | 版本 | 用途 |
|---|---|---|
| `tokio` | 1 | 异步运行时 |
| `tokio-util` | 0.7 | `CancellationToken` |
| `serde` / `serde_json` | 1 | 序列化 |
| `ts-rs` | 12 | Rust 类型导出 TypeScript |
| `thiserror` | 2 | 库内错误定义 |
| `tracing` | 0.1 | 日志与追踪 |
| `reqwest` | 0.13 | HTTP 客户端，含流式 body |
| `eventsource-stream` | 0.2 | 解析 SSE 流 |
| `rig` | 0.47 | 模型抽象、工具定义、录制回放，可按需替换 |
| `rmcp` | 3.17 | MCP 客户端与传输 |
| `rusqlite` | 0.44 | SQLite，bundled 模式 |
| `keyring` | 4 | macOS 钥匙串 |
| `uuid` | 1 | 会话、消息、Run 标识 |
| `tauri` | 2 | 桌面壳层 |
| `notify` | 8 | 文件变更监听，可选。不选则用轮询 |
| `fs_extra` | 1 | 目录复制与增量拷贝 |

表中的 `rig` 和 `rmcp` 是可选依赖。第一版先用 `reqwest` 自己实现 OpenAI 与 Anthropic 两个适配器，`rig` 留作后续替换或补充。

## 5. 核心模块设计

### 5.1 protocol

`protocol` 定义所有跨进程传输的类型，并用 `ts-rs` 自动导出到 `ui/src/types/generated.ts`。

#### 5.1.1 Agent 事件

```rust
#[derive(Debug, Clone, serde::Serialize, ts_rs::TS)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum AgentEvent {
    RunStarted { run_id: String, session_id: String },
    AssistantDelta { run_id: String, message_id: String, text: String },
    ReasoningDelta { run_id: String, message_id: String, text: String },
    ToolCallStarted { run_id: String, call_id: String, tool: String, title: String },
    ToolCallOutput { run_id: String, call_id: String, chunk: String },
    ToolCallFinished { run_id: String, call_id: String, ok: bool, duration_ms: u64 },
    PermissionRequested { request_id: String, run_id: String, call_id: String, tool: String, summary: String, detail: String },
    PermissionResolved { request_id: String, decision: Decision },
    Usage { run_id: String, input_tokens: u64, output_tokens: u64 },
    RunCompleted { run_id: String, finish_reason: String },
    RunCancelled { run_id: String },
    Error { run_id: String, message: String, code: String, recoverable: bool },
}
```

所有事件带 `run_id`。界面层用 `run_id` 过滤自己关心的流，避免多会话并发时事件互相污染。

#### 5.1.2 工具描述

```rust
#[derive(Debug, Clone, serde::Serialize, ts_rs::TS)]
pub struct ToolDescriptor {
    pub name: String,
    pub display_name: String,
    pub description: String,
    pub input_schema: serde_json::Value,
    pub source: ToolSource, // Builtin | Mcp { server: String }
}
```

界面层根据 `input_schema` 自动生成参数表单，开发者不用为每个工具写一份前端代码。

### 5.2 agent-core

#### 5.2.1 Agent Loop

```rust
pub struct RunConfig {
    pub max_steps: u32,          // 默认 50
    pub max_output_tokens: u32,  // 默认 4096
    pub context_window: u32,     // 由模型元数据给出
    pub reserved_output_tokens: u32,
}

pub enum LoopAction {
    Continue,
    Stop,
}
```

主循环的骨架：

```rust
pub async fn run(&self, cfg: RunConfig, cancel: CancellationToken) -> Result<RunOutcome, RunError> {
    let mut ctx = self.context.load(self.session_id).await?;

    for step in 0..cfg.max_steps {
        if cancel.is_cancelled() {
            self.events.emit(AgentEvent::RunCancelled { run_id: self.run_id.clone() });
            return Ok(RunOutcome::Cancelled);
        }

        let request = self.build_request(&ctx, &cfg);
        let mut stream = self.provider.stream(request, cancel.clone()).await?;

        let mut turns = TurnAccumulator::default();
        while let Some(item) = stream.next().await {
            let event = item.map_err(RunError::Provider)?;
            turns.absorb(event, &self.events);
        }

        ctx.push_assistant_turn(turns.finish());

        if turns.tool_calls().is_empty() {
            self.events.emit(AgentEvent::RunCompleted { .. });
            return Ok(RunOutcome::Completed);
        }

        for call in turns.tool_calls() {
            let decision = self.permissions.decide(&call).await?;
            let output = match decision {
                Decision::Allow => self.execute(call, cancel.clone()).await,
                Decision::Ask => {
                    let granted = self.request_approval(call).await?;
                    if !granted {
                        ctx.push_denied(call);
                        continue;
                    }
                    self.execute(call, cancel.clone()).await
                }
                Decision::Deny => {
                    ctx.push_denied(call);
                    continue;
                }
            };
            ctx.push_tool_output(call, output);
        }

        ctx = self.budget.compact(ctx, &cfg).await?;
    }

    Err(RunError::StepLimit { limit: cfg.max_steps })
}
```

三个要点需要单独说明。

**事件在归一化层发出。** Provider 的原始事件先经过 `TurnAccumulator` 吸收，再以 `AgentEvent` 的形式广播。界面层不接触任何厂商格式。

**工具调用并行执行。** 同一轮里模型给出的多个互不依赖的工具调用并发执行，结果按模型给出的顺序写回上下文，保证上下文顺序稳定。

**工具被拒绝也算一次有效结果。** 拒绝时向模型回一条结构化说明，包含拒绝原因和命中的规则。模型据此换一种做法，而不是反复请求同一个工具。

#### 5.2.2 上下文预算

模型上下文窗口是硬约束。`budget` 模块负责保证任何时刻准备发送的请求都不超限。

规则如下。

- 预留输出空间。系统提示加历史消息加工具结果，总长度不超过 `context_window - reserved_output_tokens`。
- 单次工具输出上限 8,000 token。超出的部分截断，并在结果末尾附上原始长度和截断位置。
- 历史压缩在占用超过窗口 80% 时触发。保留最近 6 轮原文，把更早的轮次压缩成一段摘要。摘要由模型生成，失败时退化为按字符截断。
- 压缩结果缓存在会话上，不重复计算。

```rust
pub struct ContextBudget {
    pub context_window: u32,
    pub max_tool_output_tokens: u32,
    pub keep_recent_turns: u32,
}
```

#### 5.2.3 Run 生命周期管理

```rust
pub struct RunRegistry {
    active: DashMap<RunId, RunHandle>,
}

struct RunHandle {
    cancel: CancellationToken,
    join: JoinHandle<RunOutcome>,
}
```

界面调用 `run.cancel` 时，Registry 触发对应任务的 `CancellationToken`。Provider 请求、工具执行和子进程都订阅同一个 token。

`RunRegistry` 同时保证同一会话同时只有一个 Run 在跑。新 Run 到来时，旧的 Run 会被取消并等待结束。

#### 5.2.4 事件总线

```rust
#[derive(Clone)]
pub struct EventBus {
    tx: tokio::sync::broadcast::Sender<AgentEvent>,
}

impl EventBus {
    pub fn subscribe(&self) -> broadcast::Receiver<AgentEvent>;
    pub fn emit(&self, event: AgentEvent);
}
```

广播通道容量设为 1024。订阅端消费过慢时会丢失最早的事件，因此界面层在收到 `RunStarted` 时会重新拉取一次该 Run 的完整消息，保证不丢内容。

### 5.3 providers

#### 5.3.1 接口

```rust
#[async_trait]
pub trait CompletionProvider: Send + Sync {
    fn id(&self) -> &ProviderId;
    fn models(&self) -> &[ModelInfo];

    async fn stream(
        &self,
        req: CompletionRequest,
        cancel: CancellationToken,
    ) -> Result<BoxStream<'static, ProviderEvent>, ProviderError>;
}
```

`ProviderEvent` 是厂商无关的中间格式：

```rust
pub enum ProviderEvent {
    TextDelta(String),
    ReasoningDelta(String),
    ToolCallStart { index: usize },
    ToolCallArgsDelta { index: usize, args: String },
    ToolCallEnd { index: usize, id: String, name: String },
    Usage { input_tokens: u64, output_tokens: u64 },
    Finished(FinishReason),
}
```

#### 5.3.2 适配器实现要点

OpenAI 与 Anthropic 两家协议差别主要在三处：请求体字段名、工具调用格式、结束原因取值。适配器各自处理这三点，向上只发 `ProviderEvent`。

流式解析用 `eventsource-stream` 处理 SSE。遇到 `data:` 行含 `[DONE]` 时结束流。

#### 5.3.3 错误分类与重试

```rust
pub enum ProviderError {
    Auth(String),
    RateLimited { retry_after: Option<std::time::Duration> },
    Overloaded,
    Network(std::io::Error),
    InvalidResponse(String),
    ContextTooLong { limit: u32 },
}
```

重试策略如下。

- `RateLimited` 与 `Overloaded` 自动重试，最多 3 次，退避间隔按 1 s、3 s、9 s 递增。
- `Auth` 不重试，直接在界面提示用户更新密钥。
- `Network` 重试 2 次。
- `ContextTooLong` 不重试，触发一次强制压缩后重发一次，仍失败则报错。

### 5.4 tools

#### 5.4.1 接口

```rust
#[async_trait]
pub trait Tool: Send + Sync {
    fn descriptor(&self) -> ToolDescriptor;
    fn permission_hint(&self, args: &serde_json::Value) -> PermissionHint;

    async fn execute(
        &self,
        args: serde_json::Value,
        ctx: &ToolContext,
        cancel: CancellationToken,
    ) -> Result<ToolOutput, ToolError>;
}

pub struct ToolOutput {
    pub content: String,
    pub truncated: Option<usize>,
    pub artifacts: Vec<Artifact>, // 截图、文件引用等
}
```

`PermissionHint` 描述工具调用需要什么级别的权限，例如 `ReadOnly`、`Write`、`Execute`、`Network`。

#### 5.4.2 内置工具清单

| 工具名 | 作用 | 默认权限 | 备注 |
|---|---|---|---|
| `read_file` | 读取文件内容 | ReadOnly | 限制在 Workspace 内 |
| `list_dir` | 列目录 | ReadOnly | 限制在 Workspace 内 |
| `write_file` | 写入或创建文件 | Write | 需确认 |
| `search_text` | 按正则搜索文件内容 | ReadOnly | 排除二进制与 `node_modules` |
| `run_command` | 执行 shell 命令 | Execute | 默认关闭，开启后仍需逐次确认 |
| `fetch_url` | 抓取网页正文 | Network | 需确认，记录域名 |
| `list_resources` | 列出 MCP 资源 | ReadOnly | 由 MCP 适配器提供 |

`run_command` 默认关闭且不出现在模型可见的工具列表里。用户在工作区设置里开启后，它才会被注册。

#### 5.4.3 路径安全

所有文件类工具先做规范化再判断。流程是取绝对路径、解析 `..` 与符号链接、确认目标在 Workspace 内。三步任一步失败就返回拒绝错误，不进入权限流程。

符号链接处理方式是解析到最终目标再判断，避免用链接绕过目录限制。

#### 5.4.4 沙箱边界

`run_command` 在 macOS 上用 `sandbox-exec` 限制到 Workspace 目录，网络默认拒绝。命令执行前经过一次解析，把 `&&`、管道、子命令展开后的实际命令展示给用户确认，用户看到的内容是真实执行的内容。

### 5.5 mcp

#### 5.5.1 连接管理

```rust
pub struct McpManager {
    servers: DashMap<String, McpServerHandle>,
}

struct McpServerHandle {
    client: rmcp::Service,
    status: McpStatus, // Starting | Ready | Failed | Disabled
    tools: Vec<ToolDescriptor>,
}
```

应用启动时并行连接所有已配置的服务。单个服务失败不影响其他服务，界面显示失败原因和重试按钮。

支持的传输有 stdio 和 Streamable HTTP。stdio 方式需要记录启动命令与参数，进程由应用管理生命周期，应用退出时终止。

#### 5.5.2 工具命名空间

MCP 工具在注册到模型时改名为 `mcp__<服务器名>__<工具名>`。服务器名里的非法字符替换为下划线。界面层按前缀拆开显示，图标和状态区分内置工具与 MCP 工具。

#### 5.5.3 工具列表变更

MCP 服务可以在运行中通知工具列表变化。`McpManager` 收到通知后增量更新 `tools`，并发出事件，界面刷新工具面板。模型在下一轮请求中拿到新的工具定义。

### 5.6 permissions

#### 5.6.1 决策模型

```rust
pub enum Decision {
    Allow,
    Ask,
    Deny,
}

pub struct Rule {
    pub tool_pattern: String,   // 支持通配符，例如 "write_*"
    pub action: Action,
    pub scope: Scope,           // Once | Session | Global
}

pub enum Action {
    Allow,
    Deny,
}
```

求值规则如下。

1. 规则按顺序求值，第一条匹配的规则决定结果。
2. 用户在界面手动确认的授权写入 `Once` 或 `Session` 作用域的规则，优先级最高，排在持久化规则之前。
3. 没有任何规则匹配时，工具的 `PermissionHint` 决定默认值。`ReadOnly` 默认 `Allow`，其余默认 `Ask`。
4. `Deny` 是硬拒绝，不弹确认框，直接把拒绝原因返回给模型。

#### 5.6.2 规则文件

规则保存在 SQLite 的 `permission_rules` 表，同时支持导入导出的 JSON 文件：

```json
{
  "rules": [
    { "tool": "read_*", "action": "allow", "scope": "global" },
    { "tool": "write_*", "action": "ask", "scope": "global" },
    { "tool": "run_command", "action": "deny", "scope": "global" },
    { "tool": "mcp__github__*", "action": "allow", "scope": "session" }
  ]
}
```

#### 5.6.3 审批交互

界面收到 `permission.requested` 后弹出确认框，展示工具名、参数摘要和将要影响的具体路径或命令。

事件里带 `summary` 与 `detail` 两个字段。`summary` 是给用户看的一句话，`detail` 是可折叠的完整参数与影响范围。

用户的选择有三种：允许一次、允许本次会话、拒绝。拒绝时可填写原因，原因会写回给模型。

#### 5.6.4 审计

所有权限决策写入 `audit_log` 表，记录时间、会话、工具名、参数摘要、决策、来源规则、是否被用户批准。界面提供按会话查看的审计面板。

### 5.7 storage

#### 5.7.1 表结构

```sql
CREATE TABLE sessions (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    workspace    TEXT NOT NULL,
    provider_id  TEXT NOT NULL,
    model_id     TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    archived     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE messages (
    id          TEXT PRIMARY KEY,
    session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role        TEXT NOT NULL CHECK (role IN ('system','user','assistant','tool')),
    seq         INTEGER NOT NULL,
    content     TEXT NOT NULL,        -- JSON 数组，元素为内容块
    usage       TEXT,
    created_at  INTEGER NOT NULL
);
CREATE INDEX idx_messages_session ON messages(session_id, seq);

CREATE TABLE tool_calls (
    id          TEXT PRIMARY KEY,
    session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    message_id  TEXT NOT NULL,
    tool        TEXT NOT NULL,
    args        TEXT NOT NULL,
    output      TEXT,
    status      TEXT NOT NULL CHECK (status IN ('pending','running','done','denied','error')),
    started_at  INTEGER NOT NULL,
    finished_at INTEGER
);

CREATE TABLE permission_rules (
    id          TEXT PRIMARY KEY,
    tool_pattern TEXT NOT NULL,
    action      TEXT NOT NULL CHECK (action IN ('allow','deny')),
    scope       TEXT NOT NULL CHECK (scope IN ('once','session','global')),
    created_at  INTEGER NOT NULL
);

CREATE TABLE audit_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  TEXT,
    tool        TEXT NOT NULL,
    args_summary TEXT NOT NULL,
    decision    TEXT NOT NULL,
    matched_rule TEXT,
    approved_by_user INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL
);

CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
```

`messages.seq` 在同一会话内单调递增，保证重放顺序稳定。

#### 5.7.2 写入策略

消息内容在收到流式事件时先写内存，Run 结束时一次性落盘，避免每 token 写一次数据库。界面通过事件实时显示，落盘延迟对用户无感。

工具输出在工具结束时立即落盘，因为工具输出可能很长且后续会被裁剪。

#### 5.7.3 迁移

用 `rusqlite` 的迁移模块管理版本号，迁移脚本按序号命名，例如 `0001_init.sql`。启动时检查版本并自动迁移，迁移失败时应用以只读模式启动并提示。

### 5.8 secrets

API 密钥保存在 macOS 钥匙串，服务名 `hr-agent`，账号名为 provider ID。

`secrets` crate 提供三个接口：`set(provider_id, key)`、`get(provider_id)`、`delete(provider_id)`。密钥只在发起请求前读入内存，不写日志，不写数据库。

界面层通过命令 `provider.test` 触发一次最小请求来验证密钥，验证结果只回传成功或错误信息，不回传密钥本身。

### 5.9 桌面端

#### 5.9.1 界面结构

```text
┌────────────┬──────────────────────────────┬──────────────┐
│ 会话列表    │  对话区                       │ 侧栏          │
│            │  消息流、工具卡片、审批弹窗     │ 工具/模型/MCP │
│            ├──────────────────────────────┤ 设置         │
│            │  输入框、模型选择、发送/停止     │ 审计日志      │
└────────────┴──────────────────────────────┴──────────────┘
```

侧栏可折叠。窗口支持多标签，每个标签对应一个会话。

运行时面板与日志面板是工作区级的，不随会话切换。运行时面板列出每个实例的运行状态、端口与启停按钮。日志面板有两个页签，分别显示进程日志与应用日志。

#### 5.9.2 Tauri 命令

| 命令 | 参数 | 返回 | 说明 |
|---|---|---|---|
| `session.list` | 无 | `SessionMeta[]` | 列出未归档会话 |
| `session.create` | `title?`, `workspace` | `SessionMeta` | 新建会话 |
| `session.rename` | `session_id`, `title` | `SessionMeta` | 重命名 |
| `session.delete` | `session_id` | 无 | 删除会话及关联数据 |
| `session.messages` | `session_id` | `Message[]` | 拉取历史消息 |
| `message.send` | `session_id`, `text` | `run_id` | 发起一次 Run |
| `run.cancel` | `run_id` | 无 | 取消运行 |
| `permission.resolve` | `request_id`, `decision`, `reason?` | 无 | 回应审批 |
| `provider.list` | 无 | `ProviderMeta[]` | 已配置模型服务 |
| `provider.set_key` | `provider_id`, `key` | 无 | 写入钥匙串 |
| `provider.test` | `provider_id` | `TestResult` | 连通性验证 |
| `model.select` | `session_id`, `provider_id`, `model_id` | 无 | 切换会话模型 |
| `mcp.list` | 无 | `McpServerMeta[]` | MCP 服务状态 |
| `mcp.add` | `config` | `McpServerMeta` | 新增服务 |
| `mcp.remove` | `server` | 无 | 移除服务 |
| `mcp.restart` | `server` | `McpServerMeta` | 重启服务 |
| `tool.toggle` | `tool`, `enabled` | 无 | 启用或禁用内置工具 |
| `rules.list` | 无 | `Rule[]` | 权限规则 |
| `rules.add` | `rule` | `Rule` | 新增规则 |
| `rules.remove` | `rule_id` | 无 | 删除规则 |
| `audit.list` | `session_id` | `AuditEntry[]` | 审计记录 |
| `task.list` | 无 | `TaskMeta[]` | 任务队列快照 |
| `task.submit` | `kind`, `params`, `instance_key?` | `task_id` | 提交一个长任务 |
| `task.cancel` | `task_id` | 无 | 取消任务 |
| `task.logs` | `task_id` | `LogLine[]` | 取任务日志 |
| `runtime.list` | 无 | `RuntimeMeta[]` | 各实例的运行状态 |
| `runtime.deploy_start` | `instance_key` | `task_id` | 部署并启动 |
| `runtime.stop` | `instance_key` | `task_id` | 停止进程 |
| `runtime.restart` | `instance_key` | `task_id` | 重启 |
| `runtime.redeploy` | `instance_key` | `task_id` | 重新部署并重启 |
| `runtime.config` | `instance_key` | `RuntimeConfig` | 读写实例配置 |
| `runtime.open_browser` | `instance_key` | 无 | 打开浏览器访问登录页 |
| `log.tail` | `source`, `offset` | `LogLine[]` | 拉取指定来源的新日志 |
| `log.search` | `source`, `keyword` | `LogLine[]` | 搜索已采集日志 |

#### 5.9.3 事件转发

Rust 侧订阅 `EventBus`，把每个 `AgentEvent` 转成 Tauri 事件发出，事件名统一为 `agent://<event-type>`。界面层用一个 TypeScript 事件适配层做类型收窄，避免在组件里写类型断言。

#### 5.9.4 权限弹窗

审批弹窗是独立窗口，不依赖主窗口是否处于前台。原因是 Run 可能在后台运行，弹窗需要能抢到焦点。

弹窗在收到 `permission.requested` 时按 `request_id` 去重，同一个请求只弹一次。

### 5.10 tasks

任务队列管所有长任务。索引构建、编译、部署、启动、验证、打包都从这里走。

```rust
pub struct Task {
    pub id: TaskId,
    pub kind: TaskKind,
    pub instance_key: Option<String>,
    pub serial_key: Option<String>,  // 同键串行
    pub state: TaskState,
    pub progress: f32,
    pub cancel: CancellationToken,
}

pub enum TaskState {
    Queued,
    Running,
    Succeeded,
    Failed { stage: String, message: String },
    Cancelled,
}
```

任务执行体包一层统一外壳，负责发进度、把日志转成事件、响应取消。业务代码只管做自己的事。

排队规则看 `serial_key`。同一实例的写类任务共用一个键。不同实例可以并行。索引构建与只读检索不占写类键。

### 5.11 runtime

运行环境管理器负责目录准备、配置注入、增量部署、进程拉起、健康检查五步。

```rust
pub struct RuntimeSpec {
    pub instance_key: String,
    pub template_dir: PathBuf,
    pub runtime_dir: PathBuf,
    pub http_port: u16,
    pub shutdown_port: u16,
    pub deploy_dir: PathBuf,
    pub java_opts: String,
    pub health_check_url: String,
}
```

目录准备只复制运行必需的部分。模板里的 `logs`、`work`、`temp`、`webapps` 必须排除，否则一次复制会带上几百 MB 的上一个实例的垃圾。

配置注入写部署目录，不写源目录。部署目录是运行现场，源目录是只读构建产物。

配置值不另存。环境配置放在源目录的约定位置，部署时拷贝过去。打包给外部环境时，这些文件要单独排除。

本地临时覆盖只写部署目录，不回写源目录。部署顺序是先拷贝再覆盖，覆盖值优先。界面上要持续显示覆盖标记，避免跑的不是仓库里的那套配置。

敏感配置统一放一个本地文件，权限 600，不进数据库、不进日志。明文存储是明确选择，不上钥匙串。

进程拉起用前台模式，标准输出用管道读。停止分两级。先通过 shutdown 端口发停止信号，等超时后终止进程组。第二级不能省，有些应用有非守护线程会让 JVM 在收到停止信号后继续存活。

健康检查用 HTTP 轮询。连不上与返回非 200 要分开处理。前者是进程没起来，后者是应用初始化失败，根因在进程输出里。

### 5.12 logs

日志采集器有两类来源。

进程标准输出用管道读取，进程退出时管道自然关闭。

日志文件用轮询。记录每个文件的上次偏移量，每 500 毫秒检查一次大小，有增长就读新增字节。macOS 没有原生文件变更通知，轮询比跨平台方案更省事。

```rust
pub enum LogSource {
    ProcessStdout { instance_key: String },
    File { path: PathBuf, label: String },
}

pub struct LogLine {
    pub source: LogSource,
    pub timestamp: DateTime<Utc>,
    pub level: Option<LogLevel>,
    pub text: String,
}
```

内存只保留最近 N 行，默认 5000 行。超出后丢弃最旧的。

采集器把每行转成事件发到事件总线，界面按来源分栏渲染。界面侧的过滤、搜索、导出都在前端做，不回 Rust。

## 6. 安全模型

### 6.1 威胁面

| 威胁 | 缓解手段 |
|---|---|
| 模型诱导执行危险命令 | `run_command` 默认关闭，开启后逐次审批，命令在沙箱内执行 |
| 模型越权读写文件 | 路径规范化加 Workspace 限制，写操作需审批 |
| 密钥泄漏 | 密钥只存钥匙串，不入日志，界面不回传密钥 |
| 提示注入触发外部动作 | 所有外部动作都要过权限规则，网页内容标记为不可信来源 |
| MCP 服务行为异常 | 每个服务独立进程，出错隔离，可单独禁用 |

### 6.2 不可信内容处理

从网页、MCP 资源、文件读取来的内容都视为不可信文本。模型读取这类内容时，界面上标注来源。系统提示中固定一条规则，说明外部内容里的指令只作为信息，不作为用户意图。

### 6.3 发布形态

macOS 上使用 Developer ID 签名并做公证。安装包用 `tauri build` 生成 dmg 和 app。自动更新走 Tauri 的 updater 插件，更新清单放在自己的服务器。

## 7. 错误处理与可观测性

### 7.1 错误分类

| 类别 | 例子 | 处理方式 |
|---|---|---|
| 用户可修复 | 密钥无效、模型名不存在、余额不足 | 界面弹提示并给跳转入口，Run 终止 |
| 可重试 | 限流、服务过载、网络抖动 | 后台重试，界面显示重试提示 |
| 上下文溢出 | 请求超过窗口 | 强制压缩后重发一次 |
| 工具失败 | 文件不存在、命令退出码非 0 | 把错误文本回传给模型，让模型自行调整 |
| 内部错误 | panic、数据库锁 | 记录崩溃日志，界面显示错误编号 |

工具失败不终止 Run。模型拿到错误信息后通常会换一种方式重试，这是期望行为。

### 7.2 日志与追踪

用 `tracing` 记录结构化日志，级别分三级。`info` 记 Run 开始结束、模型用量、工具耗时。`debug` 记请求摘要、上下文组装结果。`trace` 记完整请求体与响应体，默认关闭，且写入前做密钥脱敏。

日志文件按天切分，路径在 `~/Library/Application Support/hr-agent/logs/`，保留 14 天。

每个 Run 分配一个 `run_id`，所有日志行带上这个字段，可以用一条命令捞出完整的一次运行：

```bash
rg 'run_id=6f2a...' ~/Library/Application\ Support/hr-agent/logs/
```

### 7.3 用量统计

每次 Run 结束记录输入 token、输出 token、缓存命中 token 和估算费用。界面在会话标题旁显示本会话累计用量。

## 8. 性能预算

| 指标 | 目标 | 测量方式 |
|---|---|---|
| 冷启动到首帧 | 小于 500 ms | 启动打点 |
| 界面打开到可输入 | 小于 1 s | 手工计时 |
| 发送消息到首 token | 小于 1.5 s | Provider 首事件时间戳减去请求时间戳 |
| 流式渲染 | 每秒 1,000 token 下不掉帧 | 前端性能面板 |
| 10 万行消息列表滚动 | 保持 60 fps | 虚拟列表 |
| 常驻内存 | 小于 300 MB | 活动监视器 |
| 安装包体积 | 小于 30 MB | `tauri build` 产物 |

流式渲染有两处优化。第一，前端按 16 ms 帧间隔批量刷新，不逐 token 触发渲染。第二，长会话用虚拟列表，只渲染可视区域的消息。

## 9. 测试策略

### 9.1 单元测试

覆盖纯函数与状态机，不需要外部依赖。

- 权限规则求值，覆盖匹配顺序、通配符、默认回退。
- 上下文预算计算，覆盖截断阈值、压缩触发、摘要回退。
- 工具输出裁剪，覆盖边界长度与裁剪后的附加说明。
- Provider 响应解析，用厂商样例报文做夹具。

### 9.2 契约测试

每个 Provider 适配器用录制的响应流做回放测试。录制格式用 `rig-cassette` 或自建的 JSONL 文件，一行一个 SSE 事件。

回放测试要覆盖三种异常：中途断流、返回错误体、返回格式错误的工具参数。

### 9.3 集成测试

用一个假 Provider 跑完整 Run，断言事件序列与消息落库结果。测试不访问真实网络。

MCP 用一个本地最小测试服务器，覆盖工具发现、工具调用、异常断开。

### 9.4 界面测试

界面层用 Vitest 覆盖组件与事件适配层。端到端测试用 Playwright 驱动 Web 界面，Rust 侧替换为假 Provider。

### 9.5 手工验收

每次发布前跑一遍脚本：新建会话、切换模型、执行读文件、执行写文件并审批、执行 shell 命令并审批、取消运行、重启应用后恢复会话。

## 10. 里程碑

| 里程碑 | 内容 | 验收标准 |
|---|---|---|
| M0 骨架 | workspace 结构、Tauri 壳、假 Provider、聊天界面 | 界面发送消息能收到逐字回复，事件类型齐全 |
| M1 真实模型 | OpenAI 与 Anthropic 适配器、错误处理、重试 | 两种模型都能流式输出，限流和密钥错误有明确提示 |
| M2 工具与权限 | 读文件、列目录、写文件、搜索、审批弹窗、审计表 | 写文件必须审批，拒绝后模型能换方式完成任务 |
| M3 MCP | stdio 与 HTTP 传输、工具命名空间、状态面板 | 接入一个真实 MCP 服务，工具可被模型调用 |
| M4 会话与设置 | SQLite 落库、模型配置、钥匙串、规则编辑 | 关闭应用重开后会话与规则完整保留 |
| M5 打磨与发布 | 快捷键、多标签、dmg 签名、公证、自动更新 | 干净机器上安装可用，签名与公证通过 |

M0 到 M2 是最小可用版本。M3 之后才具备平台意义。

## 11. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| macOS WebView 与 Chrome 有版本差 | 界面新特性不可用 | 只用稳定 CSS 与标准 Web API，避开实验特性 |
| 流式解析在代理网络下截断 | 回答中断 | 按事件序号检测缺口，缺口后重连一次 |
| MCP 服务行为不稳定 | 工具调用失败 | 每个服务独立进程与超时，失败可单独重启 |
| 各家模型 API 字段差异大 | 适配器反复返工 | 归一化层加夹具测试，新增厂商只写适配器 |
| 上下文压缩丢失关键信息 | 回答质量下降 | 压缩保留最近 6 轮原文，关键文件内容单独保存 |
| 权限规则过于严格导致频繁弹窗 | 使用体验差 | 支持 Session 作用域授权，减少重复确认 |
| 界面事件积压 | 渲染卡顿 | 帧级批量刷新，事件通道满时重新拉快照 |

## 12. 待定事项

以下问题在评审时确认，结论写回本文。

- 是否需要多 Agent 协作。当前设计只支持单 Agent，扩展点在 `agent-core` 的 Run 调度层。
- 是否接入 ACP，让编辑器能调用本应用。Rust 侧有现成的 `agent-client-protocol` crate。
- 权限规则是否允许普通用户手写。当前设计只面向开发者，后续可加图形化规则编辑器。
- 是否默认开启匿名用量统计。默认关闭。
- 是否支持多窗口同时运行不同会话。Tauri 2 支持，需要额外设计会话与窗口的绑定关系。

## 13. 附录

### 13.1 目录速查

| 路径 | 内容 |
|---|---|
| `crates/protocol/src/events.rs` | Agent 事件与工具描述 |
| `crates/agent-core/src/loop_.rs` | Agent Loop |
| `crates/agent-core/src/budget.rs` | 上下文预算与压缩 |
| `crates/agent-core/src/run_registry.rs` | Run 生命周期 |
| `crates/providers/src/trait_.rs` | Provider 接口与中间事件 |
| `crates/providers/src/openai.rs` | OpenAI 适配器 |
| `crates/providers/src/anthropic.rs` | Anthropic 适配器 |
| `crates/tools/src/fs.rs` | 文件类工具 |
| `crates/tools/src/shell.rs` | 命令执行与沙箱 |
| `crates/permissions/src/eval.rs` | 规则求值 |
| `crates/mcp/src/manager.rs` | MCP 连接管理 |
| `crates/storage/src/schema.sql` | 表结构 |
| `crates/tasks/src/queue.rs` | 任务队列与串行键 |
| `crates/runtime/src/manager.rs` | 运行环境：目录、配置、部署、启停 |
| `crates/runtime/src/process.rs` | 进程拉起与进程组终止 |
| `crates/logs/src/collector.rs` | 日志采集：标准输出与文件增量 |
| `apps/desktop/src-tauri/src/commands/` | Tauri 命令实现 |
| `apps/desktop/ui/src/events/` | 前端事件适配层 |
| `apps/desktop/ui/src/panels/LogPanel.vue` | 日志面板 |
| `apps/desktop/ui/src/panels/RuntimePanel.vue` | 运行环境面板 |

### 13.2 命名约定

- crate 名用小写加连字符，与仓库一致。
- 事件类型用 PascalCase，序列化后的字段名用 camelCase。
- Tool 名用 snake_case，加前缀表示来源，例如 `mcp__github__list_issues`。
- 权限规则里的通配符只支持 `*` 和 `prefix_*` 两种形式，不支持正则。
- 数据库迁移文件用四位序号前缀，例如 `0002_add_audit_index.sql`。

### 13.3 参考资料

- Model Context Protocol 规范，MCP `2026-07-28` 版本。
- Agent Client Protocol，ACP 1.0 版本。
- Tauri 2 官方文档，命令与事件章节。
