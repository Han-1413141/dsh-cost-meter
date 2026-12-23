// Verify the upstream 0.4 alpha source before its CLI has been published.
// DSH supplies real model selection and streaming. Only the provider is synthetic.
import assert from 'node:assert/strict'
import { copyFileSync, cpSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { createLlmStreamBilling } from '../lib/billing-stream.js'
import { installStepBilling } from '../lib/session-step-billing.js'

assert.ok(process.env.DSH_TEST_SOURCE_ROOT, 'set DSH_TEST_SOURCE_ROOT to the upstream alpha source')
assert.ok(process.env.DSH_TEST_NODE_MODULES, 'set DSH_TEST_NODE_MODULES to the installed RC dependencies')
const source = resolve(process.env.DSH_TEST_SOURCE_ROOT)
const req = createRequire(join(resolve(process.env.DSH_TEST_NODE_MODULES), '__alpha_test.cjs'))
const entries = {
  '@deepseek-ai/dsh-session': 'packages/core/session',
  '@deepseek-ai/dsh-session-store': 'packages/core/session-store',
  '@deepseek-ai/dsh-session-projection': 'packages/session/session-projection',
  '@deepseek-ai/dsh-session-data-persisted': 'packages/session/session-data-persisted',
  '@deepseek-ai/dsh-session-persistence': 'packages/session/session-persistence',
  '@deepseek-ai/dsh-session-persistence-jsonl': 'packages/session/session-persistence-jsonl',
  '@deepseek-ai/dsh-session-persistence-sqlite': 'packages/session/session-persistence-sqlite',
  '@deepseek-ai/cordis': 'vendor/cordis',
  '@deepseek-ai/dsh-typert-protocol': 'packages/typert/protocol',
  '@deepseek-ai/dsh-llm': 'packages/llm/llm',
  '@deepseek-ai/dsh-auxiliary-model': 'packages/llm/auxiliary-model',
  '@deepseek-ai/dsh-session-title-llm': 'packages/session/session-title-llm',
}
export async function loadAlphaHost(work) {
  cpSync(join(source, 'packages/session/session-persistence-sqlite/resources'), join(work, 'resources'), { recursive: true })
  const outfile = join(work, 'lib', 'host.mjs')
  copyFileSync(join(source, 'packages/boot/app-boot/package.json'), join(work, 'package.json'))
  await build({
    stdin: { contents: `
      ${Object.keys(entries).map(key => 'export * as ' + JSON.stringify(key.split('/')[1]) + ' from ' + JSON.stringify(key)).join('\n      ')}
      export { Context } from '@deepseek-ai/cordis'
      export { LlmRuntime, LlmAdapter } from '@deepseek-ai/dsh-llm'
      export { AuxiliaryModel } from '@deepseek-ai/dsh-auxiliary-model'
      export { bindSessionTitleModel, executeSessionTitleLlm } from '@deepseek-ai/dsh-session-title-llm'
      export { evaluatePluginCompatibility, getDshRuntimeVersion } from './packages/boot/app-boot/src/plugin-compatibility.ts'
    `, loader: 'ts', resolveDir: source },
    bundle: true, platform: 'node', target: 'node24', format: 'esm', outfile,
    plugins: [{ name: 'source-host', setup(builder) {
      builder.onResolve({ filter: /^(@|semver$|zod$|p-limit$|koffi$)/ }, ({ path }) => entries[path]
        ? { path: join(source, entries[path], 'src/index.ts') }
        : { path: pathToFileURL(req.resolve(path)).href, external: true })
    } }],
  })
  const host = await import(pathToFileURL(outfile).href)
  const pkg = createRequire(import.meta.url)('../package.json')
  assert.equal(host.getDshRuntimeVersion(), '0.4.0-alpha.1')
  assert.equal(host.evaluatePluginCompatibility(pkg, {}), undefined)
  const ctx = new host.Context()
  try {
    await ctx.plugin(host.LlmRuntime)
    await ctx.plugin(host.AuxiliaryModel)
    const charges = [], recorded = []
    const billStream = createLlmStreamBilling({ account(usage, model, sessionId, at, provider) {
      charges.push([provider, model, sessionId, usage.inputTokens])
    } })
    installStepBilling(ctx, () => ({ billStream, billMessage(id, { data }) {
      const { provider, model } = data.message.source
      charges.push([provider, model, id, data.usage.inputTokens])
    } }))
    class Adapter extends host.LlmAdapter {
      async listModels(provider) { return [{ id: 'deepseek-flash', name: 'Flash', provider }] }
      async * stream() {
        yield { type: 'usage', usage: { inputTokens: 12, outputTokens: 1 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
    const primary = { provider: 'moonshot', model: 'kimi-k3.2-flash' }
    const session = { id: 'chat', append: (name, event) => recorded.push([name, event.route]) }
    const slot = host.bindSessionTitleModel(ctx)
    await ctx.fiber.await()
    const providers = ['deepseek-account', 'deepseek-official', primary.provider]
    const releases = providers.map(provider => ctx.llm.registerAdapter([provider], new Adapter()))
    for (const [i, provider] of providers.entries()) {
      const route = provider === primary.provider ? primary : { provider, model: 'deepseek-flash' }
      const step = { turn: i + 1, step: 1 }
      ctx.emit('session/event', session, { type: 'step/start', time: Date.now(), data: step })
      await host.executeSessionTitleLlm(ctx,
        { timeoutMs: 10000, maxInputBytes: 1000, maxOutputTokens: 100 },
        { session, route: primary, signal: AbortSignal.timeout(20000) }, 'fixture',
        { slot, system: 'Title', input: 'Sample', messageSeqs: [1] })
      assert.deepEqual(recorded.at(-1), ['session/title-llm-request', route])
      ctx.emit('session/event', session, { type: 'assistant/message', time: Date.now(), seq: 10 + i,
        data: { ...step, message: { source: primary }, usage: { inputTokens: 53 } } })
      assert.deepEqual(charges.splice(0), [
        [route.provider, route.model, session.id, 12],
        [primary.provider, primary.model, session.id, 53],
      ])
      releases[i]()
    }
    console.log('[ok] DSH 0.4.0-alpha.1 source admission, Cordis and title routing with independent primary usage')
  } finally { await ctx.fiber.dispose() }
  return host
}
