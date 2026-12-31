/**
 * Patches the local Electron.app bundle so that running from source looks
 * like the real app:
 *
 *   - CFBundleName / CFBundleDisplayName -> "Tuo Agent"
 *   - Resources/electron.icns            -> our generated icon set
 *
 * On macOS the Dock label and the Dock icon are taken from the *bundle* of
 * the running process, not from the Electron API, so `app.setName()` and
 * `app.dock.setIcon()` are not enough while developing.
 *
 * Idempotent: safe to re-run. macOS only; on other platforms it is a no-op.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appName = 'Tuo Agent'

if (process.platform !== 'darwin') {
  console.log('patch-dev-bundle: skipped (not macOS)')
  process.exit(0)
}

const electronDist = path.join(root, 'node_modules', 'electron', 'dist')
const bundle = path.join(electronDist, 'Electron.app')
const plistPath = path.join(bundle, 'Contents', 'Info.plist')
const iconSource = path.join(root, 'build', 'icon.icns')
const iconTarget = path.join(bundle, 'Contents', 'Resources', 'electron.icns')

if (!fs.existsSync(plistPath)) {
  console.log('patch-dev-bundle: skipped (no local Electron.app — run npm install first)')
  process.exit(0)
}

if (!fs.existsSync(iconSource)) {
  console.log('patch-dev-bundle: skipped (build/icon.icns missing — run npm run icons)')
  process.exit(0)
}

/* ------------------------------------------------------------------ *
 * Info.plist
 * ------------------------------------------------------------------ */

let plist = fs.readFileSync(plistPath, 'utf8')

for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
  const pattern = new RegExp(`(<key>${key}</key>\\s*<string>)([^<]*)(</string>)`)
  if (!pattern.test(plist)) {
    console.log(`patch-dev-bundle: ${key} not found in Info.plist`)
    continue
  }
  plist = plist.replace(pattern, `$1${appName}$3`)
}

fs.writeFileSync(plistPath, plist)

/* ------------------------------------------------------------------ *
 * Dock icon
 * ------------------------------------------------------------------ */

fs.copyFileSync(iconSource, iconTarget)

/* ------------------------------------------------------------------ *
 * Re-sign: the bundle is ad-hoc signed, so patching resources
 * invalidates the signature and macOS would refuse to launch it.
 * ------------------------------------------------------------------ */

try {
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
} catch {
  console.log('patch-dev-bundle: warning — codesign failed, the app may not launch')
}

console.log(`patch-dev-bundle: ${bundle} now shows as "${appName}" with build/icon.icns`)
