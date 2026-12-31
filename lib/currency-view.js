import { bindQuoteLedger } from './dynamic-pricing.js'
import { bindPricingHistory, pricingHistoryOf } from './billing-history.js'
import { fxRatesOf, displayUsd } from './exchange-rates.js'
import { isSupportedCurrency } from './currency-catalog.js'
/** Read-only presentation view for the optional analytics currency query. */
const views = new WeakMap()
const MAX_VIEWS = 2
// Turn replay needs the historical rates, but never the converted daily ledger.
export function currencyConfig(ledger, currency) {
  if (currency === 'USD' || !isSupportedCurrency(currency)) return ledger.config
  const config = { ...ledger.config, currency, exchangeRate: fxRatesOf(ledger.config)[currency], _displayCurrency: currency }
  return bindQuoteLedger(bindPricingHistory(config, pricingHistoryOf(ledger.config)), ledger)
}

// Snapshot eagerly: account() and history repairs can change nested rows while
// an asynchronous reader is still using the previous set of days.
function convertedDays(days, config) {
  function convert(row) {
    const copy = { ...row, cost: displayUsd(row, config), apiCost: displayUsd(row, config, true) }
    if (row.attempts) {
      copy.attempts = { ...row.attempts }
      if (row.attempts.failed) copy.attempts.failed = convert(row.attempts.failed)
      if (row.attempts.retried) copy.attempts.retried = convert(row.attempts.retried)
    }
    if (row.byProviderModel) copy.byProviderModel = convertMap(row.byProviderModel)
    if (row.sessions) copy.sessions = row.sessions.map(convert)
    return copy
  }
  function convertMap(source) {
    // Spread defines own properties even for "__proto__". Replace their
    // values in the copy without allocating two [key, value] arrays per row.
    const copy = { ...source }
    for (const key of Object.keys(copy)) copy[key] = convert(copy[key])
    return copy
  }
  return convertMap(days)
}

/**
 * 把账本换算成目标展示币种的只读视图。CNY/EUR 用逐行冻结金额,其余已支持币种
 * 用当前参考汇率;两者都返回「美元等值」,由展示层再乘回 `exchangeRate`,
 * 与统计页既有的 `value × rate` 约定一致。
 */
export function currencyLedger(ledger, currency) {
  const config = currencyConfig(ledger, currency)
  if (config === ledger.config) return ledger
  let cache = views.get(ledger)
  if (!cache || cache.days !== ledger.days || cache.config !== ledger.config) views.set(ledger, cache = { days: ledger.days, config: ledger.config, views: new Map() })
  // Reuse the identity that keys the detail caches, without retaining a full
  // ledger for every currency visited. No cached rows survive a new read.
  let view = cache.views.get(currency)
  if (!view) view = Object.create(ledger, { config: { writable: true }, days: { writable: true, enumerable: true } })
  else cache.views.delete(currency)
  view.days = convertedDays(ledger.days, config)
  view.config = config
  cache.views.set(currency, view)
  if (cache.views.size > MAX_VIEWS) cache.views.delete(cache.views.keys().next().value)
  return view
}
