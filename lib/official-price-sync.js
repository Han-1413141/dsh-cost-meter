import { isDeepStrictEqual } from 'node:util'
import { advancePricingHistory, MANUAL_INITIAL_PRICING } from './billing-history.js'
import { peakScheduleSettings } from './peak-schedule.js'
import { DEFAULT_PRICE_TABLE, DEFAULT_PRICE_TABLE_CNY, normalizePrice } from './pricing.js'
import { priceMultiplierSettings } from './price-multiplier.js'

// Existing ledgers cannot distinguish an intentionally selected USD from the old
// default. Only a new installation gets this marker, never an upgrade migration.
export const BALANCE_PRICING_INSTALL = 'balance-pricing-install-v1'
const BALANCE_PRICING_DECIDED = 'balance-pricing-decided-v1'

// Display may break ties in favour of CNY (#24). Billing must not guess between
// two funded wallets, two empty wallets, or unsupported/malformed entries.
export function walletPricingCurrency(infos) {
  const currencies = new Set(), funded = new Set()
  for (const info of infos) {
    const currency = String(info?.currency).toUpperCase(), amount = info?.total_balance
    if (!['CNY', 'USD'].includes(currency) || !['number', 'string'].includes(typeof amount)
      || !String(amount).trim() || !Number.isFinite(Number(amount))) return
    currencies.add(currency)
    if (Number(amount) < 0) return
    if (Number(amount) > 0) funded.add(currency)
  }
  const choices = currencies.size === 1 ? currencies : funded
  if (choices.size === 1) return [...choices][0]
}

export function decideInitialPricing(ledger, currency, { manual = false } = {}) {
  const { migrations, config } = ledger
  if (!migrations.includes(BALANCE_PRICING_INSTALL)) return
  if (manual && !migrations.includes(MANUAL_INITIAL_PRICING)) {
    migrations.push(MANUAL_INITIAL_PRICING)
    ledger.scheduleWrite()
  }
  if (migrations.includes(BALANCE_PRICING_DECIDED)) return
  migrations.push(BALANCE_PRICING_DECIDED)
  const { prices } = config
  if (['CNY', 'USD'].includes(currency) && config.pricingCurrency === 'USD' && config.priceSource === 'bundled' && !config.fetchedAt
    && !prices.currency && !Object.keys(prices.custom ?? {}).length && !Object.keys(config.priceOverrides ?? {}).length
    && isDeepStrictEqual(prices.models, DEFAULT_PRICE_TABLE.models) && isDeepStrictEqual(prices.default, DEFAULT_PRICE_TABLE.default)) {
    const table = currency === 'CNY' ? DEFAULT_PRICE_TABLE_CNY : DEFAULT_PRICE_TABLE
    const next = { ...config, pricingCurrency: currency, prices: { ...prices, ...structuredClone(table), currency } }
    // An untouched ledger has no billed period before the wallet was read.
    // Seed its initial rates for pre-install replay, preserving the FX timeline.
    // Give a later automatic choice the same identity but a prospective
    // boundary, so concurrent hosts can reconcile either kind of decision.
    const history = ledger.pricingHistory
    if (history) {
      const initial = !ledger.historyReset && !Object.keys(ledger.days).length
        && !Object.keys(history.revisions).length && Object.keys(history.changes).length === 1
      advancePricingHistory(history, next, Date.now(), initial ? 'initial' : 'prospective')
    }
    ledger.config = next
  }
  ledger.scheduleWrite()
}

// A full settings payload can carry the old numeric prices under a new unit.
// Match the complete official template, including both tiers and dated rates.
// Never infer a currency from a single number, an FX ratio or a model name alone.
function officialCurrencyCorrections(prices, currency) {
  const source = currency === 'CNY' ? DEFAULT_PRICE_TABLE : DEFAULT_PRICE_TABLE_CNY
  const target = currency === 'CNY' ? DEFAULT_PRICE_TABLE_CNY : DEFAULT_PRICE_TABLE
  const corrections = []
  function check(record, key, previous, replacement) {
    const value = record?.[key]
    if (!value || !previous || !replacement) return
    const settings = { ...priceMultiplierSettings(value), ...peakScheduleSettings(value) }
    if (isDeepStrictEqual(value, { ...previous, ...settings })) {
      corrections.push({ record, key, replacement: { ...structuredClone(replacement), ...settings } })
    }
  }
  for (const id of Object.keys(source.models)) {
    check(prices?.models, id, source.models[id], target.models[id])
  }
  check(prices, 'default', source.default, target.default)
  // A synced default is copied from the first model on the page.
  check(prices, 'default', source.models['deepseek-flash'], target.models['deepseek-flash'])
  return corrections
}

export function repairOfficialPriceCurrency(config) {
  const prices = config?.prices
  if (!['USD', 'CNY'].includes(prices?.currency)) return
  for (const { record, key, replacement } of officialCurrencyCorrections(prices, prices.currency)) {
    record[key] = replacement
  }
}

/** A manual unit change must explicitly replace both globally denominated price tables. */
export function priceCurrencyPatchError(current, patch, locale = 'en') {
  if (patch?.models || patch?.default) {
    const currency = patch.currency ?? current?.currency ?? 'USD'
    if (officialCurrencyCorrections(patch, currency).length) {
      return locale === 'zh'
        ? 'DeepSeek 官方单价与价表币种不符，请同步所选币种的官方价格。原价表和历史费用已保留。'
        : 'DeepSeek rates do not match the price table currency. Sync the official prices for the selected currency. Existing prices and history were kept.'
    }
  }
  if (!['USD', 'CNY'].includes(patch?.currency) || patch.currency === (current?.currency === 'CNY' ? 'CNY' : 'USD')) return null
  const models = patch.models, fallback = patch.default
  const replacesModels = models !== null && typeof models === 'object' && !Array.isArray(models)
  // applyConfigPatch replaces a default record only with these three explicit fields;
  // a sparse default is deep-merged and would carry old peak/history rates across units.
  const replacesDefault = fallback !== null && typeof fallback === 'object' && !Array.isArray(fallback)
    && ['cacheHit', 'cacheMiss', 'output'].every(key => Object.hasOwn(fallback, key))
  if (replacesModels && replacesDefault) return null
  return locale === 'zh'
    ? '修改价表币种时必须同时提供完整的模型价表和默认价格；不能仅修改币种标记。原价格与历史记录保持不变。'
    : 'Changing the price-table currency requires complete replacement model prices and default prices; the currency label cannot be changed alone. Existing prices and history remain unchanged.'
}

/** Build a replacement table without ever relabeling retained amounts as another currency. */
export function officialPriceSyncTable(current, parsed, locale = 'en') {
  const currency = parsed.currency === 'CNY' ? 'CNY' : 'USD'
  const previousCurrency = current?.currency === 'CNY' ? 'CNY' : 'USD'
  const replacements = {}
  for (const [id, raw] of Object.entries(parsed.models ?? {})) {
    const entry = normalizePrice(raw)
    if (entry !== null) replacements[id] = { ...entry, ...priceMultiplierSettings(current?.models?.[id]), ...peakScheduleSettings(current?.models?.[id]) }
  }
  const fallback = normalizePrice(parsed.default)
  if (currency !== previousCurrency) {
    // A partial official page is valid for a same-currency refresh. Across currencies,
    // however, its omitted Pro/custom/legacy models would retain old numbers under the
    // new global unit. Reject before saving any new version; never guess their prices,
    // delete the models, silently convert custom quotes, or reprice recorded history.
    const omitted = Object.entries(current?.models ?? {}).some(([id, entry]) => entry?.unpriced !== true && !Object.hasOwn(replacements, id))
    if (omitted || fallback === null) {
      const error = new Error(locale === 'zh'
        ? '官方页面未提供全部已挂载模型的目标币种价格，已取消币种切换并保留原价表，避免将人民币价格当作美元（或相反）计费。请使用原计价币种重试，或提供完整的目标币种价格。'
        : 'The official page does not provide target-currency prices for every mounted model. The currency switch was cancelled and the original price table kept, to avoid treating CNY prices as USD or vice versa. Retry with the existing pricing currency or provide complete target-currency prices.')
      error.code = 'ERR_INCOMPLETE_PRICE_CURRENCY'
      throw error
    }
  }
  return { ...current, models: { ...current?.models, ...replacements }, currency,
    ...(fallback === null ? {} : { default: { ...fallback, ...priceMultiplierSettings(current?.default), ...peakScheduleSettings(current?.default) } }) }
}
