import {
  HOST_SETTINGS_CACHE_MAX_AGE_MS,
  readHostLocaleSetting,
  invalidateHostLocaleCache,
  forgetHostSettings,
} from './host-settings.js'
import { normalizeUiLocale } from './ui-locales.js'

/** The browser locale face is optional; Host DSH exposes its saved preference through settings. */
export const HOST_LOCALE_MAX_AGE_MS = HOST_SETTINGS_CACHE_MAX_AGE_MS

/** describe() may itself emit settings/document-updated; do not recursively describe again. */
export function invalidateHostLocale(ctx) {
  return invalidateHostLocaleCache(ctx)
}

export function forgetHostLocale(ctx) { forgetHostSettings(ctx) }

export { normalizeUiLocale as supportedLocale }

export function hostLocaleOf(ctx, options) {
  try {
    const locale = ctx?.get?.('locale')
    const active = normalizeUiLocale(locale?.getSnapshot?.().active)
    if (active) return active
  } catch { /* Older hosts have no locale face. */ }
  return readHostLocaleSetting(ctx, HOST_LOCALE_MAX_AGE_MS, options)
}

/** Only host messages use this bilingual fallback. Keep the UI locale in config and meta. */
export function localeOf(config, ctx, options) {
  const language = normalizeUiLocale(config?.locale) ?? hostLocaleOf(ctx, options)
  // An unset preference/native bootstrap can be browser-local. Preserve the legacy default.
  return language === null || language === 'zh' ? 'zh' : 'en'
}

/** Keep the RPC rejection and its validation details in the same language. */
export function patchLocale(current, patch, ctx) {
  const value = patch?.locale
  return localeOf(value === 'auto' || normalizeUiLocale(value) ? patch : current, ctx)
}
