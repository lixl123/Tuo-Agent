import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { locales, type Locale, type TranslationKey } from './translations.js'

const STORAGE_KEY = 'tuo-agent.locale'

interface I18nContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nContextValue | null>(null)

/** Detect the initial locale from the OS/UI language, falling back to English. */
function detectLocale(): Locale {
  // Deep link override, e.g. index.html?lang=en
  const requested = new URLSearchParams(window.location.search).get('lang')
  if (requested && requested in locales) return requested as Locale

  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored && stored in locales) return stored as Locale

  const languages = [...navigator.languages, navigator.language]
  for (const language of languages) {
    const normalized = language.toLowerCase()
    if (normalized.startsWith('zh')) return 'zh'
    if (normalized.startsWith('en')) return 'en'
  }
  return 'en'
}

export function I18nProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [locale, setLocaleState] = useState<Locale>(detectLocale)

  useEffect(() => {
    document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en'
  }, [locale])

  // The native application menu is built by the main process, which cannot
  // read the locale stored here — so it gets told which language to use.
  useEffect(() => {
    void window.agent.setLocale(locale)
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    localStorage.setItem(STORAGE_KEY, next)
    setLocaleState(next)
  }, [])

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => {
      let text: string = locales[locale].dict[key] ?? locales.en.dict[key] ?? key
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{${name}}`, String(value))
        }
      }
      return text
    },
    [locale]
  )

  const value = useMemo<I18nContextValue>(() => ({ locale, setLocale, t }), [locale, setLocale, t])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext)
  if (!context) throw new Error('useI18n must be used inside <I18nProvider>')
  return context
}

/**
 * A feature-local dictionary. Feature namespaces live in their own files so
 * parallel features never edit the shared translation table.
 */
export interface Namespace {
  en: Record<string, string>
  zh: Record<string, string>
}

/** Translate with a feature namespace layered on top of the base dictionary. */
export function useNamespace(
  namespace: Namespace
): (key: string, vars?: Record<string, string | number>) => string {
  const { locale } = useI18n()
  return useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let text = namespace[locale]?.[key] ?? namespace.en[key] ?? key
      if (vars) {
        for (const [name, value] of Object.entries(vars)) {
          text = text.replaceAll(`{${name}}`, String(value))
        }
      }
      return text
    },
    [locale, namespace]
  )
}
