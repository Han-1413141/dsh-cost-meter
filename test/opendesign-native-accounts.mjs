// Native multi-account OpenDesign: each saved Control Key must query only its
// own active workspace, whether it is the selected account or an extra card.
// The host service runs for real; credentials and HTTP responses are synthetic.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { apply } from '../lib/index.js'
import { stateSchema } from '../lib/typert.host.js'
import { Ledger } from '../lib/store.js'
import { commitBeforeReply } from './fixtures/delayed-ledger-reply.mjs'

const root = mkdtempSync(join(tmpdir(), 'cm-opendesign-native-accounts-'))
const envNames = ['DSH_HOME', 'USERPROFILE', 'HOME', 'XDG_CONFIG_HOME', 'OPENDESIGN_CONTROL_KEY', 'VELA_CONTROL_KEY', 'OPENDESIGN_COOKIE']
const savedEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]))
const originalFetch = globalThis.fetch
const originalOpen = Ledger.open
const disposers = [], requests = [], secrets = new Map()
const defaultKey = 'SYNTHETIC_OD_DEFAULT_CONTROL_KEY', namedKey = 'SYNTHETIC_OD_NAMED_CONTROL_KEY'
const namedId = 'acct-open-design-2'
const namedSlot = 'DSH_COST_METER_ACCOUNT_CODINGPLANS_OPENDESIGN_' + namedId.toUpperCase().replaceAll('-', '_')
const defaultWorkspace = 'ws-default-owned', namedWorkspace = 'ws-named-owned'
const accounts = new Map([
  [defaultKey, { workspace: defaultWorkspace, used: '25', balance: '12.5000' }],
  [namedKey, { workspace: namedWorkspace, used: '40', balance: '3.4500' }],
])
const api = 'https://amr-api.open-design.ai/api/v1'
const currentUrl = api + '/workspaces/current'
const group = { selected: 'default', accounts: [{ id: namedId, label: 'OpenDesign 2' }], displayed: ['default', namedId] }
let service, duringWallet
const tick = () => new Promise(done => setImmediate(done))
try {
  for (const name of envNames) delete process.env[name]
  process.env.DSH_HOME = process.env.USERPROFILE = process.env.HOME = root
  process.env.XDG_CONFIG_HOME = join(root, 'config')
  const storage = join(root, 'storages', 'cost-meter'), path = join(storage, 'ledger.json')
  mkdirSync(storage, { recursive: true })
  writeFileSync(path, JSON.stringify({ version: 1, days: {}, config: { locale: 'en', balance: { display: 'off' }, goQuota: { enabled: false } } }))
  globalThis.fetch = async (url, init) => {
    const target = String(url)
    assert.equal(init.method, 'GET'); assert.equal(init.redirect, 'error'); assert.equal(init.headers.cookie, undefined)
    const key = init.headers.authorization?.slice('Bearer '.length), account = accounts.get(key)
    assert.ok(account, 'each request uses the control key saved for that account')
    if (target === currentUrl) {
      assert.equal(init.headers['x-vela-workspace-id'], undefined, 'discovery is not scoped to a guessed workspace')
      requests.push({ route: 'current', key })
      return Response.json({ activeWorkspaceId: account.workspace })
    }
    const match = target.match(/^https:\/\/amr-api\.open-design\.ai\/api\/v1\/workspaces\/([^/]+)\/(billing\/preflight|wallet\/balance)$/)
    assert.ok(match, 'unexpected endpoint: ' + target)
    const [, workspaceId, route] = match
    assert.equal(init.headers['x-vela-workspace-id'], workspaceId)
    requests.push({ route, key, workspaceId })
    if (workspaceId !== account.workspace) return new Response('wrong account workspace', { status: 403 })
    if (route === 'wallet/balance') duringWallet?.()
    const member = 'member-' + workspaceId
    if (route === 'wallet/balance') return Response.json({ billingScopeVersion: 2, workspaceId, workspaceMemberId: member, balanceUsd: account.balance })
    return Response.json({
      schemaVersion: 1, workspaceId, workspaceMemberId: member, balanceUsd: account.balance,
      codingPlan: { workspaceId, eligible: true, tier: 'go', windows: [
        { policyId: 'five', durationSeconds: 18000, usedCredits: account.used, remainingCredits: String(100 - Number(account.used)), limitCredits: '100', resetsAt: null },
        { policyId: 'week', durationSeconds: 604800, usedCredits: '10', remainingCredits: '90', limitCredits: '100', resetsAt: null },
      ] },
    })
  }
  const ledger = Ledger.open()
  Ledger.open = () => ledger
  apply({
    get: name => name === 'credentials' ? {
      resolve: async ref => secrets.has(String(ref)) ? { value: secrets.get(String(ref)) } : undefined,
      describe: async ref => ({ configured: secrets.has(String(ref)), source: 'file', writable: true }),
    } : undefined,
    provide: (name, value) => { if (name === 'costMeter') service = value },
    on: () => () => {}, inject() {}, logger: { info() {}, warn() {}, error() {}, debug() {} },
    effect: (fn, label) => {
      const cleanup = fn()
      if (label === 'cost-meter: backfill timer' || label === 'cost-meter: openrouter refresh timer') cleanup?.()
      else if (typeof cleanup === 'function') disposers.push(cleanup)
    },
  })
  Ledger.open = originalOpen
  secrets.set('OPENDESIGN_CONTROL_KEY', defaultKey)
  secrets.set(namedSlot, namedKey)
  await service.updateConfig({
    codingPlans: { opendesign: { enabled: true, display: 'both', workspaceId: defaultWorkspace } },
    queryAccounts: { 'codingPlans.opendesign': group },
  })
  const readPlan = async () => {
    for (let i = 0; i < 100; i++) {
      const state = await service.getState()
      stateSchema.parse(state)
      const plan = state.codingPlans.opendesign
      if (plan.status !== 'loading' && (plan.accountQuotas ?? []).every(row => row.status !== 'loading')) return { state, plan }
      await tick()
    }
    throw Error('OpenDesign cards did not settle')
  }

  // Default selected: the named account is an extra native card. Its own key must
  // discover ws-named-owned instead of borrowing ws-default-owned or failing blank.
  let { state, plan } = await readPlan()
  assert.equal(plan.status, 'ok', plan.message)
  assert.equal(plan.windows.fiveHour.percent, 25)
  assert.equal(plan.windows.balance.text, '$12.5000')
  let extra = plan.accountQuotas.find(row => row.accountId === namedId)
  assert.equal(extra?.status, 'ok', extra?.message ?? 'named native card missing')
  assert.equal(extra.windows.fiveHour.percent, 40)
  assert.equal(extra.windows.balance.text, '$3.4500')
  assert.ok(requests.some(row => row.route === 'current' && row.key === namedKey))
  assert.ok(requests.some(row => row.workspaceId === namedWorkspace && row.key === namedKey))
  assert.equal(requests.some(row => row.key === namedKey && row.workspaceId === defaultWorkspace), false, 'named key is never sent to the default workspace')
  assert.equal(requests.some(row => row.route === 'current' && row.key === defaultKey), false, 'an explicit default workspace is still honored')

  // Named selected: it becomes the primary card and the default account becomes
  // the extra card. Both must resolve independently in this direction as well.
  requests.length = 0
  await service.updateConfig({ queryAccounts: { 'codingPlans.opendesign': { ...group, selected: namedId } } })
  ;({ state, plan } = await readPlan())
  assert.equal(plan.status, 'ok', plan.message)
  assert.equal(plan.windows.fiveHour.percent, 40)
  assert.equal(plan.windows.balance.text, '$3.4500')
  extra = plan.accountQuotas.find(row => row.accountId === 'default')
  assert.equal(extra?.status, 'ok', extra?.message ?? 'default native card missing')
  assert.equal(extra.windows.fiveHour.percent, 25)
  assert.equal(extra.windows.balance.text, '$12.5000')
  assert.ok(requests.some(row => row.route === 'current' && row.key === namedKey))
  assert.ok(!requests.some(row => row.route === 'current' && row.key === defaultKey), 'the default extra card keeps the explicit workspace')
  for (const row of ['billing/preflight', 'wallet/balance']) {
    for (const key of [defaultKey, namedKey]) assert.ok(requests.some(request => request.route === row && request.key === key), row + ' uses each account key')
  }
  assert.equal(requests.some(row => (row.key === defaultKey && row.workspaceId === namedWorkspace) || (row.key === namedKey && row.workspaceId === defaultWorkspace)), false, 'neither account is queried in the other workspace')
  assert.equal(state.config.codingPlans.opendesign.workspaceId, defaultWorkspace, 'the shared workspace setting stays attached to the default account')
  for (const value of [defaultKey, namedKey]) assert.ok(!JSON.stringify(state).includes(value), 'no key reaches the client snapshot')

  // A sibling switches accounts before the writer's acknowledgement arrives.
  // The first snapshot must already contain the new account and both cards.
  await commitBeforeReply(ledger)
  const disk = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(disk.config.queryAccounts['codingPlans.opendesign'].selected, namedId)
  disk.config.queryAccounts['codingPlans.opendesign'].selected = 'default'
  writeFileSync(path, JSON.stringify(disk))
  assert.ok(ledger.backgroundWrite)
  ;({ state, plan } = await readPlan())
  assert.equal(state.config.queryAccounts['codingPlans.opendesign'].selected, 'default')
  assert.equal(ledger.backgroundWrite, null)
  assert.equal(plan.status, 'ok', plan.message)
  assert.equal(plan.windows.fiveHour.percent, 25)
  assert.equal(plan.accountQuotas.find(row => row.accountId === namedId)?.windows.fiveHour.percent, 40)

  // Changing only the default workspace must invalidate an otherwise warm card too.
  const nextWorkspace = 'ws-default-new'
  accounts.set(defaultKey, { workspace: nextWorkspace, used: '65', balance: '7.2500' })
  disk.config.codingPlans.opendesign.workspaceId = nextWorkspace
  writeFileSync(path, JSON.stringify(disk))
  const refreshed = await service.getOpenDesignState()
  assert.equal(refreshed.codingPlans.opendesign.workspaceId, nextWorkspace)
  assert.equal(refreshed.codingPlans.opendesign.windows.fiveHour.percent, 65)
  assert.equal(refreshed.codingPlans.opendesign.windows.balance.text, '$7.2500')

  // The selection may also change between the initial refresh and snapshot assembly.
  duringWallet = () => {
    duringWallet = null
    disk.config.queryAccounts['codingPlans.opendesign'].selected = namedId
    writeFileSync(path, JSON.stringify(disk))
  }
  const switched = (await service.refreshCodingPlan('opendesign')).state
  assert.equal(switched.config.queryAccounts['codingPlans.opendesign'].selected, namedId)
  assert.equal(switched.codingPlans.opendesign.windows.fiveHour?.percent, 40, 'a mid-query switch returns a complete card for the new account')
  assert.equal(switched.codingPlans.opendesign.accountQuotas.find(row => row.accountId === 'default')?.windows.fiveHour.percent, 65)

  // A busy writer must not let an explicit refresh query the old account
  // while the peer's switch is waiting for reconciliation.
  const writer = ledger.startWrite
  let attempts = 0
  ledger.startWrite = (_payload, receive) => {
    attempts++
    return { wait: () => false, promise: Promise.resolve().then(() => receive({ error: { code: 'EBUSY' } })) }
  }
  ledger.scheduleWrite()
  await ledger.flushAsync()
  disk.config.queryAccounts['codingPlans.opendesign'].selected = 'default'
  writeFileSync(path, JSON.stringify(disk))
  const requestCount = requests.length
  const retry = await service.refreshCodingPlan('opendesign')
  assert.equal(retry.ok, false)
  assert.match(retry.message, /try again/i)
  await assert.rejects(service.getOpenDesignState(), { code: 'EBUSY' })
  await assert.rejects(service.getState(), { code: 'EBUSY' })
  await assert.rejects(service.getBillingExport({ format: 'json' }), { code: 'EBUSY' })
  assert.equal(requests.length, requestCount, 'no stale quota queries while the merge is pending')
  assert.equal(attempts, 1, 'reads leave the retry deadline intact')
  ledger.startWrite = writer
  await ledger.flushAsync()
  const recovered = await service.getOpenDesignState()
  assert.equal(recovered.config.queryAccounts['codingPlans.opendesign'].selected, 'default')
  assert.equal(recovered.codingPlans.opendesign.windows.fiveHour.percent, 65)
} finally {
  Ledger.open = originalOpen
  globalThis.fetch = originalFetch
  for (const [name, value] of Object.entries(savedEnv)) value === undefined ? delete process.env[name] : process.env[name] = value
  for (const cleanup of disposers.reverse()) { try { await cleanup() } catch {} }
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] OpenDesign native accounts: each Control Key resolves and queries only its own workspace, as selected primary or extra card, without overwriting the default workspace setting')
