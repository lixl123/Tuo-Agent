/**
 * Headless verification of the composer trigger helpers (`/` skill menu and
 * `@` file mention): compiles the pure module with tsc and checks trigger
 * detection, insertion and skill filtering.
 *
 *   node scripts/verify-composer.mjs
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
const failures = []

function check(condition, label) {
  if (condition) {
    passed += 1
    console.log(`  ok   ${label}`)
  } else {
    failed += 1
    failures.push(label)
    console.log(`  FAIL ${label}`)
  }
}

function buildModule(outDir) {
  const args = [
    tscBin,
    path.join(repoRoot, 'src/renderer/src/composer-triggers.ts'),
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
    'ES2023',
    '--skipLibCheck',
    '--strict'
  ]
  execFileSync(process.execPath, args, { stdio: 'pipe' })
  fs.writeFileSync(path.join(outDir, 'package.json'), '{"type":"module"}\n')
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tuo-verify-composer-'))
  const outDir = path.join(tempRoot, 'compiled')
  fs.mkdirSync(outDir, { recursive: true })

  try {
    buildModule(outDir)
    const module = await import(
      pathToFileURL(path.join(outDir, 'renderer/src/composer-triggers.js')).href
    )
    const {
      detectComposerTrigger,
      applyComposerTrigger,
      filterSkills,
      skillInsertion,
      fileInsertion
    } = module

    console.log('\nSlash skill trigger')
    const bareSlash = detectComposerTrigger('/', 1)
    check(
      bareSlash?.kind === 'skill' && bareSlash.start === 0 && bareSlash.query === '',
      'a lone `/` at the start opens the skill menu'
    )
    const partial = detectComposerTrigger('/hr', 3)
    check(partial?.kind === 'skill' && partial.query === 'hr', '`/hr` filters skills by `hr`')
    const prefixed = detectComposerTrigger('/skill:hrp', '/skill:hrp'.length)
    check(prefixed?.kind === 'skill' && prefixed.query === 'hrp', '`/skill:` prefix is stripped from the query')
    check(
      detectComposerTrigger('please /hr', 'please /hr'.length) === null,
      '`/` in the middle of a message does not open the skill menu'
    )
    check(detectComposerTrigger('/hr ', 4) === null, 'a space closes the skill menu')

    console.log('\nAt file trigger')
    const atStart = detectComposerTrigger('@', 1)
    check(
      atStart?.kind === 'file' && atStart.start === 0 && atStart.query === '',
      'a lone `@` opens the file menu'
    )
    const atWord = detectComposerTrigger('look @src/ma', 'look @src/ma'.length)
    check(
      atWord?.kind === 'file' && atWord.start === 5 && atWord.query === 'src/ma' && atWord.end === 12,
      '`@src/ma` after a space captures the query and token bounds'
    )
    check(
      detectComposerTrigger('mail me@host', 'mail me@host'.length) === null,
      'an email-like `@` does not open the file menu'
    )
    const second = detectComposerTrigger('a @b and @c', 'a @b and @c'.length)
    check(
      second?.kind === 'file' && second.start === 9 && second.query === 'c',
      'only the trigger token under the caret is matched'
    )
    check(
      detectComposerTrigger('@src more', 4)?.query === 'src',
      'the token ends at the caret, not at the end of the message'
    )

    console.log('\nApplying completions')
    const skillApply = applyComposerTrigger(
      '/hr',
      detectComposerTrigger('/hr', 3),
      skillInsertion('hrp-extract-patch')
    )
    check(
      skillApply.value === '/skill:hrp-extract-patch ' && skillApply.cursor === skillApply.value.length,
      'accepting a skill inserts `/skill:name ` and moves the caret to the end'
    )
    const fileApply = applyComposerTrigger(
      'check @ap',
      detectComposerTrigger('check @ap', 'check @ap'.length),
      fileInsertion('src/app.ts')
    )
    check(
      fileApply.value === 'check @src/app.ts ' && fileApply.cursor === fileApply.value.length,
      'accepting a file inserts `@path ` in place of the token'
    )
    const midApply = applyComposerTrigger(
      '@sr hi',
      detectComposerTrigger('@sr hi', 3),
      fileInsertion('src/app.ts')
    )
    check(
      midApply.value === '@src/app.ts hi',
      'inserting before existing whitespace does not add a double space'
    )

    console.log('\nSkill filtering')
    const skills = [
      { name: 'zeta', description: 'Zeta tool', path: '/z' },
      { name: 'hrp-extract-patch', description: 'Extract patch', path: '/h' },
      { name: 'alpha', description: 'First skill', path: '/a' },
      { name: 'patch-helper', description: 'Helps with patches', path: '/p' }
    ]
    const all = filterSkills(skills, '').map((skill) => skill.name)
    check(
      all.join(',') === 'alpha,hrp-extract-patch,patch-helper,zeta',
      'an empty query lists every skill sorted by name'
    )
    const patch = filterSkills(skills, 'patch').map((skill) => skill.name)
    check(
      patch.join(',') === 'patch-helper,hrp-extract-patch',
      'name prefix matches rank ahead of name substrings'
    )
    check(
      filterSkills(skills, 'ZETA')[0]?.name === 'zeta' &&
        filterSkills(skills, 'first')[0]?.name === 'alpha',
      'filtering is case-insensitive and falls back to descriptions'
    )
    check(filterSkills(skills, 'no-such-skill').length === 0, 'unmatched queries return no skills')

    console.log(`\nResult: ${passed} passed, ${failed} failed`)
    if (failed > 0) {
      console.error('Failed checks:\n' + failures.map((line) => `  - ${line}`).join('\n'))
      process.exitCode = 1
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
