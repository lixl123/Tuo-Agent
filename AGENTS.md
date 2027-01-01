# AGENTS.md — Tuo Agent

Guidance for coding agents working in this repository.

## What this is

A desktop agent app (Electron + React + TypeScript) whose brain is the **pi coding agent SDK**
(`@earendil-works/pi-coding-agent`) running **in-process in the Electron main process**. The renderer
is a pure client of a small IPC event protocol; it never talks to pi directly.

The visual design mirrors the **DeepSeek Harness** design system
([deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)); its tokens are
re-implemented in `src/renderer/src/styles.css` as `--ds-*` custom properties.

## Stack

- Electron 45 (main = ESM, preload = CJS), electron-vite 6, Vite 8, React 19, TypeScript 5.9
- pi SDK 1.12 (`@earendil-works/pi-coding-agent`), model config reused from `~/.pi/agent`

## Commands

```bash
npm run dev              # electron-vite dev (Vite HMR + Electron)
npm run build            # out/{main,preload,renderer}
npm run preview          # run the build
npm run typecheck        # tsc -p tsconfig.node.json && tsc -p tsconfig.web.json
npm run package:win      # electron-builder → release/*.exe
npm run smoke            # headless pi SDK smoke test
npm run verify:features  # model list/switch/thinking + image attachment, real pi call
node scripts/verify-projects.mjs  # headless project store / multi-session routing / file-path & search checks
node scripts/verify-composer.mjs  # headless `/` skill and `@` file trigger checks
node scripts/verify-ui.mjs        # CDP UI smoke (run `npm run build` first; temp user-data dir)
npm run icons            # regenerate build/icon.{png,ico,icns} + renderer logo assets
npm run icons:patch-dev  # re-apply name/icon to the local Electron.app (macOS)
```

**Install caveat (this machine):** npm's allow-scripts policy skips install scripts, so Electron's
binary is not downloaded. After `npm install`, run:

```bash
node node_modules/electron/install.js
```

### App name & icon

The Dock label and Dock icon come from the **bundle**, not from the Electron API, so on macOS the
local `node_modules/electron/dist/Electron.app` is patched before dev start:

- `scripts/patch-dev-bundle.mjs` (run by `npm run dev`) rewrites `CFBundleName` /
  `CFBundleDisplayName` to `Tuo Agent`, replaces `Resources/electron.icns` with `build/icon.icns`
  and re-signs the bundle ad-hoc. Re-run it after `npm run icons` or a fresh `npm install`.
- `src/main/index.ts` additionally calls `app.setName('Tuo Agent')` and
  `app.dock.setIcon(build/icon.png)` so the app menu, window title and Dock icon are right even
  when the bundle was not patched.
- `electron-builder.yml` carries `productName: Tuo Agent`, `mac.icon: build/icon.icns` and
  `win.icon: build/icon.ico` for packaged builds.

## Architecture

```
src/
  shared/protocol.ts     The only contract between main and renderer (types + IPC channel names)
  main/index.ts          Electron lifecycle, window, IPC handlers, native dialogs, clipboard
  main/workspace.ts      Projects, conversations, per-session AgentHosts and the model store
  main/project-store.ts  projects.json persistence (userData, mode 0600, sanitized on load)
  main/project-files.ts  Path-validated directory listing for the right-hand file pane
  main/agent-host.ts     Owns ONE pi AgentSession; translates pi events → AgentUiEvent
  preload/index.ts       contextBridge: exposes window.agent (sandbox: true, contextIsolation: true)
  renderer/src/App.tsx   Shell: sidebar + top strip + overview/chat + composer + file pane
  renderer/src/state.ts  Event → UI reducer (chat) + per-session workspace reducer
  renderer/src/composer-triggers.ts  Pure `/` skill + `@` file trigger parsing, insertion, filtering
  renderer/src/components/  Composer, SettingsDialog, Sidebar, ProjectHome, FilePane, …
  renderer/src/components/settings/  SettingsDialog panels: General, Appearance, Model
  renderer/src/i18n/     translations.ts (base) + per-feature namespaces (composer, images, …) + provider
  renderer/src/theme.tsx Theme preference (system / light / dark), persisted in localStorage
```

### Projects, conversations and the file pane

- A **project** is a local folder (`id`, name, absolute path, timestamps). Projects and
  conversation metadata live in `app.getPath('userData')/projects.json` (mode 0600); session
  transcripts stay in memory (`SessionManager.inMemory()`). Removing a project or conversation
  never touches files on disk. A project whose folder disappeared is marked `missing` in snapshots
  and the UI degrades gracefully instead of crashing.
- Every **conversation** owns its own `AgentHost` started with the project folder as `cwd`, so
  switching project or conversation never interrupts a streaming run. The restored active
  conversation starts eagerly on boot; others start lazily on first selection/prompt.
- Agent events cross the boundary as an `AgentEventEnvelope` (`{ sessionId, projectId, event }`);
  project/conversation list changes and full state snapshots travel over `IPC.workspaceEvent`
  (`WorkspaceEvent`). `window.agent.getSnapshot()` returns every project and the state of every
  conversation, which is what restores the UI after a reload.
- The right-hand file pane (`FilePane`) lists the active project folder over `files:list`.
  Main resolves every relative path with `path.resolve` + `path.relative` *and* `fs.realpath`,
  rejecting absolute paths, `..` traversal and symlinks that escape the project root. Noise
  entries (`.git`, `node_modules`, caches, `.DS_Store`, …) are hidden; subfolders load lazily.
- Right-clicking a file or folder row opens a themed context menu (renderer-drawn,
  `files:show-in-folder` / `files:open-with-default` / `files:copy-path`): open the
  containing folder, open the file with the default app, copy the absolute or the
  project-relative path. The main process resolves every path with the same
  `resolveInsideRoot` rules as the listing, so nothing outside the project can be opened.

### Composer suggestion menus (`/` skills, `@` files)

- Typing `/` at the start of the message opens a filterable skill menu. Skills come from
  `window.agent.listSkills(sessionId)` → `AgentHost.listSkills()` →
  `session.resourceLoader.getSkills()` — the same list pi uses to expand `/skill:name`, so the
  menu only offers what actually works. Accepting inserts `/skill:<name> `.
- Typing `@` at the start of the text or after whitespace opens a project file menu backed by
  `files:search` (`searchProjectFiles` in `main/project-files.ts`): a bounded walk that skips
  noise folders and symlinks, ranks path matches, and returns up to 200 entries with a
  `truncated` flag. Accepting inserts `@<relative path> ` as plain text (pi's `prompt()` does not
  expand `@file`; the model reads the file with its tools).
- Trigger parsing and text edits live in `renderer/src/composer-triggers.ts` (pure, covered by
  `scripts/verify-composer.mjs`). The menus support ↑/↓, Enter/Tab, Esc, and close on blur.

### Settings dialog

Two panes: a category rail on the left (通用 / 外观 / 模型) and the selected category on the
right. Each category is its own component under `renderer/src/components/settings/`, and each one
owns its own state.

- **通用** — placeholder, nothing configurable yet.
- **外观** — theme (follow system / light / dark) and UI language. Both are shared app state
  (`useTheme()`, `useI18n()`), so the top strip stays in sync.
- **模型** — model picker (read from pi) and the models the user added themselves.

Model and thinking-level switching happen in the composer's toolbar chips
(`ModelSwitcher`, `ThinkingSwitcher`), not in the settings dialog.

### User-added models

`main/custom-providers.ts` stores the providers the user creates in the **app's own** user-data
directory (`custom-providers.json`, mode 0600) — the user's `~/.pi/agent` config is never
rewritten. On every session start `AgentHost` re-registers them with
`modelRuntime.registerProvider()`, so they survive a new session.

Provider ids are namespaced (`tuo-minimax`, `tuo-kimi`) so they cannot clash with pi's built-in
providers or with the user's `models.json`. The available presets live in
`CUSTOM_PROVIDER_PRESETS` in `src/shared/protocol.ts`; add new ones there — the add-model form and
the main process both read from that list. The API key never crosses the IPC boundary: the
renderer only learns `hasApiKey`.

### Event flow

1. `AgentHost` subscribes to `session.subscribe(...)` and normalizes pi events into `AgentUiEvent`
   (`message_start/update/end`, `tool_execution_start/update/end`, `queue_update`, `agent_settled`,
   `status`, `error`, `session`).
2. Main wraps each event in `AgentEventEnvelope` and sends it over `IPC.event`; the renderer's
   workspace reducer folds it into that session's `ChatState`. Full snapshots go over
   `IPC.workspaceEvent` and restore all sessions after a reload.
3. The renderer never inspects raw pi events — extend `AgentUiEvent` in `src/shared/protocol.ts`
   instead of leaking pi types across the boundary.

### pi semantics you must respect

- **`agent_settled` is the end of work**, not `agent_end` (retries/compaction/queued work can follow).
- While a run is streaming, `prompt()` must state `streamingBehavior`; the UI exposes
  **follow-up** (`session.followUp()`) and **steer** (`session.steer()`) — the agent host picks
  the right call, the renderer only sends the choice.
- Images: `session.prompt(text, { images })` takes pi `ImageContent` (`{type:'image', data: base64,
  mimeType}`). `steer`/`followUp` take the image array as their second argument.
- `session.modelRuntime.getAllAvailable()` lists models the local credentials can use;
  `session.setModel(model)` / `session.setThinkingLevel(level)` switch them.
- `SessionManager.inMemory()` avoids writing session files; the default manager persists them.

## Conventions

- **Design tokens only.** Use the `--ds-*` variables (`--ds-bg-layer-*`, `--ds-border-l*`,
  `--ds-label-*`, `--ds-brand`, `--ds-radius-*`, `--ds-duration`, `--ds-ease`). 0.5px hairline
  borders, no hard-coded colors except rgba overlays.
- **i18n.** Base dictionary: `src/renderer/src/i18n/translations.ts` (`en` defines the key type,
  `zh` must be complete). Feature-specific strings go in their own namespace file and are read with
  `useNamespace()` — do not edit the base table for a single feature.
- **Renderer is sandboxed.** No `fs`, no Node APIs in the renderer; anything OS-level (file picker,
  clipboard) must go through `src/main/index.ts` IPC handlers and be declared in
  `src/shared/protocol.ts`.
- **Strict TypeScript.** `noUnusedLocals`/`noUnusedParameters` are on; both tsconfigs must stay clean.

## Debug switches

| Env | Effect |
|---|---|
| `HR_DEBUG_EVENTS=1` | Log every pi event type in the main process |
| `HR_SMOKE_PROMPT="..."` | Send a prompt shortly after startup |
| `HR_LANG=en\|zh` | Force the UI locale |
| `HR_SEARCH="settings=1&demoImage=1"` | Open the settings dialog / attach a generated demo image |
| `REMOTE_DEBUGGING_PORT=9222` | Expose the renderer over CDP (inspect / screenshot the UI) |
| `HR_USER_DATA=/tmp/...` | Override `app.getPath('userData')` so test runs never touch real app data |

`HR_SMOKE_PROMPT` sends its prompt to the active conversation; if no project exists yet, it adds
the process working directory as a project first.

## Current state / next steps

Done: pi session embedding, streaming chat, tool-call cards, DSH-styled shell, zh/en i18n,
image attachments (pick / paste / drag-drop), composer `/` skill menu and `@` project file
mention menu, two-pane settings dialog (general / appearance / agent), theme + language
settings, user-added models (MiniMax, Kimi presets), multi-project workspace (project overview,
per-project conversations with per-session hosts, background runs, persisted project/session
state), right-hand lazily loaded file pane with path validation, file pane context menu
(open containing folder, open with default app, copy path).

Not done yet: transcript persistence across app restarts (`SessionManager.inMemory()` is still used),
forking conversations, deliverables/diff panel, MCP management UI, more provider presets,
packaging size reduction (pi is a heavy dependency — consider switching to `pi --mode rpc` as a
sidecar for distribution).
