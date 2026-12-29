import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { TYPERT } from '../lib/typert.host.js'

// Capture what the shipped (minified) client actually mounts, before UI activation.
// No source rewriting: this also catches a forgotten client rebuild.
let factory, contribution
vm.runInNewContext(readFileSync(new URL('../lib/client.ui.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: module => { factory = module.factory } } },
  navigator: { language: 'en' },
})
const client = factory(() => ({}))
const captured = new Error('contribution captured')
await assert.rejects(client.apply({ remote: { $mount: async value => { contribution = value; throw captured } } }), error => error === captured)
let chunkFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.statistics.js', import.meta.url), 'utf8'), {
  setTimeout, clearTimeout,
  window: { __ModuleLoader__: { load: module => { chunkFactory = module.factory } } },
})
const statistics = chunkFactory(() => ({}))
let lazyContribution
await assert.rejects(statistics.mount({ get: () => ({ $mount: async value => { lazyContribution = value; throw captured } }) }), error => error === captured)
contribution.descriptors.push(...lazyContribution.descriptors)
let catalogFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.openrouter.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: module => { catalogFactory = module.factory } } },
})
contribution.descriptors.push(...catalogFactory(() => ({})).CONTRIBUTION.descriptors)
let pricingFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.pricing.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { pricingFactory = value.factory } } },
})
contribution.descriptors.push(...pricingFactory(() => ({})).CONTRIBUTION.descriptors)
let commandCodeFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.commandcode.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: module => { commandCodeFactory = module.factory } } },
})
contribution.descriptors.push(...commandCodeFactory(() => ({})).CONTRIBUTION.descriptors)
let modelFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.quota-models.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: module => { modelFactory = module.factory } } },
})
contribution.descriptors.push(...modelFactory(() => ({})).CONTRIBUTION.descriptors)
let superGrokFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.supergrok-auth.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { superGrokFactory = value.factory } } },
})
contribution.descriptors.push(...superGrokFactory(() => ({})).CONTRIBUTION.descriptors)
export const CLIENT_CONTRIBUTION = contribution
let listFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.session-list.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { listFactory = value.factory } } },
})
contribution.descriptors.push(...listFactory(() => ({})).CONTRIBUTION.descriptors)

for (const [face, descriptors] of [['host', TYPERT.invocations], ['client', contribution.descriptors]]) {
  assert.ok(descriptors.length > 0)
  for (const descriptor of descriptors) {
    for (const codec of [descriptor.result, ...descriptor.parameters.map(parameter => parameter.codec)]) {
      assert.equal(codec.mode, 'strict', `${face}/${descriptor.method}`)
      assert.ok(codec.typeSymbol.startsWith('dsh-cost-meter#'))
      assert.equal(typeof codec.create, 'function', `${face}/${descriptor.method} needs create()`)
      assert.equal(codec.create(), codec.schema, 'both host generations use the same parser')
      assert.equal(typeof codec.create().parse, 'function')
    }
  }
  const scnetAction = descriptors.find(item => item.method === 'scnetConsole').parameters[0].codec.create()
  const choice = descriptors.find(item => item.method === 'resolveBalancePricing').parameters[0].codec.create()
  const sync = { currency: 'CNY', preference: 'USD', pricesRev: 'rev', sync: true }
  assert.deepEqual(choice.parse(sync), sync)
  for (const invalid of [{ currency: 'EUR' }, { preference: '' }, { pricesRev: 4 }, { sync: 'yes' }, { unknown: 1 }]) {
    assert.throws(() => choice.parse({ ...sync, ...invalid }))
  }
  const projects = descriptors.find(item => item.method === 'deepseekProjects')
  assert.equal(projects.parameters.length, 0)
  assert.deepEqual(projects.result.create().parse({ status: 'local' }), { status: 'local' })
  for (const action of ['status', 'login', 'cancel', 'disconnect']) assert.equal(scnetAction.parse(action), action)
  for (const unknown of ['refresh', {}, 'https://example.invalid/', undefined]) assert.throws(() => scnetAction.parse(unknown))
  const index = descriptors.find(item => item.method === 'refreshCustomBalance').parameters[0]
  assert.equal(index.acceptsUndefined, true)
  assert.equal(index.codec.create().parse(0), 0)
  assert.equal(index.codec.create().parse(7), 7)
  for (const invalid of [-1, 8, 0.5, '0']) assert.throws(() => index.codec.create().parse(invalid))
  const fetchResult = descriptors.find(item => item.method === 'fetchPrices').result.create()
  assert.equal(fetchResult.parse({ ok: true, message: 'fixture' }).message, 'fixture')
  assert.throws(() => fetchResult.parse(null))
}
const shape = descriptors => Array.from(descriptors, item => [item.id, Array.from(item.parameters, p => [p.wire, p.acceptsUndefined ?? false])]).sort((a, b) => a[0].localeCompare(b[0]))
assert.deepEqual(shape(contribution.descriptors), shape(TYPERT.invocations))
for (const descriptors of [contribution.descriptors, TYPERT.invocations]) {
  const descriptor = descriptors.find(item => item.method === 'getTurnCost')
  for (const method of ['getTurnCost', 'getTurnCostDetails']) {
    const turn = descriptors.find(item => item.method === method)
    assert.deepEqual(Array.from(turn.parameters, row => row.wire), ['sessionId', 'startSeq', 'endSeq', 'displayCurrency'])
  }
  for (const currency of [undefined, 'USD', 'CNY', 'EUR', 'JPY', 'GBP']) assert.equal(descriptor.parameters[3].codec.create().parse(currency), currency)
  assert.throws(() => descriptor.parameters[3].codec.create().parse('JP'))
  assert.throws(() => descriptor.parameters[3].codec.create().parse('jpy'))
  const codec = descriptor.result.create()
  const row = { provider: 'test', model: 'm', bucket: 'input', tokens: 100, rate: 1, cost: 0.0001, priced: true, plan: false }
  const call = { kind: 'model', provider: 'test', model: 'm', atMs: 1800000000000, cost: 0.0001, apiCost: 0.0001, plan: false, priced: true, longContext: false, rows: [row] }
  const value = { found: true, cost: 0.0001, apiCost: 0.0001, rows: [row], calls: [call] }
  assert.equal(codec.parse(value).calls[0].rows[0].tokens, 100)
  assert.throws(() => codec.parse({ ...value, calls: [{ ...call, atMs: 'invalid' }] }))
  assert.throws(() => descriptor.parameters[1].codec.create().parse(-1))
}

// Explicit host paths (including CI) must resolve and validate, never silently skip.
const req = createRequire(import.meta.url)
let loader
if (process.env.DSH_TEST_NODE_MODULES) {
  loader = req.resolve('@deepseek-ai/dsh-typert-loader', { paths: [resolve(process.env.DSH_TEST_NODE_MODULES)] })
} else {
  try { loader = req.resolve('@deepseek-ai/dsh-typert-loader') }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error }
}
if (loader) {
  const { validateTypertManifest } = await import(pathToFileURL(loader).href)
  assert.ok(validateTypertManifest('dsh-cost-meter', TYPERT))
  const broken = { ...TYPERT, invocations: TYPERT.invocations.map(item => ({ ...item, result: { ...item.result, mode: 'src-json' } })) }
  assert.throws(() => validateTypertManifest('dsh-cost-meter', broken), /strict codec/)
  console.log('[ok] 安装的真实宿主 loader 接受双入口 codec，拒绝无效清单')
} else {
  console.log('[skip] 未安装宿主 loader；设置 DSH_TEST_NODE_MODULES 可运行真实宿主校验')
}
console.log('[ok] Host 与已构建 Client 的全部 codec 支持 schema/create，参数及结果校验保留')
