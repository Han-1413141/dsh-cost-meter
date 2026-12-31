// Only the DSH host can access the signed-in account's Platform session.
// Project totals are separate from local sessions, model pricing and budgets.
import { createHash } from 'node:crypto'

const origin = 'https://platform.deepseek.com'
const listUrl = origin + '/api/v0/project/list?status=ALL'
const usageUrl = origin + '/api/v0/usage/by_api_key/'
const day = 86400
const maxBytes = 4 * 1024 * 1024
const local = { status: 'local' }
const unavailable = { status: 'unavailable' }

export function reportingPeriod(now = Date.now()) {
  const time = new Date(now)
  // Each local midnight has its own UTC offset on either side of a DST change.
  const midnight = date => new Date(time.getFullYear(), time.getMonth(), date).getTime() / 1000
  return { start: midnight(1), today: midnight(time.getDate()), end: midnight(time.getDate() + 1),
    tz: -time.getTimezoneOffset() * 60 }
}

async function get(session, url, tz, signal) {
  const response = await fetch(url, {
    signal, redirect: 'error', cache: 'no-store',
    headers: { accept: 'application/json', 'x-dsh-auth-token': session.token, 'x-client-timezone-offset': String(tz) },
  })
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxBytes) throw new Error('Unavailable')
  const parts = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.length
    if (bytes > maxBytes) throw new Error('Invalid size')
    parts.push(chunk)
  }
  const payload = JSON.parse(Buffer.concat(parts).toString('utf8'))
  if (payload?.code !== 0 || payload.data?.biz_code !== 0 || !payload.data.biz_data) throw new Error('Invalid response')
  return payload.data.biz_data
}

function label(value) {
  if (typeof value !== 'string') return ''
  const name = value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  if (/(?:^|[^a-z0-9])sk[-_]|bearer\s|[A-Za-z0-9_-]{32,}/i.test(name)) return ''
  return name.slice(0, 64)
}

const empty = () => ({ CNY: 0, USD: 0, calls: 0, input: 0, cache: 0, output: 0 })
const fields = Object.keys(empty())
function add(target, source) {
  for (const field of fields) target[field] += source[field]
}
function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid counter')
  return value
}
function keyOf(value) {
  if (value == null) return null
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) throw new Error('Invalid project')
  return String(value) || null
}

function rowFor(map, key, name) {
  if (!map.has(key)) map.set(key, { name: label(name), today: empty(), sum: empty() })
  return map.get(key)
}

// Keep the two Platform series distinct. In particular tool calls already
// belong to model requests, but any tool fees still count towards the bill.
export function aggregatePeriod(cost, amounts, { start, end, today }) {
  const rows = new Map()
  for (const result of [cost, amounts]) {
    if (result?.start !== start || result.end !== end || ![3600, day].includes(result.bucket)) throw new Error('Incomplete window')
  }
  const currencies = new Set()
  function collect(series, step, currency) {
    if (!Array.isArray(series)) throw new Error('Invalid series')
    for (const { api_key: key, buckets } of series) {
      if (!key || !Array.isArray(buckets)) throw new Error('Missing buckets')
      const project = rowFor(rows, keyOf(key.project_id), key.project_name)
      const seen = new Set()
      for (const { time, cost, usage } of buckets) {
        if (!Number.isSafeInteger(time) || time < start || time >= end || (time - start) % step || seen.has(time)) throw new Error('Invalid bucket')
        seen.add(time)
        const item = empty()
        if (currency) {
          if (!(typeof cost === 'number' || typeof cost === 'string' && /^\d+(\.\d+)?$/.test(cost))
            || !Number.isFinite(+cost) || +cost < 0 || +cost > 1e9) throw new Error('Invalid cost')
          item[currency] = +cost
        } else {
          item.calls = count(usage.REQUEST)
          item.cache = count(usage.PROMPT_CACHE_HIT_TOKEN)
          item.input = count(usage.PROMPT_CACHE_MISS_TOKEN)
          item.output = count(usage.RESPONSE_TOKEN)
        }
        add(project.sum, item)
        if (time >= today) add(project.today, item)
      }
    }
  }
  if (!Array.isArray(cost.data)) throw new Error('Invalid bills')
  for (const { currency, series, function_series } of cost.data) {
    if (!['CNY', 'USD'].includes(currency) || currencies.has(currency)) throw new Error('Invalid currency')
    currencies.add(currency)
    collect(series, cost.bucket, currency)
    collect(function_series, cost.bucket, currency)
  }
  collect(amounts.series, amounts.bucket)
  return { rows, currencies }
}

async function readPeriod(session, period, signal) {
  const { start, end, today } = period
  // A daily bucket must never straddle today's local midnight. This split
  // also keeps a 31-day month with a fall-back hour within the query limit.
  if (start < today && today < end && ((today - start) % day || end - start > 31 * day)) {
    const past = await readPeriod(session, { ...period, end: today }, signal)
    const current = await readPeriod(session, { ...period, start: today }, signal)
    for (const [key, row] of past.rows) add(rowFor(current.rows, key, row.name).sum, row.sum)
    for (const currency of past.currencies) current.currencies.add(currency)
    return current
  }
  const tz = -new Date(start * 1000).getTimezoneOffset() * 60
  const query = new URLSearchParams({ start, end, tz })
  const [cost, amounts] = await Promise.all(['cost', 'amount'].map(path =>
    get(session, usageUrl + path + '?' + query, tz, signal)))
  return aggregatePeriod(cost, amounts, period)
}

function firstDay(list, firstRecorded, { start, today, end }) {
  const created = list.map(p => p.created_at).filter(t => Number.isSafeInteger(t) && t > 0 && t < end)
  const firstProject = created.length ? reportingPeriod(Math.min(...created) * 1000).today : Infinity
  const ledgerDay = Date.parse(firstRecorded + 'T00:00:00') / 1000
  const since = Math.min(firstProject, Number.isFinite(ledgerDay) && ledgerDay <= today ? ledgerDay : Infinity)
  return Number.isFinite(since) && since >= new Date(2023, 0, 1).getTime() / 1000 ? since : start
}

// A browser may restore the selection after a host restart. Bind it to the
// account and project, never to list order, display names or a session token.
function scopeId(owner, key) {
  const input = JSON.stringify(['dsh-cost-meter:overview-project-scope', owner, key])
  return 's' + createHash('sha256').update(input).digest('hex').slice(0, 32)
}

function buildRows(list, current, history, owner) {
  const projects = new Map()
  const total = { id: '', name: '', today: empty(), month: empty(), total: empty() }
  function ensure(key, name) {
    if (!projects.has(key)) projects.set(key, { id: scopeId(owner, key), name: label(name), today: empty(), month: empty(), total: empty() })
    return projects.get(key)
  }
  for (const item of list) ensure(keyOf(item.project_id), item.name)
  for (const [key, row] of current.rows) {
    const project = ensure(key, row.name)
    add(project.today, row.today)
    add(project.month, row.sum)
  }
  for (const period of history) {
    for (const [key, row] of period.rows) add(ensure(key, row.name).total, row.sum)
  }
  for (const project of projects.values()) {
    for (const which of ['today', 'month', 'total']) add(total[which], project[which])
  }
  return [total, ...projects.values()]
}

const serviceOf = account => account?.[Symbol.for('cordis.original')] ?? account
const validGrant = session => session?.origin === origin && typeof session.token === 'string' && session.token.length > 0
const hasOwner = session => typeof session?.userId === 'string' && session.userId.trim().length > 0

export function createDeepSeekProjects(ctx) {
  let controller, inFlight, cached, validUntil = 0, identity, owner, generation = 0
  const history = new Map()
  function invalidate() {
    generation++
    controller?.abort()
    controller = inFlight = cached = identity = owner = undefined
    validUntil = 0
    history.clear()
  }
  function currentService(epoch) {
    if (generation !== epoch) return false
    if (identity === serviceOf(ctx.get?.('deepseekAccount'))) return true
    invalidate()
    return false
  }
  async function read(firstRecorded) {
    const account = ctx.get?.('deepseekAccount')
    const service = serviceOf(account)
    if (identity !== service) invalidate()
    identity = service
    if (!account?.getPlatformSession) return local
    const epoch = generation
    let session = await account.getPlatformSession()
    if (!currentService(epoch)) return local
    // A newly started host only knows the stable user ID after a profile read.
    if (validGrant(session) && !hasOwner(session) && typeof account.getProfile === 'function') {
      await account.getProfile({ version: '', locale: 'en', timezoneOffsetSeconds: reportingPeriod().tz })
      if (!currentService(epoch)) return local
      const refreshed = await account.getPlatformSession()
      if (!currentService(epoch)) return local
      session = refreshed?.token === session.token ? refreshed : null
    }
    if (!validGrant(session) || !hasOwner(session)) {
      invalidate()
      return local
    }
    if (owner !== undefined && owner !== session.userId) {
      invalidate()
      identity = service
    }
    owner = session.userId
    const range = reportingPeriod()
    const now = Date.now()
    if (cached && now < validUntil && cached.firstRecorded === firstRecorded && cached.tz === range.tz) return cached.result
    if (inFlight) return inFlight
    const revision = generation
    controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(14000)])
    async function load() {
      const { tz, end, start } = range
      const [catalog, current] = await Promise.all([get(session, listUrl, tz, signal), readPeriod(session, range, signal)])
      if (!Array.isArray(catalog.projects)) throw new Error('Missing project list')
      const since = firstDay(catalog.projects, firstRecorded, range)
      // The platform limits each request to 31 days. End is exclusive.
      // Cache only reduced project totals, never API keys or the response.
      const chunks = since <= start ? [current] : []
      let complete = true
      try {
        for (let until = since <= start ? start : end; until > since;) {
          const from = Math.max(since, until - 31 * day)
          const cacheKey = from + '/' + until
          const saved = history.get(cacheKey)
          let piece = saved && saved.until > now && saved.data
          if (!piece) {
            piece = await readPeriod(session, { ...range, start: from, end: until }, signal)
            if (generation !== revision) return local
            if (until <= start) history.set(cacheKey, { data: piece, until: now + 3600000 })
          }
          chunks.push(piece)
          until = from
        }
      } catch { complete = false }
      if (!currentService(revision)) return local
      const same = await account.getPlatformSession()
      if (!currentService(revision)) return local
      if (same?.origin !== origin || same.token !== session.token || same.userId !== session.userId) {
        invalidate()
        return local
      }
      const rows = buildRows(catalog.projects, current, complete ? chunks : [], session.userId)
      const currencies = [...new Set([...current.currencies, ...chunks.flatMap(p => [...p.currencies])])]
      return { status: 'ready', rows, currencies, complete, validUntil: end * 1000, fetchedAt: now,
        since: new Date(since * 1000 - new Date(since * 1000).getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
    }
    inFlight = load().catch(() => unavailable).then(result => {
      if (!currentService(revision)) return local
      cached = { firstRecorded, result, tz: range.tz }
      validUntil = Math.min(range.end * 1000, Date.now() + (result.status === 'ready' ? 120000 : 30000))
      inFlight = null
      return result
    })
    return inFlight
  }
  return { invalidate, read: first => read(first).catch(() => unavailable) }
}
