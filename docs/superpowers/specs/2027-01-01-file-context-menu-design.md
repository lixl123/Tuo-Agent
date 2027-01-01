# 文件面板右键菜单设计

- 版本：1.2
- 状态：待评审
- 最后更新：2027-01-01

> 1.1 修订：把三个动作的 OS 调用移到新的 `src/main/file-actions.ts`（`shell`/`clipboard` 依赖注入），使分支语义可被无头测试验证；菜单样式改放 `FileContextMenu.css`，跟仓库既有的按组件拆样式约定一致。
>
> 1.2 修订：修正与代码不符的命名——解析结果是 `ResolvedFilePath`（在 `src/shared/protocol.ts`），`src/main/project-files.ts` 的函数叫 `resolveProjectEntry(root, relativePath)`，`src/main/workspace.ts` 的方法叫 `resolveProjectPath(projectId, relativePath)`；无头测试走的是 `service2.resolveProjectPath`。

## 1. 意图

文件面板（`FilePane`）目前只能浏览和展开目录。用户在编辑器里看到某个文件后，最常见的后续动作是「跳到系统文件管理器看一眼这个文件的邻居」，例如确认同目录下的配置文件、查看生成物、对比另一个分支的文件。

现在的路径是：眼睛看到文件 → 手动切到访达 → 再手动定位目录。两步变六步。

本设计给文件面板的每一行加右键菜单，第一项就是「打开所在目录」，把这个动作压到一次右键。

## 2. 目标与非目标

**目标**

- 文件与目录行都支持右键，弹出自绘菜单。
- 菜单第一项完成「打开所在目录」：文件行揭示并选中所在目录下的该文件，目录行在文件管理器中打开该目录本身。
- 附带「用默认程序打开」「复制绝对路径」「复制相对路径」三个纯本地动作。
- 所有落盘动作都在主进程做路径校验，沿用现有 `resolveInsideRoot` 的规则。

**非目标**

- 不做多选、不做批量操作。
- 不做「在外部编辑器中打开」（需要引入编辑器配置，不在本次范围）。
- 不做自定义菜单项配置、不做菜单项持久化。
- 不改文件面板的浏览模型（懒加载、噪声目录过滤等保持原样）。

**反目标**

- 不引入任何新的第三方依赖。
- 不让渲染进程直接碰文件系统或 Node API。

## 3. 约束

来自 `AGENTS.md`：

- 渲染进程是沙箱的，OS 级动作（剪贴板、文件选择器）必须走 `src/main/index.ts` 的 IPC，并在 `src/shared/protocol.ts` 里声明。
- 视觉只用 `--ds-*` 设计变量，不写死颜色。
- 文案进功能命名空间 `src/renderer/src/i18n/files.ts`，`en` 为准，`zh` 必须补齐。
- 严格 TypeScript，两个 tsconfig 都得过。

来自既有实现：

- 相对路径必须经过 `src/main/project-files.ts` 的 `resolveInsideRoot`：拒绝绝对路径、`..` 穿越与指向根外的符号链接。
- 新 IPC 通道命名沿用 `files:*` 前缀。

## 4. 方案对比

| 方案 | 做法 | 取舍 |
|---|---|---|
| A **（采用）** 渲染进程自绘菜单 | React 组件在光标处画菜单，菜单项通过 IPC 让主进程执行系统动作 | 与应用主题一致；i18n 沿用现有体系；与 Composer 的 `/`、`@` 菜单同构；代价是多写一点渲染层代码 |
| B 原生系统菜单 | 主进程 `Menu.buildFromTemplate` + `popup()` | 最省代码，键盘行为免费；但菜单外观跟随系统（macOS 上是浅色系统样式），与本应用的深色设计系统不一致；标签还得从渲染进程推给主进程才能多语言 |
| C 不弹菜单 | 右键直接执行「打开所在目录」 | 改动最小；但没有可见反馈，用户不知道发生了什么，也无法承载后续菜单项 |

选 A。理由：应用已经有完整的 `--ds-*` 设计变量和功能级 i18n 命名空间，Composer 的建议菜单证明自绘菜单在这个代码库里是既有模式；B 的外观割裂在深色主题下尤其明显。

## 5. 设计

### 5.1 协议

`src/shared/protocol.ts` 新增：

```ts
export interface FilePathRequest {
  projectId: string
  /** 项目内的相对路径，`/` 分隔。 */
  path: string
}

export interface FilePathResult {
  ok: boolean
  /** 失败时的错误码。 */
  error?: FileErrorCode
}

export interface CopyPathRequest extends FilePathRequest {
  /** `absolute` = 磁盘绝对路径，`relative` = 项目内相对路径。 */
  form: 'absolute' | 'relative'
}
```

IPC 通道：

- `IPC.showInFolder: 'files:show-in-folder'`
- `IPC.openWithDefault: 'files:open-with-default'`
- `IPC.copyPath: 'files:copy-path'`

`AgentBridge` 相应加三个方法。

### 5.2 主进程

`src/shared/protocol.ts` 放解析结果类型，`src/main/project-files.ts` 增加一个解析函数，复用已有的 `resolveInsideRoot`：

```ts
export interface ResolvedFilePath {
  /** 磁盘上的绝对路径。 */
  absolute: string
  /** 目标是目录时为 true。 */
  isDirectory: boolean
  /** 项目内相对路径，`/` 分隔。 */
  relative: string
}
```

```ts
export async function resolveProjectEntry(
  root: string,
  relativePath?: string
): Promise<ResolvedFilePath>
```

`src/main/workspace.ts` 增加 `resolveProjectPath(projectId, relativePath)`：按项目 id 找项目，调用上面的函数；项目不存在或解析失败时返回 `FilePathOutcome`，其中 `error` 是错误码 `not_found` 等。

三个动作的 OS 调用放在新的 `src/main/file-actions.ts` 里，`shell` 与 `clipboard` 以依赖注入的方式传入，不在模块里直接 import electron：

- `files:show-in-folder`：解析成功且目标是目录 → `shell.openPath(absolute)`；目标是文件 → `shell.showItemInFolder(absolute)`（在访达/资源管理器中打开父目录并选中该文件）。
- `files:open-with-default`：`shell.openPath(absolute)`。
- `files:copy-path`：`absolute` 用解析出的绝对路径，`relative` 用解析出的相对路径；`clipboard.writeText(text)`。

`src/main/index.ts` 只保留 IPC 接线（`ipcMain.handle` → 调用 `file-actions.ts` 的函数，并把 `workspace`、`shell`、`clipboard` 传进去）。这样「文件揭示 / 目录打开」这类分支决策可以被无头测试用假 `shell` 直接验证，而不只是断言源码里出现过某个字符串。

三个通道都返回 `FilePathResult`；路径不存在时返回 `not_found`，越界时返回 `outside`。

### 5.3 渲染进程

新组件 `src/renderer/src/components/FileContextMenu.tsx`：

- 属性：`projectId`、`node: FileNode`、位置 `position: { x, y }`、`onClose`。
- 渲染时用 `useLayoutEffect` 量出菜单尺寸，靠近视口右/下边缘时翻转或收边，保证不出屏。
- 菜单头部显示文件名，让用户确认作用对象。
- 键盘：`↑`/`↓` 移动高亮，`Enter` 执行，`Esc` 关闭；点击外部、文件面板滚动、窗口失焦也关闭。
- 菜单项按 `node.kind` 变化：
  - 文件：`打开所在目录`、`用默认程序打开`、`复制绝对路径`、`复制相对路径`
  - 目录：`在文件管理器中打开`、`复制绝对路径`、`复制相对路径`

`src/renderer/src/components/FilePane.tsx`：

- 目录行（`<button class="file-row file-row-dir">`）与文件行（`<div class="file-row file-row-file">`）各加 `onContextMenu`，`preventDefault()` 掉浏览器默认菜单，记录被右键的 `node` 与光标坐标。
- 菜单项点击后调用对应 IPC；失败只记 `console.error`，不弹提示（应用目前没有 toast 机制）。

`src/renderer/src/i18n/files.ts` 新增键（`en` 与 `zh` 同时补）：

| key | en | zh |
|---|---|---|
| `menu.reveal` | Open Containing Folder | 打开所在目录 |
| `menu.openFolder` | Open in File Manager | 在文件管理器中打开 |
| `menu.openDefault` | Open with Default App | 用默认程序打开 |
| `menu.copyAbsolute` | Copy Absolute Path | 复制绝对路径 |
| `menu.copyRelative` | Copy Relative Path | 复制相对路径 |
| `menu.title` | File actions | 文件操作 |

`src/renderer/src/components/FileContextMenu.css` 增加 `.file-context-menu` 及子元素样式（组件内 `import './FileContextMenu.css'`，与 `ImageAttachments.css`、`SettingsDialog.css` 同一套约定），只用 `--ds-bg-menu`、`--ds-border-l2`、`--ds-radius-lg`、`--ds-label-primary/secondary`、`--ds-brand-soft` 等既有变量，风格对齐 `.composer-menu`。

### 5.4 验证

- `scripts/verify-projects.mjs` 增加一节：直接调用 `service2.resolveProjectPath(projectId, relativePath)`，验证正常路径返回绝对路径与 `isDirectory`，`..` 穿越与绝对路径被拒。
- `scripts/verify-projects.mjs` 另加一节：用假的 `shell` / `clipboard` 驱动 `file-actions.ts` 的三个动作，验证文件走 `showItemInFolder`、目录走 `openPath`、绝对路径与相对路径各自落到剪贴板、未知项目与越界路径返回错误码。
- `scripts/verify-ui.mjs` 增加一步：在文件行上派发 `contextmenu` 事件，断言 `.file-context-menu` 出现且包含「打开所在目录」，然后按 `Esc` 断言菜单关闭。
- `npm run typecheck` 必须干净。

## 6. 留给实现的部分

- 菜单翻转/收边的具体像素阈值。
- 复制成功后的反馈形式（本次不做提示，只记日志）。
- 菜单项最终排序。
