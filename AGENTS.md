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
```

**Install caveat (this machine):** npm's allow-scripts policy skips install scripts, so Electron's
binary is not downloaded. After `npm install`, run:

```bash
node node_modules/electron/install.js
```

## Architecture

```
src/
  shared/protocol.ts     The only contract between main and renderer (types + IPC channel names)
  main/index.ts          Electron lifecycle, window, IPC handlers, native dialogs, clipboard
  main/agent-host.ts     Owns the pi AgentSession; translates pi events → AgentUiEvent
  preload/index.ts       contextBridge: exposes window.agent (sandbox: true, contextIsolation: true)
  renderer/src/App.tsx   Shell: sidebar + top strip + chat column + composer
  renderer/src/state.ts  Event → UI reducer
  renderer/src/components/  Composer, SettingsDialog, ImageAttachments, ProcessRow, ReasoningRow, …
  renderer/src/i18n/     translations.ts (base) + per-feature namespaces + provider
```

### Event flow

1. `AgentHost` subscribes to `session.subscribe(...)` and normalizes pi events into `AgentUiEvent`
   (`message_start/update/end`, `tool_execution_start/update/end`, `queue_update`, `agent_settled`,
   `status`, `error`, `session`).
2. Main forwards every event over `IPC.event`; the renderer's reducer folds them into UI state.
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

## Current state / next steps

Done: pi session embedding, streaming chat, tool-call cards, DSH-styled shell, zh/en i18n,
model + thinking-level settings, image attachments (pick / paste / drag-drop).

Not done yet: session list & switching (`SessionManager` + `AgentSessionRuntime.switchSession/fork`),
deliverables/diff panel, MCP management UI, packaging size reduction (pi is a heavy dependency —
consider switching to `pi --mode rpc` as a sidecar for distribution).
