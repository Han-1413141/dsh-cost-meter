// A second host changes the selection without calling this host's updateConfig.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import { stateSchema } from '../lib/typert.host.js'

const root = mkdtempSync(join(tmpdir(), 'cm-account-switch-'))
const folder = join(root, 'storages', 'cost-meter')
const file = join(folder, 'ledger.json')
const home = process.env.DSH_HOME, originalFetch = globalThis.fetch
const a = 'account-a1', b = 'account-b2'
const group = { selected: a, displayed: [a, b], accounts: [{ id: a, label: 'Work' }, { id: b, label: 'Personal' }] }
const plan = { enabled: true, display: 'both', refreshMinutes: 15 }
const zai = 'codingPlans.zai', ark = 'codingPlans.volcengine'
const calls = [], cleanups = []
let api, gate
function switchOnDisk(source, selected) {
  const disk = JSON.parse(readFileSync(file, 'utf8'))
  disk.config.queryAccounts[source].selected = selected
  writeFileSync(file, JSON.stringify(disk) + ' '.repeat(calls.length + 1))
}
function checkPair(state, id, expected) {
  stateSchema.parse(state)
  const go = id === 'go'
  const main = go ? state.goQuota : state.codingPlans[id]
  const extra = main.accountQuotas[0]
  const window = go ? 'rolling' : id === 'zai' ? 'fiveHour' : 'monthly'
  const percent = account => id.startsWith('volcengine')
    ? (account === a ? 10 : 40) + (id === 'volcengine' ? 1 : 2)
    : account === a ? 11 : 22
  const other = expected === a ? b : a
  assert.equal(main.accountLabel, expected === a ? 'Work' : 'Personal')
  assert.equal((go ? main : main.windows)[window]?.percent, percent(expected), id + ' selected account')
  assert.equal(extra.accountId, other)
  assert.equal(extra.windows[window]?.percent, percent(other), id + ' extra account')
}

try {
  process.env.DSH_HOME = root
  mkdirSync(folder, { recursive: true })
  writeFileSync(file, JSON.stringify({ version: 1, days: {}, config: {
    locale: 'en', exchangeRateAuto: false, balance: { display: 'off' }, goQuota: plan,
    codingPlans: { zai: plan, volcengine: plan, 'volcengine-agent': plan },
    queryAccounts: { goQuota: group, [zai]: group, [ark]: group },
  } }))
  globalThis.fetch = async (url, init) => {
    const endpoint = new URL(url)
    const second = init.headers.authorization.includes('FIXTURE-B')
    const amount = second ? 22 : 11
    if (endpoint.host === 'open.volcengineapi.com') {
      const agent = endpoint.searchParams.get('Action') === 'GetAFPUsage'
      calls.push(agent ? 'agent' : 'ark')
      return Response.json({ Result: { QuotaUsage: [{ Level: 'monthly', Percent: (second ? 40 : 10) + (agent ? 2 : 1) }] } })
    }
    if (endpoint.pathname === '/inference/go/v1/usage') {
      calls.push('go')
      if (gate && !second) {
        const hold = gate
        gate = null
        hold.start(init.signal)
        await hold.wait
      }
      return Response.json({ usage: { rolling: { percent: amount } } })
    }
    assert.ok(endpoint.pathname.endsWith('/api/monitor/usage/quota/limit'))
    calls.push('zai')
    return Response.json({ data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, percentage: amount }] } })
  }
  apply({
    get: name => name === 'credentials' ? {
      describe: async () => ({ configured: true, source: 'file' }),
      resolve: async ref => ({ value: String(ref).endsWith('ACCOUNT_B2') ? 'FIXTURE-B' : 'FIXTURE-A' }),
    } : undefined,
    provide(name, service) { if (name === 'costMeter') api = service },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose) },
    on: () => () => {}, inject() {}, logger: { info() {}, warn() {}, error() {} },
  })
  const first = await api.getState()
  for (const id of ['go', 'zai', 'volcengine', 'volcengine-agent']) checkPair(first, id, a)
  calls.length = 0
  switchOnDisk(zai, b)
  checkPair(await api.getState(), 'zai', b)
  assert.deepEqual(calls, ['zai', 'zai'], 'unrelated subscriptions keep their cached readings')
  switchOnDisk(ark, b)
  const switched = await api.getState()
  checkPair(switched, 'volcengine', b)
  checkPair(switched, 'volcengine-agent', b)
  assert.deepEqual(calls.slice(2).sort(), ['agent', 'agent', 'ark', 'ark'])

  // Exercise both orders: a second reader adopts B first, or A completes
  // before the original RPC notices the disk change while assembling state.
  for (const concurrentReader of [true, false]) {
    let release, start
    const started = new Promise(resolve => { start = resolve })
    gate = { start, wait: new Promise(resolve => { release = resolve }) }
    const old = api.refreshGoQuota()
    try {
      const signal = await Promise.race([started, old.then(() => assert.fail('Go request did not start'))])
      switchOnDisk('goQuota', b)
      if (concurrentReader) {
        checkPair(await api.getState(), 'go', b)
        assert.equal(signal.aborted, true)
      }
    } finally { release() }
    checkPair((await old).state, 'go', b)
    calls.length = 0
    checkPair(await api.getState(), 'go', b)
    assert.deepEqual(calls, [], 'late response did not reset the new cache')
    switchOnDisk('goQuota', a)
    checkPair(concurrentReader ? await api.getState() : (await api.refreshGoQuota()).state, 'go', a)
  }
  switchOnDisk(zai, a)
  checkPair((await api.refreshCodingPlan('zai')).state, 'zai', a)
  console.log('[ok] cross-host account switches invalidate warm and in-flight Go, Z.ai and shared Volcengine readings')
} finally {
  for (const dispose of cleanups.reverse()) await dispose()
  globalThis.fetch = originalFetch
  if (home === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = home
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
}
