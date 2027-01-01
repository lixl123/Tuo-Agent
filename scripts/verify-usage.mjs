/**
 * Headless verification of the provider quota meter. Compiles the main-process
 * usage module with tsc into a temp directory and drives it with a fake fetch,
 * so no API key and no network are needed.
 *
 *   node scripts/verify-usage.mjs
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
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

async function rejects(promise, pattern) {
  try {
    await promise
    return false
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return pattern instanceof RegExp ? pattern.test(message) : message.includes(pattern)
  }
}

/** Compile the usage module so it can be imported without Electron. */
function buildModule(outDir) {
  const args = [
    tscBin,
    path.join(repoRoot, 'src/main/provider-usage.ts'),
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

/** A MiniMax answer with the given used percentages. */
function minimaxPayload(intervalUsed, weeklyUsed) {
  return {
    model_remains: [
      {
        model_name: 'general',
        start_time: 1798774208099,
        end_time: 1798792208099,
        current_interval_used_percent: intervalUsed,
        current_interval_total_percent: '100%',
        current_interval_status: 1,
        weekly_start_time: 1798724970590,
        weekly_end_time: 1799329770590,
        current_weekly_used_percent: weeklyUsed,
        current_weekly_total_percent: '100%',
        current_weekly_status: 1
      }
    ],
    base_resp: { status_code: 0, status_msg: 'success' }
  }
}

/** A fake fetch that answers with one payload and records the request. */
function fakeFetch(payload, { ok = true, status = 200, body } = {}) {
  const calls = []
  const impl = async (url, init) => {
    calls.push({ url, init })
    return {
      ok,
      status,
      json: async () => {
        if (body !== undefined) return body
        if (payload === undefined) throw new Error('not json')
        return payload
      }
    }
  }
  return { impl, calls }
}

async function main() {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuo-usage-'))
  buildModule(outDir)
  const { fetchProviderUsage } = await import(
    pathToFileURL(path.join(outDir, 'main/provider-usage.js')).href
  )

  const options = {
    preset: 'minimax',
    provider: 'MiniMax',
    usageUrl: 'https://api.minimax.cn/backend/account/token_plan/remains_percent',
    apiKey: 'sk-cp-test'
  }

  section('MiniMax quota')
  const ok = fakeFetch(minimaxPayload('30%', '15%'))
  const usage = await fetchProviderUsage({ ...options, fetchImpl: ok.impl })
  check(usage.provider === 'MiniMax', 'the provider name comes back')
  check(usage.windows.length === 2, 'both quota windows are reported')
  check(
    usage.windows[0].id === 'interval' && usage.windows[0].remaining === 70,
    `the 5h window shows what is left (${usage.windows[0]?.remaining}%)`
  )
  check(
    usage.windows[1].id === 'weekly' && usage.windows[1].remaining === 85,
    `the weekly window shows what is left (${usage.windows[1]?.remaining}%)`
  )
  check(
    usage.windows[0].resetsAt === 1798792208099 &&
      usage.windows[1].resetsAt === 1799329770590,
    'the windows carry the reset time'
  )

  section('Request')
  check(ok.calls.length === 1, 'the usage endpoint is queried once')
  check(
    ok.calls[0].url === options.usageUrl && ok.calls[0].init.method === 'GET',
    'the configured usage endpoint is used'
  )
  check(
    ok.calls[0].init.headers.Authorization === 'Bearer sk-cp-test',
    'the API key is sent as a bearer token'
  )
  check(
    !JSON.stringify(usage).includes('sk-cp-test'),
    'the API key never appears in the result'
  )

  section('Percent parsing')
  const numeric = fakeFetch(minimaxPayload(30, 15))
  const numericUsage = await fetchProviderUsage({ ...options, fetchImpl: numeric.impl })
  check(
    numericUsage.windows[0].remaining === 70 && numericUsage.windows[1].remaining === 85,
    'percentages are read as numbers too'
  )

  const full = fakeFetch(minimaxPayload('100%', '100%'))
  const fullUsage = await fetchProviderUsage({ ...options, fetchImpl: full.impl })
  check(
    fullUsage.windows[0].remaining === 0 && fullUsage.windows[1].remaining === 0,
    'a spent plan reports zero'
  )

  const missing = fakeFetch({ base_resp: { status_code: 0, status_msg: 'success' } })
  const missingUsage = await fetchProviderUsage({ ...options, fetchImpl: missing.impl })
  check(missingUsage.windows.length === 0, 'a payload without quota windows yields none')

  const empty = fakeFetch({ model_remains: [], base_resp: { status_code: 0, status_msg: 'ok' } })
  const emptyUsage = await fetchProviderUsage({ ...options, fetchImpl: empty.impl })
  check(emptyUsage.windows.length === 0, 'an empty plan list yields no windows')

  section('Failures')
  const rejected = fakeFetch(undefined, {
    body: { base_resp: { status_code: 1004, status_msg: 'invalid api key' } }
  })
  check(
    await rejects(
      fetchProviderUsage({ ...options, fetchImpl: rejected.impl }),
      'invalid api key'
    ),
    'a provider error is reported with its message'
  )

  const httpError = fakeFetch(undefined, { ok: false, status: 401 })
  check(
    await rejects(fetchProviderUsage({ ...options, fetchImpl: httpError.impl }), '401'),
    'a failed request is reported with its status'
  )

  const notJson = fakeFetch(undefined)
  check(
    await rejects(fetchProviderUsage({ ...options, fetchImpl: notJson.impl }), 'valid JSON'),
    'a response that is not JSON is reported'
  )

  console.log(`\nResult: ${passed} passed, ${failed} failed`)
  fs.rmSync(outDir, { recursive: true, force: true })
  if (failed > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error('\nUsage verification crashed:', error)
  process.exitCode = 1
})
