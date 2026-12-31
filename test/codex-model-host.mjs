// Exercise the actual DSH profile editor, hot reload and pi-ai catalog offline.
// The only credential surface provided to the host is a grant presence check.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

assert.ok(process.env.DSH_TEST_NODE_MODULES, 'Set DSH_TEST_NODE_MODULES to the installed DSH node_modules directory')
const requireHost = createRequire(join(resolve(process.env.DSH_TEST_NODE_MODULES), '__codex_model_test.cjs'))
const hostUrl = name => pathToFileURL(requireHost.resolve('@deepseek-ai/dsh-' + name)).href
const home = mkdtempSync(join(tmpdir(), 'cm-codex-model-'))
const cwd = process.cwd()
const dir = join(home, 'profiles', 'test')
let host, attempts = 0, checks = 0
try {
  // This test runs as its own process, with no user profile or API environment.
  for (const key of Object.keys(process.env)) {
    if (!/^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR)$/i.test(key)) delete process.env[key]
  }
  Object.assign(process.env, { HOME: home, USERPROFILE: home, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1' })
  process.chdir(home)
  globalThis.fetch = Socket.prototype.connect = () => {
    attempts++
    throw Error('Unexpected network request during offline model setup')
  }
  const { boot, PROFILE_PATCH_FILENAME, readProfilePatches } = await import(hostUrl('app-boot'))
  const { credentialKey } = await import(hostUrl('credentials'))
  const { codexModelAccess } = await import('../lib/codex-model-access.js')
  const ns = 'llm-pi-ai', provider = 'openai-codex'
  const selection = { provider: 'deepseek', model: 'deepseek-flash' }
  const profile = {
    home, dir, name: 'test', cwd: home, patchPath: join(dir, PROFILE_PATCH_FILENAME),
    installAnchor: requireHost.resolve('@deepseek-ai/dsh/package.json'),
    startedBundles: [], overlays: [], telemetryDisabledEnv: '1',
  }
  const base = join(home, 'cordis.yml')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), '{"type":"module","dsh":{"profile":{"bundles":[]}}}')
  writeFileSync(base, '[]\n')
  const entries = ['config-editor', 'settings', 'llm', 'agent-default-model', ns].map(id => ({
    id, name: hostUrl(id), ...(id === 'agent-default-model' ? { config: selection } : {}),
  }))
  writeFileSync(profile.patchPath, JSON.stringify([{ insert: entries }], null, 2))
  const start = () => boot('dsh', base, readProfilePatches('dsh', profile), ctx => {
    ctx.provide('profileContext', profile)
    ctx.provide('credentials', {
      async describeRecord(key) {
        assert.equal(key, credentialKey(ns, provider))
        checks++
        return { configured: true, kind: 'grant', writable: false }
      },
    })
  })
  host = await start()
  const access = request => codexModelAccess(host, { preset: provider, accountId: 'default', ...request }, () => true)
  assert.deepEqual(host.agentDefaultModel.currentSelection(), selection)
  assert.equal(host.llm.listProviders().some(row => row.id === provider), false)
  const status = await access({ action: 'status' })
  assert.equal(status.status, 'ready')
  assert.deepEqual(status.installed, [])
  assert.deepEqual(status.models, (await host.llm.discoverModels(ns, { provider })).map(row => row.id))
  assert.ok(status.models.length)
  const models = [status.models[0]]
  const request = { action: 'connect', models }
  const connected = await access(request)
  assert.equal(connected.status, 'connected')
  assert.equal(connected.added, 1)
  assert.deepEqual(connected.installed, models)
  assert.deepEqual((await host.llm.listModels(provider)).map(row => row.id), models)
  const saved = readFileSync(profile.patchPath, 'utf8')
  const section = host.settings.describe({ redactSecrets: true }).find(row => row.ns === ns)
  assert.deepEqual(section.user.providers[provider], { models: [{ id: models[0] }] })
  assert.equal((await access(request)).added, 0)
  assert.equal(readFileSync(profile.patchPath, 'utf8'), saved)
  assert.deepEqual(host.agentDefaultModel.currentSelection(), selection)
  await host.fiber.dispose()
  host = await start()
  assert.deepEqual(host.agentDefaultModel.currentSelection(), selection)
  assert.deepEqual((await host.llm.listModels(provider)).map(row => row.id), models)
  assert.deepEqual((await access({ action: 'status' })).installed, models)
  assert.ok(checks >= 4)
  assert.equal(attempts, 0)
  console.log(JSON.stringify({ check: 'DSH native Codex profile', host: requireHost('@deepseek-ai/dsh/package.json').version,
    catalog: status.models.length, installed: models, restarted: true, network: attempts }))
} finally {
  try { await host?.fiber.dispose() } finally {
    process.chdir(cwd)
    assert.equal(dirname(home), tmpdir())
    rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  }
}
