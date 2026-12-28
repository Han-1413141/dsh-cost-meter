// #226: Host has a saved settings preference, while the active browser locale is optional.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { supportedLocale, hostLocaleOf, localeOf, invalidateHostLocale, forgetHostLocale, HOST_LOCALE_MAX_AGE_MS } from '../lib/locale.js'
import { apply } from '../lib/index.js'
import { billingExportQuerySchema, stateSchema } from '../lib/typert.host.js'
import { UI_LOCALES } from '../lib/ui-locales.js'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { conversationRows } from '../lib/session-tree.js'

for (const [input, expected] of [
  ['zh', 'zh'], ['ZH-CN', 'zh'], ['zh-Hans-HK', 'zh'], ['zh-Hant', 'zh-TW'], ['ZH_hant_TW', 'zh-TW'],
  ['zh_HK', 'zh-TW'], ['zh-MO', 'zh-TW'], ['en_US', 'en'], ['en-GB', 'en'], ['fr', 'fr'], ['es-419', 'es'],
  [' RU_ru ', 'ru'], ['iw-IL', 'he'], ['in_ID', 'id'], ['auto', null], [null, null], [42, null],
]) assert.equal(supportedLocale(input), expected)
const baseline = sanitizeConfig({ locale: 'auto' })
for (const code of Object.keys(UI_LOCALES)) {
  assert.equal(supportedLocale(code), code)
  assert.equal(sanitizeConfig({ locale: code }).locale, code)
  assert.equal(localeOf({ locale: code }), code === 'zh' ? 'zh' : 'en')
  const { config, errors } = applyConfigPatch(baseline, { locale: code })
  assert.deepEqual(errors, [])
  assert.equal(config.locale, code)
  assert.deepEqual(config.prices, baseline.prices)
  assert.deepEqual(config.gatewayQuotas, baseline.gatewayQuotas)
  assert.equal(billingExportQuerySchema.parse({ locale: code }).locale, code)
}
for (const invalid of ['xx', 'constructor', '__proto__', 'toString', 'ru--RU', ['ru'], {}]) {
  assert.equal(supportedLocale(invalid), null)
  assert.equal(sanitizeConfig({ locale: invalid }).locale, 'auto')
  const result = applyConfigPatch(baseline, { locale: invalid, decimals: 5 })
  assert.ok(result.errors.length)
  assert.equal(result.config, baseline)
}
assert.equal(hostLocaleOf({ get: name => name === 'settings' ? { get: () => ({ preference: 'zh-HK' }) } : undefined }), 'zh-TW')
assert.equal(hostLocaleOf(null), null)
assert.equal(hostLocaleOf({ get: () => { throw Error('unsupported service') } }), null)
let preference = 'zh', active, describeCalls = 0
const ctx = { get: name => name === 'locale' ? active : name === 'settings' ? {
  describe: options => { describeCalls++; assert.deepEqual(options, { redactSecrets: true }); return [{ ns: 'other', value: { preference: 'en' } }, { ns: 'locale', value: { preference } }] },
} : undefined }
assert.equal(localeOf({ locale: 'auto' }, ctx), 'zh')
assert.equal(localeOf({ locale: 'en' }, ctx), 'en')
preference = 'en'; invalidateHostLocale(ctx)
assert.equal(localeOf({ locale: 'zh' }, ctx), 'zh')
assert.equal(localeOf({ locale: 'auto' }, ctx), 'en')
active = { getSnapshot: () => ({ active: 'zh-CN' }) }
assert.equal(hostLocaleOf(ctx), 'zh')
active = { getSnapshot: () => ({ active: 'fr' }) }
assert.equal(hostLocaleOf(ctx), 'fr')
const background = [{ id: 'run', origin: 'subagent', parentSession: 'mnemon-review-owner-v1-001' }]
const days = { '2026-10-20': { sessions: [{ id: 'run', cost: 1, calls: 1 }] } }
const title = config => conversationRows(days, background, false, new Map(), config, undefined, ctx)[0].title
assert.equal(title({ locale: 'auto' }), 'Mnemon idle review')
assert.equal(title({ locale: 'zh' }), 'Mnemon 空闲复盘')
assert.equal(title({ locale: 'ru', backgroundTaskRules: 'mnemon-review-owner-v1-=Моя задача' }), 'Моя задача')
const cached = { get: name => name === 'settings' ? { describe() {
  describeCalls++
  return [{ ns: 'locale', value: { preference: 'ru' } }]
} } : undefined }
assert.equal(hostLocaleOf(cached), 'ru')
invalidateHostLocale(cached)
const count = describeCalls
assert.equal(conversationRows(days, background, false, new Map(), baseline, undefined, cached)[0].title, 'Mnemon idle review')
assert.equal(describeCalls, count, 'task titles never serialize settings, even after invalidation')
active = { getSnapshot: () => ({ active: 'xx' }) }
assert.equal(hostLocaleOf(ctx), 'en', 'unsupported optional face falls through to saved supported preference')
active = undefined; preference = undefined; invalidateHostLocale(ctx)
assert.equal(hostLocaleOf(ctx), null)
assert.equal(localeOf({ locale: 'auto' }, ctx), 'zh', 'unobservable browser/native preference retains the Host compatibility fallback')

let recursiveReads = 0
const reentrant = { get: name => name === 'settings' ? { describe: () => {
  recursiveReads++
  assert.equal(invalidateHostLocale(reentrant), false)
  hostLocaleOf(reentrant)
  return [{ ns: 'locale', value: { preference: 'en' } }]
} } : undefined }
assert.equal(hostLocaleOf(reentrant), 'en')
assert.equal(recursiveReads, 1)
for (let i = 0; i < 1000; i++) assert.equal(hostLocaleOf(reentrant), 'en')
assert.equal(recursiveReads, 1)
forgetHostLocale(reentrant); assert.equal(hostLocaleOf(reentrant), 'en'); assert.equal(recursiveReads, 2)

const work = mkdtempSync(join(tmpdir(), 'cm-host-locale-'))
const names = ['DSH_HOME', 'DEEPSEEK_API_KEY', 'DSH_DEEPSEEK_API_KEY', 'DEEPSEEK_BALANCE_API_KEY', 'OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY', 'GO_API_KEY']
const saved = Object.fromEntries(names.map(name => [name, process.env[name]]))
const originalFetch = globalThis.fetch
const effects = [], events = new Map()
let service
try {
  for (const name of names) delete process.env[name]
  process.env.DSH_HOME = work
  const file = join(work, 'storages', 'cost-meter', 'ledger.json')
  mkdirSync(join(work, 'storages', 'cost-meter'), { recursive: true })
  writeFileSync(file, JSON.stringify({ version: 1, days: {}, config: { locale: 'auto', goQuota: { enabled: true }, balance: { display: 'off' } } }))
  globalThis.fetch = async () => { throw Error('locale regression must not access the network') }
  preference = 'zh'
  apply({ ...ctx,
    provide: (name, value) => { if (name === 'costMeter') service = value },
    on: (name, fn) => { if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn); return () => events.get(name)?.delete(fn) },
    effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') effects.push(cleanup) }, inject() {},
  })
  const emit = name => { for (const fn of events.get(name) ?? []) fn('locale') }
  let state = await service.getState()
  assert.equal(state.meta.locale, 'zh')
  assert.equal(state.config.locale, 'auto')
  assert.match(state.goQuota.message, /未找到/)
  stateSchema.parse(JSON.parse(JSON.stringify(state)))
  assert.match((await service.refreshBalance()).message, /关闭/)
  const beforeReads = describeCalls
  for (let i = 0; i < 200; i++) await service.getSessionCost('no-session')
  assert.equal(describeCalls, beforeReads, 'unchanged service calls reuse the parsed fallback language')
  // No explicit refresh: a language event must invalidate the soft cached missing-key message.
  preference = 'en'; emit('settings/document-updated')
  state = await service.getState()
  assert.equal(state.meta.locale, 'en')
  assert.match(state.goQuota.message, /key/i)
  assert.doesNotMatch(state.goQuota.message, /未找到/)
  assert.match((await service.refreshBalance()).message, /off/i)
  state = await service.updateConfig({ locale: 'zh' })
  assert.match(state.goQuota.message, /未找到/)
  assert.equal(state.config.locale, 'zh')
  assert.equal(state.meta.locale, 'en', 'shared preference remains independent of explicit plugin override')
  await assert.rejects(service.updateConfig({ locale: 'en', decimals: -1 }), /rejected/i)
  await assert.rejects(service.updateConfig({ locale: 'zh', decimals: -1 }), /配置/)
  preference = 'ru-RU'; emit('settings/document-updated')
  state = await service.updateConfig({ locale: 'auto' })
  assert.equal(state.meta.locale, 'ru')
  assert.equal(state.config.locale, 'auto')
  assert.match(state.goQuota.message, /key/i)
  await assert.rejects(service.updateConfig({ decimals: -1 }), /rejected.*decimals must/i)
  stateSchema.parse(JSON.parse(JSON.stringify(state)))
  active = { getSnapshot: () => ({ active: 'zh_Hant_HK' }) }; emit('locale/change')
  state = await service.updateConfig({ locale: 'RU_ru' })
  assert.equal(state.config.locale, 'ru')
  assert.equal(state.meta.locale, 'zh-TW')
  assert.match((await service.refreshBalance()).message, /off/i)
  stateSchema.parse(JSON.parse(JSON.stringify(state)))
  await assert.rejects(service.updateConfig({ locale: '__proto__' }), /rejected.*locale must/i)
  assert.equal((await service.getState()).config.locale, 'ru')
  active = undefined; emit('locale/change')
  await service.updateConfig({ locale: 'auto' })
  // Hosts lacking events refresh the fallback on the next RPC after the bounded cache age.
  const realNow = Date.now
  let clockOffset = HOST_LOCALE_MAX_AGE_MS + 1
  Date.now = () => realNow() + clockOffset
  preference = 'zh'
  try {
  state = await service.getState()
  assert.match(state.goQuota.message, /未找到/)
  preference = undefined; clockOffset += HOST_LOCALE_MAX_AGE_MS + 1
  state = await service.getState()
  assert.equal(Object.hasOwn(state.meta, 'locale'), false, 'missing preference is omitted, not fabricated')
  stateSchema.parse(JSON.parse(JSON.stringify(state)))
  } finally { Date.now = realNow }
  for (const dispose of effects.splice(0).reverse()) await dispose()
  assert.equal(JSON.parse(readFileSync(file)).config.locale, 'auto', 'resolved locale never replaces persisted auto')
  console.log('[ok] #226 Host locale preferences, live cached errors, explicit overrides, optional codec metadata and cleanup')
} finally {
  for (const dispose of effects.splice(0).reverse()) await dispose()
  globalThis.fetch = originalFetch
  for (const name of names) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]
  rmSync(work, { recursive: true, force: true })
}
