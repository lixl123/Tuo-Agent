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
npm run verify:usage       # headless provider quota parsing checks
npm run verify:update      # headless update checks (version compare, asset pick, download)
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

### macOS packaging & signing

```bash
npm run package:mac   # out/ → release/Tuo Agent-<version>-arm64.dmg
```

electron-builder only signs the macOS app when the keychain holds a `Developer ID Application`
certificate. Without one it skips signing, and the bundle keeps the *linker-signed* ad-hoc
signature that ships inside the Electron binary. That signature does not seal the bundle
resources, so `codesign --verify --deep --strict` fails with

```
code has no resources but signature indicates they must be present
```

and macOS refuses to open the app:

> "Tuo Agent" 已损坏，无法打开。你应该将它移到废纸篓。

`scripts/sign-mac-app.mjs` runs as electron-builder's **`afterPack`** hook and ad-hoc signs the
bundle (`codesign --force --deep --sign -`) whenever no Developer ID identity is present, so the
artifact is always a valid, launchable bundle. When a real identity *is* available the hook stays
out of the way and electron-builder signs (and notarizes) the app with it.

- Use `afterPack`, not `afterSign`: electron-builder skips the `afterSign` hook entirely when no
  signing happened, which is exactly the broken case the hook has to repair.
- An ad-hoc signed app is **not** trusted by Gatekeeper — the user still has to clear the
  quarantine flag (`xattr -dr com.apple.quarantine "/Applications/Tuo Agent.app"`) or use
  right-click → 打开 once. A Developer ID + notarization build removes that step.
- The same script repairs an installed app:
  `node scripts/sign-mac-app.mjs "/Applications/Tuo Agent.app" --strip-quarantine`.
- CI signs with the `MAC_CSC_LINK` / `MAC_CSC_KEY_PASSWORD` secrets and notarizes with
  `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID`; the macOS job verifies the bundle
  signature before uploading the artifacts.
- `build/entitlements.mac.plist` carries the JIT / unsigned-memory / library-validation
  entitlements Electron needs under the hardened runtime.

## Architecture

```
src/
  shared/protocol.ts     The only contract between main and renderer (types + IPC channel names)
  main/index.ts          Electron lifecycle, window, IPC handlers, native dialogs, clipboard
  main/workspace.ts      Projects, conversations, per-session AgentHosts and the model store
  main/project-store.ts  projects.json persistence (userData, mode 0600, sanitized on load)
  main/project-files.ts  Path-validated directory listing for the right-hand file pane
  main/provider-usage.ts  Remaining provider quota (the MiniMax subscription plan)
  main/agent-host.ts     Owns ONE pi AgentSession; translates pi events → AgentUiEvent
  preload/index.ts       contextBridge: exposes window.agent (sandbox: true, contextIsolation: true)
  renderer/src/App.tsx   Shell: sidebar + top strip + overview/chat + composer + file pane
  renderer/src/state.ts  Event → UI reducer (chat) + per-session workspace reducer
  renderer/src/composer-triggers.ts  Pure `/` skill + `@` file trigger parsing, insertion, filtering
  renderer/src/file-action-runner.ts  Runs a file-pane OS action and logs its failure
  renderer/src/window-state.ts  Window/fullscreen state → CSS hooks on the document element
  renderer/src/components/  Composer, SettingsDialog, Sidebar, ProjectHome, FilePane, ProviderLogo, …
  renderer/src/components/settings/  SettingsDialog panels: General, Appearance, Model
  renderer/src/i18n/     translations.ts (base) + per-feature namespaces (composer, images, …) + provider
  renderer/src/theme.tsx Theme preference (system / light / dark), persisted in localStorage
```

### Window

- The app opens **filling the screen** (`BrowserWindow.maximize()`), not in the native fullscreen
  mode: the macOS menu bar and the Dock stay visible. The user can still enter real fullscreen
  with the green button (macOS) or F11.
- macOS uses `titleBarStyle: 'hiddenInset'`, so there is **no separate title bar row**: the native
  traffic lights (close / minimize / fullscreen) float over the top-left corner of the sidebar
  header, merged into the left rail instead of sitting in a strip of their own.
  `trafficLightPosition: { x: 18, y: 16 }` centres them in the 44px header row.
- The native title bar is gone, so the header rows (`.sidebar-head`, `.top-strip`,
  `.file-pane-head`) are `-webkit-app-region: drag` and the window is moved by dragging them; the
  buttons inside them are `no-drag`.
- The main process pushes `WindowState` (`{ fullscreen, platform }`) over `IPC.windowState` on
  `enter-full-screen` / `leave-full-screen`; `renderer/src/window-state.ts` mirrors it onto
  `document.documentElement.dataset.{platform,fullscreen}` and the CSS keeps the sidebar header
  clear of the traffic lights. In real fullscreen macOS hides the buttons, so the corner is
  released again.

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
- **Double-clicking a file row opens it with the OS default application** — the same action as
  the context menu's "Open with Default App", over the same `files:open-with-default` channel, so
  the path is validated by the main process exactly as before. The row is a `<button>`, so Enter
  opens it too. A single click does nothing, and a double click on a *folder* expands it once
  instead of toggling it twice (the second click of the series is ignored via `event.detail`).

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

### Provider quota meter

Some providers report how much of the subscription plan is left. A preset that has one carries a
`usageUrl`; `main/provider-usage.ts` queries it with the API key the store already holds:

```bash
curl -H 'Authorization: Bearer <订阅 Key>' \
  'https://api.minimax.cn/backend/account/token_plan/remains_percent'
```

MiniMax answers with the share that was *used* per window, so the module turns it into what is
left (5h and weekly quota) and each provider gets its own parser. The renderer never sees the
key: `IPC.providerUsage` returns `ProviderUsage[]` with the windows only.

`UsageMeter` shows the result in the sidebar footer, above the settings button. Nothing is
rendered until the first answer arrives, and a provider without a stored key is never queried, so
the sidebar stays unchanged for users who did not set one up. The parsing is covered by
`npm run verify:usage`.

### App updates

The **通用 / Updates** row of the settings dialog checks GitHub for a newer release and can
download and install it:

- `src/main/update-assets.ts` — pure logic: version comparison and the choice of the release
  artifact that fits the running platform (`pickAsset`). Covered by `npm run verify:update`.
- `src/main/update-download.ts` — the download itself, with progress callbacks. It deletes a
  half-written file when the download fails or is aborted.
- `src/main/update.ts` — the Electron glue: the GitHub request, the download target
  (`Downloads/Tuo-Agent/`), the progress events over `IPC.updateEvent` and `installUpdate`, which
  opens the installer with the OS. Only files this module downloaded may be opened, so the
  renderer cannot use the update flow to open arbitrary paths.

### Network access and the system proxy

Node's `fetch` (undici) ignores the proxy settings of the operating system, so on a machine that
reaches the internet through a local proxy every request fails with `fetch failed` (a connect
timeout). `src/main/http.ts` therefore routes all main-process requests through Electron's
`net.fetch` (Chromium's network stack, which honours the system proxy) and falls back to Node's
`fetch` when Chromium cannot serve the request:

- `httpFetch(url, init)` — the transport used by the update check, the update download, the
  provider model list and the provider quota meter.
- `describeNetworkError(error)` — turns Node's opaque `fetch failed` into a message a user can
  act on.

The pure modules stay free of Electron: `update-download.ts`, `provider-models.ts` and
`provider-usage.ts` take an injected `fetchImpl`, so `npm run verify:update` and
`npm run verify:usage` can run them without a browser process.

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
- **Renderer asset paths.** The packaged renderer is loaded over `file://`, so an absolute
  path such as `src="/logo.svg"` resolves to `file:///logo.svg` and renders a broken image.
  Reference `public/` files with `${import.meta.env.BASE_URL}logo.svg` (`/` in dev, `./` in a
  build) — the same base Vite rewrites in `index.html`.

## Debug switches

| Env | Effect |
|---|---|
| `HR_DEBUG_EVENTS=1` | Log every pi event type in the main process |
| `HR_DEBUG_FILE_ACTIONS=1` | Log the file-pane open/reveal targets instead of running them |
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
(open containing folder, open with default app, copy path) and double-click to open a file with
the default app, in-app update check with a download-and-install flow (settings → 通用 → 更新).

Not done yet: transcript persistence across app restarts (`SessionManager.inMemory()` is still used),
forking conversations, deliverables/diff panel, MCP management UI, more provider presets,
packaging size reduction (pi is a heavy dependency — consider switching to `pi --mode rpc` as a
sidecar for distribution).
