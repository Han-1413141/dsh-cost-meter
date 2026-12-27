/** Reconcile only fully attributable session/model rows. A retry
 * marker or an invoice difference alone is never a usage receipt. */
import { isDeepStrictEqual } from 'node:util'
import { FX_FIELDS, frozenFields } from './exchange-rates.js'
import { addAttempts, recordAttempt } from './attempt-totals.js'
import { hasRecordedQuotes } from './dynamic-pricing.js'
import { isWrapperProviderId } from './pricing.js'
import { localDayKey } from './store.js'

const tokens = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning']
const money = ['cost', 'apiCost', ...FX_FIELDS]
const valid = n => Number.isSafeInteger(n) && n >= 0
const sameCost = (a, b) => Number.isFinite(a) && a >= 0 && Math.abs(a - b) <= 1e-10 * Math.max(1, a, b)
const sameUsage = (a, b) => ['calls', ...tokens].every(k => valid(a[k]) && a[k] === b[k])
const flagged = call => call.failed || call.retry

function sameAttempts(a, b) {
  if (a?.unknown !== b?.unknown) return false
  return ['failed', 'retried'].every(key => {
    const x = a?.[key], y = b?.[key]
    if (!x || !y) return x === y
    return x.calls === y.calls && x.unpriced === y.unpriced && money.every(field => sameCost(x[field], y[field]))
  })
}

function sum(rows) {
  const result = {}
  for (const row of rows) {
    for (const key of ['calls', ...tokens, ...money]) result[key] = (result[key] ?? 0) + row[key]
    addAttempts(result, row)
  }
  return result
}

function matches(saved, rows) {
  const total = sum(rows)
  return sameUsage(saved, total) && money.every(k => sameCost(saved[k], total[k]))
    && sameAttempts(saved.attempts, total.attempts)
}

// Sessionless charges, partial model splits and duplicate ids prevent an
// exclusion proof. Never use a parent conversation's displayed roll-up.
export function verifiedDay(day) {
  if (!Array.isArray(day.sessions) || !matches(day, day.sessions)) return false
  const ids = new Set(), models = new Map()
  for (const row of day.sessions) {
    if (!row.id || ids.has(row.id) || !matches(row, Object.values(row.byProviderModel ?? {}))) return false
    ids.add(row.id)
    for (const [key, bucket] of Object.entries(row.byProviderModel)) {
      if (!models.has(key)) models.set(key, [])
      models.get(key).push(bucket)
    }
  }
  return Object.keys(day.byProviderModel ?? {}).length === models.size
    && [...models].every(([key, rows]) => day.byProviderModel[key] && matches(day.byProviderModel[key], rows))
}

// Check every possible omission, including unflagged successes. Stop after
// the second solution or a bounded amount of work. A partial search is never
// evidence of uniqueness. Compare money only AFTER proving the usage match.
function omitted(calls, saved) {
  const count = calls.length - saved.calls
  if (count < 0 || count > 8 || !saved.calls) return null
  const delta = tokens.map(k => calls.reduce((total, c) => total + c.buckets[k], 0) - saved[k])
  if (!delta.every(valid)) return null
  if (!count) return delta.every(n => n === 0) ? new Set() : null
  let solution, budget = 100000, ambiguous = false
  const picked = []
  function visit(start, remaining) {
    const need = count - picked.length
    if (!need) {
      if (remaining.every(n => !n)) {
        if (solution) ambiguous = true
        else solution = new Set(picked)
      }
      return
    }
    for (let i = start; i <= calls.length - need; i++) {
      if (ambiguous || --budget < 0) return
      const rest = tokens.map((k, j) => remaining[j] - calls[i].buckets[k])
      if (rest.some(n => n < 0)) continue
      picked.push(calls[i])
      visit(i + 1, rest)
      picked.pop()
    }
  }
  visit(0, delta)
  if (ambiguous || budget < 0 || !solution || ![...solution].every(flagged)) return null
  return solution
}

export function safeRetryLog(records, id) {
  const headers = records.filter(r => r.type === 'session')
  if (headers.length !== 1 || headers[0].id !== id) return false
  const header = headers[0]
  if (header.parentSession || header.seedLength || header.isSeeded) return false
  let seq = -1, route
  const steps = new Map()
  for (const row of records) {
    if (row.type === 'session') continue
    if (row.seq != null) {
      if (!valid(row.seq) || row.seq <= seq) return false
      seq = row.seq
    }
    const data = row.data
    if (row.type === 'session/end-seed' || row.type === 'session/title-llm-request' || row.type.startsWith('plugin:timeline/')
      || row.type.startsWith('cost-meter/') || isWrapperProviderId(data?.header?.config?.provider)
      || isWrapperProviderId(data?.message?.source?.provider)) return false
    if (row.type === 'request/header') route = data?.header?.config
    if (row.type === 'assistant/message' && !data?.usage) return false
    if (row.type.startsWith('assistant/') || row.type === 'step/start' || row.type === 'llm/retry-started') {
      if (!valid(row.time) || !row.time || !valid(data?.turn) || !valid(data?.step)) return false
      // Older importers attributed a resend to the first step start. If the
      // dates disagree the same call could already be in the adjacent day.
      const key = data.turn + ':' + data.step, date = localDayKey(row.time)
      if (steps.has(key) && steps.get(key) !== date) return false
      steps.set(key, date)
      if (row.type.startsWith('assistant/')) {
        const source = data.message?.source
        if (!(source?.provider || route?.provider) || !(source?.model || route?.model)) return false
        const usage = data.usage ?? data.chunk?.usage
        if (usage && tokens.some(k => {
          const n = usage[k + 'Tokens']
          return n !== undefined && !valid(n)
        })) return false
      }
    }
  }
  return true
}

export function trustedTimeline(saved, history) {
  // normalizePricingHistory can synthesize a present-day fallback at t=0.
  // Never use such a synthetic rate to restore a charge.
  return !!saved?.versions && !!history && ['changes', 'revisions', 'fxChanges'].every(k => isDeepStrictEqual(saved[k], history[k]))
    && Object.values(saved.changes).every(row => history.versions[row.version])
}

export function planRetryDay(day, row, calls, resetAt) {
  const grouped = new Map(), actions = []
  for (const call of calls) {
    if (call.pricedAtMs <= resetAt || localDayKey(call.atMs) !== call.date || call.quote
      || !['model', 'compaction'].includes(call.kind) || !tokens.every(k => valid(call.buckets[k]))) return null
    if (!grouped.has(call.providerKey)) grouped.set(call.providerKey, [])
    grouped.get(call.providerKey).push(call)
  }
  if (grouped.size !== Object.keys(row.byProviderModel).length) return null
  for (const [key, group] of grouped) {
    const saved = row.byProviderModel[key]
    if (!saved || hasRecordedQuotes(day, row.id, key) || saved.attempts?.unknown) return null
    const missing = omitted(group, saved)
    if (!missing) return null
    const retained = group.filter(c => !missing.has(c))
    if (!money.every(k => sameCost(saved[k], retained.reduce((n, c) => n + c[k], 0)))) return null
    const existing = {}, recovered = []
    let classified = 0
    for (const call of group) {
      if (!flagged(call)) continue
      const values = { ...call.buckets, calls: 1, cost: call.cost, apiCost: call.apiCost, ...frozenFields(call) }
      recordAttempt(values, call, { ...values, priced: call.resolved.priced })
      if (missing.has(call)) {
        if (call.plan || !call.resolved.priced || !valid(call.logSeq) || !valid(call.turn) || !valid(call.step)
          || !money.every(k => Number.isFinite(values[k]) && values[k] >= 0) || !tokens.some(k => values[k])) return null
        recovered.push({ date: call.date, sessionId: row.id, atMs: call.pricedAtMs, providerKey: key, values, planId: null })
      } else {
        addAttempts(existing, values)
        classified++
      }
    }
    // Existing nonempty classifications may come from a newer live meter.
    if (saved.attempts && !sameAttempts(saved.attempts, existing.attempts)) return null
    if (saved.attempts) classified = 0
    if (classified || recovered.length) actions.push({ key, classified, existing, recovered })
  }
  return actions
}
