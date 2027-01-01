import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import vm from 'node:vm'
import { getEventListeners } from 'node:events'
import { createPiAiCodexQuota, parsePiAiCodexQuota } from '../lib/pi-ai-codex-quota.js'
import { piAiCodexQuotaSchema } from '../lib/typert.host.js'

const E = 1798265683000, R = 1798614597000, hour = 3600000
let now = E - 48 * hour
const iso = ms => new Date(ms).toISOString()
const plain = value => JSON.parse(JSON.stringify(value))
const weekly = { percent: 100, resetsAt: iso(R) }
const native = { status: 'ok', message: '', windows: { weekly } }
const payload = { rate_limit: { primary_window: { used_percent: 100, limit_window_seconds: 604800, reset_at: R / 1000 } } }
const requests = []
const reader = createPiAiCodexQuota({ get: () => ({
  readRecord: async () => ({ kind: 'grant', payload: { type: 'oauth', access: 'fixture' } }),
}) }, { fetchImpl: async (url, { method }) => {
  requests.push([url, method])
  return Response.json(payload)
} })
for (const [credits, count] of [
  [{ available_count: 3, applicable_available_count: 0 }, 0],
  [{ available_count: 3, applicable_available_count: 2 }, 2],
  [{ available_count: 3 }, 3], [{ available_count: -1 }], [{ available_count: '1' }], [undefined],
]) {
  payload.rate_limit_reset_credits = credits
  assert.deepEqual(parsePiAiCodexQuota(payload), native.windows)
  assert.deepEqual(await reader.read(), count === undefined ? native : { ...native, resetCredits: { availableCount: count } })
}
reader.dispose()
assert.equal(requests.length, 6)
for (const request of requests) assert.deepEqual(request, ['https://chatgpt.com/backend-api/wham/usage', 'GET'])

const createDocument = () => Object.assign(new EventTarget(), {
  querySelector: () => null, createElement: () => ({ dataset: {} }), head: { appendChild() {} },
})
const document = createDocument()
const intervals = new Set(), cleanups = []
let mountHooks = false, updates = 0
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  Fragment: 'fragment', useState: init => [typeof init === 'function' ? init() : init, () => { updates++ }],
  useEffect(effect) { if (mountHooks) cleanups.push(effect()) }, useRef: current => ({ current }),
}
const nodes = v => Array.isArray(v) ? v.flatMap(nodes) : v && typeof v === 'object' ? [v, ...nodes(v.children)] : []
const text = v => Array.isArray(v) ? v.map(text).join('') : v && typeof v === 'object' ? text(v.children) : typeof v === 'string' ? v : ''
const timers = new Map()
class Clock extends Date { static now() { return now } }
function load(source, require, owner = document) {
  let factory
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load: mod => { factory = mod.factory } } },
    document: owner, Date: Clock, AbortSignal, navigator: { language: 'zh-CN' },
    setInterval(fn, delay) { assert.equal(delay, 60_000); intervals.add(fn); return fn },
    clearInterval(fn) { intervals.delete(fn) },
    setTimeout(fn, delay) { timers.set(fn, delay); return fn },
    clearTimeout(fn) { timers.delete(fn) },
  })
  return factory(require)
}
// A shared lazy chunk can belong to a different, hidden document.
const otherDocument = createDocument()
otherDocument.hidden = true
const page = load(readFileSync(new URL('../src/codex/index.js', import.meta.url), 'utf8'), () => React, otherDocument)
const directory = new URL('../src/client/', import.meta.url)
const source = readdirSync(directory).filter(n => n.endsWith('.js')).sort().map(n => readFileSync(new URL(n, directory), 'utf8')).join('')
const require = name => name === 'react' ? React : { Tooltip: 'tooltip' }
require.async = async path => { assert.equal(path, './client.codex.js'); return page }
const ui = load(source.replace('exports.apply = apply', `exports.test = {
  codexQuotaCache, resetCodexQuota, fetchCodexQuota, subscribeCodexQuota, useCodexQuota, CodexPlanBox, descriptors: CONTRIBUTION.descriptors,
}; exports.apply = apply`), require).test
const codec = ui.descriptors.find(d => d.method === 'getPiAiCodexQuota').result.schema
const known = { availableCount: 2, expiresAt: [E, E + 300] }
for (const resetCredits of [known, { availableCount: 0 }, { availableCount: 4 }, undefined]) {
  const data = resetCredits ? { ...native, resetCredits } : native
  assert.deepEqual(plain(codec.parse(piAiCodexQuotaSchema.parse(data))), data)
}
for (const schema of [codec, piAiCodexQuotaSchema]) {
  for (const availableCount of [-1, 1.5, '3', Infinity, 2 ** 54]) {
    assert.equal(schema.parse({ ...native, resetCredits: { availableCount } }).resetCredits, undefined)
  }
  assert.deepEqual(plain(schema.parse({ ...native, resetCredits: { availableCount: 1, expiresAt: ['bad'] } }).resetCredits), { availableCount: 1 })
}

const cache = ui.codexQuotaCache, fetchQuota = (source = 'subscription') => ui.fetchCodexQuota(true, true, source)
const calls = []
const reply = (resetCredits, reset = R) => ({ ok: true, value: { resetCredits, rateLimits: [{ id: 'codex',
  windows: [{ windowSeconds: 604800, remainingPercent: 0, resetsAt: reset / 1000 }],
}] } })
let subscription, pi = native, nativeReads = 0
ui.resetCodexQuota({ call(base, method, args) {
  calls.push([base, method, args])
  return subscription
} }, async () => { nativeReads++; return { ok: true, value: pi } })
const raw = { availableCount: 2, credits: [{ name: 'private', expiresAt: E }, { expiresAt: E + 300 }], nextExpiresAt: E }
for (const [input, expected] of [
  [raw, known],
  [{ availableCount: 2, nextExpiresAt: E }, { availableCount: 2, expiresAt: [E] }],
  [{ availableCount: 1, credits: [{ grantedAt: E }] }, { availableCount: 1 }],
  [{ availableCount: 1, credits: [null, { expiresAt: -1 }, { expiresAt: 'bad' }, { expiresAt: Infinity }] }, { availableCount: 1 }],
  [{ availableCount: 0, nextExpiresAt: E }, { availableCount: 0 }],
  [{ availableCount: -1 }], [{ availableCount: 1.3 }], [undefined],
]) {
  subscription = reply(input)
  await fetchQuota()
  assert.deepEqual(plain(cache.windows), native.windows)
  assert.deepEqual(cache.resetCredits && plain(cache.resetCredits), expected)
}
subscription = reply(raw)
await fetchQuota('auto')
assert.deepEqual(plain(cache.resetCredits), known)
assert.equal(nativeReads, 0)
subscription = { ok: true, value: { rateLimits: [], resetCredits: raw } }
await fetchQuota('auto')
assert.equal(cache.resetCredits, undefined, 'an empty subscription cannot lend credits to native windows')
pi = { ...native, resetCredits: { availableCount: 5 } }
await fetchQuota('auto')
assert.deepEqual(plain(cache.resetCredits), { availableCount: 5 })
let release
subscription = new Promise(resolve => { release = resolve })
const pending = fetchQuota()
assert.equal(cache.resetCredits, undefined, 'switch clears previous credits immediately')
await new Promise(resolve => setImmediate(resolve))
pi = native
await fetchQuota('pi-ai')
release(reply(raw))
await pending
assert.equal(cache.resetCredits, undefined, 'late success cannot overwrite a different account')
subscription = reply(raw)
await fetchQuota()
subscription = { ok: false }
await fetchQuota()
assert.equal(cache.status, 'unavailable')
assert.equal(cache.resetCredits, undefined)

const { creditInfo, creditMarkers } = page
const snap = { ...native, resetCredits: known }
const info = creditInfo(snap, false)
// Only credit expiries use HKT. The card has no zone label and must match the local clock.
for (const sample of [native, snap]) {
  const local = creditInfo({ ...sample, fetchedAt: now }, true)
  assert.equal(local.resets.weekly, new Date(R).toLocaleString())
  assert.equal(local.shortResets.weekly, new Date(R).toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }))
  assert.equal(local.fetched, new Date(now).toLocaleTimeString())
}
assert.match(info.detail, /券到期 2026-12-26 14:14:43 HKT ×2/)
assert.match(info.detail, /7d · 符合用券条件时可提前 6天55分 重置/)
assert.match(info.detail, /用券后，适用窗口恢复至 100%，已满的窗口不重新计时。/)
assert.match(info.detail, /券过期不会自动重置额度。/)
assert.match(info.detail, /▽ 为券到期位置/)
assert.match(creditInfo(snap, true).detail, /Credit expires 2026-12-26 14:14:43 HKT ×2/)
assert.equal(creditInfo(native, false).detail, '')
assert.equal(creditInfo(snap, false, E + 300).detail, '重置券 ×0')
const mixed = creditInfo({ windows: { weekly, five: { resetsAt: iso(now + hour) } },
  resetCredits: { availableCount: 4, expiresAt: [E, R, now] } }, false)
assert.match(mixed.detail, /重置券 ×3/)
assert.match(mixed.detail, /5h 到期不早于本轮恢复/)
assert.match(mixed.detail, /5h\/7d 到期不早于本轮恢复/)
assert.match(mixed.detail, /未提供到期时间 ×1/)
const markers = ends => creditMarkers(ends, 'weekly', R, 240, now)
assert.equal(markers([E])[0].x.toFixed(2), '42.31')
assert.equal(markers([R, R + 1])[0].x, 100)
assert.deepEqual(plain(markers([now - 1, now])), [])
const stack = markers([E, E + 1000, E + 2000, R])
assert.deepEqual(plain(stack.map(m => [m.lane, m.count])), [[0, 1], [1, 2], [0, 1]])
assert.ok(stack[0].x < stack[1].x)
for (const [ms, tone] of [[24 * hour, 'business'], [24 * hour - 1, 'warn'], [hour, 'warn'], [hour - 1, 'error']]) {
  const color = markers([now + ms])[0].color
  assert.match(color, new RegExp('state-' + tone + '-primary'))
  assert.equal(creditInfo({ resetCredits: { availableCount: 2, expiresAt: [E, now + ms] } }, false).color, color)
}

// Standard, rail and lazy timeline share one weekly-only snapshot and tooltip.
subscription = reply(raw)
await fetchQuota()
const config = { locale: 'zh', codexQuotaEnabled: true, codexQuotaSource: 'subscription' }
const card = (wide = true) => ui.CodexPlanBox({ state: { config }, wide, api: { loadCodex: async () => page.mount() } })
assert.match(text(card()), /重置券 ×2/)
assert.doesNotMatch(text(card()), /5h|HKT|private/)
assert.match(text(card(false).props.label), /券到期 .* HKT ×2/)
assert.match(text(card().props.label), /剩余 0\.00%/)
config.sidebarStyle = 'compact'
function timeline() {
  const props = nodes(card()).find(n => n.props.view === 'timeline').props
  const component = page.mount()({ ...props, resolveLocale: () => 'zh' })
  return component.type(component.props)
}
const rows = timeline()
assert.equal(rows.length, 1)
assert.match(text(rows), /Codex 7d已过 \d+% · 重置券 ×2剩余 0\.00%/)
assert.doesNotMatch(text(rows), /5h|HKT|用券截止/)
assert.match(rows[0].props.className, /over/)
assert.equal(nodes(rows).filter(n => n.props['data-cm-credit-count']).length, 2)
assert.equal(nodes(rows).filter(n => n.props.className === 'cm-codex-tick').length, 1)
assert.ok(nodes(rows).every(n => n.type !== 'button' && !n.props.onClick))
for (const availableCount of [0, 1]) {
  subscription = reply({ availableCount })
  await fetchQuota()
  assert.equal(nodes(timeline()).filter(n => n.type === 'svg').length, 0)
  assert.equal(text(timeline()).includes('重置券'), !!availableCount)
  assert.ok(text(card().props.label).includes('重置券 ×' + availableCount))
}

// Two surfaces, one timer. Expiry and reset coincide on the second boundary.
const stopCard = ui.subscribeCodexQuota(() => {}), stopStrip = ui.subscribeCodexQuota(() => {})
subscription = reply({ availableCount: 2, credits: [{ expiresAt: now + 1000 }, { expiresAt: now + 3000 }] }, now + 3000)
await fetchQuota()
for (const delay of [1000, 2000]) {
  assert.deepEqual([...timers.values()], [delay])
  now += delay
  const before = calls.length
  const [fire] = timers.keys()
  timers.delete(fire)
  fire()
  await Promise.all([cache.inFlight, fetchQuota()])
  assert.equal(calls.length, before + 1)
  assert.equal(calls.at(-1)[2].force, true)
}
assert.equal(timers.size, 0, 'stale deadlines never create a refresh loop')
// A provider can keep reporting "reset in 1 second" on every read.
ui.resetCodexQuota(null, async () => ({ ok: true, value: {
  ...native, windows: { weekly: { ...weekly, resetsAt: iso(now + 1000) } },
} }))
await fetchQuota('pi-ai')
assert.deepEqual([...timers.values()], [1000])
now += 1000
const [fireWindow] = timers.keys()
timers.delete(fireWindow)
fireWindow()
await cache.inFlight
assert.deepEqual([...timers.values()], [60_000], 'repeated relative deadlines must not cause a read every second')
const oldRequest = cache.request
await fetchQuota('pi-ai')
assert.notEqual(cache.request, oldRequest, 'manual refresh remains available')
ui.resetCodexQuota({ call: () => subscription })
subscription = reply(raw)
await fetchQuota()
stopCard()
assert.equal(timers.size, 1)
stopStrip()
assert.equal(timers.size, 0)
// The sidebar, footer, strip and settings share one visible clock. A hidden
// tab must not refresh, including at quota boundaries and on failed reads.
const hide = hidden => {
  document.hidden = hidden
  document.dispatchEvent(new Event('visibilitychange'))
}
const minute = async () => {
  now += 60_000
  for (const tick of intervals) tick()
  await cache.inFlight
}
mountHooks = true
const rpc = { call(base, method, args) { calls.push([base, method, args]); return subscription } }
ui.resetCodexQuota(rpc)
hide(true)
const start = calls.length
updates = 0
for (let i = 0; i < 4; i++) ui.useCodexQuota(true, 'subscription')
assert.equal(getEventListeners(document, 'visibilitychange').length, 1)
assert.equal(intervals.size, 0)
assert.equal(cache.inFlight, null)
assert.equal(updates, 0)
subscription = reply(undefined, now + 70_000)
hide(false)
await cache.inFlight
assert.equal(calls.length, start + 1)
assert.equal(calls.at(-1)[2].force, false)
assert.equal(intervals.size, 1)
assert.deepEqual([...timers.values()], [70_000])
updates = 0
await minute()
assert.equal(updates, 4, 'visible countdowns update once per surface')
const [queued] = timers.keys()
hide(true)
assert.equal(timers.size + intervals.size, 0)
updates = 0
for (let i = 0; i < 10; i++) await minute()
queued()
assert.equal(cache.inFlight, null, 'stale boundary callbacks cannot read in the background')
assert.equal(calls.length, start + 1)
assert.equal(updates, 0)
subscription = reply({ availableCount: 1, nextExpiresAt: now + 10_000 })
hide(false)
hide(true)
hide(false)
await cache.inFlight
assert.equal(calls.length, start + 2)
assert.equal(calls.at(-1)[2].force, true, 'a missed reset takes priority over the regular five-minute poll')
assert.equal(intervals.size, 1)
hide(true)
now += 1000
hide(false)
await cache.inFlight
assert.equal(calls.length, start + 2, 'rapid switching with a fresh cache does not read again')
assert.deepEqual([...timers.values()], [9000])
hide(true)
now += 10_000
subscription = { ok: false }
hide(false)
await cache.inFlight
assert.equal(calls.length, start + 3)
assert.equal(calls.at(-1)[2].force, true, 'a missed credit expiry bypasses the five-minute cache')
hide(true)
updates = 0
for (let i = 0; i < 10; i++) await minute()
assert.equal(calls.length, start + 3)
assert.equal(updates, 0)
hide(false)
await cache.inFlight
assert.equal(calls.length, start + 4)
assert.equal(calls.at(-1)[2].force, false)
hide(true)
subscription = reply()
await fetchQuota()
assert.equal(calls.length, start + 5, 'manual refresh still works while hidden')
assert.equal(calls.at(-1)[2].force, true)
assert.equal(timers.size + intervals.size, 0)
hide(false)
assert.equal(calls.length, start + 5)
cleanups.pop()()
assert.equal(intervals.size, 1)
for (const cleanup of cleanups) cleanup()
assert.equal(getEventListeners(document, 'visibilitychange').length, 0)
assert.equal(timers.size + intervals.size, 0)

assert.ok(calls.every(([base, method]) => base === '/api' && method === 'codex-subscription/usage'))
assert.doesNotMatch(source.slice(source.indexOf('function parseResetCredits'), source.indexOf('function codingPlanWindowLabel')), /ledger/i)
console.log('[ok] Codex reset credits: read-only sources, codecs, boundaries, HKT, markers and weekly-only cards')
