// #616: the market can replace the plugin tarball without installing dependencies.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [pluginArchive, zod3Archive] = process.argv.slice(2)
assert.ok(pluginArchive && zod3Archive && process.env.DSH_TEST_NODE_MODULES, 'pass the plugin and Zod 3 tarballs and set DSH_TEST_NODE_MODULES')
const modules = resolve(process.env.DSH_TEST_NODE_MODULES)
const requireHost = createRequire(join(modules, 'fixture.cjs'))
const importHost = name => import(pathToFileURL(requireHost.resolve('@deepseek-ai/' + name)).href)
const { Context } = await importHost('cordis')
const { default: Registry } = await importHost('dsh-typert-registry')
const { default: RemoteAccess } = await importHost('dsh-api-remote-access')
const { default: Gateway } = await importHost('dsh-api-gateway')
const { validateTypertManifest } = await importHost('dsh-typert-loader')

function unpack(archive, directory) {
  mkdirSync(directory, { recursive: true })
  execFileSync('tar', ['-xzf', resolve(archive), '--strip-components', '1', '-C', directory])
}

const root = mkdtempSync(join(tmpdir(), 'cm-unpacked-zod-'))
const previousHome = process.env.DSH_HOME
try {
  for (const profile of ['zod3', 'no-zod']) {
    process.env.DSH_HOME = join(root, profile)
    const dependencies = join(root, profile, 'node_modules')
    const plugin = join(dependencies, 'dsh-cost-meter')
    unpack(pluginArchive, plugin)
    symlinkSync(join(modules, '@deepseek-ai'), join(dependencies, '@deepseek-ai'), 'junction')
    const acorn = dirname(createRequire(import.meta.url).resolve('acorn/package.json'))
    symlinkSync(acorn, join(dependencies, 'acorn'), 'junction')
    const requirePlugin = createRequire(join(plugin, 'package.json'))
    assert.equal(existsSync(join(plugin, 'node_modules', 'zod')), false)
    if (profile === 'zod3') {
      unpack(zod3Archive, join(dependencies, 'zod'))
      assert.equal(requirePlugin('zod/package.json').version, '3.25.76')
    } else {
      assert.throws(() => requirePlugin.resolve('zod'), { code: 'MODULE_NOT_FOUND' })
    }

    const host = new Context()
    try {
      host.provide('profileContext', { name: 'desktop' })
      await host.plugin(Registry).await()
      await host.plugin(RemoteAccess).await()
      await host.plugin(Gateway, {}).await()
      const entry = pathToFileURL(requirePlugin.resolve('dsh-cost-meter')).href
      await host.plugin(await import(entry)).await()
      const peer = { id: 'fixture', ctx: host, principal: { kind: 'owner' }, signal: new AbortController().signal, interactions: 'none' }
      const invoke = (method, args = {}) => host.typertGateway.invoke({ namespace: 'costMeter', method, args, peer })
      assert.deepEqual(await invoke('getContextIntegration'), { version: '', compatible: false, reason: 'unavailable' })
      const turn = await invoke('getTurnCost', { sessionId: 'empty', startSeq: 0, endSeq: 1 })
      assert.equal(turn.found, false)
      await assert.rejects(invoke('getTurnCost', { sessionId: 'empty', startSeq: -1, endSeq: 1 }), { code: 'gateway/input-invalid' })

      const schemas = await import(pathToFileURL(requirePlugin.resolve('dsh-cost-meter/typert')).href)
      assert.ok(validateTypertManifest('dsh-cost-meter', schemas.TYPERT))
      for (const [name, schema] of Object.entries(schemas)) {
        if (name.endsWith('Schema')) assert.equal(typeof schema.safeParse({}).success, 'boolean', name)
      }
      console.log('[ok] unpacked Desktop plugin, context and turn RPC, strict validation, profile=' + profile)
    } finally {
      await host.fiber.dispose()
    }
  }
} finally {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
