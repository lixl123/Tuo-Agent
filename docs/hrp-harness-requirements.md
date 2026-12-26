# HRP 开发 Harness 需求规格

## 1. 文档说明

| 项目 | 内容 |
|---|---|
| 文档状态 | 草案，待评审 |
| 版本 | v0.2 |
| 最后更新 | 2026-12-26 |
| 交付物 | HRP 开发 Harness 的需求规格文档 |
| 目标读者 | 参与实现与验收的开发者 |
| 关联文档 | `docs/design.md`（harness 总体设计） |

v0.2 的变更：交付形态从命令行改为桌面端。新增本地运行环境管理、实时日志、任务队列、接口验证四组需求。命令行相关表述全部删除。

### 1.1 读者读完后能做什么

读完这份文档，开发者可以独立完成三件事。

第一，按第 7 章的功能需求拆出可执行的开发任务。

第二，按第 13 章的里程碑顺序排期，并判断每个里程碑是否达到验收标准。

第三，用第 11 章的验收方法验证 harness 是否达标。

### 1.2 术语

| 术语 | 含义 |
|---|---|
| 实例 | 一个可操作的 HRP 代码单元，定义为一个仓库目录加一个医院分支 |
| 医院仓库 | `~/project/hr/` 下以 `chd-hrp-*` 命名的独立 git 仓库，每个仓库内按医院开分支 |
| 医院分支 | 医院仓库内的一条分支，例如 `chd-hrp-922` 的 `anhui_bozhouwuyuan` |
| 会话 | 一次分析或打包的工作上下文，可挂载多个实例 |
| 运行环境 | 一个实例对应的本地运行实体，由 Tomcat 副本、部署目录与配置组成 |
| 结构索引 | 从源码解析出的符号与关系数据，存放在本地 SQLite |
| 影响分析 | 从一段自然语言需求出发，产出需改文件清单、调用链与改动建议 |
| 差异对比 | 两个实例之间的代码差异与语义差异清单 |
| 增量包 | 部署到现场服务器所需的文件集合，目录结构为 `CHD-HRP/` |
| 菜单片段 | 从菜单 XML 中提取的新增或修改节点，供人工粘贴合并 |
| 产物目录 | 单次运行产出的全部文件，默认落在项目外，不写回仓库 |
| 任务 | 界面发起的一个可跟踪的后台工作，含索引、编译、部署、启动、验证、打包 |

### 1.3 需求优先级

- **必须**：第一版不实现就没有价值。
- **应该**：第一版尽量实现，实现不了要写明原因。
- **可选**：有余力再做。

## 2. 背景

### 2.1 代码库实况

以下是 2026-12-26 对 `~/project/hr/` 的实测结果，数字全部来自实际命令输出。

| 项 | 数值 |
|---|---|
| 平铺仓库数 | 26 个，其中 `chd-hrp-*` 医院仓库 11 个 |
| 单个医院仓库的分支数 | 12 到 120 条不等 |
| 单仓库 Java 文件数 | 16,914 个，404 万行 |
| mapper XML | 3,720 个，200 万行 |
| JSP | 11,407 个，395 万行 |
| JS / CSS | 2,064 / 635 个 |
| 依赖 jar | 174 个，共 173 MB |
| 菜单 XML | 20 个，位于 `WebRoot/WEB-INF/menu/` |
| 单元测试 | 无。`src/` 下没有任何 JUnit 引用 |

`hrp` 仓库是唯一的 `main` 单分支仓库，负责主干开发。各医院分支独立开发与发布，不从 `main` 同步。

### 2.2 工程化现状

| 能力 | 现状 |
|---|---|
| 构建 | 无 Maven、Gradle、Ant。唯一入口是 `scripts/compile.sh`，裸 `javac` 加 GB18030 转码 |
| JDK | 编译参数锁定 `-source 1.8 -target 1.8`，容器基镜像 `tomcat:9.0-jdk8` |
| 本地运行 | 只靠 IDE。IDEA 用 exploded artifact 部署，Eclipse 用 Run As |
| 部署 | Dockerfile 构建镜像，推 Harbor，再由 Jenkinsfile 的 7 个 stage 部署到 K8s |
| 配置区分 | 仓库内无 dev/test/prod 划分，由 K8s ConfigMap 与 Secret 承担 |
| 已有 AI 资产 | `CLAUDE.md` 170 行、7 个技能包、`hrp-cli`、26 项端点清单、82 个 AI 相关 Java 类 |
| 已有验证资产 | `test/scripts/` 下 20 余条 Node E2E 脚本，无通用单测 |

`deploy-guide.md` 与 `docs/hrp-deploy-ops-guide.md` 两份文档都只覆盖容器化部署，没有任何本地 Tomcat 运行说明。这是空白。

### 2.3 本机运行环境实况

| 项 | 实测值 |
|---|---|
| Tomcat | `/Users/long/soft/apache-tomcat-9.0.84`，HTTP 端口 9081，shutdown 端口 8005 |
| 模板体积 | 1.7 GB，其中 `logs` 764 MB、`webapps` 922 MB |
| JDK 绑定 | 模板 `bin/setenv.sh` 已固定 `JAVA_HOME` 指向 JDK 1.8 |
| `context.xml` | 默认值，未应用容器镜像里的资源缓存补丁 |
| 残留进程 | 2 个 Tomcat JVM。应用已停止，但 `com.chd.base.tool.MapperRefresh` 的非守护线程让 JVM 继续存活 |
| `catalina.out` | 单文件 700 MB，持续刷「非法访问：此 Web 应用程序实例已停止」 |
| 可用端口 | 9080、9081、8005、8443 当前空闲 |
| 本机数据库 | Oracle 容器在跑，端口 1521。KingBase 镜像在本地但无运行容器。MySQL 3306、PostgreSQL 5432 可用 |
| 数据库配置 | `WebRoot/WEB-INF/resource/system.properties` 已纳入版本控制，随分支切换。每个分支指向各自的 KingBase 库 |
| 各分支实际指向 | `hrp/main` 为 `49.233.216.113:54321/db_hrp`。`chd-hrp-900` 为 `49.232.6.153:9000/HRP_TEST90`。`chd-hrp-912` 为 `49.232.6.153:9000/HRP_TEST912`。`chd-hrp-922` 为 `192.168.101.3:54321/db_hrp` |
| 其他环境文件 | `config.properties` 已跟踪。`License.xml` 未跟踪，只在本机存在 |
| JDK | `/Library/Java/JavaVirtualMachines/jdk-1.8.jdk/Contents/Home`，版本 1.8.0_491，含 javac |

`java_home -v 1.8` 返回的是 Java Applet Plugin 的 JRE，不含 javac，不能用来定位编译器。

### 2.4 约定高度一致

HRP 的分层约定在 16,914 个文件里保持统一，这是结构索引能成立的前提。

```text
WebRoot/WEB-INF/view/hrp/{module}/{feature}/*.jsp
   └─ POST {action}.do
      → src/com/chd/hrp/{module}/controller/XxxController.java      @Controller
         └─ 注入 XxxService
            → src/com/chd/hrp/{module}/service/XxxService.java         接口
            → src/com/chd/hrp/{module}/serviceImpl/XxxServiceImpl.java @Service
               └─ 注入 XxxMapper
                  → src/com/chd/hrp/{module}/dao/XxxMapper.java         extends SqlMapper
                     → resource/mapper/hrp/{module}/XxxMapper.xml
                        └─ <id> 与 Java 方法名严格同名
```

配套约定：视图前缀 `/WEB-INF/view/`，后缀 `.jsp`；`*.do` 由 `DispatcherServlet` 接管；mapper 加载路径 `classpath:mapper/hrp/**/*.xml`；全部 11 个仓库的 `web.xml` servlet 版本都是 2.5。

### 2.5 要解决的问题

第一，**定位成本高**。一次按类名追踪调用路径的检索，实测 `rg` 命中 30 个文件，其中 14 个是 `classes/` 下的构建产物镜像，人工要剔掉这些噪音才能看到 16 个真实源文件。

第二，**跨版本差异看不清**。医院分支之间有大量现场定制，同一个功能在不同分支的实现差别很大。没有工具就只能靠人翻 12 到 120 条分支。

第三，**本地跑起来只能靠 IDE**。IDE 的部署目标已经陈旧。实测 IDEA 的 exploded artifact 与 `WebRoot/WEB-INF/classes` 有 6 个文件不一致，IDEA 部署等于跑旧代码。而且项目没有 Docker 部署，老版本也不支持容器化。

第四，**进程与日志不受控**。残留 JVM 杀不掉，`catalina.out` 涨到 700 MB，日志散落在应用目录与 Tomcat 目录两处。出了问题只能去翻文件。

第五，**部署产物手工拼装易漏**。增量包要区分 JSP 原样拷贝、Java 取编译后 class、mapper XML 取 classes 副本，还要单独处理不能覆盖的菜单文件。现有 `hrp-extract-patch` 用 Python 脚本实现，靠前缀匹配，功能前缀写不具体就会匹配到几百个无关文件。

第六，**本地改过的数据库配置会污染部署包**。`system.properties` 已纳入版本控制，为了连本地库改动它之后，它就是工作区改动，增量包会把它打进 `CHD-HRP/` 推给现场，现场应用的数据库连接就被改成了开发库。

第七，**关键 AI 资产不在版本控制里**。`.gitignore` 忽略了 `/skills/`、`/docs`、`/resource/sql/`，换机器或换人就要重新准备。

## 3. 目标与成功标准

### 3.1 目标

- 点一个按钮就能把某个医院分支部署并启动起来，不用开 IDE。
- 启动过程与运行期的日志在界面里实时可见，出问题不用去翻文件。
- 把「这个需求要改哪些文件」的定位时间从小时级降到分钟级。
- 让医院分支之间的差异能被自动列出来，而不是靠人翻 git。
- 把增量包生成做成一次点击，并保证不漏文件、不覆盖现场菜单。

### 3.2 成功标准

| 编号 | 标准 | 测量方法 |
|---|---|---|
| G-1 | 影响分析端到端耗时不超过 5 分钟 | 取 3 到 5 个真实历史需求，用 harness 跑一遍，记录耗时，与手工耗时对比 |
| G-2 | 影响分析结果的文件清单无遗漏 | 人工复核每个基准需求，清单中的文件必须是真实需要改的，且不漏 |
| G-3 | 增量包与现有 Python 脚本产物一致 | 同一工作区状态下，Rust 版产出的文件路径集合与 Python 版完全相同 |
| G-4 | 菜单片段与现有脚本一致 | 同一工作区状态下，片段文本与 Python 版逐字符相同 |
| G-5 | 索引可跨分支复用 | 第二个实例的索引构建耗时不超过第一个的 30% |
| G-6 | 一键启动本地环境 | 从点击启动到健康检查通过不超过 120 秒 |
| G-7 | 日志实时性 | Tomcat 启动后 2 秒内看到首行日志。应用日志延迟不超过 2 秒 |
| G-8 | 停止彻底 | 点击停止后 10 秒内进程消失，端口释放 |

G-6 的 120 秒构成：增量编译约 10 秒到 30 秒，增量部署拷贝 10 秒到 40 秒，Tomcat 启动与 Spring 初始化 40 秒到 80 秒。实测数据见第 16 章。

## 4. 范围

### 4.1 第一版包含

- 桌面端程序，Tauri 2 加 Vue 3 加 TypeScript。
- 实例的自动发现与选择。
- 本地运行环境的部署、启动、停止、重启、重部。
- 实时日志面板。
- 后台任务队列与进度。
- 结构索引的构建、增量更新与跨分支复用。
- 基于自然语言需求的影响分析。
- 两个实例之间的差异对比。
- 编译验证。
- 本地接口验证。
- 增量包生成，含菜单片段与 SQL 清单。
- 权限分级与操作审计。
- 仓库文档回写的待审区。

### 4.2 第一版明确不做

| 不做项 | 原因 |
|---|---|
| 多人共享与团队协作 | 使用形态定为单人本机 |
| 云端服务与账号体系 | 本地运行即可满足 |
| IDE 插件 | 桌面端本身已经替代 IDE 的运行角色 |
| 自动上线 | 上线边界只到增量包，部署由人或 Jenkins 负责 |
| 接管测试环境部署 | 本地环境已经能验证，不需要远程环境 |
| 医院分支之间的代码自动同步 | v1 只做差异对比。同步要先看懂业务差异，风险另议 |
| 写回仓库文档的自动生效 | 回写内容进待审区，人工确认后写入 |
| 命令行工具 | 用户明确不需要。所有能力通过界面操作 |

## 5. 角色与用例

### 5.1 使用者

单个开发者，在 macOS 上工作，同时维护多个医院分支。手上的需求来自口头或文字描述，没有结构化的需求单系统。

### 5.2 典型用例

**用例 A：接到一个新需求**

1. 用自然语言描述需求，例如「成本分摊类别要支持按科室过滤」。
2. harness 在当前实例里做影响分析。
3. 输出分层文件清单、完整调用链、每个文件改什么的建议。
4. 使用者确认后开始改代码。
5. 点「重新部署并重启」，自动增量编译后拉起本地 Tomcat。
6. 在接口验证面板里调业务接口确认效果。
7. 生成增量包，人工上传现场并合并菜单片段。

**用例 B：两个现场实现不一样，要比较**

1. 会话里挂两个实例，分别是两个医院的分支。
2. harness 做差异对比，列出功能差异、差异涉及的文件与差异原因判断。
3. 使用者根据差异手工决定是否把一边实现参考到另一边。

**用例 C：给现场打一个补丁**

1. 在目标医院分支上完成改动。
2. 界面里点「生成增量包」，产出 `CHD-HRP/` 目录、菜单片段、SQL 清单与清单文件。
3. 部署人按清单覆盖现场文件，菜单片段手工粘贴。

**用例 D：改完想看看效果**

1. 选中实例，点「部署并启动」。
2. 界面显示四步进度：编译、拷贝、启动、探活。
3. 两个日志页签实时滚动。Tomcat 页签看启动过程，应用页签看业务日志。
4. 探活通过后点「打开浏览器」直接访问登录页。
5. 出问题看日志定位，停掉重来。

## 6. 概念模型

```text
工作区
├── 实例（仓库目录 + 医院分支）
│   ├── 代码文件（src / resource / WebRoot）
│   ├── 编译产物（harness 自管缓存，不复用仓库目录）
│   └── git 状态（工作区改动、已提交差异）
├── 运行环境（每个实例一套）
│   ├── Tomcat 副本（独立目录、独立端口、独立 JVM 进程）
│   ├── 部署目录 webapps/CHD-HRP/
│   └── 实例配置（数据库连接、License、端口）
├── 索引（SQLite，按内容哈希跨分支复用）
├── 会话（一次分析上下文，挂载 1 到 N 个实例）
└── 产物目录（报告、清单、增量包、日志）
```

实例与索引的关系：索引按文件内容哈希存储符号数据。同一份代码在 12 到 120 条分支里重复出现，索引只解析一次，其余分支直接命中缓存。这是 G-5 的实现基础。

运行环境与实例是隔离的。运行时目录全部在 `~/hrp-harness/runtime/<实例标识>/`，不写进仓库。

## 7. 功能需求

### 7.1 实例管理

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-1.1 | 必须 | 扫描 `~/project/hr/` 下所有 git 仓库，列出每个仓库的分支、本地改动数量、HEAD 短哈希 |
| FR-1.2 | 必须 | 提供界面选择器与实例搜索，不做命令行参数 |
| FR-1.3 | 必须 | 一个会话可同时挂载多个实例，各实例独立记录分支与工作区状态 |
| FR-1.4 | 必须 | 识别构建产物目录并从所有代码操作中排除。排除清单至少含 `classes/`、`WebRoot/WEB-INF/classes/`、`out/`、`target/`、`node_modules/` |
| FR-1.5 | 必须 | 识别 IDEA 的 exploded artifact 目录并排除。这些目录在 11 个医院仓库里各占 0.7 GB 到 2.3 GB |
| FR-1.6 | 应该 | 扫描结果缓存，按仓库路径与 HEAD 哈希判断是否需要重新扫描 |
| FR-1.7 | 应该 | 默认不预置 `hrp` 主干仓库的 `main` 分支，但允许手工加入 |
| FR-1.8 | 可选 | 支持通过设置界面添加额外扫描目录 |

排除构建产物是硬性要求。实测 `rg` 命中 30 个文件里 14 个是产物镜像，不排除会直接拖慢检索并污染分析结果。

### 7.2 结构索引

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-2.1 | 必须 | 索引 Java 类的包路径、类名、父类与接口、注解、方法签名、字段 |
| FR-2.2 | 必须 | 索引 mapper XML 的 namespace、`id`、参数类型与涉及的表名 |
| FR-2.3 | 必须 | 索引菜单 XML 的节点路径、菜单名与对应 URL |
| FR-2.4 | 必须 | 建立关系边：JSP 引用的 `*.do` URL 到 Controller 方法、Controller 到 Service、Service 到 Mapper 方法、Mapper 方法到 XML 的 `id` |
| FR-2.5 | 必须 | 索引数据落在本地 SQLite，按文件内容哈希去重，跨分支复用 |
| FR-2.6 | 必须 | 索引构建按 git 提交增量。只重解析内容发生变化的文件 |
| FR-2.7 | 必须 | 索引构建作为后台任务执行，界面显示进度，可取消 |
| FR-2.8 | 应该 | 保留未纳入索引的源文件清单，检索时用 ripgrep 兜底 |
| FR-2.9 | 应该 | 索引构建失败时记录失败文件与原因，不中断整体构建 |
| FR-2.10 | 可选 | 索引 JSP 中引用的 `*.do` URL，让调用链更完整 |

JSP 不进主索引是刻意的取舍。11,407 个 JSP 的解析成本高，而 JSP 到 Controller 的关联可以用正则抽取 `*.do` 调用兜底。

### 7.3 检索

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-3.1 | 必须 | 符号检索走结构索引，返回类型、方法与所在文件行号 |
| FR-3.2 | 必须 | 文本检索走 ripgrep，排除清单按 FR-1.4 与 FR-1.5 |
| FR-3.3 | 必须 | 检索结果按命中文件数与路径规则排序，产物目录不进入结果 |
| FR-3.4 | 必须 | 检索响应时间不超过 2 秒，目标是全仓 1.5 秒以内 |
| FR-3.5 | 应该 | 检索结果可直接作为影响分析输入继续传递，不需人工重述 |

### 7.4 影响分析

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-4.1 | 必须 | 接受自然语言需求描述作为输入，不接外部需求系统 |
| FR-4.2 | 必须 | 输出分层文件清单。分层为必改、待确认、参考三层 |
| FR-4.3 | 必须 | 输出完整调用链，格式为 JSP 到 Controller 到 Service 到 Mapper 到 XML |
| FR-4.4 | 必须 | 输出每个文件的改动建议，说明改什么、为什么 |
| FR-4.5 | 必须 | 输出中标注每条结论的来源，是索引命中、文本命中还是模型推断 |
| FR-4.6 | 必须 | 分析过程不修改任何仓库文件 |
| FR-4.7 | 应该 | 分析结果以 Markdown 报告落在产物目录，同时提供 JSON 便于二次处理 |
| FR-4.8 | 应该 | 报告包含涉及的菜单节点与权限点提示 |
| FR-4.9 | 可选 | 分析可参考仓库内的 `CLAUDE.md` 与 `skills/` 目录作为约定来源 |

### 7.5 差异对比

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-5.1 | 必须 | 支持两个实例之间的文件级差异对比，输出新增、修改、删除三类文件 |
| FR-5.2 | 必须 | 同时检测两个分支是否存在共同祖先。存在时用共同祖先作为基线，不存在时退化为直接差异并在报告中明确标注 |
| FR-5.3 | 必须 | 输出语义差异。按文件角色归类为控制器、业务逻辑、数据访问、视图、菜单、配置六类 |
| FR-5.4 | 必须 | 同一功能在两个实例的实现差异要单独列出，即使文件路径不同 |
| FR-5.5 | 应该 | 输出差异原因判断，标注为功能差异、现场定制或历史分叉 |
| FR-5.6 | 应该 | 差异结果可导出为 Markdown 与 JSON |

### 7.6 编译验证

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-6.1 | 必须 | 调用 `javac` 编译，默认只编译本次改动涉及的文件与其依赖 |
| FR-6.2 | 必须 | 编译器路径固定为 `/Library/Java/JavaVirtualMachines/jdk-1.8.jdk/Contents/Home/bin/javac`。不得用 `java_home -v 1.8`，该命令返回的是不含 javac 的 Java Applet Plugin |
| FR-6.3 | 必须 | 编译参数与 `scripts/compile.sh` 保持一致，至少包含 `-encoding UTF-8 -source 1.8 -target 1.8 -g -XDignore.symbol.file=true` |
| FR-6.4 | 必须 | 保留 `-g`。Spring 的参数名绑定依赖字节码里的 `LocalVariableTable`，去掉会在启动时报参数绑定失败 |
| FR-6.5 | 必须 | 编译输出目录由 harness 管理，不写入仓库的 `WebRoot/WEB-INF/classes/`，避免与 IDE 抢占同一目录 |
| FR-6.6 | 必须 | 非 UTF-8 源文件按 GB18030 转码后编译。转码按需执行，不做全量扫描 |
| FR-6.7 | 必须 | 全量编译作为兜底可选。实测全量耗时约 3.7 分钟，须在后台执行并输出进度 |
| FR-6.8 | 应该 | 编译结果区分错误与警告，错误定位到文件与行号 |
| FR-6.9 | 应该 | 编译日志写入任务日志，界面可见并可导出 |

`-g` 这条不能省。`compile.sh` 的注释已经写明原因，少了这个参数，Spring AOP 在启动时会抛参数名绑定失败。

### 7.7 本地运行环境管理

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-7.1 | 必须 | 每个实例一套独立的 Tomcat 副本，目录在 `~/hrp-harness/runtime/<实例标识>/`，进程与端口互不干扰 |
| FR-7.2 | 必须 | Tomcat 模板路径可配置，默认 `/Users/long/soft/apache-tomcat-9.0.84` |
| FR-7.3 | 必须 | 复制模板时排除 `logs`、`work`、`temp`、`webapps` 四个目录。模板当前 1.7 GB，其中 `logs` 764 MB、`webapps` 922 MB，不排除则复制耗时不可接受 |
| FR-7.4 | 必须 | 复制后应用资源缓存补丁，把 `conf/context.xml` 的 `<Resources` 替换为 `<Resources cachingAllowed="true" cacheMaxSize="1048576"`，与 Dockerfile 一致。不打补丁启动会报资源缓存不足，mapper XML 无法加入缓存 |
| FR-7.5 | 必须 | 模板 `bin/setenv.sh` 已固定 JDK 8，复制后保留该文件，不得改用 `java_home` 默认值 |
| FR-7.6 | 必须 | HTTP 端口自动分配，避开 9080、9081、8005、8443。模板 `server.xml` 里 HTTP 是 9081、shutdown 是 8005、SSL 是 8443 |
| FR-7.7 | 必须 | 每个实例的 `server.xml` 要改写 HTTP 端口与 shutdown 端口，SSL 端口置空避免冲突 |
| FR-7.8 | 必须 | 部署内容用 exploded 目录直部到 `webapps/CHD-HRP/`，与 Docker 镜像的路径一致 |
| FR-7.9 | 必须 | 部署是增量拷贝，只拷变化的文件。`WebRoot` 整体 2.3 GB，全量拷贝每次要几十秒到几分钟 |
| FR-7.10 | 必须 | 部署内容里的 `WEB-INF/classes` 来自 harness 的编译缓存，不复用仓库目录 |
| FR-7.11 | 必须 | 部署前创建 `upload`、`files`、`ass/download` 三个可写目录，与 Dockerfile 一致 |
| FR-7.12 | 必须 | 启动用 `catalina.sh run` 前台模式，标准输出实时捕获 |
| FR-7.13 | 必须 | JVM 参数与 Dockerfile 一致：`-Xms512m -Xmx2048m -XX:MetaspaceSize=128m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8` |
| FR-7.14 | 必须 | 健康检查探 `/CHD-HRP/login.html`。容器编排用的就是这个路径 |
| FR-7.15 | 必须 | 停止先通过 shutdown 端口发停止信号，等超时后终止整个进程组。应用停止后 `com.chd.base.tool.MapperRefresh` 的非守护线程会让 JVM 继续存活，只调 shutdown 端口杀不掉 |
| FR-7.16 | 必须 | 启动前检查端口占用与残留 JVM。发现残留时界面给出提示并提供一键清理 |
| FR-7.17 | 必须 | 运行时目录不写进仓库 |
| FR-7.18 | 必须 | 启动前读仓库里的 `WebRoot/WEB-INF/resource/system.properties` 做数据库连通性预检，不通就中止并展示连接串摘要与错误原文 |
| FR-7.19 | 必须 | 数据库连接不做任何转换与覆盖。部署时把仓库的 `system.properties` 原样拷贝到部署目录。harness 不保存数据库连接配置 |
| FR-7.20 | 必须 | 连接串展示时隐去口令，只显示驱动、主机、端口与库名 |
| FR-7.21 | 应该 | 提供「重新部署并重启」操作，一次完成编译、拷贝、重启 |
| FR-7.22 | 应该 | 提供「打开浏览器」按钮，访问 `http://127.0.0.1:<端口>/CHD-HRP/login.html` |
| FR-7.23 | 应该 | 实例配置面板只编辑运行时参数，端口、健康检查路径、模板路径。数据库配置只读展示，并提供「打开配置文件」按钮用系统默认编辑器打开 `system.properties` |
| FR-7.24 | 应该 | 记录每次启动的耗时分解，编译、拷贝、启动、探活各占多少 |
| FR-7.25 | 可选 | 支持同时运行多个实例，各自独立端口与目录 |
| FR-7.26 | 必须 | 切换分支后比对 `system.properties` 的连接串，变了就在界面上提示，避免连错库 |
| FR-7.27 | 必须 | 界面明确标出 `system.properties` 是随分支切换的已跟踪文件，提示使用者直接改这个文件 |
| FR-7.28 | 必须 | 提供本地数据库覆盖。界面可为实例填写覆盖值，驱动、连接串、账号、口令。harness 只把它写进部署目录的 `WEB-INF/resource/system.properties`，不修改仓库文件 |
| FR-7.29 | 必须 | 部署顺序固定。先拷贝仓库文件，再应用覆盖。覆盖值优先于仓库值 |
| FR-7.30 | 必须 | 覆盖值保存在 harness 本地敏感配置 `secrets.toml`，文件权限 600。口令不进入 SQLite、日志与审计 |
| FR-7.31 | 必须 | 界面显眼标出「当前实例已被本地覆盖」，并提供「清除覆盖」按钮。清除后恢复为仓库文件里的值 |
| FR-7.32 | 必须 | 连通性预检按生效值检查。有覆盖用覆盖值，没有用仓库文件里的值 |

### 7.8 实时日志

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-8.1 | 必须 | 两个来源分栏显示。Tomcat 启动日志与应用业务日志各一个页签 |
| FR-8.2 | 必须 | Tomcat 日志来源为进程标准输出与 `logs/catalina.out` |
| FR-8.3 | 必须 | 应用日志来源为部署目录下的 `logs/chd-hrp.log`、`chd-hrp-info.log`、`chd-hrp-error.log` |
| FR-8.4 | 必须 | 兼容 `hrp.root` 未解析的情况。仓库根目录与 `chd-hrp-912`、`chd-hrp-922` 下都存在字面量目录 `${sys:hrp.root}/logs/`，采集时要一并扫到 |
| FR-8.5 | 必须 | 文件日志用轮询方式检测增长并读取增量。macOS 没有原生 inotify |
| FR-8.6 | 必须 | 界面提供自动滚动、级别过滤、全文搜索、导出到文件、清空五项能力 |
| FR-8.7 | 必须 | 内存只保留最近 5000 行，超出后丢弃最旧的 |
| FR-8.8 | 必须 | 日志行带来源标记与采集时间 |
| FR-8.9 | 必须 | 对 `catalina.out` 设置单文件大小上限与轮转。本机该文件已涨到 700 MB |
| FR-8.10 | 应该 | 应用日志按 log4j2 的 pattern 解析出级别与时间，用于过滤与着色 |
| FR-8.11 | 应该 | 异常行高亮，匹配 `ERROR`、`Exception`、`Caused by` 等关键字 |
| FR-8.12 | 应该 | 停止实例后仍可回看已采集的日志 |

log4j2 的日志目录由 `web.xml` 里的 `webAppRootKey` context 参数提供的 `hrp.root` 决定，落到部署目录下。日志格式固定为 `[yyyy-MM-dd HH:mm:ss.SSS] [level] logger - message`。

### 7.9 任务队列与进度

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-9.1 | 必须 | 所有长任务进队列。索引构建、编译、部署、启动、停止、接口验证、增量包生成都算任务 |
| FR-9.2 | 必须 | 任务列表显示任务名、状态、进度百分比、已耗时、所属实例 |
| FR-9.3 | 必须 | 任务可取消。取消后不留下半成品产物 |
| FR-9.4 | 必须 | 不同实例的任务可并行，同一实例的写类任务串行 |
| FR-9.5 | 必须 | 每个任务关联自己的日志，任务卡可直接展开看日志 |
| FR-9.6 | 必须 | 任务失败要给出失败阶段、错误原文与建议动作 |
| FR-9.7 | 应该 | 任务历史保留最近 100 条，可查看已完成任务的日志与产物 |
| FR-9.8 | 应该 | 任务失败可原地重试，不用重新配置参数 |

### 7.10 接口验证

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-10.1 | 必须 | 界面内置登录表单，用使用者提供的账号调 HRP 登录接口拿会话 |
| FR-10.2 | 必须 | 账号密码存 harness 本地敏感配置 `secrets.toml`，文件权限 600。密码在界面上掩码显示 |
| FR-10.3 | 必须 | 密码不写入日志、产物目录与审计记录。读取 `system.properties` 时口令字段不进入任何日志与事件 |
| FR-10.4 | 必须 | 内置 26 项已登记端点的可调表单，端点清单来源是 `skills/hrp-shared/manifest.yaml` |
| FR-10.5 | 必须 | 支持自由填写 URL、HTTP 方法与参数发起调用 |
| FR-10.6 | 必须 | 展示响应状态码、响应头、耗时与响应体，响应体支持格式化查看 |
| FR-10.7 | 必须 | 请求自动带上登录会话 |
| FR-10.8 | 应该 | 支持把一次请求保存为用例，后续可重放 |
| FR-10.9 | 应该 | E2E 脚本降为补充能力。按改动文件反推候选脚本并给出命中理由，由使用者勾选执行 |

账号密码明文存储是明确选择。风险由三项措施承担：文件权限 600、目录不进任何备份与同步工具、界面显示掩码。将来若要改成钥匙串，只改存储实现一处。

### 7.11 增量包

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-11.1 | 必须 | 用 Rust 重写 `hrp-extract-patch` 的全部映射规则，行为与 Python 版一致 |
| FR-11.2 | 必须 | 映射规则如下。`WebRoot/` 下文件原样拷贝到同相对路径。`src/` 下 Java 文件取编译产物下的 class 与内部类 `Foo$*.class`。`resource/` 下非 Java 文件与 `src/` 下资源取 classes 副本 |
| FR-11.3 | 必须 | 包根目录为 `CHD-HRP/`，内部结构与 `WEB-INF/classes/` 保持一致 |
| FR-11.4 | 必须 | 默认范围取工作区未提交改动，含已暂存、未暂存与未跟踪文件，排除删除项 |
| FR-11.5 | 必须 | 支持按指定修订版本或基线分支计算范围 |
| FR-11.6 | 必须 | 支持按文件路径精确指定范围 |
| FR-11.7 | 必须 | 支持按功能前缀匹配范围。前缀匹配到的文件要跨 `src`、`resource`、`WebRoot` 一起带出 |
| FR-11.8 | 必须 | 编译产物缺失时跳过该文件，并在报告中列出，提示先完成编译 |
| FR-11.9 | 必须 | 产物目录写 `patch-manifest.txt`，列出源文件与目标路径的对应关系 |
| FR-11.10 | 必须 | 默认排除三个环境相关文件：`WebRoot/WEB-INF/resource/system.properties`、`config.properties`、`License.xml`。本地改过的数据库连接与许可证不能推给现场 |
| FR-11.11 | 必须 | 被排除的文件在 manifest 里列为「已排除」并说明原因，是否手动带出由部署人决定 |
| FR-11.12 | 必须 | 抽取是增量覆盖，同名文件直接覆盖，不清空目标目录已有内容 |
| FR-11.13 | 应该 | 目标目录默认落在项目外，支持指定现场目录 |
| FR-11.14 | 应该 | 前缀匹配命中数超过 200 个文件时提示用户确认前缀是否过于宽泛 |

### 7.12 菜单片段

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-12.1 | 必须 | 菜单 XML 不进 `CHD-HRP/` 包。服务器上的菜单文件带现场新增节点，整份覆盖会抹掉它们 |
| FR-12.2 | 必须 | 在产物目录生成 `menu/<name>.xml.patch`，内含新增或修改的 `menu_node` 片段与原始 diff |
| FR-12.3 | 必须 | 片段识别方式与 Python 版一致。基线版本与工作区版本都按文本扫描出所有 `menu_node` 元素块，按归一化文本加出现次数做多重集匹配，只有多出来的块算新增或修改 |
| FR-12.4 | 必须 | 片段保留原始缩进，可直接粘贴到服务器菜单文件的对应位置 |
| FR-12.5 | 必须 | 若祖先节点也变了，只保留后代片段，取最小可操作集合 |
| FR-12.6 | 必须 | 同名同级节点出现多次时不得误判 |
| FR-12.7 | 必须 | 报告与清单中明确提示菜单片段需手工合并，不要整份覆盖 |

### 7.13 SQL 清单

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-13.1 | 必须 | 影响分析阶段识别涉及的 SQL 脚本，脚本位于 `resource/sql/{周期号}/` |
| FR-13.2 | 必须 | 输出 SQL 清单，含脚本路径、涉及的业务表与建议执行顺序 |
| FR-13.3 | 必须 | SQL 脚本不进 `CHD-HRP/` 包，由人工执行 |
| FR-13.4 | 应该 | 识别新增或修改的表结构，提示可能的数据迁移需求 |

### 7.14 权限与审计

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-14.1 | 必须 | 低风险操作自动执行。索引构建、只读检索、编译到缓存目录、部署到运行目录、接口验证、增量包生成到临时目录 |
| FR-14.2 | 必须 | 高风险操作需要人工确认。修改仓库源文件、任何 git 写操作、终止其他进程、覆盖已存在的部署目录、回写仓库文件 |
| FR-14.3 | 必须 | 确认点在执行前弹出，展示将要执行的命令与影响文件 |
| FR-14.4 | 必须 | 所有操作写审计日志，含时间、实例、操作类型、目标路径、是否经人工确认 |
| FR-14.5 | 必须 | 密钥与口令不写入日志与产物 |
| FR-14.6 | 应该 | 审计日志按会话可查，支持导出 |

### 7.15 待审回写

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-15.1 | 必须 | 分析与执行过程中新发现的约定与经验教训先写入产物目录的待审区 |
| FR-15.2 | 必须 | 待审内容经人工确认后才能写入仓库的 `CLAUDE.md` 或 `skills/` |
| FR-15.3 | 必须 | 回写时以新增段落或新文件的方式写入，不覆盖原有内容 |
| FR-15.4 | 应该 | 待审区展示每条待写内容的目标文件与差异预览 |

### 7.16 上下文加载

| 编号 | 优先级 | 需求 |
|---|---|---|
| FR-16.1 | 必须 | 分析与改写代码时加载实例内的 `CLAUDE.md` 作为项目约定来源 |
| FR-16.2 | 应该 | 加载实例内 `skills/` 目录的技能包描述，可用时按需加载正文 |
| FR-16.3 | 应该 | 分析输出中标注哪些结论来自约定文件，哪些来自代码推断 |

## 8. 非功能需求

| 编号 | 需求 | 指标 |
|---|---|---|
| NFR-1 | 索引构建速度 | 单实例首次全量不超过 5 分钟，增量更新不超过 30 秒 |
| NFR-2 | 检索延迟 | 单次全仓检索不超过 2 秒 |
| NFR-3 | 影响分析耗时 | 端到端不超过 5 分钟，含模型推理 |
| NFR-4 | 增量包生成 | 1000 个文件以内的包在 10 秒内生成完毕 |
| NFR-5 | 取消 | 任何长任务支持中断，中断后不留下半成品产物 |
| NFR-6 | 无副作用 | 分析与对比阶段对仓库文件的写入次数为 0 |
| NFR-7 | 可移植 | 路径不写死，JDK 路径、模板路径、扫描目录、产物目录、运行时目录均可配置 |
| NFR-8 | 可观测 | 每次运行分配运行标识，日志按此字段可检索出完整过程 |
| NFR-9 | 数据安全 | 产物目录与运行时目录默认在项目外，不写入仓库 |
| NFR-10 | 平台 | macOS 优先。路径与进程管理按 POSIX 写，Windows 适配留到后续 |
| NFR-11 | 环境隔离 | 实例之间的端口、进程、部署目录、数据库连接互不干扰 |
| NFR-12 | 界面响应 | 界面操作到反馈不超过 200 毫秒，长任务不阻塞界面 |
| NFR-13 | 资源占用 | 界面常驻内存不超过 400 MB，索引进程不超过 1 GB |

NFR-1 的 5 分钟是估算值。实测数据里，转码阶段占全量编译耗时的 72%，原因是脚本对每个文件都 fork 一次 `file` 命令。索引构建避开这个做法，首批实测结果见第 15 章待定项。

## 9. 数据模型

### 9.1 索引表

```sql
CREATE TABLE files (
    content_hash TEXT PRIMARY KEY,
    rel_path     TEXT NOT NULL,
    role         TEXT NOT NULL,   -- java | mapper | menu | jsp | other
    module       TEXT,
    feature      TEXT
);

CREATE TABLE java_types (
    content_hash TEXT NOT NULL,
    package      TEXT NOT NULL,
    type_name    TEXT NOT NULL,
    kind         TEXT NOT NULL,   -- class | interface | enum
    super_type   TEXT,
    interfaces   TEXT,
    annotations  TEXT,
    PRIMARY KEY (content_hash, package, type_name)
);

CREATE TABLE java_members (
    content_hash TEXT NOT NULL,
    package      TEXT NOT NULL,
    type_name    TEXT NOT NULL,
    member_kind  TEXT NOT NULL,   -- method | field | constructor
    member_name  TEXT NOT NULL,
    signature    TEXT,
    line         INTEGER
);

CREATE TABLE mapper_statements (
    content_hash TEXT NOT NULL,
    namespace    TEXT NOT NULL,
    statement_id TEXT NOT NULL,
    sql_kind     TEXT NOT NULL,   -- select | insert | update | delete
    tables       TEXT,
    line         INTEGER
);

CREATE TABLE menu_nodes (
    content_hash TEXT NOT NULL,
    menu_file    TEXT NOT NULL,
    node_path    TEXT NOT NULL,
    node_name    TEXT,
    url          TEXT,
    line         INTEGER
);

CREATE TABLE edges (
    src_hash  TEXT NOT NULL,
    src_kind  TEXT NOT NULL,
    src_name  TEXT NOT NULL,
    dst_kind  TEXT NOT NULL,
    dst_name  TEXT NOT NULL,
    dst_hash  TEXT,
    relation  TEXT NOT NULL
);

CREATE TABLE index_state (
    repo_path   TEXT NOT NULL,
    branch      TEXT NOT NULL,
    commit_hash TEXT NOT NULL,
    indexed_at  INTEGER NOT NULL,
    PRIMARY KEY (repo_path, branch)
);
```

`edges` 表是调用链的基础。`relation` 取值包括 `jsp_to_controller`、`controller_to_service`、`service_to_mapper`、`mapper_to_statement`。

### 9.2 运行环境表

```sql
CREATE TABLE runtimes (
    instance_key   TEXT PRIMARY KEY,   -- 仓库路径与分支的组合
    repo_path      TEXT NOT NULL,
    branch         TEXT NOT NULL,
    runtime_dir    TEXT NOT NULL,
    tomcat_dir     TEXT NOT NULL,
    deploy_dir     TEXT NOT NULL,
    http_port      INTEGER NOT NULL,
    shutdown_port  INTEGER NOT NULL,
    status         TEXT NOT NULL,       -- not_created | stopped | starting | running | failed
    pid            INTEGER,
    last_started_at INTEGER,
    last_error     TEXT
);

CREATE TABLE runtime_settings (
    instance_key   TEXT NOT NULL,
    setting_key    TEXT NOT NULL,
    setting_value  TEXT NOT NULL,
    PRIMARY KEY (instance_key, setting_key)
);
```

`runtime_settings` 只存运行时参数，端口、健康检查路径、模板路径。数据库连接不进 harness。数据库连接以仓库里的 `system.properties` 为准，随分支切换而变化。

界面只读展示连接串摘要。口令字段不读入内存，也不进入任何事件与日志。

本地覆盖值不进 SQLite，单独存在 `~/Library/Application Support/hrp-harness/secrets.toml`，文件权限 600。

同一个文件存放两类敏感配置：数据库覆盖值与接口验证账号口令。两处都明文存储，这是明确决定，风险由文件权限与目录隔离承担。

### 9.3 配置

配置放在 `~/Library/Application Support/hrp-harness/config.toml`。

```toml
[scan]
roots = ["~/project/hr"]
exclude_dirs = ["classes", "out", "WebRoot/WEB-INF/classes", "target", "node_modules", ".git"]

[tomcat]
template = "/Users/long/soft/apache-tomcat-9.0.84"
runtime_root = "~/hrp-harness/runtime"
http_port_start = 18080
avoid_ports = [9080, 9081, 8005, 8443]

[jdk]
home = "/Library/Java/JavaVirtualMachines/jdk-1.8.jdk/Contents/Home"

[compile]
source = "1.8"
target = "1.8"
extra_args = ["-g", "-XDignore.symbol.file=true"]
cache_dir = "~/.cache/hrp-harness/classes"

[output]
root = "~/hrp-harness/out"

# 本地敏感配置存在同目录的 secrets.toml，权限 600，不进 SQLite
# 内容：数据库覆盖值、接口验证账号口令。两类都明文存储

[log]
memory_lines = 5000
catalina_out_max_mb = 50
```

`jdk.home` 必须显式配置。本机 `java_home` 默认解析到 JDK 21，`java_home -v 1.8` 解析到的是不含 javac 的 Java Applet Plugin。

### 9.4 产物目录

```text
out/{run-id}/
├── report.md              影响分析报告或差异对比报告
├── report.json            结构化结果
├── files.md               分层文件清单
├── chain.md               调用链
├── compile.log            编译日志
├── e2e-candidates.md      E2E 候选与理由
├── sql.md                 SQL 清单
├── menu/                  菜单片段，不在 CHD-HRP/ 内
│   └── {name}.xml.patch
├── CHD-HRP/               增量包
└── pending/               待审回写区
```

运行时目录独立于产物目录。

```text
~/hrp-harness/runtime/{instance-key}/
├── tomcat/                Tomcat 副本，不含 logs、work、temp、webapps
│   ├── bin/setenv.sh      保留模板的 JDK 8 绑定
│   ├── conf/server.xml    改写端口后的副本
│   └── conf/context.xml   应用资源缓存补丁后的副本
└── webapps/CHD-HRP/       部署目录
```

## 10. 关键流程

### 10.1 影响分析流程

```text
用户输入自然语言需求
   └─ 载入实例的 CLAUDE.md 与 skills 描述
      └─ 结构索引检索候选符号
         └─ ripgrep 兜底检索文本线索
            └─ 模型推断关联与改动建议
               └─ 生成分层清单、调用链、来源标注
                  └─ 写入产物目录，不触碰仓库
```

### 10.2 部署并启动流程

```text
点击「部署并启动」
   └─ 前置检查
      ├─ 端口是否被占用
      ├─ 是否有残留 JVM
      ├─ 数据库是否可连通
      └─ 实例配置是否完整
   └─ 增量编译（改动文件 + 依赖）
   └─ 增量拷贝到 webapps/CHD-HRP/
      ├─ WebRoot 静态资源
      ├─ 编译产物 classes
      └─ system.properties、config.properties、License.xml
   └─ 启动 catalina.sh run
      └─ 轮询 /CHD-HRP/login.html 直到探活通过或超时
   └─ 状态置为运行，界面可打开浏览器
```

四个阶段各自产生日志行，实时进入日志面板。任一阶段失败要给出失败阶段与错误原文。

### 10.3 日志采集流程

```text
Tomcat 进程标准输出 ──┐
                       ├──► 采集器 ──► 事件总线 ──► 界面日志面板
catalina.out 尾部 ────┤
                       │
<webapp>/logs/*.log ───┘
```

文件来源用轮询检测文件大小增长，读取新增字节。轮询间隔 500 毫秒。读取后记录文件偏移量，重启后重新定位到文件末尾。

### 10.4 增量包流程

```text
确定范围（工作区改动 / 指定修订 / 精确文件 / 功能前缀）
   └─ 编译改动涉及的 Java 文件到缓存目录
      └─ 按映射规则收集源文件与目标路径
         └─ 菜单文件转片段，SQL 脚本转清单
            └─ 拷贝到 CHD-HRP/，写 patch-manifest.txt
               └─ 报告跳过项与缺失项
```

### 10.5 差异对比流程

```text
选定两个实例
   └─ 检测共同祖先
      ├─ 有祖先：以祖先为基线做三方对比
      └─ 无祖先：直接对比并标注无共同祖先
         └─ 按文件角色归类差异
            └─ 按功能名匹配跨实例的同一功能
               └─ 输出差异与原因判断
```

## 11. 验收方法

### 11.1 基准测试

基准测试是 G-1 与 G-2 的验证手段，流程如下。

1. 取 3 到 5 个真实历史需求，记录当时的模块、涉及文件与手工耗时。
2. 在对应医院分支的干净工作区上，用自然语言描述重跑一遍 harness。
3. 记录 harness 耗时、文件清单与调用链。
4. 人工复核清单：文件必须是真实要改的，且不漏。
5. 对比耗时并记录比值。

基准需求清单由使用者提供，见第 15 章。

### 11.2 增量包一致性测试

同一工作区状态下，分别用 Python 版 `hrp-extract-patch` 与 Rust 版生成包。

Python 版用现有技能脚本执行。Rust 版通过界面生成，并把文件路径集合导出为 JSON。用任意外部比对工具比较两个集合，要求完全相同。

### 11.3 菜单片段一致性测试

同一工作区状态下，比对两边生成的 `<name>.xml.patch` 文本。要求逐字符相同。

### 11.4 启动与停止测试

1. 选一个改动较少的医院分支，点「部署并启动」，计时到探活通过，记录总耗时与分阶段耗时。
2. 确认部署目录里的 `WEB-INF/classes` 时间戳是本次编译的，不是仓库里的旧产物。
3. 确认日志面板在启动过程中有持续输出。
4. 点「停止」，计时到进程消失与端口释放，记录耗时。
5. 确认停止后 `catalina.out` 不再增长。
6. 重复启动停止三次，确认没有残留进程与端口占用。

### 11.5 手工验收清单

每次发布前跑一遍。

- 扫描实例列表，确认仓库与分支数量正确。
- 建索引，确认排除目录没被索引。
- 对一个真实需求跑影响分析，核对清单。
- 部署并启动一个实例，确认探活通过且能打开登录页。
- 在两个页签分别确认 Tomcat 日志与应用日志都有输出。
- 调一个业务接口，确认登录会话生效。
- 生成一次增量包，核对 `CHD-HRP/` 结构、菜单片段与 manifest。
- 在有菜单改动的分支上生成片段，确认不覆盖服务器文件。
- 触发一次需要确认的操作，确认确认弹窗生效。

## 12. 约束与复用

### 12.1 必须复用的既有资产

| 资产 | 位置 | 复用方式 |
|---|---|---|
| 编译语义 | `scripts/compile.sh` | 参数与转码规则照搬，流程改由 Rust 实现 |
| 打包映射 | `hrp-extract-patch` | 用 Rust 重写，行为保持一致 |
| 容器定制 | `Dockerfile` | 资源缓存补丁、JVM 参数、目录创建、健康检查路径全部照搬 |
| 项目约定 | `CLAUDE.md` | 作为分析上下文加载 |
| 技能包 | `skills/` 目录 | 按需加载 |
| 端点清单 | `skills/hrp-shared/manifest.yaml` | 接口验证的表单来源 |
| E2E 脚本 | `test/scripts/` | 包装为可选验证步骤 |
| 菜单识别算法 | `hrp-extract-patch` 的多重集匹配 | 逐字复刻到 Rust |

### 12.2 硬约束

| 约束 | 说明 |
|---|---|
| JDK 8 | 编译参数锁死 1.8。不能用 JDK 21 编译 |
| 编译器路径 | 必须显式写死，不能用 `java_home` 推导 |
| `-g` 参数 | Spring 参数名绑定的依赖，不可省 |
| 编码 | 源文件可能是 GB18030。编译前按需转码 |
| 菜单不覆盖 | 服务器菜单文件带现场改动，只能出片段 |
| SQL 人工执行 | SQL 脚本不进包 |
| 不写回仓库 | 除非人工确认待审区内容 |
| 不复用仓库编译目录 | 避免与 IDE 抢占，也避免用陈旧产物 |
| 不用容器启动 | 老版本不支持容器化部署 |
| 数据库配置来源唯一 | 以仓库的 `system.properties` 为准。harness 不转换、不覆盖仓库里的数据库连接 |
| 本地覆盖只写部署目录 | 覆盖值只落部署目录与 harness 本地配置，不回写仓库 |
| 敏感配置明文存储 | 接口验证账号与数据库覆盖口令明文存在 `secrets.toml`，权限 600。这是明确决定，不上钥匙串 |
| 环境文件不进增量包 | `system.properties`、`config.properties`、`License.xml` 默认排除 |

## 13. 里程碑

| 里程碑 | 内容 | 验收标准 |
|---|---|---|
| M1 桌面端骨架 | Tauri 2 加 Vue 3，实例扫描，任务队列，日志管道，配置持久化 | 能扫描出全部医院仓库与分支，任务卡显示状态与进度，日志能实时追加 |
| M2 本地环境与实时日志 | Tomcat 模板复制、端口分配、增量部署、启停、探活、两个日志页签 | 点启动到探活通过不超过 120 秒，停止后进程与端口都释放，日志无延迟 |
| M3 编译与接口验证 | javac 自编译、增量优先、JDK 8 锁定、登录表单、26 项端点表单、自由调用 | 增量编译一个模块不超过 30 秒，调业务接口能拿到真实响应 |
| M4 索引与影响分析 | 结构索引、增量更新、跨分支复用、分层清单、调用链、改动建议 | 调用链完整到 XML 的 `id`，索引在第二个实例的构建耗时不超过第一个的 30% |
| M5 增量包 | Rust 重写映射规则、菜单片段、SQL 清单、manifest | 与 Python 版产物路径集合完全相同，片段逐字符相同 |
| M6 差异对比 | 双实例对比、共同祖先检测、语义归类 | 两个现场分支的差异清单正确，无共同祖先时正确标注 |

M1 与 M2 交付的是本地环境能力，这是使用者每天都要用的部分，所以排在最前。M4 之后才具备跨版本价值。

## 14. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 应用停止后 JVM 不退出 | 端口占用，无法重启 | 停止时 kill 整个进程组，启动前检测残留进程并提供一键清理 |
| `catalina.out` 无限增长 | 磁盘占用，拖慢启动 | 设置单文件上限与轮转，模板复制时排除 `logs` |
| 模板体积 1.7 GB | 复制耗时与磁盘占用 | 复制时排除 `logs`、`work`、`temp`、`webapps`，只留运行必需的部分 |
| 资源缓存未打补丁 | mapper XML 进不了缓存，启动慢 | 复制后自动应用 Dockerfile 里那一处 `sed` 替换 |
| 本机没有运行中的 KingBase | 启动后接口全挂 | 启动前做连通性预检，给出候选连接串与启动容器的提示 |
| 各医院分支代码质量参差 | 索引解析失败率高 | 单文件失败不中断，失败清单可导出，检索自动回退到 ripgrep |
| 分支数量多 | 索引体积与构建时间膨胀 | 按内容哈希去重，跨分支复用，首次构建后增量更新 |
| GBK 文件比例低但存在 | 编译报编码错 | 按需转码，不做全量扫描。全量扫描的 159 秒里绝大部分浪费在逐文件 fork |
| 需求描述模糊 | 影响分析质量不稳定 | 输出中标注结论来源，模型推断与索引命中分开显示，便于人工判断 |
| 菜单现场差异无法自动判定 | 片段可能不全 | 只出片段不做合并，保留原始 diff 供人工核对 |
| SQL 脚本不在版本控制 | 历史脚本难追溯 | 按周期目录建索引并纳入清单，执行顺序按依赖推断 |
| 构建产物目录未忽略 | `git status` 与检索噪音 | 索引与检索统一排除，2.3 GB 的 exploded 目录不再被扫 |
| 敏感配置明文存储 | 凭据泄露 | 已接受的风险。缓解手段固定四项：文件权限 600、目录不进备份与同步工具、界面掩码、不进日志与审计 |
| 本地改过的 `system.properties` 进增量包 | 现场数据库连接被改成开发库 | 默认排除三个环境文件，manifest 里列出并说明原因 |
| 切分支后连接串变了没察觉 | 连错库排查半天 | 切分支时比对连接串，变了就在界面提示 |
| 覆盖值残留 | 忘了清除覆盖，跑的不是仓库里的库 | 界面持续显示覆盖标记，提供一键清除 |
| 增量拷贝遗漏文件 | 运行时用了旧代码 | 拷贝后校验时间戳与文件数，部署目录记录来源版本 |

## 15. 待定事项

以下问题在实现前确认，结论回写本文。

- **基准需求清单**。需要 3 到 5 个真实需求，含描述与当时的模块范围。这是 G-1 与 G-2 的前提。
- **各分支的外网 KingBase 是否可达**。`hrp/main`、`chd-hrp-900`、`chd-hrp-912`、`chd-hrp-922` 指向四个不同的外网地址，实测连通性未做。启动前置检查会逐个验证。
- **首次全量索引实测耗时**。NFR-1 的 5 分钟是估算值，首次构建后用真实数字替换。
- **Tomcat 模板版本固定 9.0.84 是否适配全部医院分支**。11 个仓库的 servlet 版本都是 2.5，本机 IDEA 用 Tomcat 9 跑过，但各分支的实际可运行性要逐个验证。
- **运行时目录默认路径**。当前定为 `~/hrp-harness/runtime`，需要确认是否接受。
- **端口分配区间**。当前从 18080 起，避开 9080、9081、8005、8443。需要确认是否够用。
- **界面主题与布局细节**。不影响功能，交给实现时定。

## 16. 附录

### 16.1 事实来源

本文的实测数字来自 2026-12-26 对 `/Users/long/project/hr/hrp`、`/Users/long/soft/apache-tomcat-9.0.84` 与本机环境的只读测量。

| 数字 | 来源 |
|---|---|
| 16,914 个 Java 文件 | `find src -name '*.java'` |
| 3,720 个 mapper XML | `find resource/mapper -name '*.xml'` |
| 11,407 个 JSP | `find WebRoot -name '*.jsp'` |
| 174 个 jar | `find WebRoot/WEB-INF/lib -name '*.jar'` |
| 转码 158.66 秒 | 全量 16,914 文件跑 compile.sh 的转码步骤 |
| 单包编译 10.7 秒 | `cost/` 模块 757 文件实测 2.88 秒，`hr/` 模块 1,567 文件实测 5.57 秒 |
| 全量编译约 3.7 分钟 | 转码实测加 javac 外推，javac 速率取两个样本均值 275 文件每秒 |
| rg 命中 30 个文件含 14 个产物 | `rg -l "CostParaType" .` 实测 |
| 本地 class 17,289 个 | `find WebRoot/WEB-INF/classes -name '*.class'` |
| Tomcat 9.0.84，HTTP 9081 | `bin/version.sh` 与 `conf/server.xml` |
| Tomcat 模板 1.7 GB | `du -sh /Users/long/soft/apache-tomcat-9.0.84` |
| logs 764 MB，catalina.out 700 MB | `du -sh logs` 与 `ls -lh logs/catalina.out` |
| 2 个残留 JVM | `ps aux | grep catalina` |
| 本机数据库端口 | `lsof -nP -iTCP -sTCP:LISTEN` |
| log4j2 输出路径 | `src/log4j2.xml` 第 16 行与 `web.xml` 的 `webAppRootKey` |
| 字面量 `${sys:hrp.root}/logs/` 目录 | `find /Users/long/project/hr -type d -name '${sys:hrp.root}'` |
| exploded 产物比 WebRoot 陈旧 | `diff -rq` 两个 classes 目录，6 处不一致 |

### 16.2 术语补充

**功能前缀**。按名字里含某个功能关键字来匹配一组文件。例如 `BudgPaymentItem` 会带出该功能的 Controller、Service、Mapper、Entity、JSP 与 JS。前缀要具体到功能名，用模块码会匹配到几百个无关文件。

**基线**。计算差异时的参照点。可能是 git 的某个修订版本，也可能是工作区状态。

**产物目录**。每次运行的输出位置。默认在项目外，不写回仓库。

**运行时目录**。每个实例的 Tomcat 副本与部署目录。默认在项目外，不写回仓库。

### 16.3 参考

- `hrp-extract-patch` 技能，Python 实现的打包与菜单片段逻辑。
- `hrp/scripts/compile.sh`，编译语义与参数依据。
- `hrp/Dockerfile`，资源缓存补丁、JVM 参数、目录与健康检查路径的依据。
- `hrp/CLAUDE.md`，项目约定来源。
- `hrp/src/log4j2.xml`，日志路径与格式依据。
- `hrp/test/scripts/`，E2E 脚本清单。
