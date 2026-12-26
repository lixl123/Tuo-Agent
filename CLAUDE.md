# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目状态

这个仓库处于前期设计与调研阶段。目录里只有需求文档、设计文档、调研报告，以及 OpenCode 的命令与技能配置。**目前没有任何应用代码，也没有可执行的构建、测试或运行命令。** 不要在回答里给出 `cargo build`、`npm test`、`pnpm dev` 之类的命令，除非代码确实存在并且能跑通。

`crates/` 与 `apps/` 是设计文档里规划的结构，尚未创建。落地顺序见 `docs/design.md` 第 10 章和 `docs/hrp-harness-requirements.md` 第 13 章。

## 项目用途

hr-agent 是一个桌面端 AI agent harness，为 CHD-HRP 这类 Java Web 系统（Spring + MyBatis + JSP，JDK 8）提供开发辅助。规划的能力：

- 扫描 `~/project/hr/` 下的医院仓库与分支，把「仓库目录 + 医院分支」当作一个实例。
- 管理每个实例的本地运行环境：Tomcat 副本、部署目录、端口分配、启停、探活。不再依赖 IDE 部署。
- 采集进程标准输出与日志文件的增量，实时展示 Tomcat 日志与应用业务日志。
- 从自然语言需求出发做影响分析，产出分层文件清单、调用链与改动建议。
- 对比两个实例的代码差异。
- 生成增量包（`CHD-HRP/` 目录）、菜单片段与 SQL 清单。

两份上层文档分工不同。`docs/hrp-harness-requirements.md` 写 HRP 场景的具体需求，`docs/design.md` 写 harness 内核本身的架构。改需求看前者，改内核设计看后者。运行时管理的配置项、模板路径与端口分配策略在需求文档第 7.7 节。

## 目录结构

```text
hr-agent/
├── docs/
│   ├── hrp-harness-requirements.md   HRP 场景需求规格
│   └── design.md                      harness 内核总体设计
├── research/
│   └── open-source-agent-harness.md  开源 agent harness 调研
├── .opencode/
│   ├── commands/grill-me.md          OpenCode 命令
│   └── skills/
│       ├── grill-me/                  技能包，SKILL.md + SOURCE.md + LICENSE
│       └── grilling/                  同上
└── CLAUDE.md
```

`docs/design.md` 第 4.1 节规划的工程结构还没落地：

```text
crates/          Rust 内核。protocol、agent-core、providers、tools、mcp、
                 permissions、storage、secrets、tasks、runtime、logs
apps/desktop/    Tauri 2 壳层（src-tauri）加 Vue 3 界面（ui）
```

## 文档约定

- 仓库自写的文档用中文写：需求、设计、调研，以及界面文案。
- 代码、标识符与代码注释用英文。技能包的 `SKILL.md` 保持上游英文原文，不翻译。
- `docs/` 与 `research/` 的既有正文不覆盖，只做增量补充。要改结论就改对应段落，并同步文档头部的版本号与最后更新日期。
- 文档头部保留版本、状态、最后更新三行。两份文档目前都标为「草案，待评审」。
- 文档里的实测数字要能追溯来源。`docs/hrp-harness-requirements.md` 第 16.1 节列了每个数字的测量命令，照着量，不要估算。

## 代码约定

还没有代码，以下约定来自 `docs/design.md` 第 2.4 节与第 13.2 节，落地时照此执行：

- 界面层用 Web 技术实现，通过 Tauri 2 调用 Rust。网络访问与文件操作全部在 Rust 侧完成，界面层不直接访问网络。
- 模型走云端 API，密钥存 macOS 钥匙串。
- crate 名用小写加连字符，与仓库名一致。
- 事件类型用 PascalCase，序列化后的字段名用 camelCase。
- Tool 名用 snake_case，用前缀表示来源，例如 `mcp__github__list_issues`。
- 权限规则里的通配符只支持 `*` 和 `prefix_*` 两种形式，不支持正则。
- 数据库迁移文件用四位序号前缀，例如 `0002_add_audit_index.sql`。
- `protocol` crate 不依赖任何内部 crate，只依赖 `serde` 与 `ts-rs`。这样类型能单独导出成 TypeScript。
- `agent-core` 不依赖界面框架，也不依赖具体 Provider 实现，Provider 通过 trait 注入。

## 技能与命令

`.opencode/` 下的技能包从 [mattpocock/skills](https://github.com/mattpocock/skills) 复制而来，MIT 许可。每个目录带 `SOURCE.md`，记录上游仓库、提交哈希与安装时间。

改这些技能时保持 `SKILL.md` 与上游一致。需要更新版本就按 `SOURCE.md` 里记的提交覆盖文件，同时更新其中的提交哈希。`LICENSE` 不动。

`grill-me` 是包装命令，作用是调用 `grilling` 技能。`grilling` 按设计树逐轮追问，用于动手前把方案问清楚。

## 硬约束

这些约束来自目标系统，实现时不要绕过：

- JDK 8。编译参数锁死 `-source 1.8 -target 1.8`，不能用更高版本 JDK 编译。编译器路径要显式配置，不能用 `java_home` 推导。
- 编译必须保留 `-g`。Spring 的参数名绑定依赖字节码里的 `LocalVariableTable`，去掉会在启动时报参数绑定失败。
- 源文件可能是 GB18030 编码。编译前按需转码，不做全量扫描。
- 不用容器启动目标应用，老版本不支持容器化部署。
- 增量包不带菜单文件。服务器上的菜单带现场改动，整份覆盖会抹掉它们，只能出片段。
- SQL 脚本不进包，由人工执行。
- 除非人工确认待审区内容，否则不回写仓库文件。
- 编译产物不复用仓库里的 `WebRoot/WEB-INF/classes/`，避免与 IDE 抢占同一目录。
