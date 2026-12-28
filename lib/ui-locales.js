/** Canonical UI language codes and native names, shared by the host and browser bundle. */
export const UI_LOCALES = Object.freeze({
  zh: '简体中文',
  en: 'English',
  'zh-TW': '繁體中文',
  ru: 'Русский',
  ja: '日本語',
  ko: '한국어',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  it: 'Italiano',
  pt: 'Português',
  nl: 'Nederlands',
  pl: 'Polski',
  uk: 'Українська',
  tr: 'Türkçe',
  vi: 'Tiếng Việt',
  id: 'Bahasa Indonesia',
  th: 'ไทย',
  hi: 'हिन्दी',
  ar: 'العربية',
  fa: 'فارسی',
  he: 'עברית',
  bn: 'বাংলা',
  ms: 'Bahasa Melayu',
  sv: 'Svenska',
  cs: 'Čeština',
  ro: 'Română',
  hu: 'Magyar',
  el: 'Ελληνικά',
  ur: 'اردو',
})

/** Resolve browser/DSH tags without treating unknown preferences or "auto" as a language. */
export function normalizeUiLocale(value) {
  if (typeof value !== 'string' || value === 'auto') return null
  if (Object.hasOwn(UI_LOCALES, value)) return value
  const tag = value.trim().replace(/_/g, '-').toLowerCase()
  if (!/^[a-z]{2}(?:-[a-z0-9]{1,8})*$/.test(tag)) return null
  const [language, subtag] = tag.split('-', 2)
  if (language === 'zh') {
    // An explicit script takes precedence over the territory (e.g. zh-Hans-HK).
    return ['hant', 'tw', 'hk', 'mo'].includes(subtag) ? 'zh-TW' : 'zh'
  }
  if (language === 'iw') return 'he'
  if (language === 'in') return 'id'
  return Object.hasOwn(UI_LOCALES, language) ? language : null
}
