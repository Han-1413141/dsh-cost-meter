// SCNet Token Plan console fields. Keep account, order and server error data out of the view.
const usageKeys = ['usedAmount', 'used', 'usedCredits', 'consumeCredits', 'consumedCredits', 'consume', 'usage']
const limitKeys = ['totalAmount', 'All', 'totalCredits', 'monthlyCredits', 'planCredits', 'creditQuota', 'quota', 'limit', 'total']
const leftKeys = ['remainingCredits', 'remainCredits', 'leftCredits', 'remaining', 'remain']
const resetKeys = ['resetTime', 'resetAt', 'nextResetTime', 'monthResetTime']

const empty = value => value == null || (typeof value === 'string' && !value.trim())

function credits(row, keys) {
  let missing = null
  for (const key of keys) {
    const value = row[key]
    if (empty(value)) continue
    if (Number.isFinite(value)) return value
    if (typeof value === 'string' && /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(value.trim())) {
      const amount = Number(value.replaceAll(',', ''))
      if (Number.isFinite(amount)) return amount
    }
    missing = NaN
  }
  return missing
}

function amounts(row) {
  let used = credits(row, usageKeys)
  let total = credits(row, limitKeys)
  const left = credits(row, leftKeys)
  // The displayed percentage is rounded. A zero remaining balance can also mean overage.
  if (left > 0 && used === null && total >= left) used = total - left
  if (left > 0 && total === null && Number.isFinite(used)) total = used + left
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(total) || total <= 0) return null
  return { used, total }
}

// Unzoned console timestamps are Beijing time. Reject impossible calendar dates and
// ambiguous strings instead of letting Date.parse roll them into a different cycle.
function time(value) {
  if (empty(value)) return null
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 1e12 && value <= 8.64e15 ? value : NaN
  if (typeof value !== 'string') return NaN
  if (/^\d{13}$/.test(value)) return time(Number(value))
  const match = /^(\d{4}-\d\d-\d\d)[ T]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(\.\d+)?(Z|[+-](?:0\d|1[0-4]):?[0-5]\d)?$/.exec(value.trim())
  if (!match) return NaN
  const [, date, hh, mm, ss, fraction = '', zone = '+08:00'] = match
  const day = new Date(date)
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return NaN
  return Date.parse(date + 'T' + hh + ':' + mm + ':' + ss + fraction.slice(0, 4) + zone)
}

function days(value) {
  if (empty(value)) return null
  if (Number.isFinite(value)) return value
  const match = typeof value === 'string' && /^(-?\d+(?:\.\d+)?)\s*(?:天|days?)?$/i.exec(value.trim())
  return match ? Number(match[1]) : NaN
}

export function parseScnetSubscription(body, now = Date.now()) {
  const invalid = { error: 'unavailable' }
  if (['401', '403', 401, 403].includes(body?.code)) return { error: 'login' }
  if (!['0', 0].includes(body?.code) || !Number.isFinite(now)) return invalid
  const rows = body.data?.data ?? body.data ?? body.date
  if (!Array.isArray(rows)) return invalid

  const candidates = []
  let uncertain = false
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return invalid
    const status = typeof row.status === 'string' ? row.status.trim().toLowerCase() : ''
    const remaining = days(row.totalDays)
    if (['disable', 'disabled', 'expired', 'pending'].includes(status) || (remaining !== null && remaining <= 0)) continue
    const start = time(row.minValidTime)
    const end = time(row.maxExpireTime)
    const current = time(row.currentTime) || now
    const resetAt = time(resetKeys.map(key => row[key]).find(value => !empty(value))) || null
    if ([start, end].some(Number.isNaN) || (start !== null && end !== null && end <= start)) {
      uncertain = true
      continue
    }
    if (start !== null && start > Math.min(current, now)) continue
    if (end !== null && end <= Math.max(current, now)) continue
    if (resetAt !== null && resetAt <= Math.max(current, now)) continue
    if (Number.isNaN(remaining) || (remaining === null && (start === null || end === null))) {
      uncertain = true
      continue
    }
    candidates.push({ enabled: status === 'enable', start, end, resetAt, value: amounts(row) })
  }
  if (!candidates.length) return uncertain ? invalid : { error: 'inactive' }

  // The console prefers a usable plan over an exhausted one after an early repurchase.
  // Keep input order for equal starts. Do not combine duplicate or historical balances.
  candidates.sort((a, b) => Number(b.enabled) - Number(a.enabled) || (b.start ?? 0) - (a.start ?? 0))
  const chosen = candidates.find(({ value }) => !value || value.used < value.total) ?? candidates[0]
  if (!chosen.value) return invalid
  if (chosen.start === null && candidates.some(other => other !== chosen && other.enabled === chosen.enabled &&
    other.start === null && (other.value?.used !== chosen.value.used || other.value?.total !== chosen.value.total ||
      other.resetAt !== chosen.resetAt))) return invalid
  return { ...chosen.value, fetchedAt: now, resetAt: chosen.resetAt, ...(chosen.end ? { validUntil: chosen.end } : {}) }
}
