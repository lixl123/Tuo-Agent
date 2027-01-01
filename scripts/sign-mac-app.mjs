/**
 * macOS bundle signing for packaged builds.
 *
 * electron-builder only signs the macOS app when it finds a "Developer ID
 * Application" certificate in the keychain. Without one it skips signing
 * entirely, and the bundle keeps the *linker-signed* ad-hoc signature that
 * ships inside the Electron binary. That signature does not seal the bundle
 * resources, so
 *
 *     codesign --verify --deep --strict "Tuo Agent.app"
 *
 * fails with
 *
 *     code has no resources but signature indicates they must be present
 *
 * and Gatekeeper refuses to start the app with
 *
 *     "Tuo Agent" 已损坏，无法打开。你应该将它移到废纸篓。
 *
 * This module runs as electron-builder's `afterPack` hook (see
 * electron-builder.yml). It ad-hoc signs the bundle whenever no Developer ID
 * identity is available, so the artifact is always a valid, launchable
 * bundle. When a real identity is present it stays out of the way and lets
 * electron-builder sign (and notarize) the app properly.
 *
 * It can also be pointed at an already installed app:
 *
 *     node scripts/sign-mac-app.mjs "/Applications/Tuo Agent.app"
 *     node scripts/sign-mac-app.mjs "/Applications/Tuo Agent.app" --strip-quarantine
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEVELOPER_ID = 'Developer ID Application'

/**
 * Run a command and return stdout + stderr. Throws on a non-zero exit code.
 */
function run(cmd, args) {
  const result = spawnSync(cmd, args, { encoding: 'utf8' })
  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim()
    throw new Error(`${cmd} ${args.join(' ')} failed (exit ${result.status}): ${detail}`)
  }
  return `${result.stdout || ''}${result.stderr || ''}`
}

/**
 * True when the keychain holds a certificate electron-builder can use to sign
 * and notarize a distributable build. `CSC_LINK` / `CSC_NAME` are honoured as
 * well: electron-builder imports the certificate from `CSC_LINK` into a
 * temporary keychain of its own, so the keychain search list may not show it.
 */
export function hasDeveloperIdIdentity() {
  if (process.env.CSC_LINK || process.env.CSC_NAME) {
    return true
  }
  try {
    const out = run('security', ['find-identity', '-v', '-p', 'codesigning'])
    return out.split('\n').some((line) => line.includes(DEVELOPER_ID))
  } catch {
    return false
  }
}

/** True when the bundle carries a signature that actually holds. */
export function isBundleSigned(appPath) {
  try {
    run('codesign', ['--verify', '--deep', '--strict', appPath])
    return true
  } catch {
    return false
  }
}

/** Ad-hoc sign the bundle so its resources are sealed and the signature is valid. */
export function signAdHoc(appPath) {
  run('codesign', ['--force', '--deep', '--sign', '-', appPath])
}

/** Drop the download quarantine flag so Gatekeeper stops blocking the app. */
export function stripQuarantine(target) {
  try {
    run('xattr', ['-dr', 'com.apple.quarantine', target])
  } catch {
    /* nothing to strip */
  }
}

/**
 * Ad-hoc sign `appPath` unless a Developer ID identity is available.
 * Returns true when this function did the signing.
 */
export function signMacApp(appPath, { strip = false } = {}) {
  if (process.platform !== 'darwin') {
    console.log('sign-mac-app: skipped (not macOS)')
    return false
  }
  if (!fs.existsSync(appPath)) {
    throw new Error(`sign-mac-app: ${appPath} does not exist`)
  }
  if (hasDeveloperIdIdentity()) {
    console.log(
      `sign-mac-app: a "${DEVELOPER_ID}" identity is available — electron-builder signs and notarizes the app`,
    )
    return false
  }
  if (isBundleSigned(appPath)) {
    console.log(`sign-mac-app: ${appPath} already carries a valid signature`)
    if (strip) {
      stripQuarantine(appPath)
    }
    return false
  }
  console.log(`sign-mac-app: ad-hoc signing ${appPath}`)
  signAdHoc(appPath)
  if (!isBundleSigned(appPath)) {
    throw new Error(`sign-mac-app: the signature of ${appPath} does not hold`)
  }
  if (strip) {
    stripQuarantine(appPath)
  }
  console.log('sign-mac-app: signature is valid')
  return true
}

/**
 * electron-builder `afterPack` hook. Runs before electron-builder signs, so
 * it only fills the gap when no Developer ID identity is present.
 */
export default async function afterPack(context) {
  if (process.platform !== 'darwin') {
    return
  }
  const productName = context.packager.appInfo.productFilename
  const appPath = path.join(context.appOutDir, `${productName}.app`)
  signMacApp(appPath)
}

/* ------------------------------------------------------------------ *
 * CLI: node scripts/sign-mac-app.mjs <app> [--strip-quarantine]
 * ------------------------------------------------------------------ */

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedDirectly) {
  const args = process.argv.slice(2)
  const strip = args.includes('--strip-quarantine')
  const targets = args.filter((arg) => !arg.startsWith('--'))
  if (targets.length === 0) {
    console.error('usage: node scripts/sign-mac-app.mjs <path-to.app> [--strip-quarantine]')
    process.exit(1)
  }
  for (const target of targets) {
    signMacApp(path.resolve(target), { strip })
  }
}
