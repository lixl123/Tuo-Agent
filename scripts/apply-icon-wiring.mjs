/**
 * Applies the app-logo wiring to the tracked source files.
 * Idempotent: safe to re-run. Used because the worktree sometimes resets
 * tracked files between tool calls, so it is applied and committed atomically.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function patch(relative, edits) {
  const file = path.join(root, relative)
  let text = fs.readFileSync(file, 'utf8')
  for (const [from, to] of edits) {
    if (text.includes(to)) continue
    if (!text.includes(from)) {
      throw new Error(`anchor not found in ${relative}: ${JSON.stringify(from.slice(0, 60))}`)
    }
    text = text.replace(from, to)
  }
  fs.writeFileSync(file, text)
  console.log('patched', relative)
}

patch('electron-builder.yml', [
  [
    'directories:\n  output: release\n  buildResources: build',
    'directories:\n  output: release\n  buildResources: build\nicon: build/icon.ico'
  ],
  ['win:\n  target:', 'win:\n  icon: build/icon.ico\n  target:'],
  [
    'win:\n  icon: build/icon.ico',
    'mac:\n  icon: build/icon.icns\n  category: public.app-category.developer-tools\n' +
      '  target:\n    - target: dmg\n      arch: [arm64]\nwin:\n  icon: build/icon.ico'
  ]
])

patch('src/main/index.ts', [
  [
    "const rendererUrl = process.env.ELECTRON_RENDERER_URL",
    "const rendererUrl = process.env.ELECTRON_RENDERER_URL\n\n" +
      '// In a packaged build the icon is embedded in the executable; in dev we point\n' +
      '// Electron at the generated PNG so the window/taskbar shows the app logo.\n' +
      "const devIcon = path.join(currentDir, '../../build/icon.png')\n\n" +
      '// Electron\'s own name ("Electron") leaks into the dock, the app menu and the\n' +
      '// window title when running from source. Override it early so the UI shows the\n' +
      '// real product name in dev as well.\n' +
      "app.setName('Tuo Agent')"
  ],
  ["    title: 'Tuo Agent',", "    title: 'Tuo Agent',\n    icon: app.isPackaged ? undefined : devIcon,"],
  [
    'app.whenReady().then(async () => {\n  registerIpc()',
    'app.whenReady().then(async () => {\n' +
      '  // Windows groups the window under our own taskbar entry (with the app icon).\n' +
      "  app.setAppUserModelId('com.tuoagent.desktop')\n" +
      '  // macOS uses the dock icon for the running app; in dev it still shows the\n' +
      '  // default Electron icon unless we replace it explicitly.\n' +
      '  // (nativeImage cannot read .icns, so the PNG is used here; the bundle patch\n' +
      '  // in scripts/patch-dev-bundle.mjs installs the high-resolution .icns.)\n' +
      "  if (process.platform === 'darwin' && !app.isPackaged) {\n" +
      '    app.dock?.setIcon(devIcon)\n' +
      '  }\n' +
      '  registerIpc()'
  ]
])

patch('src/renderer/index.html', [
  ['    <title>Tuo Agent</title>', '    <link rel="icon" type="image/svg+xml" href="/logo.svg" />\n    <title>Tuo Agent</title>']
])

patch('src/renderer/src/components/Sidebar.tsx', [
  [
    '<span className="sidebar-logo">◆</span>',
    '<img className="sidebar-logo" src="/logo.svg" alt="" width={18} height={18} />'
  ]
])

patch('src/renderer/src/styles.css', [
  [
    '.sidebar-logo {\n  color: var(--ds-brand);\n  font-size: 14px;\n}',
    '.sidebar-logo {\n  display: block;\n  width: 18px;\n  height: 18px;\n  border-radius: 4px;\n}'
  ]
])

patch('package.json', [
  [
    '"smoke": "node scripts/smoke-test.mjs",',
    '"smoke": "node scripts/smoke-test.mjs",\n    "icons": "node scripts/make-icons.mjs",'
  ],
  ['"dev": "electron-vite dev"', '"dev": "node scripts/patch-dev-bundle.mjs && electron-vite dev"'],
  [
    '"icons": "node scripts/make-icons.mjs",',
    '"icons": "node scripts/make-icons.mjs",\n    "icons:patch-dev": "node scripts/patch-dev-bundle.mjs",'
  ],
  ['"name": "tuo-agent",', '"name": "tuo-agent",\n  "productName": "Tuo Agent",']
])
