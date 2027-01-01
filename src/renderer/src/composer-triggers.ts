/**
 * Pure helpers behind the composer's `/` skill menu and `@` file mention menu.
 * Kept free of React so the trigger parsing and text edits can be tested on
 * their own.
 */
import type { SkillOption } from '../../shared/protocol.js'

export type ComposerTriggerKind = 'skill' | 'file'

export interface ComposerTrigger {
  kind: ComposerTriggerKind
  /** Index in the composer text where the trigger token starts. */
  start: number
  /** Index where the token ends (the cursor). */
  end: number
  /** Text typed after the trigger character, e.g. `hrp` in `/hrp`. */
  query: string
  /** The raw token, used to remember an Escape dismissal. */
  token: string
}

/**
 * Find an active `/` or `@` token ending at the cursor.
 *
 * `/` only opens at the very start of the message because pi expands
 * `/skill:name` commands only when the prompt begins with them. `@` opens at
 * the start of the text or after whitespace, so email-like text never triggers
 * it.
 */
export function detectComposerTrigger(text: string, cursor: number): ComposerTrigger | null {
  const end = Math.max(0, Math.min(cursor, text.length))
  const before = text.slice(0, end)

  const slash = /^\/(\S*)$/.exec(before)
  if (slash) {
    const raw = slash[1] ?? ''
    // Users may type or paste the full `/skill:name` form; filter by the name.
    const query = raw.startsWith('skill:') ? raw.slice('skill:'.length) : raw
    return { kind: 'skill', start: 0, end, query, token: before }
  }

  const at = /(?:^|\s)@(\S*)$/.exec(before)
  if (at) {
    const query = at[1] ?? ''
    const start = end - query.length - 1
    return { kind: 'file', start, end, query, token: before.slice(start, end) }
  }

  return null
}

/** Replace a trigger token with the chosen completion and report the caret. */
export function applyComposerTrigger(
  text: string,
  trigger: ComposerTrigger,
  replacement: string
): { value: string; cursor: number } {
  const rest = text.slice(trigger.end)
  // Do not leave a double space when the caret already sits before whitespace.
  const insert =
    replacement.endsWith(' ') && /^\s/.test(rest) ? replacement.slice(0, -1) : replacement
  const value = `${text.slice(0, trigger.start)}${insert}${rest}`
  return { value, cursor: trigger.start + insert.length }
}

/** Completion inserted for a skill: `/skill:name ` so typing can continue. */
export function skillInsertion(name: string): string {
  return `/skill:${name} `
}

/** Completion inserted for a project file: `@relative/path ` as plain text. */
export function fileInsertion(path: string): string {
  return `@${path} `
}

/**
 * Filter skills for the open `/` menu. An empty query lists everything; a
 * non-empty query matches names first, then descriptions.
 */
export function filterSkills(skills: readonly SkillOption[], query: string): SkillOption[] {
  const needle = query.trim().toLowerCase()
  const sorted = [...skills].sort((left, right) => left.name.localeCompare(right.name))
  if (!needle) return sorted

  const ranked: Array<{ skill: SkillOption; rank: number }> = []
  for (const skill of sorted) {
    const name = skill.name.toLowerCase()
    const description = skill.description.toLowerCase()
    if (name === needle) ranked.push({ skill, rank: 0 })
    else if (name.startsWith(needle)) ranked.push({ skill, rank: 1 })
    else if (name.includes(needle)) ranked.push({ skill, rank: 2 })
    else if (description.includes(needle)) ranked.push({ skill, rank: 3 })
  }
  ranked.sort((left, right) => {
    if (left.rank !== right.rank) return left.rank - right.rank
    return left.skill.name.localeCompare(right.skill.name)
  })
  return ranked.map((entry) => entry.skill)
}
