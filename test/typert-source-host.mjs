// The npm alpha still uses schema. Issue #149 was reported from a source checkout,
// so exercise the actual loader, registry and both gateways from a pinned commit.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { TYPERT } from '../lib/typert.host.js'
import { CLIENT_CONTRIBUTION } from './typert-codecs.mjs'

assert.ok(process.env.DSH_TEST_SOURCE_ROOT, 'set DSH_TEST_SOURCE_ROOT to the upstream source checkout')
assert.ok(process.env.DSH_TEST_NODE_MODULES, 'set DSH_TEST_NODE_MODULES to an installed DSH dependency directory')
const source = resolve(process.env.DSH_TEST_SOURCE_ROOT)
const req = createRequire(join(resolve(process.env.DSH_TEST_NODE_MODULES), '__codec_test.cjs'))
const work = mkdtempSync(join(tmpdir(), 'cm-typert-source-'))
try {
  const entry = path => JSON.stringify(join(source, path))
  const outfile = join(work, 'host.mjs')
  const cordis = join(source, 'vendor/cordis/src/index.ts')
  const remoteAccess = 'packages/api/remote-access/src/index.ts'
  const peerPath = 'packages/client/connection/src/peer.ts'
  await build({
    stdin: { contents: `
      export { Context, Service } from '@deepseek-ai/cordis';
      export { validateTypertManifest } from ${entry('packages/typert/loader/src/index.ts')};
      export { default as Registry } from ${entry('packages/typert/registry/src/service.ts')};
      export { default as Gateway } from ${entry('packages/api/gateway/src/index.ts')};
      ${existsSync(join(source, remoteAccess)) ? 'export { default as RemoteAccess } from ' + entry(remoteAccess) : ''}
      ${existsSync(join(source, peerPath)) ? 'export { Peer } from ' + entry(peerPath) : ''}
      export * as ClientGateway from ${entry('packages/api/gateway/src/client/index.ts')};
    `, resolveDir: source, loader: 'ts' },
    outfile, bundle: true, platform: 'node', target: 'node24', format: 'esm',
    plugins: [{ name: 'installed-host-dependencies', setup(build) {
      build.onResolve({ filter: /^(@|ws$|zod$)/ }, args => {
        if (args.path === '@deepseek-ai/cordis' && existsSync(cordis)) return { path: cordis }
        if (args.path === '@deepseek-ai/dsh-typert-protocol') return { path: join(source, 'packages/typert/protocol/src/index.ts') }
        if (args.path === 'ws') return { path: pathToFileURL(join(dirname(req.resolve('ws/package.json')), 'wrapper.mjs')).href, external: true }
        return { path: pathToFileURL(req.resolve(args.path)).href, external: true }
      })
    } }],
  })
  const { Context, Service, Registry, Gateway, ClientGateway, RemoteAccess, Peer, validateTypertManifest } = await import(pathToFileURL(outfile).href)
  assert.ok(validateTypertManifest('dsh-cost-meter', TYPERT))
  const withoutFactory = codec => { const { create, ...old } = codec; return old }
  for (const descriptor of TYPERT.invocations) {
    for (const broken of [
      { ...descriptor, result: withoutFactory(descriptor.result) },
      ...descriptor.parameters.map((_, index) => ({ ...descriptor, parameters: descriptor.parameters.map((p, i) => i === index ? { ...p, codec: withoutFactory(p.codec) } : p) })),
    ]) {
      assert.throws(() => validateTypertManifest('dsh-cost-meter', { ...TYPERT, invocations: [broken] }), /no create\(\) factory/, 'negative control reproduces the reported startup failure')
    }
  }
  const host = new Context(), client = new Context()
  try {
    await host.plugin(Registry)
    await client.plugin(Registry)
    host.typert.register(TYPERT)
    const brokenClient = { ...CLIENT_CONTRIBUTION, descriptors: CLIENT_CONTRIBUTION.descriptors.map(d => ({ ...d, result: withoutFactory(d.result) })) }
    assert.throws(() => client.typert.remotes.register(brokenClient), /create/)

    // Business stubs record dispatch only. No model, quota or credential service is contacted.
    const calls = []
    class Meter extends Service {
      constructor(ctx) {
        super(ctx, 'costMeter')
        this.typertRemote = { service: this, serviceKey: 'costMeter', namespace: 'costMeter' }
        for (const d of TYPERT.invocations) this[d.method] = (...args) => {
          calls.push([d.method, ...args])
          if (d.method === 'getTurnCost' || d.method === 'getTurnCostDetails') return { found: true, cost: 1, apiCost: 1, rows: [], calls: [] }
          return { ok: true, message: d.method }
        }
      }
    }
    await host.plugin(Meter)
    if (RemoteAccess) await host.plugin(RemoteAccess)
    const peer = Peer && new Peer(host, { principal: { kind: 'owner' } })
    await host.plugin(Gateway, {})
    let transported = 0
    class Connection extends Service {
      constructor(ctx) {
        super(ctx, 'connection')
        this.rpc = {
          open: async function* () {},
          call: async (channel, endpoint, payload, signal) => {
            assert.equal(channel, '/api')
            transported++
            const [namespace, method] = endpoint.split('/')
            return { ok: true, value: await host.typertGateway.invoke({ peer, namespace, method, args: payload.args, signal }) }
          },
        }
      }
      registerGenerationSource() { return () => {} }
      start() { return { stop() {} } }
    }
    await client.plugin(Connection)
    await client.plugin(ClientGateway)
    let remote
    await client.plugin({
      inject: ['remote'],
      async apply(ctx) {
        await ctx.remote.$mount(CLIENT_CONTRIBUTION)
        remote = ctx.get('remote:costMeter') ?? ctx.get('remote.costMeter')
        assert.ok(ctx.get(Peer ? 'remote:costMeter' : 'remote.costMeter'))
      },
    })
    for (const [method, args] of [
      ['getState', []], ['getStateSince', ['fixture:1']], ['updateConfig', [{ locale: 'en' }]],
      ['refreshCustomBalance', [undefined]], ['refreshCustomBalance', [0]],
      ['refreshGatewayQuota', [undefined]], ['refreshGatewayQuota', ['fixture-source']],
      ['refreshCodingPlan', ['qwen']], ['getTopSessions', [10, 'cost', 'desc']],
      ['setCredential', ['goQuota', 'test-only']], ['clearCredential', ['goQuota']],
    ]) {
      const result = await remote[method](...args)
      assert.equal(result.ok, true, method + ' ' + result.error?.message)
      assert.equal(result.value.message, method)
      assert.deepEqual(calls.at(-1), [method, ...args])
    }
    const turnArgs = ['fixture-session', 1, 3, 'CNY']
    const turnResult = await remote.getTurnCost(...turnArgs)
    assert.equal(turnResult.ok, true)
    assert.deepEqual(calls.at(-1), ['getTurnCost', ...turnArgs], '#338: fourth currency argument crosses the real RPC transport')
    const details = await remote.getTurnCostDetails(...turnArgs)
    assert.equal(details.ok, true)
    assert.deepEqual(calls.at(-1), ['getTurnCostDetails', ...turnArgs])
    const before = transported
    const validCalls = calls.length
    assert.equal(before, validCalls, 'every valid request reaches its business method exactly once')
    for (const [method, args] of [
      ['updateConfig', [null]], ['refreshCustomBalance', [8]],
      ['refreshCodingPlan', [42]], ['setCredential', ['goQuota', 42]],
    ]) {
      if (Peer) {
        const blocked = await remote[method](...args)
        assert.equal(blocked.ok, false, method)
        assert.match(blocked.error.message, /failed boundary validation/)
      } else {
        await assert.rejects(remote[method](...args), /client api:.*rejected/)
      }
    }
    // The 0.4 Gateway validates serialized arguments at its Host boundary.
    assert.equal(transported, before + (Peer ? 4 : 0), 'validation occurs at the documented boundary')
    assert.equal(calls.length, validCalls, 'invalid client inputs never reach business methods')
    for (const [method, args, code] of [
      ['updateConfig', { patch: null }, 'gateway/input-invalid'],
      ['refreshCustomBalance', { index: 8 }, 'gateway/input-invalid'],
      ['refreshCodingPlan', { provider: 42 }, 'gateway/input-invalid'],
      ['setCredential', { target: 'goQuota' }, 'gateway/arguments-invalid'],
    ]) await assert.rejects(host.typertGateway.invoke({ peer, namespace: 'costMeter', method, args }), error => error.code === code)
    assert.equal(calls.length, validCalls, 'invalid host inputs never reach business methods')
    console.log('[ok] 真实源码宿主 loader/registry + Client→Host RPC：旧清单复现失败，新清单挂载及参数校验通过')
  } finally {
    await client.fiber.dispose()
    await host.fiber.dispose()
  }
} finally {
  assert.equal(dirname(work), tmpdir())
  rmSync(work, { recursive: true, force: true })
}
