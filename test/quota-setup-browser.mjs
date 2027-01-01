// The offline finder uses the shipped plan-accounts chunk. Track credential
// destinations only, and check resulting config with the real host validator.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { chromium, finderApp } from './fixtures/quota-finder.mjs'
import { managementKeyVarOf } from '../lib/gateway-quotas.js'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { QUOTA_MODEL_CATALOG } from '../lib/quota-model-catalog.js'

const catalog = runInNewContext(readFileSync('src/plan-settings/quota-finder.js', 'utf8') + '\n;finderSources(zh => zh)')
const covered = new Set()
const browser = await chromium.launch({ executablePath: process.env.CM_TEST_BROWSER ?? [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync) })
try {
  const page = await browser.newPage({ viewport: { width: 850, height: 750 } })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => { errors.push('unexpected request'); return route.abort() })
  await page.setContent('<!doctype html><meta charset="utf-8"><main id="root"></main>')
  await page.addScriptTag({ content: await finderApp() })
  const search = page.getByRole('searchbox')
  const guide = page.locator('.cm-qf')
  const card = page.locator('.cm-qf + .cm-quota-card')
  const form = guide.locator('form[data-qf-connect]')
  const submit = form.locator('button[type=submit]')
  const inputs = form.locator('input')
  const read = () => page.evaluate(() => ({ config: demo.current(), writes, checks, logins }))
  const reset = async (locale = 'zh') => {
    // React remounts the keyed finder asynchronously. A visible search box
    // can still belong to the last scenario and discard the next fill.
    const previous = await search.elementHandle()
    await page.evaluate(locale => {
      demo.reset(locale, 'fresh')
      window.writes = []
      window.checks = 0
      window.logins = []
      window.rejectAt = 0
      window.hold = false
      demo.api.setCredential = async (target, value) => {
        if (target.startsWith('customVar:QODER_GATEWAY_KEY_')) window.passwordPreserved = value === ' offline-only-0 '
        writes.push(target)
        if (window.hold) await new Promise(resolve => { window.release = resolve })
        return { ok: writes.length !== window.rejectAt }
      }
      demo.api.reload = () => { window.checks++ }
      demo.api.loginOpenDesign = async () => {
        logins.push(demo.current().codingPlans.opendesign.enabled)
        return { ok: true }
      }
    }, locale)
    await page.waitForFunction(input => !input.isConnected, previous)
    await previous.dispose()
    await search.waitFor()
  }
  const pick = async (id, key = id) => {
    await search.fill(id)
    await page.locator('[data-qf-id="' + key + '"], [data-qf-id="plan-' + key + '"]').click()
    await guide.waitFor()
    covered.add(id)
  }
  const pickPlan = async id => pick(id, id === 'go' ? id : 'plan-' + id)
  const activate = async (expected, count = expected.length) => {
    await form.waitFor()
    assert.equal(await inputs.count(), count)
    for (let i = 0; i < expected.length; i++) await inputs.nth(i).fill(' offline-only-' + i + ' ')
    if (expected.length) await inputs.nth(expected.length - 1).press('Enter')
    else await submit.click()
    await page.waitForFunction(() => checks > 0)
    const now = await read()
    assert.equal(now.checks, 1, 'one snapshot after activation')
    assert.deepEqual(now.writes, expected)
    assert.equal(JSON.stringify(now.config).includes('offline-only'), false)
    const { goQuota, codingPlans, gatewayQuotas, customBalances } = now.config
    assert.deepEqual(applyConfigPatch(sanitizeConfig({}), { goQuota, codingPlans, gatewayQuotas, customBalances }).errors, [])
    return now.config
  }

  await reset()
  for (const id of catalog.keys()) await pick(id)
  const initial = await read()
  assert.deepEqual([initial.writes, initial.logins, initial.checks], [[], [], 0], 'browsing is passive')
  assert.equal(initial.config.customBalances.length + initial.config.gatewayQuotas.sources.length, 0)
  covered.clear()

  await pickPlan('minimax')
  assert.match(await guide.innerText(), /MiniMax 官方站点/)
  const previewOrigin = async (baseUrl, save = false) => page.evaluate(({ baseUrl, save }) => {
    const cfg = demo.current()
    const draft = { ...cfg, codingPlans: { ...cfg.codingPlans, minimax: { ...cfg.codingPlans.minimax, baseUrl } } }
    demo.api.pendingDraft = save ? null : draft
    if (save) demo.setDraft(draft)
    else demo.publish({})
  }, { baseUrl, save })
  // The fixture schedules a React render. Wait for each draft and the saved
  // state before reading the button, which also exists in the previous view.
  await previewOrigin('https://minimax.example/private-path?dont-show=1')
  await guide.getByText(/请填写可信的 HTTPS 域名/).waitFor()
  assert.doesNotMatch(await guide.innerText(), /private-path|dont-show/)
  assert.ok(await submit.isDisabled())
  await previewOrigin('https://minimax.example')
  await guide.getByText('密钥仅发往 https://minimax.example', { exact: true }).waitFor()
  const saving = guide.getByRole('status').filter({ hasText: '正在保存…' })
  await saving.waitFor()
  assert.ok(await submit.isDisabled(), 'a pending endpoint change blocks credential submission')
  await previewOrigin('https://minimax.example', true)
  await saving.waitFor({ state: 'hidden' })
  assert.match(await guide.innerText(), /密钥仅发往 https:\/\/minimax\.example/)
  assert.ok(await submit.isEnabled())
  await card.locator('[data-connect-model]').click()
  await page.locator('[data-model-card]').waitFor()
  await pick('codex')
  assert.equal(await page.locator('[data-model-card]').count(), 0, 'searching and choosing another quota closes the previous model panel')

  const singles = ['anthropic', 'zai', 'kimi', 'minimax', 'commandcode', 'clinepass', 'factory', 'opendesign',
    'ollama-cloud', 'openkodo', 'openrouter', 'siliconflow', 'mimo', 'tokenplus', 'baidu-coding', 'modelgo', 'modelgo-cn', 'go']
  for (const id of singles) {
    await reset()
    await pickPlan(id)
    const source = id === 'go' ? 'goQuota' : 'codingPlans.' + id
    const config = await activate([source + (id.startsWith('modelgo') ? '' : '@default')])
    assert.equal(id === 'go' ? config.goQuota.enabled : config.codingPlans[id].enabled, true)
    assert.equal(config.goQuota.useCliLogin, false)
    assert.equal(await page.locator('[data-model-card]').count(), 0, 'quota setup does not start model setup')
  }
  for (const id of ['volcengine', 'volcengine-agent']) {
    await reset()
    await page.evaluate(() => demo.setDraft({ ...demo.current(), queryAccounts: {
      'codingPlans.volcengine': { selected: 'work-account', accounts: [{ id: 'work-account', label: 'Work' }] },
    } }))
    await pickPlan(id)
    const config = await activate(['codingPlans.volcengine.ak@work-account', 'codingPlans.volcengine.sk@work-account'])
    assert.equal(config.codingPlans[id].enabled, true)
    assert.equal(config.codingPlans[id === 'volcengine' ? 'volcengine-agent' : 'volcengine'].enabled, false)
    assert.equal(config.codingPlans[id].sidebarAfterSuccess, true)
  }
  for (const id of ['trae', 'workbuddy', 'scnet']) {
    await reset()
    await pickPlan(id)
    if (id === 'trae') {
      await guide.getByText('恢复并查看').click()
      assert.equal((await read()).config.codingPlans.trae.enabled, false)
    }
    assert.ok((await activate([])).codingPlans[id].enabled)
  }
  const ram = ['customVar:ALIBABA_CLOUD_ACCESS_KEY_ID', 'customVar:ALIBABA_CLOUD_ACCESS_KEY_SECRET']
  for (const source of ['local', 'cli', 'bailian', 'aliyun-ak']) {
    await reset()
    await pickPlan('qwen')
    await card.locator('[data-qf-source]').selectOption(source)
    const config = source === 'aliyun-ak' ? await activate(ram, 3) : await activate([])
    assert.equal(config.codingPlans.qwen.quotaSource, source)
  }
  await reset()
  await pickPlan('go')
  await form.getByText(/允许读取/).click()
  assert.ok((await read()).config.goQuota.useCliLogin)
  await reset()
  await pickPlan('opendesign')
  await form.getByText('启用并授权设备').click()
  await page.waitForFunction(() => logins.length)
  assert.deepEqual((await read()).logins, [true])
  await reset()
  await page.evaluate(() => demo.publish({ codingPlans: { kimi: { keyConfigured: true } } }))
  await pickPlan('kimi')
  await guide.locator('[data-qf-place=sidebar]').click()
  const reused = await activate([])
  assert.equal(reused.codingPlans.kimi.display, 'settings')
  assert.equal(reused.codingPlans.kimi.sidebarAfterSuccess, false)

  const add = async id => {
    await reset()
    await pick(id)
    await guide.locator('.cm-qf-primary').first().click()
    await card.waitFor()
  }
  for (const id of ['subscriptions', 'agy-link', 'antigravity-acp', 'supergrok', 'magpie']) {
    await add(id)
    await page.waitForFunction(() => checks)
    const { config, writes } = await read()
    assert.equal(config.gatewayQuotas.sources.length, 1)
    const source = config.gatewayQuotas.sources[0]
    assert.equal(source.type, id)
    assert.equal(source.enabled, true)
    assert.equal(source.baseURL, '')
    assert.deepEqual(writes, [])
  }
  await reset()
  await pick('magpie')
  await guide.getByText('手动配置').click()
  assert.equal((await read()).config.gatewayQuotas.sources[0].enabled, false)
  for (const id of ['cliproxyapi', 'antigravity-manager', 'qoder']) {
    await add(id)
    const source = (await read()).config.gatewayQuotas.sources[0]
    const keyVar = managementKeyVarOf(source)
    assert.equal(await form.count(), 0, 'no guessed credential target')
    await page.evaluate(keyVar => {
      const config = demo.current()
      demo.setDraft({ ...config, gatewayQuotas: { sources: [{ ...config.gatewayQuotas.sources[0], keyVar }] } })
    }, keyVar)
    if (id === 'qoder') {
      await guide.getByText('面板密码仅发往 http://127.0.0.1:8790', { exact: true }).waitFor()
      await form.getByLabel('面板密码').waitFor()
      const address = card.getByLabel('Base URL', { exact: true })
      await address.fill('https://other.example.test')
      assert.equal(await form.count(), 0, 'no quick password entry for another destination')
      await address.fill(source.baseURL)
    }
    const config = await activate(['customVar:' + keyVar])
    assert.equal(config.gatewayQuotas.sources[0].enabled, true)
    if (id === 'qoder') assert.equal(await page.evaluate(() => window.passwordPreserved), true)
  }
  await add('aliyun')
  await activate(ram, 3)
  await add('tokenrhythm')
  await activate(['customVar:TOKENRHYTHM_COOKIE'])
  await add('tokenrhythm')
  await form.getByText('改用账号密码').click()
  await activate(['customVar:TOKENRHYTHM_ACCOUNT', 'customVar:TOKENRHYTHM_PASSWORD'])
  await add('workbuddy2api')
  await activate(['customVar:WORKBUDDY2API_ADMIN_TOKEN'])
  await add('openai-credits')
  assert.equal(await form.count(), 0)
  await card.locator('input[type=number]').first().fill('10')
  await card.locator('input[type=date]').first().fill('2025-01-01')
  await card.locator('input[type=date]').last().fill('2031-01-01')
  await activate(['customVar:DSH_OPENAI_COST_ADMIN_KEY'])
  await add('fireworks')
  assert.ok(await card.locator('[data-fireworks-endpoint]').isVisible())
  assert.equal(await form.count(), 0)
  assert.deepEqual((await read()).config.customBalances[0].allowedHosts, [])
  await add('manual-quota')
  await card.getByLabel('剩余额度', { exact: true }).fill('0')
  await card.getByText('记录并启用').click()
  assert.equal((await read()).config.customBalances[0].quotaReading.remaining, 0)
  await card.getByRole('switch').uncheck()
  await card.getByLabel('剩余额度', { exact: true }).fill('5')
  await card.getByRole('button', { name: '记录额度', exact: true }).click()
  assert.equal((await read()).config.customBalances[0].enabled, false)
  await reset()
  await pick('endpoint')
  await page.locator('[name=endpoint]').fill('https://balance.example.test/quota')
  await page.locator('[name=auth]').selectOption('none')
  await page.locator('[data-quota-provider] button[type=submit]').click()
  await page.waitForFunction(() => demo.current().customBalances[0]?.enabled)
  await reset()
  await page.evaluate(() => demo.setDraft({ ...demo.current(), hideOfficialBalance: true, balance: { ...demo.current().balance, display: 'off' } }))
  await pick('deepseek')
  assert.equal(await guide.locator('[data-balance-panel]').count(), 0)
  await guide.getByText('恢复并配置余额').click()
  await guide.locator('[data-balance-panel]').waitFor()
  assert.equal((await read()).config.balance.display, 'settings')
  await reset()
  await page.evaluate(() => demo.setDraft({ ...demo.current(), codexQuotaSidebar: false }))
  await pick('codex')
  const selector = guide.getByRole('combobox')
  for (const source of ['pi-ai', 'chatgpt-sub', 'subscription', 'connect', 'chatgpt', 'subscriptions', 'auto']) {
    await selector.selectOption(source)
    const { config } = await read()
    assert.equal(config.codexQuotaSource, source)
    assert.equal(config.codexQuotaEnabled, false)
  }
  await guide.getByText('启用并显示在侧栏').click()
  assert.ok((await read()).config.codexQuotaSidebar)
  assert.deepEqual([...covered].sort(), [...catalog.keys()].sort())
  await page.evaluate(() => {
    window.codexCalls = []
    window.codexRefreshes = []
    demo.api.refreshCodex = async (...args) => { codexRefreshes.push(args); demo.publish({}) }
    demo.api.modelRequest = async body => {
      codexCalls.push(body)
      const result = { configured: true, models: ['from-host', 'another'], installed: ['another'] }
      return body.action === 'status' ? { ...result, status: 'ready' }
        : { ...result, status: 'connected', installed: result.models, added: 1 }
    }
    demo.api.useCodexQuota = (_, source) => ({ status: 'ok', provider: source === 'auto' ? 'subscription' : source })
    demo.publish({})
  })
  for (const source of ['chatgpt-sub', 'subscription', 'connect', 'chatgpt', 'subscriptions', 'auto']) {
    await selector.selectOption(source)
    assert.equal(await guide.locator('[data-qf-model]').count(), 0)
  }
  assert.deepEqual(await page.evaluate(() => codexCalls), [])
  await selector.selectOption('pi-ai')
  const codex = guide.locator('[data-qf-model=openai-codex]')
  await codex.waitFor()
  assert.equal(await codex.locator('select').inputValue(), 'from-host')
  await codex.getByRole('button').click()
  await guide.getByText(/已接入 DSH/).waitFor()
  assert.deepEqual(await page.evaluate(() => codexCalls), [
    { action: 'status', preset: 'openai-codex', accountId: 'default' },
    { action: 'connect', preset: 'openai-codex', accountId: 'default', models: ['from-host'] },
  ])
  await guide.getByText('重新查额度').click()
  assert.deepEqual(await page.evaluate(() => codexRefreshes), [[true, true, 'pi-ai']])

  // Exercise the real lazy model page. Quota checks may only ask for local
  // status until an explicit click, never transmit the credential again.
  const shortcuts = QUOTA_MODEL_CATALOG.filter(preset => preset.shared)
  assert.equal(shortcuts.length, 7)
  for (const { source, id, models } of shortcuts) {
    const name = source === 'balance' ? 'deepseek' : source === 'goQuota' ? 'go' : source.split('.')[1]
    await reset()
    await page.evaluate(({ source, name, first }) => {
      const cfg = demo.current()
      const configured = { enabled: true, keyConfigured: true }
      const live = { ...configured, status: 'ok', windows: {}, totalBalance: 10, currency: 'USD' }
      cfg.queryAccounts = { [source]: { selected: 'work-account', accounts: [{ id: 'work-account', label: 'Work' }] } }
      window.modelCalls = []
      demo.api.modelRequest = async body => {
        modelCalls.push(body)
        const common = { configured: true, credential: 'quota', provider: 'separate-quick' }
        if (body.action === 'status') return { ...common, status: 'ready', installed: [first] }
        return { ...common, status: 'connected', installed: [first, ...body.models], added: 1 }
      }
      if (name === 'deepseek') demo.publish({ balance: live })
      else if (name === 'go') demo.publish({ goQuota: live, config: { ...cfg, goQuota: { ...cfg.goQuota, ...configured } } })
      else demo.publish({ codingPlans: { [name]: live }, config: { ...cfg, codingPlans: {
        ...cfg.codingPlans, [name]: { ...cfg.codingPlans[name], ...configured },
      } } })
    }, { source, name, first: models[0] })
    await pick(name)
    const shortcut = guide.locator('[data-qf-model="' + id + '"]')
    await shortcut.waitFor()
    assert.match(await shortcut.innerText(), /Work/)
    assert.match(await shortcut.innerText(), /separate-quick/)
    const select = shortcut.locator('select')
    assert.ok(!(await select.locator('option').allTextContents()).includes(models[0]))
    assert.equal(await shortcut.getByRole('button').isDisabled(), true)
    await select.selectOption(models[1])
    const request = { preset: id, accountId: 'work-account' }
    const status = { ...request, action: 'status' }
    assert.deepEqual(await page.evaluate(() => modelCalls), [status])
    await shortcut.getByRole('button').press('Enter')
    await guide.getByText(/已接入 DSH/).waitFor()
    assert.deepEqual(await page.evaluate(() => modelCalls), [status, { ...request, action: 'connect', models: [models[1]] }])
    assert.equal((await read()).writes.length, 0)
  }
  for (const [id, keySource, ok] of [['go', 'auto', true], ['kimi', 'env', true], ['deepseek', '', false], ['modelgo', 'env', true]]) {
    await reset()
    await page.evaluate(({ id, keySource, ok }) => {
      window.modelCalls = []
      const config = demo.current()
      const live = { enabled: true, keyConfigured: ok, keySource, status: 'ok', windows: { balance: { text: '1' } } }
      if (id === 'go') demo.publish({ goQuota: live, config: { ...config, goQuota: { ...config.goQuota, enabled: true } } })
      else if (id === 'deepseek') demo.publish({ balance: { ...live, currency: 'USD', totalBalance: 10 } })
      else demo.publish({ codingPlans: { [id]: live }, config: { ...config, codingPlans: {
        ...config.codingPlans, [id]: { ...config.codingPlans[id], enabled: true },
      } } })
    }, { id, keySource, ok })
    await pick(id, id === 'modelgo' ? 'plan-modelgo' : id)
    assert.equal(await guide.locator('[data-qf-model]').count(), 0)
    assert.deepEqual(await page.evaluate(() => modelCalls), id === 'modelgo'
      ? [{ action: 'status', preset: 'modelgo', accountId: 'default' }] : [])
  }

  // Check every single-route provider with a separate model credential.
  // The two Ark plans share a quota owner, but have distinct model routes.
  const separate = QUOTA_MODEL_CATALOG.filter(row => !row.shared && !row.source.startsWith('api:')
    && QUOTA_MODEL_CATALOG.filter(other => other.source === row.source).length === 1)
  assert.equal(separate.length, 13)
  for (const { source, id } of separate) {
    const custom = source.startsWith('custom:'), name = source.split(/[.:]/)[1]
    await reset()
    if (custom) await add(name)
    await page.evaluate(({ name, custom }) => {
      const cfg = demo.current()
      window.modelCalls = []
      demo.api.modelRequest = async body => {
        modelCalls.push(body)
        return { status: 'ready', configured: true, credential: 'model', installed: [] }
      }
      if (custom) {
        const row = cfg.customBalances[0]
        demo.publish({ customBalances: [{ index: 0, status: 'ok', remaining: 2, unit: row.unit }],
          config: { ...cfg, customBalances: [{ ...row, enabled: true }] } })
      } else {
        demo.publish({ codingPlans: { [name]: { status: 'ok', windows: {} } }, config: { ...cfg, codingPlans: {
          ...cfg.codingPlans, [name]: { ...cfg.codingPlans[name], enabled: true },
        } } })
      }
    }, { name, custom })
    if (!custom) await pickPlan(name)
    await guide.getByText(/使用已存模型密钥/).waitFor()
    assert.deepEqual(await page.evaluate(() => modelCalls), [{ action: 'status', preset: id, accountId: 'default' }])
  }

  await reset()
  await pickPlan('volcengine-agent')
  await page.evaluate(() => { window.rejectAt = 2 })
  await inputs.first().fill('synthetic-id')
  await inputs.last().fill('synthetic-secret')
  await submit.click()
  await guide.getByRole('alert').waitFor()
  assert.equal((await read()).config.codingPlans['volcengine-agent'].enabled, false)
  await reset()
  await pickPlan('kimi')
  await page.evaluate(() => { window.hold = true })
  await inputs.fill('delayed')
  await submit.click()
  await page.waitForFunction(() => !!window.release)
  await pickPlan('zai')
  assert.equal(await inputs.inputValue(), '')
  await page.evaluate(() => window.release())
  assert.equal((await read()).config.codingPlans.kimi.enabled, false, 'stale completion does not enable another card')

  for (const [width, locale] of [[320, 'zh'], [390, 'en'], [860, 'zh'], [1024, 'en']]) {
    await page.setViewportSize({ width, height: 830 })
    await reset(locale)
    for (const id of ['kimi', 'volcengine-agent', 'opendesign', 'go']) {
      await pickPlan(id)
      const layout = await form.evaluate(node => {
        const rect = selector => node.querySelector(selector).getBoundingClientRect()
        const input = rect('input'), button = rect('[type=submit]')
        return { fits: node.scrollWidth <= node.clientWidth + 1, aligned: input.right <= button.left
          ? Math.abs(input.bottom - button.bottom) <= 1 : button.top >= input.bottom }
      })
      assert.ok(layout.fits && layout.aligned, id + ' / ' + width + ': ' + JSON.stringify(layout))
    }
  }
  assert.deepEqual(errors, [])
  console.log('[ok] ' + covered.size + ' quota sources: explicit setup, credentials, account isolation, auth, recovery and layout')
} finally {
  await browser.close()
}
