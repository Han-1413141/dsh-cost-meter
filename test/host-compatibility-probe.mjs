// 仅供一次性 DSH Profile 验证；通过 --patch 加载，不随 npm 包发布。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { realpathSync, writeFileSync, rmSync, mkdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

export const name = 'cost-meter-compatibility-probe'
export const inject = ['costMeter']
export async function apply(ctx) {
  const repo = fileURLToPath(new URL('../', import.meta.url))
  const home = resolve(process.env.DSH_HOME ?? '.')
  assert.ok(relative(repo, home).startsWith('.tmp-compat-'), '探针只允许在本仓库一次性 .tmp-compat-* 目录运行')
  const profile = process.env.CM_COMPAT_PROFILE ?? 'web'
  assert.ok(['web', 'desktop'].includes(profile))
  const profileRequire = createRequire(join(home, 'profiles', profile, 'package.json'))
  const pluginRequire = createRequire(profileRequire.resolve('dsh-cost-meter'))
  const hostRequire = createRequire(resolve(process.env.CM_HOST_PACKAGE))
  const installMode = process.env.CM_COMPAT_INSTALL_MODE === 'linked' ? 'linked' : 'packed'
  const peers = {}
  for (const pkg of ['@deepseek-ai/dsh-credentials', '@deepseek-ai/dsh-home-paths']) {
    const viaPlugin = realpathSync(pluginRequire.resolve(pkg))
    const viaHost = realpathSync(hostRequire.resolve(pkg))
    if (installMode === 'packed') assert.equal(viaPlugin, viaHost, `${pkg} 必须复用宿主的同一个模块文件`)
    peers[pkg] = viaPlugin === viaHost
  }
  const { Service } = await import(pathToFileURL(hostRequire.resolve('@deepseek-ai/cordis')).href)
  const scoped = ctx.isolate('llm')
  const isolatedLlm = new Service(scoped, 'llm')
  if (['0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1', '0.4.0-alpha.2'].includes(hostRequire('./package.json').version)) {
    const integrations = await Promise.all(Array.from({ length: 16 }, () => ctx.costMeter.getContextIntegration()))
    assert.ok(integrations.every(peer => peer.reason === 'missing'), 'clean profile has no dsh-context')
  }
  await ctx.costMeter.updateConfig({ hideOfficialBalance: true, goQuota: { enabled: false }, sidebarStyle: 'compact' })
  const before = await ctx.costMeter.getState()
  const customRoute = profile === 'web' && Boolean(process.env.CM_SCNET_DEMO_ROUTE)
  const scnetProvider = customRoute ? 'campus-route' : 'scnet-tp'
  for (const sessionId of ['cm-probe-parent', 'cm-probe-child', undefined]) {
    const stream = scoped.waterfall(isolatedLlm, 'llm/stream', {
      ...(sessionId ? { provider: 'cm-test', model: 'unknown-model', sessionId } : { provider: scnetProvider, model: 'GLM-5.2' }),
    }, () => (async function* () {
      yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    })())
    for await (const chunk of stream) assert.ok(chunk.type)
  }
  const after = await ctx.costMeter.getState()
  assert.equal(after.today.calls - before.today.calls, 3, '隔离服务三次合成用量均入账')
  assert.equal(after.today.input - before.today.input, 300)
  const snapshotPath = join(home, 'storages', 'cost-meter', 'scnet_official.json')
  mkdirSync(dirname(snapshotPath), { recursive: true })
  const captured = Date.now() - 1000
  try {
    const enabled = await ctx.costMeter.updateConfig({ codingPlans: { scnet: { enabled: true, planCredits: 60000 } } })
    const consoleStatus = await ctx.costMeter.scnetConsole('status')
    assert.equal(consoleStatus.ok, true)
    assert.equal(consoleStatus.state.codingPlans.scnet.scnetWeb, 'idle')
    if (customRoute) assert.deepEqual(enabled.codingPlans.scnet.scnetRoutes.plans, [scnetProvider])
    assert.match(enabled.codingPlans.scnet.windows.credits.text, /^1\.05 \/ 60,000 Credits \(est\.\)/)
    writeFileSync(snapshotPath, JSON.stringify({ used: 24338.72, total: 60000, fetchedAt: captured,
      resetsAt: new Date(Date.now() + 86400000).toISOString() }))
    const snapshot = await ctx.costMeter.getState()
    assert.equal(snapshot.codingPlans.scnet.windows.monthly.percent, 40.6)
    assert.equal(snapshot.codingPlans.scnet.fetchedAt, captured)
    assert.deepEqual(snapshot.today, after.today, '外部快照不改变本地用量')
    writeFileSync(snapshotPath, '{invalid')
    const fallback = await ctx.costMeter.getState()
    assert.match(fallback.codingPlans.scnet.windows.credits.text, /^1\.05 \/ 60,000 Credits \(est\.\)/)
    assert.deepEqual(fallback.today, after.today, '损坏快照也不改变本地用量')
  } finally { rmSync(snapshotPath, { force: true }) }
  // Run through the real DSH registry without any SCNet account or network.
  const tools = ctx.get('tools')
  let scnetTool = false
  if (tools?.get && tools?.register && !tools.get('get_scnet_plan')) {
    const unregister = tools.register({
      name: 'get_scnet_plan', description: 'Isolated SCNet compatibility probe',
      parameters: { type: 'object', properties: {} },
      output: {
        schema: { type: 'object', properties: { usedCredits: { type: 'number' }, totalCredits: { type: 'number' } } },
        render: (_args, result) => [{ type: 'text', text: String(result.usedCredits) }],
      },
      async execute() {
        return { ok: true, source: 'console', status: 'active', needsCookie: false, stale: false,
          usedCredits: 12000, totalCredits: 60000, fetchedAt: new Date().toISOString() }
      },
    })
    try {
      await ctx.costMeter.updateConfig({ codingPlans: { scnet: { useScnetPlan: true } } })
      const result = await ctx.costMeter.refreshCodingPlan('scnet')
      assert.equal(result.ok, true, result.message)
      assert.equal(result.state.codingPlans.scnet.windows.monthly.percent, 20)
      assert.deepEqual(result.state.today, after.today)
      scnetTool = true
    } finally {
      unregister()
      await ctx.costMeter.updateConfig({ codingPlans: { scnet: { useScnetPlan: false } } })
    }
  }
  if (profile === 'desktop') {
    const credentials = ctx.get('credentials')
    assert.ok(credentials, 'Desktop mounts its real credential provider')
    const key = 'TEST_DESKTOP_BALANCE_KEY'
    const originalFetch = globalThis.fetch
    let queried = false
    try {
      globalThis.fetch = async (url, init) => {
        assert.equal(url, 'https://api.deepseek.com/user/balance')
        assert.equal(init.headers.authorization, 'Bearer ' + key)
        queried = true
        return Response.json({ is_available: true, balance_infos: [{ currency: 'USD', total_balance: '15.47' }] })
      }
      assert.equal((await ctx.costMeter.setCredential('balance', key)).ok, true)
      assert.equal((await credentials.resolve('DEEPSEEK_BALANCE_API_KEY')).value, key)
      await ctx.costMeter.updateConfig({ hideOfficialBalance: false })
      const refreshed = await ctx.costMeter.refreshBalance()
      assert.equal(refreshed.ok, true)
      assert.equal(refreshed.state.balance.totalBalance, 15.47)
      assert.ok(!JSON.stringify(refreshed).includes(key))
      assert.ok(queried, 'Desktop queried with the dedicated key')
      await ctx.costMeter.updateConfig({ hideOfficialBalance: true })
      assert.equal((await ctx.costMeter.clearCredential('balance')).ok, true)
      assert.equal(await credentials.resolve('DEEPSEEK_BALANCE_API_KEY'), undefined)
    } finally { globalThis.fetch = originalFetch }
  }
  const result = {
    profile,
    desktopBalanceCredentials: profile === 'desktop',
    hostVersion: hostRequire('./package.json').version,
    pluginVersion: pluginRequire('../package.json').version,
    sharedHostModules: peers,
    installMode,
    scnetSnapshotAndFallback: true,
    scnetConsoleStatus: true,
    scnetProvider,
    scnetTool,
    syntheticCalls: after.today.calls - before.today.calls,
    syntheticInputTokens: after.today.input - before.today.input,
    passed: true,
  }
  writeFileSync(join(home, 'compatibility-probe.json'), JSON.stringify(result, null, 2) + '\n')
  console.log('[cm-compatibility-probe] ' + JSON.stringify(result))
}
