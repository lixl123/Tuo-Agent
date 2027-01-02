/**
 * Headless verification of the update flow: version comparison and the
 * selection of the release artifact that fits the running platform.
 *
 *   node scripts/verify-update.mjs
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tscBin = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc')

let passed = 0
let failed = 0

function check(condition, label) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${label}`)
  } else {
    failed += 1
    console.log(`  FAIL ${label}`)
  }
}

function section(title) {
  console.log(`\n${title}`)
}

/** Compile the update modules so they can be imported without Electron. */
function buildModule(outDir) {
  const args = [
    tscBin,
    path.join(repoRoot, 'src/main/update-assets.ts'),
    path.join(repoRoot, 'src/main/update-download.ts'),
    '--outDir',
    outDir,
    '--rootDir',
    path.join(repoRoot, 'src'),
    '--target',
    'ES2022',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--lib',
    'ES2023,DOM',
    '--types',
    'node',
    '--skipLibCheck',
    '--strict',
    '--esModuleInterop',
    '--allowSyntheticDefaultImports'
  ]
  execFileSync(process.execPath, args, { stdio: 'pipe' })
  fs.writeFileSync(path.join(outDir, 'package.json'), '{"type":"module"}\n')
}

/** The assets of the v0.2.0 release, as GitHub returned them. */
const RELEASE_ASSETS = [
  { name: 'latest-mac.yml', browser_download_url: 'https://example/latest-mac.yml', size: 347 },
  { name: 'latest.yml', browser_download_url: 'https://example/latest.yml', size: 347 },
  {
    name: 'Tuo.Agent-0.2.0-arm64.dmg',
    browser_download_url: 'https://example/Tuo.Agent-0.2.0-arm64.dmg',
    size: 143529021
  },
  {
    name: 'Tuo.Agent-0.2.0-arm64.dmg.blockmap',
    browser_download_url: 'https://example/Tuo.Agent-0.2.0-arm64.dmg.blockmap',
    size: 151346
  },
  {
    name: 'Tuo.Agent-0.2.0-setup.exe',
    browser_download_url: 'https://example/Tuo.Agent-0.2.0-setup.exe',
    size: 138286212
  },
  {
    name: 'Tuo.Agent-0.2.0-setup.exe.blockmap',
    browser_download_url: 'https://example/Tuo.Agent-0.2.0-setup.exe.blockmap',
    size: 146422
  }
]

async function main() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuo-update-'))
  buildModule(outDir)
  const module = await import(pathToFileURL(path.join(outDir, 'main/update-assets.js')).href)
  const { compareVersions, normalizeVersion, pickAsset, archOf } = module

  section('Versions')
  check(normalizeVersion('v1.2.3') === '1.2.3', 'a leading v is stripped')
  check(normalizeVersion(undefined) === null, 'a missing version is null')
  check(compareVersions('1.2.3', '1.2.2') > 0, 'a newer patch wins')
  check(compareVersions('1.2.3', '1.2.3') === 0, 'the same version ties')
  check(compareVersions('0.3.0', '0.2.9') > 0, 'a newer minor wins')
  check(compareVersions('1.2.0', '1.10.0') < 0, 'versions compare numerically')

  section('Artifacts')
  check(archOf('Tuo.Agent-0.2.0-arm64.dmg') === 'arm64', 'arm64 is detected')
  check(archOf('Tuo.Agent-0.2.0-setup.exe') === null, 'a universal name has no arch')

  const mac = pickAsset(RELEASE_ASSETS, 'darwin', 'arm64')
  check(mac !== null && mac.name === 'Tuo.Agent-0.2.0-arm64.dmg', 'macOS picks the dmg')
  check(mac !== null && mac.size === 143529021, 'the asset size is carried over')

  const windows = pickAsset(RELEASE_ASSETS, 'win32', 'x64')
  check(
    windows !== null && windows.name === 'Tuo.Agent-0.2.0-setup.exe',
    'Windows picks the exe, not the blockmap'
  )

  const linux = pickAsset(RELEASE_ASSETS, 'linux', 'x64')
  check(linux === null, 'a release without a Linux build has no asset')

  const intelMac = pickAsset(
    [
      {
        name: 'Tuo.Agent-0.2.0-arm64.dmg',
        browser_download_url: 'https://example/arm.dmg',
        size: 1
      }
    ],
    'darwin',
    'x64'
  )
  check(intelMac === null, 'an arm64-only release is not offered on Intel')

  const linuxBuild = pickAsset(
    [
      {
        name: 'Tuo.Agent-0.2.0-x86_64.AppImage',
        browser_download_url: 'https://example/app.AppImage',
        size: 2
      }
    ],
    'linux',
    'x64'
  )
  check(
    linuxBuild !== null && linuxBuild.name.endsWith('.AppImage'),
    'Linux picks the AppImage'
  )

  check(pickAsset([], 'darwin', 'arm64') === null, 'an empty release has no asset')

  section('Download')
  const { downloadToFile } = await import(
    pathToFileURL(path.join(outDir, 'main/update-download.js')).href
  )

  const payload = Buffer.alloc(64 * 1024, 7)
  const server = http.createServer((req, res) => {
    if (req.url === '/missing') {
      res.writeHead(404).end('nope')
      return
    }
    if (req.url === '/slow') {
      res.writeHead(200, { 'Content-Length': String(payload.length) })
      // Send the bytes in small chunks so the abort has a chance to happen.
      let sent = 0
      const timer = setInterval(() => {
        if (sent >= payload.length) {
          clearInterval(timer)
          res.end()
          return
        }
        sent += 1024
        res.write(payload.subarray(sent - 1024, sent))
      }, 20)
      return
    }
    res.writeHead(200, { 'Content-Length': String(payload.length) })
    res.end(payload)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`

  const target = path.join(outDir, 'artifact.bin')
  const progress = []
  const result = await downloadToFile({
    url: `${base}/artifact`,
    targetPath: target,
    onProgress: (value) => progress.push(value)
  })
  check(result.bytes === payload.length, 'the whole file is downloaded')
  check(fs.statSync(target).size === payload.length, 'the file is written to disk')
  check(progress.length > 0, 'the progress is reported')
  check(
    progress[progress.length - 1].percent === 100,
    'the last progress report is 100 %'
  )

  let errored = false
  try {
    await downloadToFile({
      url: `${base}/missing`,
      targetPath: path.join(outDir, 'missing.bin'),
      onProgress: () => undefined
    })
  } catch {
    errored = true
  }
  check(errored, 'a 404 aborts the download')
  check(!fs.existsSync(path.join(outDir, 'missing.bin')), 'no empty file is left behind')

  const controller = new AbortController()
  let aborted = false
  try {
    await downloadToFile({
      url: `${base}/slow`,
      targetPath: path.join(outDir, 'slow.bin'),
      signal: controller.signal,
      onProgress: () => {
        if (!controller.signal.aborted) controller.abort()
      }
    })
  } catch {
    aborted = true
  }
  check(aborted, 'an aborted download throws')
  check(!fs.existsSync(path.join(outDir, 'slow.bin')), 'the aborted file is removed')

  // The app passes Chromium's `net.fetch` so the download honours the proxy
  // of the operating system; the injected implementation must be used.
  let injectedCalls = 0
  const injectedTarget = path.join(outDir, 'injected.bin')
  const injected = await downloadToFile({
    url: 'https://example.invalid/artifact',
    targetPath: injectedTarget,
    fetchImpl: async () => {
      injectedCalls += 1
      return new Response(payload, { headers: { 'Content-Length': String(payload.length) } })
    },
    onProgress: () => undefined
  })
  check(injectedCalls === 1, 'the injected fetch implementation is used')
  check(injected.bytes === payload.length, 'the injected response is written to disk')

  server.close()

  console.log(`\n${passed} passed, ${failed} failed`)
  fs.rmSync(outDir, { recursive: true, force: true })
  if (failed > 0) process.exitCode = 1
}

await main()
