import assert from 'node:assert/strict'
import {
  GATEWAY_MANAGEMENT_PATHS,
  validateGatewaySource,
  normalizeGatewaySource,
  managementKeyVarOf,
  queryGatewayQuota,
  visibleMagpieQuota,
} from '../lib/gateway-quotas.js'

import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const home = mkdtempSync(join(tmpdir(), 'cm-magpie-connector-'))
mkdirSync(join(home, 'plugins', 'dsh-magpie-connector'), { recursive: true })
writeFileSync(join(home, 'plugins', 'dsh-magpie-connector', 'settings.json'), JSON.stringify({
  lines: [
    { id: '4028043b', baseUrl: 'http://100.88.187.27:3425/v1', accessMode: 'direct' },
    { id: '9625deb7', baseUrl: 'https://magpie.abworks.cn/v1', accessMode: 'direct' },
  ],
}))


const previousHome = process.env.DSH_HOME
process.env.DSH_HOME = home
try {
  const ctx = { get: () => ({ resolve: async () => ({ value: 'mock-magpie-key' }) }) }
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status })

  // 1) 允许带路径前缀（magpie 常见 /v1），且其余校验不变
  const normalized = normalizeGatewaySource({
    id: 'magpie-1',
    type: 'magpie',
    baseURL: 'https://magpie.abworks.cn/v1/',
    allowedHosts: ['magpie.abworks.cn'],
  })
  assert.equal(normalized.type, 'magpie')
  assert.equal(normalized.baseURL, 'https://magpie.abworks.cn/v1', '保留去尾斜杠的路径前缀')
  assert.equal(normalized.display, 'both')
  const validated = validateGatewaySource({ ...normalized, enabled: true })
  assert.equal(validated.type, 'magpie')
  assert.match(managementKeyVarOf(validated), /^MAGPIE_GATEWAY_KEY_MAGPIE_1_[A-Z0-9]{8}$/)

  // cliproxyapi 仍然只接受 origin，未被放宽
  assert.throws(
    () => validateGatewaySource({ id: 'cpa-path', type: 'cliproxyapi', baseURL: 'https://gw.example.com/v1' }),
    error => error?.code === 'SOURCE_BLOCKED_BY_POLICY',
  )

  // 2) cards -> accounts 映射：窗口百分比、重置时间、plan、credits、label
  const source = validateGatewaySource({
    ...normalized,
    enabled: true,
    display: 'both',
  })
  assert.ok(Array.isArray(source.includeProviders), 'magpie 允许 provider 列表为空或由网关决定')
  const payload = {
    status: 'ok',
    version: '1.2.3',
    cards: [
      {
        provider: 'codex',
        user: 'someone@example.com',
        plan: 'pro',
        windows: [
          { name: '5h', used: 42.5, resetsAt: '2026-11-25T20:00:00Z' },
          { name: 'weekly', used: 123 },
        ],
        credits: { unit: 'USD', remaining: 12.5 },
      },
      { provider: 'commandcode', name: 'shared-key', windows: [{ name: 'monthly', percent: 7 }] },
      { provider: 'trae', windows: [] },
    ],
  }
  let seenUrl = ''
  const result = await queryGatewayQuota(ctx, source, {
    fetchImpl: async url => {
      seenUrl = url
      return json(payload)
    },
  })
  assert.ok(seenUrl.endsWith(GATEWAY_MANAGEMENT_PATHS.magpieCards), `请求路径为 ${seenUrl}`)
  assert.equal(seenUrl, 'https://magpie.abworks.cn/v1/magpie/quotas/cards')
  assert.equal(result.status, 'partial', '有账户没有窗口数据时为 partial')
  assert.equal(result.serverVersion, '1.2.3')
  assert.equal(result.accounts.length, 3)
  const codex = result.accounts.find(row => row.provider === 'codex')
  assert.equal(codex.label, 's***@example.com', '邮箱按既有规则打码')
  assert.equal(codex.plan, 'pro')
  assert.equal(codex.windows.length, 2)
  assert.equal(codex.windows[0].percent, 42.5)
  assert.equal(codex.windows[0].resetsAt, '2026-11-25T20:00:00Z')
  assert.equal(codex.windows[0].scope, 'quota')
  assert.equal(codex.windows[1].percent, 100, '超过 100 的百分比被夹到 100')
  assert.equal(codex.credits.remaining, 12.5)
  const commandcode = result.accounts.find(row => row.provider === 'commandcode')
  assert.equal(commandcode.label, 'sh***', '没有 user 时 label 回落到 name')
  assert.equal(commandcode.windows[0].percent, 7)
  const trae = result.accounts.find(row => row.provider === 'trae')
  assert.equal(trae.status, 'unknown')
  assert.equal(trae.windows.length, 0)

  const readCards = (cards, options = {}) => queryGatewayQuota(ctx, { ...source, ...options }, {
    fetchImpl: async () => json({ cards }),
  })
  const cash = 1.441375044575
  const monetary = await readCards([
    { provider: 'cash', balance: cash, currency: 'usd', windows: [
      { name: 'Credits', currency: 'usd', amount: cash, limit: 3 },
      { name: 'Monthly', unit: 'CNY', balance: cash, limit: 2 },
      { name: 'Tokens', unit: 'tokens', amount: 3, limit: 20 },
    ] },
    { provider: 'cash-only', credits: { unit: 'usd', remaining: cash } },
    { provider: 'both', balance: '¥42.50', credits: { unit: 'EUR', used: 2, limit: 5 } },
  ])
  const [mixedCash, cashOnlyAccount, both] = monetary.accounts
  assert.equal(mixedCash.credits, undefined, 'a USD window named Credits must not be added to a point pool')
  assert.deepEqual(mixedCash.windows.map(w => w.unit), ['USD', 'CNY', 'tokens', 'USD'])
  assert.equal(mixedCash.windows[0].creditRemaining, 3 - cash)
  assert.equal(mixedCash.windows[1].creditUsed, 2 - cash)
  assert.equal(mixedCash.windows[3].reading, String(cash))
  assert.equal(cashOnlyAccount.credits.unit, 'USD')
  assert.equal(cashOnlyAccount.windows[0].unit, 'USD')
  assert.equal(cashOnlyAccount.windows[0].creditRemaining, cash)
  assert.equal(both.windows[1].unit, 'EUR')
  assert.equal(both.windows[1].creditRemaining, 3)
  for (const balance of [{ balance: 'USD 1.23' }, { balance: 1.23, currency: 'USD' }]) {
    const raw = await readCards([{ provider: 'mixed', ...balance, credits: { unit: 'USD', remaining: 1.23 }, windows: [{ name: 'weekly', used: 10 }] }])
    const row = visibleMagpieQuota(raw, { hiddenWindows: ['balance'] }).accounts[0]
    assert.deepEqual(row.windows.map(w => w.id), ['weekly'])
    assert.equal(row.credits, undefined, 'the hidden balance must not reappear below weekly usage')
    assert.equal(raw.accounts[0].credits.remaining, 1.23)
  }
  const wallets = await readCards([
    { provider: 'text', windows: [{ name: 'Wallet', display: 'USD 1.23' }, { name: 'weekly', used: 10 }], credits: { unit: 'USD', remaining: 1.23 } },
    { provider: 'capped', windows: [{ name: 'Wallet', unit: 'USD', amount: 4, limit: 5 }, { name: 'weekly', used: 10 }], credits: { unit: 'USD', remaining: 1, limit: 10 } },
  ])
  const [duplicate, distinct] = visibleMagpieQuota(wallets, { hiddenWindows: ['Wallet'] }).accounts
  assert.equal(duplicate.credits, undefined, 'provider-specific wallet labels must not bypass hiding')
  assert.equal(distinct.credits.limit, 10, 'an independent account limit survives a hidden window with the same amount')
  const filtered = visibleMagpieQuota(monetary, { hiddenWindows: ['EUR'] })
  assert.equal(filtered.accounts[2].windows[0].reading, '¥42.50')
  assert.equal(filtered.accounts[2].credits, undefined, 'hidden amounts must not reappear as account-level credits')
  stateSchema.pick({ gatewayQuotas: true }).parse({ gatewayQuotas: [monetary] })
  const first = { provider: 'workbuddy', user: 'first@example.com', windows: [
    { name: 'Plan credits', unit: 'credits', amount: 500, limit: 500 },
    { name: 'Extra credits', unit: 'credits', amount: 3355.59, limit: 3392 },
    { name: 'Total credits · 7 days', unit: 'credits', amount: 3855.59, limit: 3892 },
    { name: 'Free model tokens', unit: 'tokens', amount: 1, limit: 100000 },
  ] }
  const second = { provider: 'workbuddy', user: 'second@example.com',
    windows: [{ name: 'Total credits', display: '100 / 100' }] }
  const free = { provider: 'qianfan', name: 'free', windows: [{ name: 'tokens', used: 15 }] }
  const cards = [first, second, free]
  const individual = await readCards(cards)
  assert.equal(individual.accounts[0].credits.remaining, 36.41)
  assert.equal(individual.accounts[0].windows[2].creditUsed, 3855.59)
  assert.equal(individual.accounts[0].windows[2].creditRemaining, 36.41)
  assert.equal(individual.accounts[0].windows[2].percent, 3855.59 / 3892 * 100)
  assert.equal(individual.accounts[1].windows[0].creditRemaining, 0)
  const combined = await readCards(cards, { mergeWorkBuddyAccounts: true })
  assert.deepEqual(combined.accounts.map(row => row.label), ['WorkBuddy × 2', individual.accounts[2].label])
  assert.deepEqual([combined.accounts[0].credits.used, combined.accounts[0].credits.limit, combined.accounts[0].credits.remaining], [3955.59, 3992, 36.41])
  assert.equal(combined.accounts[0].windows[0].percent, 3955.59 / 3992 * 100)
  stateSchema.pick({ gatewayQuotas: true }).parse({ gatewayQuotas: [combined] })
  const complete = await readCards([first, { ...first, user: second.user }], { mergeWorkBuddyAccounts: true, windowOrder: ['extra-credits', 'plan-credits', 'total-credits'] })
  assert.deepEqual(complete.accounts[0].windows.map(w => w.creditRemaining), [72.82, 0, 72.82])
  // #740: Magpie's Trae plugin reports used as a percentage, amount as the absolute count.
  const traeCard = { provider: 'trae', user: 'first@example.com', windows: [
    { name: 'Credits', unit: 'credits', used: 25, amount: 50, limit: 200 },
  ] }
  const otherTrae = { ...traeCard, user: 'foo@example.com', windows: [{ name: 'Credits', display: '12.25 / 20' }] }
  const mixed = [traeCard, first, otherTrae, { ...first, user: second.user }, free, traeCard]
  const cached = await queryGatewayQuota(ctx, source, { fetchImpl: async () => json({ cards: mixed }), deferMagpieDisplay: true })
  const byProvider = { mergeProviderAccounts: true }
  const totalsOnly = { ...byProvider, countDisplay: 'totalRemaining' }
  const merged = visibleMagpieQuota(cached, byProvider)
  assert.deepEqual(merged.accounts.map(a => a.provider), ['trae', 'workbuddy', 'workbuddy', 'workbuddy', 'qianfan'])
  assert.deepEqual(merged.accounts[0].windows.map(w => w.creditRemaining), [157.75], 'count each account once, even when masked labels match')
  assert.deepEqual(merged.accounts[1].windows.map(w => w.creditRemaining), [72.82, 0, 72.82])
  assert.deepEqual(merged.accounts.slice(2, 4).map(a => a.windows.map(w => w.label)), [['Free model tokens'], ['Free model tokens']])
  assert.ok(merged.accounts.slice(2, 4).every(a => !a.credits), 'account details never repeat credits included on the combined card')
  const withoutTokens = visibleMagpieQuota(cached, { ...byProvider, hiddenWindows: ['Free model tokens'] })
  assert.deepEqual(withoutTokens.accounts.map(a => a.provider), ['trae', 'workbuddy', 'qianfan'])
  // A non-credit row can be named "Credits" too. Its unit takes precedence over the label.
  const mixedUnits = [
    { ...traeCard, windows: [
      ...traeCard.windows, { name: 'Total credits', amount: 50, limit: 200 }, { name: '5h', used: 12 },
    ] },
    { ...otherTrae, balance: '¥4.50', windows: [
      { name: 'Credits', unit: 'USD', amount: 1, limit: 1000 }, { name: 'Total credits', amount: 1, limit: 50 },
    ] },
  ]
  const separate = await readCards(mixedUnits)
  const withDetails = await readCards(mixedUnits, byProvider)
  assert.deepEqual(withDetails.accounts[0].windows.map(w => w.creditRemaining), [199])
  assert.deepEqual(withDetails.accounts.slice(1).map(a => [a.label, a.windows]), [
    [separate.accounts[0].label, separate.accounts[0].windows.slice(2)],
    [separate.accounts[1].label, [separate.accounts[1].windows[0], separate.accounts[1].windows[2]]],
  ])
  stateSchema.pick({ gatewayQuotas: true }).parse({ gatewayQuotas: [withDetails] })
  const collapsed = await readCards(mixedUnits, totalsOnly)
  assert.deepEqual(collapsed.accounts.map(a => a.windows.map(w => w.creditRemaining)), [[199]])
  const cashOnly = mixedUnits.map(a => ({ ...a, windows: [{ name: 'Dollar Usage', unit: 'USD', limit: 100, amount: 1 }] }))
  assert.deepEqual((await readCards(cashOnly, totalsOnly)).accounts, (await readCards(cashOnly)).accounts)
  const overflow = await readCards(mixedUnits.map(a => ({ ...a, windows: [{ name: 'Credits', amount: 0, limit: 1e308 }] })), byProvider)
  assert.equal(overflow.accounts.length, 2)
  stateSchema.pick({ gatewayQuotas: true }).parse({ gatewayQuotas: [overflow] })
  const totals = visibleMagpieQuota(cached, totalsOnly)
  assert.deepEqual(totals.accounts.map(a => a.windows.map(w => [w.creditRemaining, w.creditLimit, w.percent])), [
    [[157.75, undefined, undefined]], [[72.82, undefined, undefined]], [[undefined, undefined, 15]],
  ])
  assert.equal(totals.accounts[0].label, 'Trae × 2')
  assert.equal(totals.accounts[1].label, 'WorkBuddy × 2')
  assert.ok(totals.magpieWindows.some(w => w.id === 'extra-credits'))
  stateSchema.pick({ gatewayQuotas: true }).parse({ gatewayQuotas: [totals] })
  const noTotals = visibleMagpieQuota(cached, { ...totalsOnly, hiddenWindows: ['total-credits'] })
  assert.equal(noTotals.accounts[0].windows.length, 0)
  assert.equal(noTotals.accounts[0].credits, undefined, 'the fallback must not reveal a hidden credit total')
  stateSchema.pick({ gatewayQuotas: true }).parse({ gatewayQuotas: [noTotals] })
  assert.equal(visibleMagpieQuota(cached, { mergeWorkBuddyAccounts: true }).accounts.length, 4)
  assert.equal(visibleMagpieQuota(cached, {}).accounts.length, 5, 'display changes leave the cache intact')
  const selected = visibleMagpieQuota(cached, { ...totalsOnly, hiddenAccountIds: [cached.accounts[0].id] })
  assert.equal(selected.accounts.find(a => a.provider === 'trae').windows[0].creditRemaining, 7.75)
  const newSelection = applyConfigPatch(sanitizeConfig({}), { gatewayQuotas: { sources: [{ ...source, ...totalsOnly }] } })
  assert.deepEqual(newSelection.errors, [])
  const savedSource = stateSchema.pick({ config: true }).parse({ config: sanitizeConfig(newSelection.config) }).config.gatewayQuotas.sources[0]
  assert.deepEqual(visibleMagpieQuota(cached, savedSource), totals)
  const simple = { provider: 'custom', name: 'same', credits: { unit: 'credits', remaining: 0 } }
  const directCredits = await readCards([simple, { ...simple, name: 'another', credits: { unit: '积分', used: 2, limit: 50 } },
    { ...simple, provider: 'custom-cn' }], totalsOnly)
  assert.deepEqual(directCredits.accounts.map(a => a.windows[0].creditRemaining), [48, 0])
  for (const extra of [
    { error: true }, { status: 'error' }, { provider: 'trae-cn' }, { windows: [{ name: 'Credits', used: 50 }] },
    { windows: [{ name: 'Credits', amount: 2, limit: 5, unit: 'usd' }] },
    { windows: [{ name: 'Credits', balance: 5, notReadSince: '2026-12-26' }] },
    { windows: ['daily', 'weekly'].map(name => ({ name, unit: 'credits', amount: 1, limit: 5 })) },
  ]) assert.equal((await readCards([traeCard, { ...otherTrae, ...extra }], byProvider)).accounts.length, 2)
  const onlyComponents = { ...traeCard, windows: [{ name: '套餐积分', balance: 0 }, { name: '额外积分', balance: 7 }] }
  assert.deepEqual((await readCards([onlyComponents], { countDisplay: 'totalRemaining' })).accounts[0].windows.map(w => w.creditRemaining), [7])
  const reordered = await readCards(cards, { accountOrder: [individual.accounts[1].id], windowOrder: ['total-credits'], hiddenWindows: ['extra-credits'] })
  assert.equal(reordered.accounts[0].id, individual.accounts[1].id)
  assert.equal(reordered.accounts[1].windows[0].creditRemaining, 36.41)
  assert.ok(!reordered.accounts[1].windows.some(w => w.label === 'Extra credits'))
  const qoder = await readCards([{ provider: 'qoder', windows: [{ name: 'Quota', display: '25 / 100' }] }])
  assert.equal(qoder.accounts[0].windows[0].creditRemaining, 75)
  assert.equal(qoder.accounts[0].windows[0].unit, 'credits')
  const hiddenAccountIds = [individual.accounts[1].id, individual.accounts[2].id]
  const savedSelection = applyConfigPatch(sanitizeConfig({}), { gatewayQuotas: { sources: [{ ...source, mergeWorkBuddyAccounts: true, hiddenAccountIds }] } })
  assert.deepEqual(savedSelection.errors, [])
  const reloaded = stateSchema.pick({ config: true }).parse({ config: sanitizeConfig(savedSelection.config) }).config.gatewayQuotas.sources[0]
  const hidden = await readCards(cards, reloaded)
  assert.deepEqual(hidden.accounts, individual.accounts.slice(0, 1))
  assert.deepEqual(hidden.magpieAccounts, individual.magpieAccounts, 'hidden cards can be restored without exposing unmasked identifiers')
  assert.deepEqual((await readCards(cards, { ...reloaded, hiddenAccountIds: [] })).accounts, combined.accounts)
  const stale = await readCards([first, { ...second, windows: [{ name: 'Total credits', notReadSince: '2026-12-01', amount: 0, limit: 100 }] }], { mergeWorkBuddyAccounts: true })
  assert.equal(stale.accounts.length, 2, 'an unread account remains visible on its own')
  assert.equal(stale.accounts[1].windows[0].reading, '—')
  const many = Array.from({ length: 18 }, (_, index) => ({ ...free, name: 'free-' + index }))
  const all = await readCards(many)
  assert.equal(all.accounts.length, 16)
  assert.equal(all.magpieAccounts.length, 18)
  const lastTwo = await readCards(many, { hiddenAccountIds: all.accounts.map(row => row.id) })
  assert.deepEqual(lastTwo.accounts.map(row => row.id), all.magpieAccounts.slice(-2).map(row => row.id))

  // 3) 鉴权/未配置/错误信封
  const forbidden = await queryGatewayQuota(ctx, source, { fetchImpl: async () => json({ status: 'forbidden' }) })
  assert.notEqual(forbidden.status, 'ok')
  assert.equal(forbidden.accounts.length, 0)

  const unconfigured = await queryGatewayQuota(ctx, source, { fetchImpl: async () => json({ status: 'unconfigured' }, 401) })
  assert.notEqual(unconfigured.status, 'ok')

  const failing = await queryGatewayQuota(ctx, source, { fetchImpl: async () => json({ status: 'error', message: 'boom' }) })
  assert.notEqual(failing.status, 'ok')
  assert.match(String(failing.message ?? ''), /boom|error/i)

  // 4) 无 cards 字段 -> CPA_RESPONSE_INVALID（不重试）
  let malformedCalls = 0
  const malformed = await queryGatewayQuota(ctx, source, {
    fetchImpl: async () => {
      malformedCalls++
      return json({ status: 'ok' })
    },
  })
  assert.equal(malformedCalls, 1, '结构错误不重试')
  assert.notEqual(malformed.status, 'ok')

  // 5) 重定向直接拒绝
  let redirectCalls = 0
  const redirected = await queryGatewayQuota(ctx, source, {
    fetchImpl: async () => {
      redirectCalls++
      return new Response(null, { status: 302, headers: { location: 'https://evil.example.com/' } })
    },
  })
  assert.equal(redirectCalls, 1, '3xx 不重试')
  assert.notEqual(redirected.status, 'ok')

  console.log('[ok] magpie 网关额度源：路径前缀、cards 映射、鉴权信封、结构校验与重定向拒绝通过')

  // 6) 适配 dsh-magpie-connector：地址留空时借用连接器线路与其凭据
  const connectorCtx = {
    get: name => (name === 'credentials' ? {
      resolve: async ref => ({ value: /MAGPIE_LINE_4028043B_API_KEY/.test(String(ref)) ? 'connector-key' : '' }),
    } : undefined),
  }
  const connectorSource = validateGatewaySource({ id: 'magpie-connector', type: 'magpie', baseURL: '', allowInsecureHttp: true, includeProviders: [] })
  assert.equal(connectorSource.baseURL, '', '地址留空是允许的')
  let connectorUrl = ''
  let connectorAuth = ''
  const viaConnector = await queryGatewayQuota(connectorCtx, connectorSource, {
    fetchImpl: async (url, init = {}) => {
      connectorUrl = String(url)
      connectorAuth = String(init.headers?.Authorization ?? '')
      return json({ status: 'ok', cards: [{ provider: 'codex', windows: [{ name: '5h', used: 12 }] }] })
    },
  })
  assert.equal(connectorUrl, 'http://100.88.187.27:3425/v1/magpie/quotas/cards', '借用连接器第一条线路')
  assert.equal(connectorAuth, 'Bearer connector-key', '借用连接器自己保存的 Key')
  assert.equal(viaConnector.accounts.length, 1)
  assert.equal(viaConnector.keySource, 'connector')

  // 地址明确指定时按地址匹配线路，且自身凭据优先
  const ownKeyCtx = { get: name => (name === 'credentials' ? { resolve: async ref => ({ value: /MAGPIE_GATEWAY_KEY/.test(String(ref)) ? 'own-key' : 'connector-key' }) } : undefined) }
  let explicitAuth = ''
  await queryGatewayQuota(ownKeyCtx, validateGatewaySource({ id: 'magpie-own', type: 'magpie', baseURL: 'https://magpie.abworks.cn/v1', allowedHosts: ['magpie.abworks.cn'] }), {
    fetchImpl: async (url, init = {}) => { explicitAuth = String(init.headers?.Authorization ?? ''); return json({ status: 'ok', cards: [] }) },
  })
  assert.equal(explicitAuth, 'Bearer own-key', '来源自己的凭据优先于连接器')

  // 既没有地址也没有连接器线路时给出可读错误
  process.env.DSH_HOME = join(home, 'absent')
  let missingLineRequests = 0
  const noLine = await queryGatewayQuota(ownKeyCtx, validateGatewaySource({ id: 'magpie-none', type: 'magpie', baseURL: '' }), {
    fetchImpl: async () => { missingLineRequests++; return json({ cards: [] }) },
  })
  assert.equal(missingLineRequests, 0)
  assert.notEqual(noLine.status, 'ok')
  assert.match(String(noLine.message ?? ''), /AUTH_FAILED|address|not configured/i)

  console.log('[ok] magpie 连接器适配：借用线路与 Key、自身凭据优先、无线路时报错通过')

  const saved = applyConfigPatch(sanitizeConfig({}), { gatewayQuotas: { sources: [connectorSource] } })
  assert.deepEqual(saved.errors, [])
  assert.equal(sanitizeConfig(saved.config).gatewayQuotas.sources[0].id, connectorSource.id)
  const quotaLabelState = stateSchema.pick({ config: true })
  const legacyConfig = sanitizeConfig({})
  assert.equal(legacyConfig.translateGatewayQuotaLabels, true)
  delete legacyConfig.translateGatewayQuotaLabels
  const translationOff = applyConfigPatch(legacyConfig, { translateGatewayQuotaLabels: false })
  assert.deepEqual(translationOff.errors, [])
  assert.equal(sanitizeConfig(translationOff.config).translateGatewayQuotaLabels, false)
  assert.equal(quotaLabelState.parse({ config: translationOff.config }).config.translateGatewayQuotaLabels, false)
  assert.ok(applyConfigPatch(legacyConfig, { translateGatewayQuotaLabels: 'false' }).errors.length)

  const gatewayState = stateSchema.pick({ gatewayQuotas: true })
  gatewayState.parse({ gatewayQuotas: [result] })
  const rawCards = await queryGatewayQuota(ctx, source, { fetchImpl: async () => json({ data: [
    { provider: 'deepseek', balance: '¥42.50', windows: [{ name: 'Chat', unlimited: true }] },
    { provider: 'claude', error: 'private upstream detail' },
    { provider: 'unitless', credits: { remaining: 5 } },
  ] }) })
  gatewayState.parse({ gatewayQuotas: [rawCards] })
  assert.equal(rawCards.accounts[0].windows[0].reading, '∞')
  assert.equal(rawCards.accounts[0].windows[1].reading, '¥42.50')
  // 余额窗口与缺失单位不再在服务端写死英文，交给客户端按 locale 套词条。
  assert.equal(rawCards.accounts[0].windows[1].label, '', '余额窗口标签留空由客户端本地化')
  assert.equal(rawCards.accounts[0].windows[1].scope, 'balance')
  assert.equal(rawCards.accounts.find(row => row.provider === 'unitless').credits.unit, '', '缺失的积分单位不回落为硬编码英文')
  assert.equal(rawCards.accounts[1].status, 'error')
  assert.ok(!JSON.stringify(rawCards).includes('private upstream detail'))
  process.env.DSH_HOME = home
  let blockedRequests = 0
  const blocked = await queryGatewayQuota(connectorCtx, { ...connectorSource, allowInsecureHttp: false }, {
    fetchImpl: async () => { blockedRequests++; return json({ cards: [] }) },
  })
  assert.match(blocked.message, /allowInsecureHttp/)
  assert.equal(blockedRequests, 0)
} finally {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  rmSync(home, { recursive: true, force: true })
}
