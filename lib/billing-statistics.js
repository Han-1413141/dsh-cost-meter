/** Read-only analytics over the canonical ledger. No repricing, log scans or writes. */
import { addAttempts } from './attempt-totals.js'
import { localDayKey } from './store.js'
import { providerPriceEntryFor } from './pricing.js'
import { conversationOwners, sessionCostView, presentationDirectory, groupTaskRows, refreshSessionTitles } from './session-tree.js'
import { isWebRequestModel } from './web-request-pricing.js'

export const STAT_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', 'apiCost']
const num = n => typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0
export const emptyStats = () => Object.fromEntries(STAT_FIELDS.map(key => [key, 0]))
function add(to, from) {
  for (const key of STAT_FIELDS) to[key] += num(key === 'apiCost' ? from?.apiCost ?? from?.cost : from?.[key])
  return addAttempts(to, from)
}
const valueOf = (row, basis) => basis === 'total' ? row.cost : basis === 'plan' ? Math.max(0, row.cost - row.apiCost) : row.apiCost
const identity = key => { const i = key.indexOf(':'); return i < 0 ? { provider: '', model: key } : { provider: key.slice(0, i), model: key.slice(i + 1) } }
export const matchesStats = (key, query) => { const id = identity(key); return (!query.provider || query.provider === id.provider) && (!query.model || query.model === id.model) }
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value

export function statisticsQuery(raw = {}, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid statistics query')
  const to = raw.to || localDayKey(now)
  const from = raw.from || to
  if (!validDate(from) || !validDate(to) || from > to || (Date.parse(to) - Date.parse(from)) / 86400000 >= 3660) throw new Error('invalid statistics date range (maximum 3660 days)')
  for (const key of ['provider', 'model', 'sessionId']) if (raw[key] != null && (typeof raw[key] !== 'string' || raw[key].length > 512)) throw new Error('invalid statistics filter')
  const offset = raw.offset ?? 0
  const turnOffset = raw.turnOffset ?? 0
  if (![offset, turnOffset].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1e7)) throw new Error('invalid statistics offset')
  if (raw.basis != null && !['api', 'total', 'plan'].includes(raw.basis)) throw new Error('invalid statistics basis')
  return { from, to, provider: raw.provider || '', model: raw.model || '', sessionId: raw.sessionId || '', basis: raw.basis || 'api', offset, turnOffset }
}

export function ledgerStatisticsQuery(ledger, raw) {
  return statisticsQuery({ ...raw, from: raw?.from || Object.keys(ledger.days ?? {}).sort()[0] || localDayKey(Date.now()) })
}

export function selectedStats(container, query) {
  if (!query.provider && !query.model) return add(emptyStats(), container)
  const total = emptyStats()
  for (const [key, bucket] of Object.entries(container?.byProviderModel ?? {})) if (matchesStats(key, query)) add(total, bucket)
  return total
}

export async function readBillingStatistics(ledger, ctx, raw, options) {
  const defer = raw?.background === true && !options?.allSessions && !raw.sessionId
  const view = await sessionCostView(ledger, ctx, raw?.sessionId ? [raw.sessionId] : null, !!raw?.sessionId,
    { deferDirectory: defer, retry: raw?.verifyTitles === true, from: raw?.from, to: raw?.to })
  const directoryPending = view.headers === null
  const result = billingStatistics({ days: view.days, config: ledger.config }, raw, view.scopes.get(raw?.sessionId),
    view.headers ?? [], { ...options, ctx, directoryPending, roomOwners: raw?.sessionId ? undefined : view.roomOwners })
  if (directoryPending) result.pending = 'directory'
  else if (!options?.allSessions) {
    const ready = await refreshSessionTitles(result.sessions, ctx, view.headers, {
      defer: defer || (raw?.deferTitles === true && !raw.sessionId), verify: raw?.verifyTitles === true,
    })
    if (!ready) result.pending = 'titles'
  }
  return result
}

export function billingStatistics(ledger, raw, sessionIds = null, headers = [], { allSessions = false, roomOwners, ctx, directoryPending = false } = {}) {
  const query = ledgerStatisticsQuery(ledger, raw), totals = emptyStats(), days = [], models = new Map(), sessions = new Map()
  const providers = new Set(), modelOptions = new Set(), retained = Object.keys(ledger.days ?? {}).sort()
  const priceStatus = new Map()
  function priced(key, { provider, model } = identity(key)) {
    if (!priceStatus.has(key)) priceStatus.set(key, isWebRequestModel(provider, model) ||
      providerPriceEntryFor(provider, model, ledger.config.prices, { mode: ledger.config.priceMatch, overrides: ledger.config.priceOverrides }).priced)
    return priceStatus.get(key)
  }
  // Keep zero-price evidence local to a day or conversation. Some reports
  // mix explicitly free models and models with no configured price.
  function markZeroCosts(target, source) {
    for (const [key, bucket] of Object.entries(source?.byProviderModel ?? {})) {
      if (bucket.calls > 0 && !bucket.cost && matchesStats(key, query)) target.unpriced ||= !priced(key)
    }
  }
  const assigned = emptyStats(), modeled = emptyStats()
  const ids = new Set(), titles = new Map()
  if (!directoryPending) for (const day of Object.values(ledger.days ?? {})) for (const row of day.sessions ?? []) {
    ids.add(row.id)
    if (row.title) titles.set(row.id, row.title)
  }
  // Export and drill-down operate on real session IDs. Group only the interactive ranking.
  const directory = !directoryPending && !allSessions && !query.sessionId ? presentationDirectory(headers, ids, ledger.config, ctx) : null
  const owners = directory?.owners ?? (!query.sessionId && ledger.config?.includeSubagentCost
    ? conversationOwners(headers, ids) : new Map())
  const scope = sessionIds ?? new Set([query.sessionId])
  for (let at = Date.parse(query.from); at <= Date.parse(query.to); at += 86400000) {
    const date = new Date(at).toISOString().slice(0, 10), stored = ledger.days?.[date]
    let day = stored
    if (query.sessionId) {
      const selected = (stored?.sessions ?? []).filter(row => scope.has(row.id))
      day = { ...emptyStats(), sessions: selected, byProviderModel: {} }
      for (const row of selected) {
        add(day, row)
        for (const [key, bucket] of Object.entries(row.byProviderModel ?? {})) {
          if (!Object.hasOwn(day.byProviderModel, key)) Object.defineProperty(day.byProviderModel, key, { value: emptyStats(), enumerable: true })
          add(day.byProviderModel[key], bucket)
        }
      }
    }
    const selected = selectedStats(day, query)
    const point = { date, ...selected }
    days.push(point); add(totals, selected)
    for (const [key, bucket] of Object.entries(day?.byProviderModel ?? {})) {
      const id = identity(key)
      if (id.provider) providers.add(id.provider)
      if (!query.provider || query.provider === id.provider) modelOptions.add(id.model)
      if (!matchesStats(key, query)) continue
      const row = models.get(key) ?? { key, ...id, ...emptyStats(), priced: priced(key, id) }
      // Only this day's zero-cost calls need a rate check. An unrelated
      // unpriced model on another date must not turn a known zero into a gap.
      if (bucket.calls > 0 && !bucket.cost) point.unpriced ||= !row.priced
      add(row, bucket); add(modeled, bucket); models.set(key, row)
    }
    if (directoryPending) continue
    for (const session of day?.sessions ?? []) {
      if (!session?.id) continue
      const selected = selectedStats(session, query)
      if (!selected.attempts && !selected.calls && !selected.cost && !STAT_FIELDS.slice(0, 5).some(key => selected[key])) continue
      const id = roomOwners?.get(session.id) ?? owners.get(session.id) ?? session.id
      const row = sessions.get(id) ?? { id, title: titles.get(id) || id, ...emptyStats() }
      if (!allSessions && !selected.cost && selected.calls && !row.cost) markZeroCosts(row, session)
      if (session.id === id && session.title) row.title = session.title
      if (Number.isFinite(session.at) && (!row.at || session.at < row.at)) row.at = session.at
      add(row, selected); add(assigned, selected); sessions.set(id, row)
    }
  }
  const sort = (a, b) => valueOf(b, query.basis) - valueOf(a, query.basis) || b.calls - a.calls || String(a.id ?? a.key).localeCompare(String(b.id ?? b.key))
  const ranking = directory ? groupTaskRows([...sessions.values()], directory) : [...sessions.values()]
  ranking.sort(sort)
  // The Today view needs a comparison without expanding the scope of totals,
  // model rankings or exports. Read at most seven earlier ledger days from the
  // same snapshot. Do not pad days before the start of retained history.
  const previousDays = []
  if (raw?.includePreviousWeek === true && !query.sessionId && query.from === query.to && retained.length) {
    const end = Date.parse(query.from)
    for (let i = 7; i > 0; i--) {
      const date = new Date(end - i * 86400000).toISOString().slice(0, 10)
      if (date < retained[0]) continue
      const point = { date, ...selectedStats(ledger.days[date], query) }
      markZeroCosts(point, ledger.days[date])
      previousDays.push(point)
    }
  }
  return { from: query.from, to: query.to, retainedFrom: retained[0] ?? '', retainedTo: retained.at(-1) ?? '',
    ...(previousDays.length ? { previousDays } : {}),
    totals, days, models: [...models.values()].sort(sort), providers: [...providers].sort(), modelOptions: [...modelOptions].sort(),
    sessions: allSessions ? ranking : ranking.slice(query.offset, query.offset + 25), sessionCount: ranking.length, offset: query.offset,
    unassignedCost: directoryPending ? 0 : Math.max(0, valueOf(totals, query.basis) - valueOf(assigned, query.basis)),
    unmodeledCost: Math.max(0, valueOf(totals, query.basis) - valueOf(modeled, query.basis)),
  }
}
