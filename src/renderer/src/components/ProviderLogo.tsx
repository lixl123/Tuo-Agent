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
  /** Brand colour of the tile — may be a CSS gradient. */
  color: string
  /** Glyph in a 24 × 24 viewBox, drawn in white. */
  path?: string
  /** Stroked glyph in a 24 × 24 viewBox (used by waveform marks). */
  strokes?: ReadonlyArray<{ d: string; width: number; color?: string; cap?: 'round' | 'butt' }>
  /** A dot drawn on top of the glyph (the Kimi mark's blue accent). */
  dot?: { cx: number; cy: number; r: number; color: string }
  /** Initials used when the provider has no known glyph. */
  initials: string
}

/**
 * MiniMax's mark: the brand waveform — a continuous rounded line that runs
 * down and up through the tile, taken from the official logo of minimax.io.
 */
const MINIMAX_WAVEFORM =
  'M3 11.6 3.6 13.5 5.3 9.4 6.9 9 7.5 17.25 9 17.25 9.75 5.25 11.25 5.25 12.75 18.4 13.5 18.4 14.25 5.25 15 5.25 15.75 15.75 17.25 15.75 18 9 19.5 9 20.25 14.25'

/**
 * Kimi's mark: a geometric "K" with the brand's blue dot, taken from the
 * official logo of kimi.com. The stem is a filled bar, the two arms are
 * strokes.
 */
const KIMI_STEM = 'M5.6 6.4h2.1v11.8H5.6z'
const KIMI_ARMS = [
  { d: 'M15.8 7.1 7.4 12.4', width: 2.4 },
  { d: 'M7.4 12.4 16 17.2', width: 2.4 }
]

const ANTHROPIC_MARK = 'M12 3.2 21 20.8h-4.2L12 10.8 7.2 20.8H3Z'
const GEMINI_MARK =
  'M12 2.5 13.9 10.1 21.5 12 13.9 13.9 12 21.5 10.1 13.9 2.5 12 10.1 10.1Z'

/**
 * Known providers, most specific first. The keys are matched against the
 * provider id and the provider label, both lower-cased.
 */
const KNOWN_PROVIDERS: ReadonlyArray<{ keys: readonly string[]; glyph: ProviderGlyph }> = [
  {
    keys: ['minimax'],
    glyph: {
      color: 'linear-gradient(90deg, #E51F78 0%, #FC5B42 100%)',
      strokes: [{ d: MINIMAX_WAVEFORM, width: 1.4, cap: 'round' }],
      initials: 'M'
    }
  },
  {
    keys: ['kimi-code', 'kimi code'],
    glyph: {
      color: '#0B0B0F',
      path: KIMI_STEM,
      strokes: KIMI_ARMS,
      dot: { cx: 19, cy: 5.3, r: 1.8, color: '#1783FF' },
      initials: 'KC'
    }
  },
  {
    keys: ['kimi', 'moonshot'],
    glyph: {
      color: '#0B0B0F',
      path: KIMI_STEM,
      strokes: KIMI_ARMS,
      dot: { cx: 19, cy: 5.3, r: 1.8, color: '#1783FF' },
      initials: 'K'
    }
  },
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
      {glyph.path || glyph.strokes || glyph.dot ? (
        <svg viewBox="0 0 24 24" width={size} height={size} focusable="false">
          {glyph.path ? <path d={glyph.path} fill="#fff" fillRule="evenodd" /> : null}
          {glyph.strokes?.map((stroke) => (
            <path
              key={stroke.d}
              d={stroke.d}
              fill="none"
              stroke={stroke.color ?? '#fff'}
              strokeWidth={stroke.width}
              strokeLinecap={stroke.cap ?? 'butt'}
              strokeLinejoin="round"
            />
          ))}
          {glyph.dot ? (
            <circle cx={glyph.dot.cx} cy={glyph.dot.cy} r={glyph.dot.r} fill={glyph.dot.color} />
          ) : null}
        </svg>
      ) : (
        <span className="provider-logo-text">{glyph.initials}</span>
      )}
    </span>
  )
}
