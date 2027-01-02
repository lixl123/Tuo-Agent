# 原生菜单栏汉化设计

- 版本：1.0
- 状态：待评审
- 最后更新：2027-01-02

## 1. 意图

应用在 macOS 上的原生菜单栏是 **Electron 的默认模板**——仓库里没有任何 `Menu.setApplicationMenu` 调用，所以画出来的是 Electron 内置的英文菜单（`View` 里那串 Reload / Force Reload / Toggle Developer Tools / Actual Size / Zoom In / Zoom Out / Toggle Full Screen，还带着一条重复的「Toggle Full Screen」）。

应用界面本身有中英文（设置 → 外观 → 界面语言），但原生菜单跟它无关，两套语言对不上。

本设计在主进程里自建一份菜单模板，让整条原生菜单栏跟随**应用内的语言设置**，并去掉默认模板里那条重复的全屏项。

## 2. 目标与非目标

**目标**

- 整条原生菜单栏（macOS：应用菜单 / 文件 / 编辑 / 视图 / 窗口 / 帮助；Windows：文件 / 编辑 / 视图 / 帮助）都有中英文案。
- 文案跟随**应用内的界面语言设置**，不是操作系统语言。
- 切换语言后菜单立刻重建，不重启。
- 去掉默认模板里重复的「Toggle Full Screen」。

**非目标**

- 不改应用内界面文案（那套 i18n 已有）。
- 不做菜单项的自定义配置、不做插件菜单。
- 不动 Edit 菜单里各条系统命令的行为（撤销/重做/剪切/拷贝/粘贴/全选）。

**反目标**

- 不在渲染层拼菜单——菜单必须由主进程建。
- 不用 `localStorage` 做语言来源（主进程读不到）。

## 3. 约束与事实

- macOS 对**角色**（role）自带中文标题：Edit 菜单那一串（撤销/重做/剪切/拷贝/粘贴/全选）、窗口的最小化/缩放/前置、应用菜单里的关于/服务/隐藏/退出。写成 role，系统语言是中文时自动给中文。
- **没有对应系统角色**的项必须自己给文案：重新加载、强制重新加载、开发者工具、实际大小、放大、缩小、全屏、恢复默认缩放——这些 role 在 Electron 里带的是英文标题。
- 菜单**标题**（文件/编辑/视图/窗口/帮助）也由我们自己给。
- 应用的语言存在渲染层的 `localStorage`（`tuo-agent.locale`，`zh` / `en`），主进程读不到；菜单要在窗口之前建好，所以启动时主进程只能先按 `app.getLocale()` 猜一个，渲染层启动后再校正。
- 仓库约定：功能文案进功能命名空间；主进程已有 `src/main/external-url.ts` 这样的**不依赖 electron 的纯模块**先例（为了让分支语义能被无头脚本验证），菜单模板沿用同一思路。

## 4. 方案对比

| 方案 | 做法 | 取舍 |
|---|---|---|
| A **（采用）** 主进程自建菜单模板 + 渲染层推语言 | 主进程用 `Menu.buildFromTemplate` 建模板；渲染层把 locale 通过 IPC 告诉主进程，主进程重建 | 语言跟应用设置一致；代价是多一条 IPC，启动时可能有一次菜单重建 |
| B 只跟随系统语言 | 主进程用 `app.getLocale()` 建一次菜单 | 最省事；但用户在应用里选了中文、系统是英文时菜单仍是英文，跟界面不一致 |
| C 把语言存成 userData 文件 | 主进程读文件决定语言 | 启动就准确，无闪烁；但要把渲染层的语言真源从 localStorage 挪走，改动面大 |
| D 用 `zh.lproj` 做 bundle 本地化 | 打包 `InfoPlist.strings` 等 | 只管得到系统角色那一部分，View 菜单那串仍然是英文 |

选 A。B 与界面语言不一致；C 为此把语言真源搬家不划算；D 解决不了没有系统角色的那些项。

## 5. 设计

### 5.1 主进程：`src/main/menu.ts`

纯模块（**只做类型导入**，不 import electron 的值），导出：

```ts
export type MenuLocale = 'en' | 'zh'

/** Map an OS locale string onto the app's two locales. */
export function localeFromOs(locale: string): MenuLocale

/** Build the application menu template for a locale. */
export function buildMenuTemplate(locale: MenuLocale): MenuItemConstructorOptions[]
```

菜单结构：

- **应用菜单**（仅 macOS）：标题用应用名；子项全是 role —— `about` / `services` / `hide` / `hideOthers` / `unhide` / `quit`。**标签自己给**（见下）。
- **文件**：macOS 只放 `role: 'close'`；Windows/Linux 放 `role: 'quit'` + `role: 'close'`。
- **编辑**：全 role —— `undo` `redo` `separator` `cut` `copy` `paste` `pasteAndMatchStyle` `delete` `selectAll`。
- **视图**：`reload` / `forceReload` / `toggleDevTools` / `separator` / `actualSize` / `zoomIn` / `zoomOut`。快捷键沿用默认：`Cmd+R` / `Shift+Cmd+R` / `Alt+Cmd+I` / `Cmd+0` / `Cmd+Plus` / `Cmd+Minus`。
- **窗口**（macOS）：`minimize` / `zoom` / `separator` / `front`。
- **帮助**：标题自己给；子项给「关于本应用」（`role: 'about'`）与「项目仓库」（打开 GitHub 链接）。

**每一项都带标签**：role 只提供行为（标准命令），标签决定用户读到的是什么。macOS 自带的标题只跟随**系统**语言，跟不上应用内设置——实测这台机器系统是英文、应用界面是中文，role 项如果交给系统本地化，编辑菜单会停在 Undo/Copy/Paste。所以连编辑菜单、应用菜单、窗口菜单也一并给中英文案。

**全屏那条**：macOS 会自己往「视图」菜单里加一条本地化的全屏项，模板里再放一条就重复了（默认菜单里那两条重复的全屏正是这个成因）。因此 macOS 上不建这一项，其他平台保留（`F11`）。

菜单**标题**与**视图菜单各项**的文案走一张 `en` / `zh` 对照表，放在 `src/main/menu.ts` 里（渲染层的 i18n 命名空间主进程用不到，所以单独放；文件头注释写明这个原因）。

「项目仓库」项用 `click` 打开 `https://github.com/lixl123/Tuo-Agent`——主进程里已有 `shell.openExternal` 的既有用法（`src/main/index.ts`），沿用它。

### 5.2 语言同步

- `src/shared/protocol.ts`：`IPC.setLocale: 'ui:locale'`；`AgentBridge` 加 `setLocale(locale: string): void`。
- `src/preload/index.ts`：`setLocale(locale)` → `ipcRenderer.invoke(IPC.setLocale, locale)`。
- `src/main/index.ts`：
  - 启动时 `Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate(localeFromOs(app.getLocale()))))`；
  - `ipcMain.handle(IPC.setLocale, (_event, locale: string) => { applyMenu(locale) })`，`applyMenu` 把不是 `en`/`zh` 的值按 `en` 处理，然后重建菜单。
- `src/renderer/src/i18n/index.tsx`：`locale` 变化时（首次挂载 + 用户切换）调 `window.agent.setLocale(locale)`。

启动时的时序：主进程先按 OS 语言建菜单 → 渲染层启动后推真实 locale → 不同则重建一次。系统语言与应用语言一致时不会重建，也就没有闪烁。

### 5.3 验证

`scripts/verify-projects.mjs` 增加一节 `Application menu`：
- `localeFromOs('zh-CN')` → `'zh'`；`'zh-Hans-CN'` → `'zh'`；`'en-US'` → `'en'`；`'de-DE'` → `'en'`。
- 中文模板里，视图菜单的标签是中文（重新加载 / 强制重新加载 / 开发者工具 / 实际大小 / 放大 / 缩小），菜单标题也是中文。
- 英文模板里对应的是英文。
- 编辑菜单、应用菜单、窗口菜单的项**都带中文标签**，同时**保留 role**（行为不变）。
- macOS 模板里没有全屏项（系统自己加），其他平台有且只有一条。

`npm run typecheck` 必须干净。

## 6. 留给实现的部分

- 各语言下每个菜单项的最终措辞。
- Windows/Linux 上「文件」菜单放哪些项。
- 是否给「帮助」菜单加更多条目。
