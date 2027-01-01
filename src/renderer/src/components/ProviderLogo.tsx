/**
 * Provider logos.
 *
 * The renderer is sandboxed and the content security policy only allows
 * `img-src 'self' data:`, so every logo is drawn inline as an SVG instead of
 * being loaded from the network. Known providers get their brand glyph and
 * brand colour; anything else falls back to a coloured tile with the
 * provider's initials.
 *
 * The colours here are brand colours, not UI colours — the `--ds-*` tokens
 * carry the design system, a logo keeps the identity of its vendor.
 */

interface ProviderGlyph {
  /** Brand colour of the tile. */
  color: string
  /** Glyph in a 24 × 24 viewBox, drawn in white. */
  path?: string
  /** Initials used when the provider has no known glyph. */
  initials: string
}

/** Glyphs are drawn on a 24 × 24 grid, centred. */
const MINIMAX_MARK =
  'M3 18.5V5.5h4.1L12 12.6l4.9-7.1H21v13h-3.6v-7.2L12 18.9 6.6 11.3v7.2Z'
const MOON_MARK =
  'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18Zm4.2 3.6a7.2 7.2 0 1 0 0 10.8 7.2 7.2 0 1 0 0-10.8Z'
const ANTHROPIC_MARK = 'M12 3.2 21 20.8h-4.2L12 10.8 7.2 20.8H3Z'
const GEMINI_MARK =
  'M12 2.5 13.9 10.1 21.5 12 13.9 13.9 12 21.5 10.1 13.9 2.5 12 10.1 10.1Z'

/**
 * Known providers, most specific first. The keys are matched against the
 * provider id and the provider label, both lower-cased.
 */
const KNOWN_PROVIDERS: ReadonlyArray<{ keys: readonly string[]; glyph: ProviderGlyph }> = [
  { keys: ['minimax'], glyph: { color: '#FF4D3D', path: MINIMAX_MARK, initials: 'M' } },
  { keys: ['kimi-code', 'kimi code'], glyph: { color: '#2B2B4A', path: MOON_MARK, initials: 'KC' } },
  { keys: ['kimi', 'moonshot'], glyph: { color: '#141726', path: MOON_MARK, initials: 'K' } },
  { keys: ['anthropic', 'claude'], glyph: { color: '#D97757', path: ANTHROPIC_MARK, initials: 'A' } },
  { keys: ['google', 'gemini'], glyph: { color: '#4285F4', path: GEMINI_MARK, initials: 'G' } },
  { keys: ['openai'], glyph: { color: '#10A37F', initials: 'OA' } },
  { keys: ['deepseek'], glyph: { color: '#4D6BFE', initials: 'DS' } },
  { keys: ['zhipu', 'glm'], glyph: { color: '#3859FF', initials: 'GLM' } },
  { keys: ['qwen', 'dashscope', 'tongyi'], glyph: { color: '#6C5CE7', initials: 'Q' } },
  { keys: ['doubao', 'volcengine', 'ark'], glyph: { color: '#1F6FFF', initials: 'D' } },
  { keys: ['grok', 'xai'], glyph: { color: '#111111', initials: 'G' } },
  { keys: ['mistral'], glyph: { color: '#F2A73B', initials: 'M' } },
  { keys: ['ollama'], glyph: { color: '#111111', initials: 'O' } },
  { keys: ['openrouter'], glyph: { color: '#6467F2', initials: 'OR' } },
  { keys: ['siliconflow', 'silicon'], glyph: { color: '#6E4AFF', initials: 'SF' } }
]

/** `MiniMax` → `M`, `Kimi Code` → `KC`. */
function initialsFor(label: string): string {
  const words = label
    .split(/[\s._/-]+/)
    .map((word) => word.trim())
    .filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return words
    .slice(0, 2)
    .map((word) => word.slice(0, 1))
    .join('')
    .toUpperCase()
}

/** Stable hue so an unknown provider always gets the same tile colour. */
function hueFor(text: string): number {
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0
  }
  return hash % 360
}

/** The logo of a provider, by its id and (optionally) its label. */
export function providerLogo(provider: string, label?: string): ProviderGlyph {
  const haystack = `${provider} ${label ?? ''}`.toLowerCase()
  const known = KNOWN_PROVIDERS.find((entry) => entry.keys.some((key) => haystack.includes(key)))
  if (known) {
    // A known provider keeps its own initials; the label may differ.
    return known.glyph
  }
  const name = label?.trim() || provider.trim()
  return {
    color: `hsl(${hueFor(provider || name)} 58% 46%)`,
    initials: initialsFor(name)
  }
}

export interface ProviderLogoProps {
  /** Provider id (`tuo-minimax`) or provider label (`MiniMax`). */
  provider: string
  /** Human readable provider name; used for the initials fallback. */
  label?: string
  /** Edge length of the tile in pixels. */
  size?: number
  className?: string
}

/**
 * The vendor logo of a model provider: a small square tile with the vendor's
 * mark, used in the model switcher and in the model's settings.
 */
export function ProviderLogo(props: ProviderLogoProps): React.JSX.Element {
  const { provider, label, size = 16, className } = props
  const glyph = providerLogo(provider, label)
  return (
    <span
      className={`provider-logo${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size, background: glyph.color }}
      aria-hidden="true"
      title={label}
    >
      {glyph.path ? (
        <svg viewBox="0 0 24 24" width={size} height={size} focusable="false">
          <path d={glyph.path} fill="#fff" fillRule="evenodd" />
        </svg>
      ) : (
        <span className="provider-logo-text">{glyph.initials}</span>
      )}
    </span>
  )
}
