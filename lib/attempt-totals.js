import { FX_FIELDS } from './exchange-rates.js'

const amount = value => Number.isFinite(value) && value > 0 ? value : 0
const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0

/** Disjoint subsets of the main ledger. Missing usage is a count only. */
export function recordAttempt(target, attempt, values = {}) {
  if (attempt?.unknown === true) return addAttempts(target, { attempts: { unknown: 1 } })
  const kind = attempt?.failed === true ? 'failed' : attempt?.retry === true ? 'retried' : null
  if (!kind) return target
  return addAttempts(target, { attempts: { [kind]: { ...values, calls: 1, unpriced: values.priced === false ? 1 : 0 } } })
}

/** Copy only known, finite fields, including when reading a persisted row.
 * Removing a session or a model must also remove empty attempt groups.
 */
export function addAttempts(target, source, sign = 1) {
  const incoming = source?.attempts
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return target
  const totals = { ...target.attempts }
  const unknown = (totals.unknown ?? 0) + sign * count(incoming.unknown)
  if (unknown > 0) totals.unknown = unknown
  else delete totals.unknown
  for (const kind of ['failed', 'retried']) {
    const row = incoming[kind]
    const calls = count(row?.calls)
    if (!calls) continue
    const prior = totals[kind]
    const next = (prior?.calls ?? 0) + sign * calls
    if (next <= 0) { delete totals[kind]; continue }
    const cost = amount(row.cost)
    const api = Number.isFinite(row.apiCost) ? Math.min(cost, amount(row.apiCost)) : cost
    const sum = totals[kind] = {
      calls: next,
      cost: Math.max(0, (prior?.cost ?? 0) + sign * cost),
      apiCost: Math.max(0, (prior?.apiCost ?? 0) + sign * api),
    }
    const unpriced = (prior?.unpriced ?? 0) + sign * Math.min(calls, count(row.unpriced))
    if (unpriced > 0) sum.unpriced = Math.min(next, unpriced)
    for (const key of FX_FIELDS) {
      // Don't present a partial currency total as if it covered every call.
      if (!Number.isFinite(row[key]) || row[key] < 0 || (prior && !Number.isFinite(prior[key]))) continue
      sum[key] = Math.max(0, (prior?.[key] ?? 0) + sign * row[key])
    }
  }
  if (totals.unknown || totals.failed || totals.retried) target.attempts = totals
  else delete target.attempts
  return target
}
