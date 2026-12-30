// Browser fetch response-body lifecycle for Codex adapters and the connect polling branch.
// Uses real WHATWG Response/ReadableStream bodies and local in-process stubs only.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import vm from 'node:vm'

const CODEX_STATUS_PATH = '/plugins/dsh-openai-codex/auth/status'
const CHATGPT_PREFIX = '/api/dsh-chatgpt-subscription/'
const BRIDGE_PATH = '/_dsh/dsh-chatgpt-sub/getCodexBridgeStatus'
const plain = value => JSON.parse(JSON.stringify(value))
const flush = async (turns = 20) => { for (let i = 0; i < turns; i++) await Promise.resolve() }

function trackedResponse({ status = 404, payload = '{"error":"fixture"}', cancelRejects = false, nullBody = false } = {}) {
  let cancels = 0
  const stream = nullBody ? null : new ReadableStream({
    pull(controller) { controller.enqueue(new TextEncoder().encode(payload)); controller.close() },
    cancel(reason) { cancels++; if (cancelRejects) return Promise.reject(new Error('fixture cancel rejected')); void reason },
  })
  const response = new Response(stream, { status })
  return { response, cancels: () => cancels }
}

const win = (usedPercent, windowDurationMins) => ({ usedPercent, windowDurationMins, resetsAt: 1800000000 })
const chatgptPayload = { ok: true, value: { authenticated: true, quota: { state: 'ready', buckets: [{ id: 'codex', windows: [win(40, 300), win(17, 10080)] }] } } }
const bridgePayload = { ok: true, bound: true, routeConfigured: true }
const connectPayload = { status: 'signed-in', usage: { rateLimits: [{ id: 'codex', windows: [{ windowSeconds: 604800, remainingPercent: 75, resetAt: 1800000000 }] }] } }

const ReactStub = {
  createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children } }),
  Fragment: 'fragment',
  useState: init => [typeof init === 'function' ? init() : init, () => {}],
  useEffect() {}, useRef: value => ({ current: value }),
}

function loadCodexChunk(path, fetchImpl) {
  let factory
  vm.runInNewContext(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: { load: value => { factory = value.factory } } },
    fetch: fetchImpl, AbortSignal, Response, ReadableStream, TextEncoder,
    setTimeout: () => 0, clearTimeout() {},
  })
  return factory(name => name === 'react' ? ReactStub : {}, () => ({ managed: false, track() {} }))
}

// Load both the readable fragments and the shipped minified client.ui.js through public slot registration.
async function loadUi(fetchImpl) {
  const dir = new URL('../src/client/', import.meta.url)
  const source = readdirSync(dir).filter(name => name.endsWith('.js')).sort().map(name => readFileSync(new URL(name, dir), 'utf8')).join('')
  const artifact = readFileSync(new URL('../lib/client.ui.js', import.meta.url), 'utf8')
  const cleanups = []
  const results = []
  for (const code of [source, artifact]) {
    let factory, hookCursor = 0
    const hooks = [], pendingEffects = [], intervals = new Map(), entries = new Map(), events = new Map()
    let intervalId = 0, clock = Date.now()
    class Clock extends Date { static now() { return clock } }
    const React = {
      createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children } }),
      Fragment: 'fragment', Component: class {},
      useState(init) {
        const i = hookCursor++
        if (!(i in hooks)) hooks[i] = { value: typeof init === 'function' ? init() : init }
        const slot = hooks[i]
        return [slot.value, value => { slot.value = typeof value === 'function' ? value(slot.value) : value }]
      },
      useRef(init) { const i = hookCursor++; return hooks[i] ??= { current: init } },
      useMemo(fn) { hookCursor++; return fn() },
      useCallback(fn) { hookCursor++; return fn },
      useEffect(effect, deps) {
        const i = hookCursor++, previous = hooks[i]
        if (!previous || !deps || !previous.deps || deps.some((d, j) => !Object.is(d, previous.deps[j]))) {
          hooks[i] = { deps }
          pendingEffects.push(effect)
        }
      },
      useSyncExternalStore(subscribe, getSnapshot) { hookCursor++; return getSnapshot() },
      useContext() { hookCursor++; return null },
    }
    const slots = {
      entries: () => [],
      inject(name, fn) { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose); return dispose },
      register(options, component) {
        const key = options.name + ':' + (options.key ?? options.id)
        entries.set(key, { options, component })
        return () => entries.delete(key)
      },
    }
    const state = { config: { locale: 'zh', codexQuotaEnabled: true, codexQuotaSource: 'connect', codexQuotaSidebar: true, sidebar: true, quotaStrip: { enabled: true } },
      today: {}, month: {}, total: {}, history: [], codingPlans: {} }
    const store = { state, subscribe: () => () => {} }
    const rpc = { getLocalState: async () => ({ ok: true, value: state }), getState: async () => ({ ok: true, value: state }), updateConfig: async () => ({ ok: true, value: state }) }
    vm.runInNewContext(code, {
      window: { __ModuleLoader__: { load: m => { factory = m.factory } }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
        localStorage: { getItem: () => null, setItem() {} } },
      document: { querySelector: () => null, addEventListener() {}, removeEventListener() {}, hidden: false, createElement: () => ({ dataset: {}, style: {} }), head: { appendChild() {} } },
      navigator: { language: 'zh' }, console, AbortSignal, AbortController, crypto: globalThis.crypto, CustomEvent: class {},
      Date: Clock, Promise, Object, Array, JSON, Math, Set, Map, Number, String, Boolean, RegExp, Error, TypeError,
      setTimeout: () => 0, clearTimeout() {},
      setInterval: (fn, ms) => { const id = ++intervalId; intervals.set(id, { fn, ms }); return id },
      clearInterval: id => intervals.delete(id),
      fetch: fetchImpl,
    })
    const context = {
      remote: { $mount: async () => () => {} }, fiber: { uid: 1 }, inject() {},
      get: name => name === 'remote.costMeter' ? rpc : name === 'slots' ? slots : name === 'locale' ? { getSnapshot: () => ({ active: 'zh' }) } : undefined,
      effect(fn) { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose); return dispose },
      on(name, fn) { events.set(name, fn); return () => events.delete(name) },
    }
    const require = name => name === 'react' ? React : { Tooltip: () => null }
    let codexChunk
    require.async = async path => {
      assert.equal(path, './client.codex.js')
      return codexChunk ??= loadCodexChunk(code === source ? '../src/codex/index.js' : '../lib/client.codex.js', fetchImpl)
    }
    const exports = factory(require, () => ({ managed: false, track() {} }))
    await exports.apply(context)
    const footerSlot = entries.get('sidebar.footer.action:cost-meter')?.component
    assert.equal(typeof footerSlot, 'function', 'sidebar footer slot registered')
    const mountFooter = (source = 'connect') => {
      state.config.codexQuotaSource = source
      const inner = footerSlot({ useCost: fn => fn(store), api: {} })
      hookCursor = 0
      inner.type(inner.props)
      for (const effect of pendingEffects.splice(0)) {
        const dispose = effect()
        if (typeof dispose === 'function') cleanups.push(dispose)
      }
      const pollTimers = [...intervals.values()].filter(timer => timer.ms === 60000)
      assert.equal(pollTimers.length, 1, 'connect polling interval registered')
      return {
        quota: () => hooks.find(h => h?.value?.source === 'connect' && h.value.windows)?.value,
        async tick(count = 1) {
          for (let i = 0; i < count; i++) {
            clock += 61_000
            for (const timer of [...intervals.values()]) if (timer.ms === 60000) timer.fn()
            await flush()
          }
        },
      }
    }
    results.push({ mountFooter })
  }
  return { modes: results, dispose() { for (const fn of cleanups.splice(0).reverse()) { try { fn() } catch {} } } }
}

const cases = []
const testCase = (name, fn) => cases.push([name, fn])

for (const path of ['../src/codex/index.js', '../lib/client.codex.js']) {
  testCase(`${path}: readChatgptQuota non-2xx cancels body for status/refresh and preserves null return`, async () => {
    for (const force of [false, true]) {
      for (const status of [404, 401, 500]) {
        const tracked = trackedResponse({ status })
        const urls = []
        const page = loadCodexChunk(path, async (url, options) => {
          urls.push({ url, method: options.method ?? 'GET' })
          return tracked.response
        })
        const meta = {}
        assert.equal(await page.readChatgptQuota(force, meta), null)
        assert.equal(tracked.cancels(), 1, `${status} body cancelled once`)
        assert.equal(tracked.response.bodyUsed, true)
        assert.deepEqual(plain(meta), {}, 'meta unchanged on non-2xx')
        assert.deepEqual(urls, [{ url: CHATGPT_PREFIX + (force ? 'quota/refresh' : 'status'), method: force ? 'POST' : 'GET' }])
      }
    }
  })

  testCase(`${path}: readChatgptSubQuota non-2xx cancels body and never reads bound quota`, async () => {
    for (const status of [404, 401, 500]) {
      const tracked = trackedResponse({ status })
      let hostReads = 0
      const page = loadCodexChunk(path, async url => {
        assert.equal(url, BRIDGE_PATH)
        return tracked.response
      })
      assert.equal(await page.readChatgptSubQuota(async () => { hostReads++; return { ok: true, value: {} } }), null)
      assert.equal(tracked.cancels(), 1)
      assert.equal(hostReads, 0)
    }
  })

  testCase(`${path}: 200 paths consume JSON normally without cancelling body`, async () => {
    const chat = trackedResponse({ status: 200, payload: JSON.stringify(chatgptPayload) })
    const page = loadCodexChunk(path, async () => chat.response)
    assert.deepEqual(plain(await page.readChatgptQuota()), {
      five: { percent: 40, resetsAt: new Date(1800000000000).toISOString() },
      weekly: { percent: 17, resetsAt: new Date(1800000000000).toISOString() },
    })
    assert.equal(chat.cancels(), 0)
    assert.equal(chat.response.bodyUsed, true)

    const bridge = trackedResponse({ status: 200, payload: JSON.stringify(bridgePayload) })
    const quotaValue = { status: 'ok', message: '', windows: { weekly: { percent: 14, resetsAt: '' } } }
    let hostReads = 0
    const sub = loadCodexChunk(path, async () => bridge.response)
    assert.deepEqual(plain(await sub.readChatgptSubQuota(async () => { hostReads++; return { ok: true, value: quotaValue } })), quotaValue)
    assert.equal(bridge.cancels(), 0)
    assert.equal(hostReads, 1)

    const signedOut = trackedResponse({ status: 200, payload: JSON.stringify({ ok: true, value: { authenticated: false } }) })
    assert.equal(await loadCodexChunk(path, async () => signedOut.response).readChatgptQuota(), null)
    assert.equal(signedOut.cancels(), 0, '200 logical miss already consumed by json()')
  })

  testCase(`${path}: defensive mocks, null body, rejecting cancel, text fallback and 30 consecutive failures`, async () => {
    // Bare mocks with neither body nor text must never throw.
    assert.equal(await loadCodexChunk(path, async () => ({ ok: false, status: 404 })).readChatgptQuota(), null)
    assert.equal(await loadCodexChunk(path, async () => ({ ok: false, status: 401 })).readChatgptSubQuota(async () => { throw Error('must not run') }), null)
    // Non-2xx with null body.
    assert.equal(await loadCodexChunk(path, async () => trackedResponse({ status: 500, nullBody: true }).response).readChatgptQuota(), null)

    // Fallback to response.text() when body.cancel is unavailable.
    let textReads = 0
    assert.equal(await loadCodexChunk(path, async () => ({ ok: false, text: async () => { textReads++; return 'err' } })).readChatgptQuota(), null)
    assert.equal(textReads, 1)

    // Rejected cancel must be swallowed and keep returning null.
    const rejecting = trackedResponse({ status: 404, cancelRejects: true })
    assert.equal(await loadCodexChunk(path, async () => rejecting.response).readChatgptQuota(), null)
    assert.equal(rejecting.cancels(), 1)

    // 30 consecutive non-2xx polls each cancel their own body and keep degrading.
    const tracked = []
    const page = loadCodexChunk(path, async () => {
      const item = trackedResponse({ status: 503 })
      tracked.push(item)
      return item.response
    })
    for (let i = 0; i < 30; i++) {
      assert.equal(await page.readChatgptQuota(false), null)
      assert.equal(tracked[i].cancels(), 1)
    }
    assert.equal(tracked.length, 30)
  })
}

testCase('connect branch (src + lib/client.ui.js): non-2xx mount and 30 interval polls cancel every body', async () => {
  const tracked = [], urls = []
  const ui = await loadUi(async url => {
    urls.push(url)
    const item = trackedResponse({ status: 404 })
    tracked.push(item)
    return item.response
  })
  try {
    for (const mode of ui.modes) {
      const before = tracked.length
      const mounted = mode.mountFooter('connect')
      await flush()
      await mounted.tick(30)
      const batch = tracked.slice(before)
      assert.equal(batch.length, 31, '1 initial mount read + 30 interval polls')
      for (const item of batch) assert.equal(item.cancels(), 1, 'every non-2xx poll body cancelled')
      assert.ok(urls.slice(before).every(url => url === CODEX_STATUS_PATH), 'only connect status endpoint queried')
    }
  } finally { ui.dispose() }
})

testCase('connect branch (src + lib/client.ui.js): statuses 401/500, rejecting cancel, null body and bare mock keep polling alive', async () => {
  for (const make of [
    () => trackedResponse({ status: 401 }),
    () => trackedResponse({ status: 500, cancelRejects: true }),
    () => trackedResponse({ status: 502, nullBody: true }),
  ]) {
    const tracked = []
    const ui = await loadUi(async () => {
      const item = make()
      tracked.push(item)
      return item.response
    })
    try {
      for (const mode of ui.modes) {
        const before = tracked.length
        const mounted = mode.mountFooter('connect')
        await flush()
        await mounted.tick(2)
        assert.equal(tracked.length - before, 3, 'poll loop kept issuing requests after non-2xx/cancel failure')
      }
      for (const item of tracked) assert.equal(item.cancels(), item.response.body === null ? 0 : 1)
    } finally { ui.dispose() }
  }

  for (const fetchImpl of [
    async () => ({ ok: false, status: 404 }),
    async () => ({ ok: false, status: 500, text: async () => 'fallback text' }),
  ]) {
    let calls = 0
    const ui = await loadUi(async (...args) => { calls++; return fetchImpl(...args) })
    try {
      for (const mode of ui.modes) {
        const mounted = mode.mountFooter('connect')
        await flush()
        await mounted.tick(2)
      }
      assert.equal(calls, 6, 'bare/text mocks complete 3 reads per mode without throwing')
    } finally { ui.dispose() }
  }
})

testCase('connect branch (src + lib/client.ui.js): 200 signed-in consumes JSON without cancel and 200 signed-out keeps degrading', async () => {
  for (const [payload, signedIn] of [[connectPayload, true], [{ status: 'signed-out' }, false]]) {
    const tracked = []
    const ui = await loadUi(async () => {
      const item = trackedResponse({ status: 200, payload: JSON.stringify(payload) })
      tracked.push(item)
      return item.response
    })
    try {
      for (const mode of ui.modes) {
        const before = tracked.length
        const mounted = mode.mountFooter('connect')
        await flush()
        assert.equal(mounted.quota()?.status, signedIn ? 'ok' : 'unavailable')
        if (signedIn) assert.equal(mounted.quota().windows.weekly.percent, 25)
        await mounted.tick(1)
        assert.equal(tracked.length - before, signedIn ? 1 : 2, 'cache signed-in results and retry signed-out reads')
        for (const item of tracked.slice(before)) {
          assert.equal(item.cancels(), 0, 'successful response uses json()')
          assert.equal(item.response.bodyUsed, true)
        }
      }
    } finally { ui.dispose() }
  }
})

let passed = 0, failed = 0
for (const [name, fn] of cases) {
  try {
    await fn()
    passed++
    console.log(`[ok] ${name}`)
  } catch (error) {
    failed++
    console.error(`[fail] ${name}\n${error?.stack ?? error}`)
  }
}
console.log(`[summary] client response body lifecycle: ${passed} passed, ${failed} failed, 0 skipped (${cases.length} cases)`)
assert.equal(failed, 0, `${failed} client response body lifecycle case(s) failed`)
