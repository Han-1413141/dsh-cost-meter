// The platform's unfiltered cost chart includes other clients using the same
// account. Keep these figures separate from the local ledger and its budget.
import { readConsoleBrowser } from './console-browser.js'
import { createConsoleSession } from './console-session.js'

const usagePage = 'https://platform.deepseek.com/usage'
const costUrl = 'https://platform.deepseek.com/api/v0/usage/by_api_key/cost'
const maxBytes = 4 * 1024 * 1024
const daySeconds = 86400
const unavailable = { error: 'unavailable' }

function label(value) {
  // Only display names are public. Never substitute tracking IDs, key
  // fragments, response text or account identifiers for missing names.
  if (typeof value !== 'string') return ''
  const name = value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  if (/(?:^|[^a-z0-9])sk[-_]|bearer\s|[A-Za-z0-9_-]{32,}/i.test(name)) return ''
  return name.slice(0, 64)
}

function group(map, id, name) {
  if (id != null && typeof id !== 'string' && !Number.isSafeInteger(id)) throw new Error('Invalid group')
  const key = id == null ? null : String(id)
  if (!map.has(key)) map.set(key, { name: label(name), amount: 0, keys: new Map() })
  return map.get(key)
}

// The console uses epoch seconds and fixed-offset hourly or daily buckets.
// A filtered or incomplete response must never be presented as an account total.
export function parseProjectCosts(payload, url, now = Date.now()) {
  try {
    const query = new URL(url).searchParams
    if ([...query.keys()].some(key => !['start', 'end', 'tz'].includes(key))) return { error: 'filters' }
    if (!['start', 'end', 'tz'].every(k => query.getAll(k).length === 1 && /^-?\d+$/.test(query.get(k)))) return unavailable
    const tz = Number(query.get('tz'))
    if (tz < -43200 || tz > 50400 || tz % 900) return unavailable
    const midnight = Math.floor((now / 1000 + tz) / daySeconds) * daySeconds
    const today = midnight - tz
    const tomorrow = today + daySeconds
    const result = payload?.data
    if (payload?.code !== 0 || result?.biz_code !== 0) return unavailable
    const { start, end, bucket, data } = result.biz_data
    if (start !== Number(query.get('start')) || end !== Number(query.get('end')) ||
        ![3600, daySeconds].includes(bucket) || !Array.isArray(data)) return unavailable
    if (start > today || end < tomorrow || (today - start) % bucket) return { error: 'filters' }

    const bills = []
    for (const { currency, series, function_series } of data) {
      if (!['CNY', 'USD'].includes(currency) || bills.some(b => b.currency === currency) ||
          !Array.isArray(series) || !Array.isArray(function_series)) return unavailable
      const projects = new Map()
      let amount = 0
      for (const row of [...series, ...function_series]) {
        const key = row.api_key
        if (!key || typeof key !== 'object' || !Array.isArray(row.buckets)) return unavailable
        const seen = new Set()
        for (const { time, cost } of row.buckets) {
          if (!Number.isSafeInteger(time) || time < start || time >= end || (time - start) % bucket || seen.has(time)) return unavailable
          seen.add(time)
          if (time < today || time >= tomorrow) continue
          if (typeof cost !== 'number' && !(typeof cost === 'string' && /^\d+(\.\d+)?$/.test(cost))) return unavailable
          const value = Number(cost)
          if (!Number.isFinite(value) || value < 0 || value > 1e9) return unavailable
          const project = group(projects, key.project_id, key.project_name)
          const item = group(project.keys, key.tracking_id, key.tracking_id == null ? '' : key.name)
          amount += value
          project.amount += value
          item.amount += value
        }
      }
      bills.push({ currency, amount, projects: [...projects.values()].map(project => ({
        name: project.name, amount: project.amount,
        keys: [...project.keys.values()].map(({ name, amount }) => ({ name, amount })),
      })) })
    }
    return { bills, date: new Date(midnight * 1000).toISOString().slice(0, 10), tz, fetchedAt: now, validUntil: tomorrow * 1000 }
  } catch { return unavailable }
}

// Watch only the official page's own read. No authentication material is
// copied out of the browser and no request is made with an inference API key.
export function readProjectPage(context, interactive, signal) {
  return new Promise(resolve => {
    let done = false, page
    const navigation = frame => {
      if (!interactive && !frame.parentFrame() && frame.url().split(/[?#]/)[0] === 'https://platform.deepseek.com/sign_in') {
        finish({ error: 'login' })
      }
    }
    const finish = result => {
      if (done) return
      done = true
      context.off('response', onResponse)
      context.off('close', closed)
      page?.off?.('framenavigated', navigation)
      signal.removeEventListener('abort', closed)
      resolve(result)
    }
    const closed = () => finish({ error: 'closed' })
    async function onResponse(res) {
      try {
        if (done || res.url().split('?')[0] !== costUrl || res.request().method() !== 'GET') return
        const frame = res.frame()
        if (frame.parentFrame() || frame.url().split(/[?#]/)[0] !== usagePage) return
        if ([401, 403].includes(res.status())) {
          if (!interactive) finish({ error: 'login' })
          return
        }
        if (res.status() !== 200 || Number(res.headers()['content-length']) > maxBytes) return finish(unavailable)
        const body = await res.body()
        if (body.length > maxBytes) return finish(unavailable)
        const result = parseProjectCosts(JSON.parse(body.toString('utf8')), res.url())
        if (interactive && result.error === 'filters') return
        finish(result)
      } catch { finish(unavailable) }
    }
    if (signal.aborted) return closed()
    context.on('response', onResponse)
    context.on('close', closed)
    signal.addEventListener('abort', closed, { once: true })
    Promise.resolve(context.pages()[0] ?? context.newPage()).then(async target => {
      if (done) return
      page = target
      page.on?.('framenavigated', navigation)
      await page.goto(usagePage, { waitUntil: 'domcontentloaded', timeout: 20_000 })
    }).catch(() => finish(unavailable))
  })
}

export function createDeepSeekProjects(base, scope, read = (path, interactive, signal) =>
  readConsoleBrowser(path, interactive, signal, readProjectPage)) {
  const session = createConsoleSession(base, scope, 'deepseek', read)
  return {
    stop: session.stop,
    action: session.action,
    refreshIfDue: () => session.read({ refreshMinutes: 15 }, { force: false, localOnly: false }),
    snapshot(hidden) {
      const status = session.state()
      const value = session.peek()
      if (value?.error) return { status, error: value.error }
      return { status, ...(!hidden && value ? { reading: value } : {}) }
    },
  }
}
