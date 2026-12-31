import { useI18n } from '../i18n/index.js'
import type { TranslationKey } from '../i18n/translations.js'

const SUGGESTIONS: TranslationKey[] = [
  'hero.suggestion1',
  'hero.suggestion2',
  'hero.suggestion3',
  'hero.suggestion4'
]

/** The empty state shown before the first turn, centred like the DSH hero. */
export function Hero({ onPick }: { onPick: (text: string) => void }): React.JSX.Element {
  const { t } = useI18n()

  return (
    <div className="hero">
      <div className="hero-mark">◆</div>
      <h1 className="hero-title">{t('hero.title')}</h1>
      <p className="hero-subtitle">{t('hero.subtitle')}</p>
      <div className="hero-suggestions">
        {SUGGESTIONS.map((key) => (
          <button key={key} type="button" className="hero-chip" onClick={() => onPick(t(key))}>
            {t(key)}
          </button>
        ))}
      </div>
    </div>
  )
}
