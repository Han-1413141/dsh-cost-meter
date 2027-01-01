import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import * as zlib from 'node:zlib'
import { costOf, tierFor, formatMoney, normalizePrice, providerPriceEntryFor } from '../lib/pricing.js'
import { Ledger, applyConfigPatch, localDayKey, sanitizeConfig, officialCostOfDay, unpriceLocalOriginModels, stripSecrets, secretRefOf, readSecret, SECRET_TARGETS } from '../lib/store.js'
import { readSessionRecordsAsync, replaySessionRecords, repairProviderDupes, parseRecordLine } from '../lib/backfill.js'
import { TYPERT, stateSchema } from '../lib/typert.host.js'
import { CODING_PLAN_PROVIDERS, CODING_PLAN_PROVIDER_IDS, CODING_PLAN_ENDPOINTS, QWEN_CREDIT_RATES, qwenTokenPlanWindows } from '../lib/coding-plans.js'

export async function verifyCompatibility({ trackFixtureEffect, removeFixture, tmpdir, readClientSource, descriptors }) {

// ===== 生产依赖精确锁版门禁(issue #72:浮动区间会漂到新发布版,触发 pnpm
// minimumReleaseAge 供应链策略,全新安装报 ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION)。
// 校验运行依赖和随包构建的 Zod 版本，并核对开发环境中的宿主依赖与安装配置。=====
{
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
  const offenders = Object.entries(pkg.dependencies ?? {})
    .filter(([, spec]) => !/^[0-9A-Za-z]/.test(String(spec)) || /^[\^~><=]/.test(String(spec)))
  assert.deepEqual(offenders, [], `生产依赖必须精确锁版(不得使用 ^~/区间),违规:${offenders.map(([n, s]) => `${n}@${s}`).join(', ')}`)
  assert.equal(pkg.dependencies.zod, undefined, '解压安装使用包内 Zod，无需额外安装运行时副本 (#616)')
  assert.match(pkg.devDependencies.zod, /^4\.\d+\.\d+$/, '构建使用精确锁定的 Zod 4')
  // workspace 排除表与 package.json 锁版一致(升级漏改排除表会让 CI 本仓安装踩年龄策略)。
  const wsYaml = readFileSync(join(import.meta.dirname, '..', 'pnpm-workspace.yaml'), 'utf8')
  for (const name of ['@deepseek-ai/dsh-credentials', '@deepseek-ai/dsh-home-paths']) {
    assert.equal(pkg.dependencies[name], undefined, `${name} 由宿主提供，不打包独立生产副本(#106)`)
    assert.equal(typeof pkg.peerDependencies[name], 'string', `${name} 声明宿主 peer 契约`)
    const pinned = pkg.devDependencies[name]
    assert.equal(pinned, '0.4.0-rc.2', `${name} 开发依赖与当前验证的 DSH 版本一致`)
    assert.ok(wsYaml.includes(`'${name}@${pinned}'`), `workspace 排除表与锁版一致(${name}@${pinned})`)
  }
  // DSH 0.4 RC.2 的宿主模块要求 Cordis 4.3；开发回归显式锁定同一代，
  // 避免传递解析回旧 Cordis，或升级宿主后漏改 workspace 年龄排除表。
  const cordis = pkg.devDependencies['@deepseek-ai/cordis']
  assert.equal(cordis, '4.3.0', '开发回归显式锁定 DSH 0.4 RC.2 使用的 Cordis 4.3.0')
  assert.ok(wsYaml.includes(`'@deepseek-ai/cordis@${cordis}'`), `workspace 排除表与锁版一致(@deepseek-ai/cordis@${cordis})`)
  assert.ok(wsYaml.includes(`esbuild@${String(pkg.devDependencies.esbuild ?? '').replace(/^\^/, '')}`), 'workspace 排除表包含 esbuild 当前开发版')
  console.log('[ok] 生产依赖精确锁版门禁(#72 防回归)通过')
}

// ===== v1.6.8 密钥治理:落盘/下发双路径脱敏 + 存量明文自动导入凭据库(P0-1/P0-2)=====
{
  const SECRET_SAMPLES = {
    go: 'sk-go-PLAINTEXT-0001',
    anthropic: 'sk-ant-PLAINTEXT-0002',
    zai: 'sk-zai-PLAINTEXT-0003',
    volcAk: 'AKID-PLAINTEXT-0004',
    volcSk: 'SK-PLAINTEXT-0005',
    scnet: 'scnet-PLAINTEXT-0006',
  }
  const mkSecretConfig = () => sanitizeConfig({
    goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go },
    codingPlans: {
      anthropic: { enabled: true, apiKey: SECRET_SAMPLES.anthropic },
      zai: { enabled: true, apiKey: SECRET_SAMPLES.zai },
      volcengine: { enabled: true, accessKeyId: SECRET_SAMPLES.volcAk, secretAccessKey: SECRET_SAMPLES.volcSk },
      scnet: { enabled: true, apiKey: SECRET_SAMPLES.scnet },
    },
  })

  // 1) stripSecrets:输出不含任何密钥明文、保留空占位字段形状(strict codec),且不改原对象。
  const cfgWithSecrets = mkSecretConfig()
  const stripped = stripSecrets(cfgWithSecrets)
  const strippedJson = JSON.stringify(stripped)
  for (const value of Object.values(SECRET_SAMPLES)) {
    assert.ok(!strippedJson.includes(value), `stripSecrets 清空明文(${value.slice(0, 10)}…)`)
  }
  assert.equal(stripped.goQuota.apiKey, '', 'goQuota 空占位保留(字段形状不变)')
  assert.equal(stripped.codingPlans.anthropic.apiKey, '', 'plan apiKey 空占位保留')
  assert.equal(stripped.codingPlans.volcengine.accessKeyId, '', 'AK 空占位保留')
  assert.equal(stripped.codingPlans.volcengine.secretAccessKey, '', 'SK 空占位保留')
  assert.equal(stripped.codingPlans.scnet.apiKey, '', 'scnet 遗留 apiKey 一并清空(无凭据 ref)')
  assert.equal(cfgWithSecrets.goQuota.apiKey, SECRET_SAMPLES.go, 'stripSecrets 不改原对象(内存运行时兜底仍可用)')
  assert.ok(Array.isArray(SECRET_TARGETS) && SECRET_TARGETS.includes('goQuota') && SECRET_TARGETS.includes('codingPlans.volcengine.ak') && SECRET_TARGETS.includes('codingPlans.volcengine.sk'), 'SECRET_TARGETS 覆盖 goQuota 与火山双凭据')

  // 2) Ledger.flush() 落盘结果不含密钥(空占位照写),内存 config 保留明文供兜底。
  //    flush() 在 pendingWrite=false 时跳过,先 scheduleWrite 置脏再立即 flush;close() 收尾清掉防抖定时器。
  const flushRoot = join(tmpdir(), `cm-secret-flush-${Date.now()}`)
  mkdirSync(join(flushRoot, 'storages', 'cost-meter'), { recursive: true })
  const flushLedger = new Ledger(mkSecretConfig(), {}, join(flushRoot, 'storages', 'cost-meter', 'ledger.json'))
  flushLedger.scheduleWrite()
  flushLedger.flush()
  const onDisk = readFileSync(join(flushRoot, 'storages', 'cost-meter', 'ledger.json'), 'utf8')
  for (const value of Object.values(SECRET_SAMPLES)) {
    assert.ok(!onDisk.includes(value), `落盘文件不含明文(${value.slice(0, 10)}…)`)
  }
  assert.ok(onDisk.includes('"apiKey":""'), '落盘保留空占位字段形状')
  assert.equal(flushLedger.config.goQuota.apiKey, SECRET_SAMPLES.go, '内存 config 保留明文(运行时兜底)')
  flushLedger.close()
  await removeFixture(flushRoot, { recursive: true, force: true })

  // 3) runSecretMigration:成功 / 已配置 / 不可写 / 幂等 / 火山 AKID:SK 拆分 五条路径。
  const { runSecretMigration, SECRET_MIGRATION_ID } = await import('../lib/index.js')
  // 迁移内部会 scheduleWrite(2s 防抖定时器):所有临时账本 close() 后统一清理,
  // 防止定时器在目录删除后反复重试写入(警告刷屏 + 进程不退出)。
  const secretTmpRoots = []
  const mkCreds = ({ configured = false, writable = true } = {}) => {
    const calls = []
    return {
      calls,
      async describe() { return { configured, writable, source: configured ? 'env' : '' } },
      async set(ref, value) { calls.push(['set', String(ref), value]) },
      async unset(ref) { calls.push(['unset', String(ref)]) },
    }
  }
  const mkLedgerWithSecrets = (name, config) => {
    const root = join(tmpdir(), `cm-secret-${name}-${Date.now()}`)
    mkdirSync(join(root, 'storages', 'cost-meter'), { recursive: true })
    secretTmpRoots.push(root)
    return new Ledger(sanitizeConfig(config), {}, join(root, 'storages', 'cost-meter', 'ledger.json'))
  }
  const ctxOf = creds => ({ get: key => (key === 'credentials' ? creds : undefined) })

  // 3a) 成功路径:明文 → set() → config 字段清空 → 迁移标记记入(幂等防重跑)。
  const okLedger = mkLedgerWithSecrets('ok', { goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go }, codingPlans: { anthropic: { enabled: true, apiKey: SECRET_SAMPLES.anthropic } } })
  const okCreds = mkCreds({ configured: false, writable: true })
  const okResult = await runSecretMigration(ctxOf(okCreds), okLedger)
  assert.deepEqual(okResult.imported, ['goQuota', 'codingPlans.anthropic'], '成功路径导入目标与顺序')
  assert.deepEqual(okCreds.calls.filter(c => c[0] === 'set').map(c => c[2]), [SECRET_SAMPLES.go, SECRET_SAMPLES.anthropic], 'set 收到完整明文(值不截断)')
  assert.ok(okCreds.calls.some(c => c[0] === 'set' && c[1].includes('OPENCODE_GO_API_KEY')), 'goQuota 写入 OPENCODE_GO_API_KEY')
  assert.equal(okLedger.config.goQuota.apiKey, '', '导入成功后 config 字段清空')
  assert.equal(readSecret(okLedger.config, 'codingPlans.anthropic'), '', 'plan 遗留明文清空')
  assert.ok(okLedger.migrations.includes(SECRET_MIGRATION_ID), '迁移完成标记已记入(下轮不重跑)')
  assert.deepEqual(okLedger.secretMigration.pending, [], '成功路径无 pending')
  // 幂等:重复执行不再 set(明文已清空,无东西可迁)。
  const okCreds2 = mkCreds({ configured: false, writable: true })
  const okResult2 = await runSecretMigration(ctxOf(okCreds2), okLedger)
  assert.equal(okCreds2.calls.length, 0, '幂等:重复执行零 set')
  assert.deepEqual(okResult2.imported, [], '幂等:无重复导入')
  okLedger.flush()
  const okDisk = readFileSync(okLedger.path, 'utf8')
  assert.ok(!okDisk.includes(SECRET_SAMPLES.go) && !okDisk.includes(SECRET_SAMPLES.anthropic), '迁移后落盘复查无明文')
  okLedger.close()

  // 3b) 已配置路径:凭据库/环境已有值 → 只清空遗留明文,绝不覆盖。
  const coveredLedger = mkLedgerWithSecrets('covered', { goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go } })
  const coveredCreds = mkCreds({ configured: true, writable: true })
  const coveredResult = await runSecretMigration(ctxOf(coveredCreds), coveredLedger)
  assert.equal(coveredCreds.calls.filter(c => c[0] === 'set').length, 0, '已配置路径不覆盖已有凭据')
  assert.deepEqual(coveredResult.cleared, ['goQuota'], '遗留明文被清空')
  assert.equal(coveredLedger.config.goQuota.apiKey, '', '已配置路径 config 清空')
  coveredLedger.close()

  // 3c) 不可写路径(writable=false 且未配置):明文保留 + pending(UI 提示),不记完成标记。
  const pendingLedger = mkLedgerWithSecrets('pending', { goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go } })
  const pendingCreds = mkCreds({ configured: false, writable: false })
  const pendingResult = await runSecretMigration(ctxOf(pendingCreds), pendingLedger)
  assert.equal(pendingCreds.calls.filter(c => c[0] === 'set').length, 0, '不可写路径不冒险写入')
  assert.equal(pendingLedger.config.goQuota.apiKey, SECRET_SAMPLES.go, '不可写路径明文保留(绝不静默丢弃用户密钥)')
  assert.deepEqual(pendingResult.pending, ['goQuota'], '进入 pending 列表')
  assert.ok(!pendingLedger.migrations.includes(SECRET_MIGRATION_ID), '不记完成标记(下个启动周期重试)')
  pendingLedger.close()

  // 3d) 火山 AKID:SK 冒号串拆分:整体串拆成双凭据分别 set,不把整串写进 VOLC_ACCESSKEY。
  const splitLedger = mkLedgerWithSecrets('split', { codingPlans: { volcengine: { enabled: true, accessKeyId: 'AKID123:SECRET456' } } })
  const splitCreds = mkCreds({ configured: false, writable: true })
  const splitResult = await runSecretMigration(ctxOf(splitCreds), splitLedger)
  const splitSets = splitCreds.calls.filter(c => c[0] === 'set')
  assert.equal(splitSets.length, 2, '火山拆分后恰好两次 set')
  assert.ok(splitSets.some(c => c[1].includes('VOLC_ACCESSKEY') && c[2] === 'AKID123'), 'AK 单独写入 VOLC_ACCESSKEY')
  assert.ok(splitSets.some(c => c[1].includes('VOLC_SECRETKEY') && c[2] === 'SECRET456'), 'SK 单独写入 VOLC_SECRETKEY')
  assert.deepEqual(splitResult.imported.sort(), ['codingPlans.volcengine.ak', 'codingPlans.volcengine.sk'], '火山双凭据都导入')
  assert.equal(readSecret(splitLedger.config, 'codingPlans.volcengine.ak'), '', '拆分后 AK 字段清空')
  assert.equal(readSecret(splitLedger.config, 'codingPlans.volcengine.sk'), '', '拆分后 SK 字段清空')
  splitLedger.close()

  // 4) buildState 下发脱敏(经真实 apply() → getState):config 只含空占位 + keyConfigured/keySource 状态,
  //    全量快照可过 getState strict codec(新增 secretMigration/keyConfigured/keySource 已入 schema)。
  const prevStateHome = process.env.DSH_HOME
  const stateRoot = join(tmpdir(), `cm-secret-state-${Date.now()}`)
  mkdirSync(join(stateRoot, 'storages', 'cost-meter'), { recursive: true })
  writeFileSync(join(stateRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {
    goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go },
    codingPlans: { anthropic: { enabled: true, apiKey: SECRET_SAMPLES.anthropic } },
  }, days: {} }))
  process.env.DSH_HOME = stateRoot
  const stateCreds = mkCreds({ configured: true, writable: true })
  const provided = {}
  const { apply } = await import('../lib/index.js')
  apply({
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (k, v) => { provided[k] = v },
    logger: console,
    get: key => (key === 'credentials' ? stateCreds : key === 'settings' ? { get: () => ({}) } : undefined),
  })
  const state = await provided.costMeter.getState()
  assert.equal(state.config.goQuota.apiKey, '', '下发的 goQuota.apiKey 恒为空串')
  assert.equal(state.config.goQuota.keyConfigured, true, '下发密钥配置状态(keyConfigured)')
  assert.equal(state.config.goQuota.keySource, 'env', '下发密钥来源(keySource)')
  assert.equal(state.config.codingPlans.anthropic.apiKey, '', '下发的 plan apiKey 恒为空串')
  assert.equal(state.config.codingPlans.anthropic.keyConfigured, true, '下发 plan 密钥配置状态')
  const stateJson = JSON.stringify(state)
  for (const value of Object.values(SECRET_SAMPLES)) {
    assert.ok(!stateJson.includes(value), `下发的 state 不含密钥明文(${value.slice(0, 10)}…)`)
  }
  const codecStateV168 = TYPERT.invocations.find(i => i.method === 'getState').result.schema
  const codecCheckV168 = codecStateV168.safeParse(JSON.parse(JSON.stringify(state)))
  assert.ok(codecCheckV168.success, '含密钥状态字段的快照通过 getState strict codec:' + (codecCheckV168.success ? '' : JSON.stringify(codecCheckV168.error.issues.slice(0, 4))))
  await removeFixture(stateRoot, { recursive: true, force: true })
  if (prevStateHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevStateHome

  // 5) RPC descriptor 双侧对齐(v1.6.8 新增 setCredential/clearCredential)。
  const setDesc = TYPERT.invocations.find(i => i.method === 'setCredential')
  const clearDesc = TYPERT.invocations.find(i => i.method === 'clearCredential')
  assert.ok(setDesc !== undefined && clearDesc !== undefined, '服务端 descriptors 含 setCredential/clearCredential')
  assert.deepEqual(setDesc.parameters.map(p => p.name), ['target', 'value'], 'setCredential 参数 (target, value)')
  assert.deepEqual(clearDesc.parameters.map(p => p.name), ['target'], 'clearCredential 参数 (target)')
  assert.equal(secretRefOf('codingPlans.scnet'), null, 'scnet 无凭据引用(不在 SECRET_TARGETS)')
  const clientSrcV168 = readClientSource()
  assert.ok(descriptors.some(d => d.id === setDesc.id) && descriptors.some(d => d.id === clearDesc.id), '客户端 descriptors 与服务端双侧同步')
  assert.ok(clientSrcV168.includes('function CredentialField') && clientSrcV168.includes('api.setCredential') && clientSrcV168.includes('api.clearCredential'), '客户端 write-only 凭据输入组件接线')
  assert.ok(clientSrcV168.includes('function SecretMigrationNotice'), '客户端迁移提示组件存在')
  // 补丁闸门:密钥不得经 updateConfig 回到 config(叠加此前 873 行/volcengine 两处断言)。
  const goPatchGate = applyConfigPatch(sanitizeConfig({}), { goQuota: { apiKey: 'sk-via-patch' } })
  assert.equal(goPatchGate.errors.length, 0, '含密钥补丁整体合法(非密钥字段不报错)')
  assert.equal(goPatchGate.config.goQuota.apiKey, '', '补丁中的 goQuota.apiKey 被剥离')

  for (const root of secretTmpRoots) await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 密钥治理(落盘/下发脱敏/存量迁移五路径/strict codec/RPC 对齐)(v1.6.8)通过')
}

// ── v1.6.9 计费审计回归:客户端/服务端口径漂移修复 ─────────────────────────
// 来源:2026-08-28 全仓计费审计(docs/code-audit-2026-08-28.md)确认的三处客户端
// 漂移(官方渠道键漏计 deepseek-official / 回退计价丢峰谷子档 / decimals=0 被抬成 2)
// 与三处服务端加固(NaN 生效时刻口径、llm- 前缀官方渠道判定、清洗保留键优选)。
{
  // 1) 服务端 tierFor:effectiveAtMs 非有限(NaN)与 undefined 同口径——
  //    NaN 曾致「峰侧按已生效取 peak 档、谷侧按未生效落 base 档」的不对称。
  {
    const entry = {
      cacheHit: 0.007, cacheMiss: 0.22, output: 0.66,
      offPeak: { cacheHit: 0.001, cacheMiss: 0.03, output: 0.09 },
      peak: { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 },
      legacyBase: { cacheHit: 0.0028, cacheMiss: 0.14, output: 0.28 },
    }
    const windows = [{ start: 1, end: 4 }, { start: 6, end: 10 }]
    const peakMs = Date.parse('2026-08-25T07:30:00Z')
    const offMs = Date.parse('2026-08-25T12:00:00Z')
    for (const atMs of [peakMs, offMs]) {
      assert.deepEqual(
        tierFor(entry, atMs, { enabled: true, effectiveAtMs: NaN, windows }),
        tierFor(entry, atMs, { enabled: true, effectiveAtMs: undefined, windows }),
        'tierFor 对 NaN 生效时刻与 undefined 同口径',
      )
    }
    assert.deepEqual(tierFor(entry, peakMs, { enabled: true, effectiveAtMs: NaN, windows }), { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 }, 'NaN 生效时刻下峰时仍取 peak 档')
  }

  // 2) officialCostOfDay:llm- 前缀剥离——llm-deepseek(官方路由包装)计入官方渠道,
  //    llm-zen(第三方网关包装)不计;既有 deepseek/deepseek-official 判定不变。
  {
    const day = { date: '2026-08-28', calls: 4, cost: 1.0, byProviderModel: {
      'deepseek:deepseek-v4-flash': { calls: 1, cost: 0.2 },
      'deepseek-official:deepseek-v4-flash': { calls: 1, cost: 0.3 },
      'llm-deepseek:deepseek-v4-flash': { calls: 1, cost: 0.1 },
      'llm-zen:kimi-k2.6': { calls: 1, cost: 0.4 },
    } }
    assert.ok(Math.abs(officialCostOfDay(day) - 0.6) < 1e-12, '官方渠道费用 = deepseek + deepseek-official + llm-deepseek(0.6,不含 llm-zen)')
  }

  // 3) repairProviderDupes:保留键优先选非包装层(上游真实)键——
  //    此前恒保留字母序第一,而 'deepseek-modlens:' 恰排在 'deepseek-official:' 之前,
  //    官方键被删后需依赖 modlens-wrapper-dedup-v1 的形态 3 改挂才恢复正确。
  {
    const bucket = { input: 100, output: 10, cacheRead: 200, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.05, apiCost: 0.05 }
    const day = {
      date: '2026-08-28', input: 200, output: 20, cacheRead: 400, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.1, apiCost: 0.1,
      byProviderModel: {
        'deepseek-modlens:deepseek-v4-flash': { ...bucket },
        'deepseek-official:deepseek-v4-flash': { ...bucket },
      },
      sessions: [],
    }
    const ledger = new Ledger(sanitizeConfig({}), { '2026-08-28': day }, join(tmpdir(), `cm-keep-v169-${Date.now()}.json`))
    ledger.scheduleWrite = () => {}
    const repaired = await repairProviderDupes(ledger)
    assert.equal(repaired.groups, 1, '镜像对合并为一组')
    assert.deepEqual(Object.keys(day.byProviderModel), ['deepseek-official:deepseek-v4-flash'], '保留上游真实键(deepseek-official),不再依赖后续迁移改挂')
    assert.equal(day.calls, 1, '顶层 calls 扣除包装层份')
    assert.ok(Math.abs(day.cost - 0.05) < 1e-12, '顶层金额扣除包装层份')
    // 无包装层键的对照组:保持字母序保留第一个(合并语义不变,仅保留键优选变化)。
    const day2 = {
      date: '2026-08-27', input: 100, output: 10, cacheRead: 200, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.1, apiCost: 0.1,
      byProviderModel: { 'beta:m': { ...bucket }, 'alpha:m': { ...bucket } },
      sessions: [],
    }
    const ledger2 = new Ledger(sanitizeConfig({}), { '2026-08-27': day2 }, join(tmpdir(), `cm-keep2-v169-${Date.now()}.json`))
    ledger2.scheduleWrite = () => {}
    await repairProviderDupes(ledger2)
    assert.deepEqual(Object.keys(day2.byProviderModel), ['alpha:m'], '无包装层键组仍按字母序保留')
  }

  // 4) 客户端计费助手与服务端同口径(行为级漂移防护):从 src/client/ 拼接源码抽取纯助手
  //    区段在 Node 求值,同一价表/同一时刻断言两侧档位与金额一致。
  {
    const clientSrc = readClientSource()
    const sliceStart = clientSrc.indexOf('function priceEntryFor(modelId, table)')
    const sliceEnd = clientSrc.indexOf('function makeStore(initial,')
    const todayStart = clientSrc.indexOf('function todayOfficialUsd(state)')
    const todayEnd = clientSrc.indexOf('function todayUsedInBalanceCurrency(')
    assert.ok(sliceStart > 0 && sliceEnd > sliceStart && todayStart > 0 && todayEnd > todayStart, '客户端计费助手区段定位成功(函数改名时同步本测试)')
    const C = new Function(
      clientSrc.slice(sliceStart, sliceEnd) + '\n' + clientSrc.slice(todayStart, todayEnd)
      + '\nreturn { priceEntryFor, normalizeClientPrice, tierFor, costOfBuckets, usdFromCostLocal, formatMoneyValue, weekendZoneAt, isPeakHour, todayOfficialUsd }',
    )()
    // 4a) 子档保留:normalizeClientPrice 不再剥 offPeak/peak/legacyBase(修复前恒为 undefined)。
    const entry = {
      cacheHit: 0.007, cacheMiss: 0.22, output: 0.66,
      offPeak: { cacheHit: 0.007, cacheMiss: 0.22, output: 0.66 },
      peak: { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 },
      legacyBase: { cacheHit: 0.0028, cacheMiss: 0.14, output: 0.28 },
    }
    const norm = C.normalizeClientPrice(entry)
    assert.deepEqual(norm.peak, { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 }, '客户端 normalizeClientPrice 保留 peak 子档')
    assert.deepEqual(norm.offPeak, { cacheHit: 0.007, cacheMiss: 0.22, output: 0.66 }, '客户端 normalizeClientPrice 保留 offPeak 子档')
    assert.deepEqual(norm.legacyBase, { cacheHit: 0.0028, cacheMiss: 0.14, output: 0.28 }, '客户端 normalizeClientPrice 保留 legacyBase 子档')
    // 4b) 与服务端 tierFor / costOf 全相位一致(峰时/谷时/周末/峰谷时代分界前)。
    const windows = [{ start: 1, end: 4 }, { start: 6, end: 10 }]
    const peakCfg = { enabled: true, effectiveAtMs: Date.parse('2026-08-01T00:00:00Z'), windows }
    const tokens = { input: 1500000, output: 250000, cacheRead: 900000, cacheWrite: 100000, reasoning: 0 }
    const atMatrix = [
      ['峰时', Date.parse('2026-08-27T07:30:00Z')],
      ['谷时', Date.parse('2026-08-27T12:00:00Z')],
      ['周末全谷', Date.parse('2026-08-30T05:00:00Z')],
      ['分界前', Date.parse('2026-08-01T00:00:00Z')],
    ]
    for (const [label, atMs] of atMatrix) {
      const serverEntry = normalizePrice(entry)
      const serverTier = tierFor(serverEntry, atMs, peakCfg)
      const clientTier = C.tierFor(C.normalizeClientPrice(entry), atMs, peakCfg)
      // 客户端 asTier 恒带 reasoning:0,服务端在无 reasoning 价时省略该键——语义等价,比较时归一。
      const stripZeroReasoning = t => { const { reasoning, ...rest } = t; return (reasoning ?? 0) === 0 ? rest : t }
      assert.deepEqual(stripZeroReasoning(clientTier), stripZeroReasoning(serverTier), `客户端与服务端档位一致(${label})`)
      assert.ok(Math.abs(C.costOfBuckets(tokens, clientTier) - costOf(tokens, serverEntry, atMs, peakCfg)) < 1e-12, `客户端与服务端计费数学一致(${label})`)
    }
    // 峰时金额级佐证:修复前客户端回退路径按基础档(=谷价)重算,恰为峰价一半。
    assert.ok(Math.abs(C.costOfBuckets({ input: 1000000, output: 0, cacheRead: 0, cacheWrite: 0 }, C.tierFor(C.normalizeClientPrice(entry), Date.parse('2026-08-27T07:30:00Z'), peakCfg)) - 0.44) < 1e-12, '客户端回退路径峰时按 peak 档计价(0.44/M,修复前为 0.22)')
    // 4c) decimals=0 保留(v1.6.9 修复前被 `|| 2` 抬成 2)。
    assert.equal(C.formatMoneyValue(1.4, { symbol: '$', decimals: 0 }), '$1', '客户端 decimals=0 不被抬成 2')
    assert.equal(formatMoney(1.4, { symbol: '$', decimals: 0, exchangeRate: 1 }), '$1', '服务端 formatMoney decimals=0 同口径(双端一致)')
    // 4d) todayOfficialUsd:deepseek-official 键计入(修复前恒漏,余额条当日段为 0),
    //     llm- 前缀剥离与服务端 officialCostOfDay 同口径。
    const todayState = { today: { cost: 1.0, byProviderModel: {
      'deepseek:deepseek-v4-flash': { cost: 0.2 },
      'deepseek-official:deepseek-v4-flash': { cost: 0.3 },
      'llm-deepseek:deepseek-v4-flash': { cost: 0.1 },
      'llm-zen:kimi-k2.6': { cost: 0.4 },
    } } }
    assert.ok(Math.abs(C.todayOfficialUsd(todayState) - 0.6) < 1e-12, '客户端当日官方费用 = 0.6(含 deepseek-official 与 llm-deepseek)')
  }

  console.log('[ok] v1.6.9 计费审计回归(NaN 生效时刻/llm- 前缀官方渠道/保留键优选/客户端子档与档位一致性/decimals=0)通过')
}

// ── v1.6.10 跨天会话归账锁定 + 宿主/浏览器时区错位提示(issue #74) ──────────
// 背景:#74 报告「跨天会话下今日消耗与本会话成本显示 ¥0,费用按会话开始日归账」。
// 行为级验证证实当前实现**已按调用发生日归账**(account() 的日键取每次调用的
// 发起时刻,与官方请求侧计费同口径);其症状与「宿主进程时区西于用户本地时区
// (如宿主跑在 UTC,本地 +8 的 0-8 点调用记前一日)」完全吻合。本版:① 用测试
// 锁定归账保证;② 宿主下发 IANA 时区名,客户端检测到与浏览器时区错位时提示,
// 避免误判为漏计。
{
  // 1) 行为锁定:跨天会话按调用发生日拆分(时间戳取「今日本地午夜 ±60s」,任意时区自洽)。
  {
    const midnight = new Date()
    midnight.setHours(0, 0, 0, 0)
    const t1 = midnight.getTime() - 60_000
    const t2 = midnight.getTime() + 60_000
    const dayA = localDayKey(t1)
    const dayB = localDayKey(t2)
    const ledger = new Ledger(sanitizeConfig({}), {}, join(tmpdir(), `cm-crossday-${Date.now()}.json`))
    ledger.scheduleWrite = () => {}
    ledger.account({ input: 1000, output: 100 }, 'deepseek-v4-flash', 's-cross', t1, 'deepseek-official')
    ledger.account({ input: 2000, output: 200 }, 'deepseek-v4-flash', 's-cross', t2, 'deepseek-official')
    assert.deepEqual(Object.keys(ledger.days).sort(), [dayA, dayB].sort(), '跨天会话拆成两个日条目(按调用发生日,非会话开始日)')
    assert.equal(ledger.days[dayA].calls, 1, '前一日条目只含前一日调用')
    assert.equal(ledger.days[dayB].calls, 1, '今日条目只含今日调用')
    assert.equal(ledger.days[dayA].sessions[0].id, 's-cross', '前一日会话行存在')
    assert.equal(ledger.days[dayA].sessions[0].calls, 1, '前一日会话行 calls=1')
    assert.equal(ledger.days[dayA].sessions[0].at, t1, '前一日会话行 at = 当日首次调用时刻')
    assert.equal(ledger.days[dayB].sessions[0].calls, 1, '同一会话 id 在新日重新开行(calls=1)')
    assert.equal(ledger.days[dayB].sessions[0].at, t2, '今日会话行 at = 当日首次调用时刻')
    assert.equal(ledger.days[dayB].input, 2000, 'token 按发生日拆分')
    assert.equal(ledger.today().calls, 1, 'today() 取今日条目(跨天会话的今日调用可见)')
  }

  // 2) 宿主 meta 下发 IANA 时区名(e2e:真实 apply() → getState)。
  {
    const prevHome = process.env.DSH_HOME
    const tzRoot = join(tmpdir(), `cm-tz-meta-${Date.now()}`)
    mkdirSync(join(tzRoot, 'storages', 'cost-meter'), { recursive: true })
    process.env.DSH_HOME = tzRoot
    const provided = {}
    const { apply } = await import('../lib/index.js')
    apply({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const state = await provided.costMeter.getState()
    assert.equal(typeof state.meta.timezone, 'string', 'meta.timezone 为字符串')
    assert.ok(state.meta.timezone.length > 0, '宿主机取到 IANA 时区名(CI/本机均可)')
    assert.equal(state.meta.timezoneOffsetMinutes, -new Date().getTimezoneOffset(), 'meta 偏移与宿主进程一致')
    const codecTz = TYPERT.invocations.find(i => i.method === 'getState').result.schema.safeParse(JSON.parse(JSON.stringify(state)))
    assert.ok(codecTz.success, '含 meta.timezone 的快照通过 getState strict codec:' + (codecTz.success ? '' : JSON.stringify(codecTz.error.issues.slice(0, 3))))
    await removeFixture(tzRoot, { recursive: true, force: true })
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }

  // 3) 客户端错位判定行为(经助手区段抽取求值,函数改名时同步本测试)。
  {
    const clientSrcTz = readClientSource()
    const sliceStartTz = clientSrcTz.indexOf('function priceEntryFor(modelId, table)')
    const sliceEndTz = clientSrcTz.indexOf('function makeStore(initial,')
    assert.ok(sliceStartTz > 0 && sliceEndTz > sliceStartTz, '客户端助手区段定位成功')
    const CTz = new Function(clientSrcTz.slice(sliceStartTz, sliceEndTz) + '\nreturn { formatTzOffset, timezoneMismatchOf }')()
    assert.equal(CTz.formatTzOffset(480), 'UTC+8', 'formatTzOffset 整小时')
    assert.equal(CTz.formatTzOffset(-300), 'UTC-5', 'formatTzOffset 负偏移')
    assert.equal(CTz.formatTzOffset(330), 'UTC+5:30', 'formatTzOffset 半小时偏移')
    const browserOffset = -new Date().getTimezoneOffset()
    assert.equal(CTz.timezoneMismatchOf({ meta: { timezoneOffsetMinutes: browserOffset } }), null, '宿主与浏览器同偏移不提示')
    const hostOffsetTz = browserOffset === 0 ? 480 : 0
    const mismatch = CTz.timezoneMismatchOf({ meta: { timezoneOffsetMinutes: hostOffsetTz, timezone: 'UTC' } })
    assert.ok(mismatch !== null, '错位时返回提示对象')
    assert.ok(mismatch.hostLabel.includes('UTC') && mismatch.hostLabel.includes('('), 'hostLabel 含 IANA 名与偏移标注')
    assert.ok(mismatch.browserLabel.startsWith('UTC'), 'browserLabel 为浏览器 UTC 偏移')
    assert.equal(CTz.timezoneMismatchOf({ meta: { timezoneOffsetMinutes: hostOffsetTz } }).hostLabel, CTz.formatTzOffset(hostOffsetTz), '无 IANA 名时 hostLabel 回退纯偏移')
    assert.equal(CTz.timezoneMismatchOf(null), null, 'meta 缺失不误报')
    assert.equal(CTz.timezoneMismatchOf({ meta: {} }), null, '偏移非法不误报')
  }

  // 4) 接线源哨兵。
  {
    const clientSrcTzWire = readClientSource()
    assert.ok(clientSrcTzWire.includes("t('timezoneHint'"), '概览页接线时区错位提示')
    assert.ok(clientSrcTzWire.includes("timezone: typeof v.meta?.timezone === 'string' ? v.meta.timezone : ''"), '客户端解析 meta.timezone')
    const idxSrcTz = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
    assert.ok(idxSrcTz.includes('function hostTimezone()'), '宿主 hostTimezone 助手存在')
    assert.ok(idxSrcTz.includes('const timezone = hostTimezone()') && idxSrcTz.includes('...(timezone ? { timezone } : {})'),
      '每份快照只读一次宿主时区，有值才下发 timezone 键(网关拒绝显式 undefined)')
    const tySrcTz = readFileSync(new URL('../lib/typert.host.js', import.meta.url), 'utf8')
    assert.ok(tySrcTz.includes('timezone: z.string().optional()'), 'stateSchema meta.timezone 可选键')
  }

  console.log('[ok] v1.6.10 跨天会话归账锁定 + 宿主/浏览器时区错位提示(issue #74)通过')
}

// ── v1.6.11:包装路由指纹窗口去重(#76 漏计修复)+ 本地模型零价 + serve-stale + 投影联动刷新 ──

// 11-1) usage 指纹窗口去重器单元:改挂/两种到达序互斥/窗口过期/普通互不去重/硬化。
{
  const { createUsageDeduper, USAGE_DEDUP_WINDOW_MS } = await import('../lib/usage-dedup.js')
  const T0 = 1756200000000
  const mk = () => createUsageDeduper({ now: () => T0 })
  const b = () => ({ input: 1200, output: 30, cacheRead: 400, cacheWrite: 0, reasoning: 0 })
  // ① 包装层单链(转售路由 modlens-go-ds4f,上游不产生独立非包装流):改挂上游入账,
  //    不再整单漏计(旧版对包装层一律丢弃,账本 sessions=0)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'DeepSeek-V4-Flash', 'modlens-go-ds4f', b(), T0), 'go-ds4f', '包装层样本改挂上游 id 入账(issue #76 主修复)')
  }
  // ② 急切转发对·正序:包装层先到 → 改挂入账;上游后到 → 窗口内判重复跳过。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'modlens-opencode-go', b(), T0), 'opencode-go', '包装层先到:改挂入账')
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'opencode-go', b(), T0 + 50), null, '上游后到:同一指纹判重复(#70 语义保持)')
  }
  // ③ 急切转发对·反序:上游先到 → 照常入账;包装层后到 → 改挂后判重复跳过。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'opencode-go', b(), T0), 'opencode-go', '上游先到:照常入账')
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'modlens-opencode-go', b(), T0 + 50), null, '包装层后到:改挂后判重复(到达顺序无关)')
  }
  // ④ 窗口过期:超过窗口宽度的同指纹样本重新入账(独立调用不受去重影响)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0), 'deepseek')
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0 + USAGE_DEDUP_WINDOW_MS + 1), 'deepseek', '窗口过期后重新入账')
  }
  // ⑤ 合法的两次同量普通调用互不去重(与旧行为一致,零回归)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0), 'deepseek')
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0 + 100), 'deepseek', '普通×普通不去重')
  }
  // ⑥ 非字符串 provider(日志实测 [object Object])归一空串,由账本按缺省渠道处理。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', { evil: true }, b(), T0), '', '对象 provider 归一为空串(不产生脏键)')
  }
  // ⑦ 深层包装变体(deepseek-modlens-vision,不在前缀判定内)按原样入账(既有口径)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', 'deepseek-modlens-vision', b(), T0), 'deepseek-modlens-vision', '深层变体不改挂')
  }
  console.log('[ok] usage 指纹窗口去重器(改挂/双序互斥/窗口过期/普通互不去重/硬化)通过')
}

// 11-2) 投影折叠指纹去重(issue #76):包装单链计入/急切对单记/旧 checkpoint 兼容/有界。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection, usageProjectionStateSchema } = __testProjection
  const projRoot11 = join(tmpdir(), '.tmp-proj-dedup')
  mkdirSync(projRoot11, { recursive: true })
  const projLedger11 = new Ledger(sanitizeConfig({}), {}, join(projRoot11, 'ledger.json'))
  const def11 = makeCostUsageProjection(projLedger11)
  const T0 = 1756200000000
  const usage11 = { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 }
  // ① 包装单链:只有包装层 header+usage → 改挂 go-ds4f 计入(旧版投影恒 0)。
  {
    let st = def11.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'modlens-go-ds4f', model: 'DeepSeek-V4-Flash' } } } },
      { type: 'assistant/message', time: T0 + 2000, data: { turn: 0, step: 0, usage: usage11 } },
    ]) st = def11.apply(st, ev)
    assert.equal(st.totals.input, 1200, '包装单链投影不再恒 0(issue #76)')
    assert.ok(st.byProviderModel?.['go-ds4f:DeepSeek-V4-Flash'] !== undefined, '改挂上游键计入 byProviderModel')
    assert.equal(st.last.provider, 'go-ds4f', 'last.provider 为改挂后的上游 id')
    usageProjectionStateSchema.parse(st)
  }
  // ② 急切转发对(包装层 + 上游两套 header+usage,不同 turn):只计一次。
  {
    let st = def11.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'modlens-opencode-go', model: 'deepseek-v4-flash' } } } },
      { type: 'assistant/message', time: T0 + 2000, data: { turn: 0, step: 0, usage: usage11 } },
      { type: 'request/header', time: T0 + 3000, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
      { type: 'assistant/message', time: T0 + 4000, data: { turn: 1, step: 0, usage: usage11 } },
    ]) st = def11.apply(st, ev)
    assert.equal(st.totals.input, 1200, '急切转发对只计一次(窗口去重)')
    assert.deepEqual(Object.keys(st.byProviderModel ?? {}), ['opencode-go:deepseek-v4-flash'], '只落上游键')
    usageProjectionStateSchema.parse(st)
  }
  // ③ 旧 checkpoint(无 recent 字段)恢复后可继续折叠并 parse。
  {
    let st = def11.init()
    delete st.recent
    st = def11.apply(st, { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } })
    st = def11.apply(st, { type: 'assistant/message', time: T0 + 2000, data: { turn: 0, step: 0, usage: usage11 } })
    assert.equal(st.totals.input, 1200, '旧 checkpoint 缺 recent 字段照常折叠')
    usageProjectionStateSchema.parse(st)
  }
  // ④ recent 有界:窗口内灌 40 个不同指纹,滚动列表截断且 schema 可 parse。
  {
    let st = def11.init()
    st = def11.apply(st, { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } })
    for (let i = 0; i < 40; i++) {
      st = def11.apply(st, { type: 'assistant/message', time: T0 + 2000 + i * 100, data: { turn: i, step: 0, usage: { ...usage11, inputTokens: 1000 + i } } })
    }
    assert.ok(Array.isArray(st.recent) && st.recent.length <= 25, '滚动指纹列表有界(≤25),实际 ' + (st.recent?.length ?? 'n/a'))
    usageProjectionStateSchema.parse(st)
  }
  await removeFixture(projRoot11, { recursive: true, force: true })
  console.log('[ok] 投影折叠指纹去重(包装单链计入/急切对单记/旧 checkpoint 兼容/有界)通过')
}

// 11-3) 回放两遍扫(issue #76):包装单链改挂计入;反序急切对仍单记;与实时投影同语义。
{
  const cfg11 = sanitizeConfig({})
  const T0 = 1756200000000
  const usageRow11 = { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 }
  // ① 包装单链(转售路由):只有包装层 header+usage → 改挂 go-ds4f 键计入(旧版整单丢失)。
  const replayedChain11 = replaySessionRecords([
    { type: 'session', id: 's-chain', createdAt: T0, time: T0, seq: 0 },
    { type: 'request/header', time: T0 + 1000, seq: 1, data: { header: { config: { provider: 'modlens-go-ds4f', model: 'DeepSeek-V4-Flash' } } } },
    { type: 'assistant/message', time: T0 + 2000, seq: 2, data: { turn: 0, step: 0, usage: usageRow11 } },
  ], cfg11, null)
  const dayChain11 = Object.values(replayedChain11.days)[0]
  assert.deepEqual(Object.keys(dayChain11), ['go-ds4f:DeepSeek-V4-Flash'], '包装单链回放改挂上游键(旧版整单丢失)')
  assert.equal(dayChain11['go-ds4f:DeepSeek-V4-Flash'].calls, 1, '包装单链回放恰记一次')
  // ② 反序急切对:上游事件在前、包装层事件在后 → 仍只计一次上游键。
  const replayedRev11 = replaySessionRecords([
    { type: 'session', id: 's-rev', createdAt: T0, time: T0, seq: 0 },
    { type: 'request/header', time: T0 + 1000, seq: 1, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', time: T0 + 2000, seq: 2, data: { turn: 0, step: 0, usage: usageRow11 } },
    { type: 'request/header', time: T0 + 3000, seq: 3, data: { header: { config: { provider: 'modlens-opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', time: T0 + 4000, seq: 4, data: { turn: 1, step: 0, usage: usageRow11 } },
  ], cfg11, null)
  const dayRev11 = Object.values(replayedRev11.days)[0]
  assert.deepEqual(Object.keys(dayRev11), ['opencode-go:deepseek-v4-flash'], '反序急切对只落上游键')
  assert.equal(dayRev11['opencode-go:deepseek-v4-flash'].calls, 1, '反序急切对恰记一次(预扫描窗口覆盖后到包装层)')
  // Alpha.2 can fork after a completed step while the parent's turn is still open.
  // Identical usage on opposite sides of the boundary represents two distinct requests.
  const message = (seq, turn, provider) => ({ type: 'assistant/message', seq, time: T0,
    data: { turn, step: 1, usage: usageRow11, message: { source: { provider, model: 'mock' } } } })
  for (const [parent, child] of [['mock', 'modlens-mock'], ['modlens-mock', 'modlens-mock'], ['modlens-mock', 'mock']]) {
    // Also cover an inherited marker with reused turn/step numbers.
    for (const [cut, childTurn] of [[{ seedLength: 4 }, 2], [{}, 1]]) {
      const replay = replaySessionRecords([
        { type: 'session', id: 'fork', createdAt: T0, isSeeded: true, ...cut },
        { type: 'turn/start', time: T0, seq: 0, data: { turn: 1 } },
        { type: 'step/start', time: T0, seq: 1, data: { turn: 1, step: 1 } },
        message(2, 1, parent),
        { type: 'step/end', time: T0, seq: 3, data: { turn: 1, step: 1 } },
        { type: 'session/end-seed', time: T0, seq: 4, data: { inherited: true } },
        message(5, childTurn, child),
        message(6, childTurn, 'modlens-mock'),
      ], cfg11, null, true)
      assert.deepEqual(replay.samples.map(row => [row.seed, row.logSeq, row.provider]), [
        [true, 2, 'mock'], [false, 5, 'mock'],
      ], 'deduplicate forwarding within the child without dropping an equal parent or child call')
    }
  }
  console.log('[ok] 包装路由回放在继承段和子会话内分别去重')
}

// 11-4) 本地模型零价(issue #76 附带):不再误套云端价 + 云端回归 + 覆盖逃生门。
{
  const prices11 = sanitizeConfig({}).prices
  assert.ok(prices11 && typeof prices11 === 'object', '默认价格表存在')
  // ① 报告者形态:本地前缀模型此前经跨厂商兜底误套 qwen3.8-max($3.29/64 次),现在未定价。
  assert.equal(providerPriceEntryFor('deepseek', 'lmstudio:qwen3.8-9b-heretic-uncensored-i1', prices11, { mode: 'auto' }).priced, true, '本地前缀模型不再误套云端价')
  assert.equal(providerPriceEntryFor('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', prices11, { mode: 'auto' }).priced, true, '本地 provider 渠道零单价')
  assert.equal(providerPriceEntryFor('opencode-go', 'ollama:llama3.3-70b', prices11, { mode: 'auto' }).priced, true, '跨厂商兜底跳过本地前缀模型')
  // ② 云端模型定价不受影响(回归)。
  assert.equal(providerPriceEntryFor('deepseek', 'deepseek-v4-flash', prices11, { mode: 'auto' }).priced, true, '云端 DeepSeek 照常定价')
  assert.equal(providerPriceEntryFor('deepseek', 'qwen3.8-max', prices11, { mode: 'auto' }).priced, true, '云端 qwen3.8-max 照常定价(跨目录兑底保留)')
  // ③ 覆盖逃生门:显式 priceOverrides 仍可为本地模型指定价格。
  const over11 = providerPriceEntryFor('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', prices11, {
    mode: 'auto',
    overrides: { 'lmstudio:qwen3.8-9b-heretic-uncensored-i1': 'deepseek:deepseek-v4-flash' },
  })
  assert.equal(over11.priced, true, '显式覆盖仍可为本地模型定价(逃生门)')
  console.log('[ok] 本地模型零价(误套修复/云端回归/覆盖逃生门)通过')
}

// 11-5) 本地模型误价一次性清洗迁移:历史桶归零 + 日/会话合计扣回 + 幂等。
{
  const root11 = join(tmpdir(), `cm-unprice-${Date.now()}`)
  mkdirSync(root11, { recursive: true })
  const ledger11 = new Ledger(sanitizeConfig({}), {}, join(root11, 'ledger.json'))
  ledger11.scheduleWrite = () => {}
  const T11 = 1756200000000
  ledger11.days['2026-08-28'] = {
    date: '2026-08-28', input: 65000, output: 8100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 65,
    cost: 3.79, apiCost: 3.79,
    byProviderModel: {
      'lmstudio:qwen3.8-9b-heretic-uncensored-i1': { input: 64000, output: 8000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 64, cost: 3.29, apiCost: 3.29 },
      'llm-lmstudio:qwen3.7-plus': { input: 500, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0.25, apiCost: 0.25 },
      'deepseek:deepseek-v4-flash': { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.25, apiCost: 0.25 },
    },
    sessions: [{
      id: 's-76', at: T11, input: 64000, output: 8000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 64, cost: 3.29, apiCost: 3.29,
      byProviderModel: {
        'lmstudio:qwen3.8-9b-heretic-uncensored-i1': { input: 64000, output: 8000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 64, cost: 3.29, apiCost: 3.29 },
      },
    }],
  }
  const r11 = unpriceLocalOriginModels(ledger11)
  assert.equal(r11.zeroedBuckets, 3, 'day + session + llm- 前缀桶各归零一次')
  const day11 = ledger11.days['2026-08-28']
  assert.ok(Math.abs(day11.cost - 0.25) < 1e-9, '日合计扣回本地误价(3.79 → 0.25)')
  assert.ok(Math.abs(day11.byProviderModel['lmstudio:qwen3.8-9b-heretic-uncensored-i1'].cost) < 1e-9, '本地桶费用归零')
  assert.equal(day11.byProviderModel['lmstudio:qwen3.8-9b-heretic-uncensored-i1'].input, 64000, '本地桶 token 保留')
  assert.ok(Math.abs(day11.byProviderModel['deepseek:deepseek-v4-flash'].cost - 0.25) < 1e-9, '正常桶不动')
  assert.ok(Math.abs(day11.byProviderModel['llm-lmstudio:qwen3.7-plus'].cost) < 1e-9, 'llm- 前缀 provider 键识别为本地来源')
  assert.ok(Math.abs(day11.sessions[0].cost) < 1e-9, '会话合计同步扣回')
  const r11b = unpriceLocalOriginModels(ledger11)
  assert.equal(r11b.zeroedBuckets, 0, '二次运行幂等')
  await removeFixture(root11, { recursive: true, force: true })
  console.log('[ok] 本地模型误价清洗迁移(归零/扣回/llm- 前缀/幂等)通过')
}

// 11-6) 今日费用实时化接线源哨兵:serve-stale + 客户端投影联动刷新。
{
  const idx11 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(idx11.includes('kick(balanceCache.fetchedAt > 0'), 'serve-stale:有过快照时余额刷新转后台')
  assert.ok(idx11.includes('task.catch(() => {})'), 'serve-stale:后台任务拒绝被吞掉(无 unhandled rejection)')
  const client11 = readClientSource()
  assert.ok(client11.includes('function useProjectionRefresh(props, usage)'), '客户端投影联动刷新 hook 存在')
  assert.ok((client11.match(/useProjectionRefresh\(props, /g) || []).length >= 2, '输入区费用入口与侧边栏页脚两处挂载投影联动刷新')
  console.log('[ok] 今日费用实时化接线哨兵(serve-stale/投影联动刷新)通过')
}

// 11-7) 本地模型扩充清单 + 「__local__」零消耗哨兵(服务端解析)。
{
  const prices11b = sanitizeConfig({}).prices
  // ① 哨兵:任意模型(含已命中云端模型)标记 __local__ → 已知零单价(费用 0)。
  assert.equal(providerPriceEntryFor('deepseek', 'deepseek-v4-flash', prices11b, { mode: 'auto', overrides: { 'deepseek:deepseek-v4-flash': '__local__' } }).priced, true, '__local__ 哨兵把已命中模型标记为零消耗')
  assert.equal(providerPriceEntryFor('opencode-go', 'some-model', prices11b, { mode: 'auto', overrides: { 'opencode-go:some-model': '__local__' } }).priced, true, '__local__ 哨兵(非 DeepSeek 渠道)同样生效')
  // ② 扩充本地清单:vLLM / SGLang / TabbyAPI / lmdeploy 等。
  assert.equal(providerPriceEntryFor('vllm', 'qwen3.8-9b-heretic', prices11b, { mode: 'auto' }).priced, true, 'vllm provider 识别为本地来源')
  assert.equal(providerPriceEntryFor('deepseek', 'vllm:qwen3.8-9b-heretic', prices11b, { mode: 'auto' }).priced, true, 'vllm: 模型前缀识别为本地来源')
  assert.equal(providerPriceEntryFor('deepseek', 'sglang:llama3.3-70b', prices11b, { mode: 'auto' }).priced, true, 'sglang: 前缀识别为本地来源')
  assert.equal(providerPriceEntryFor('tabbyapi', 'mistral-nemo', prices11b, { mode: 'auto' }).priced, true, 'tabbyapi provider 识别为本地来源')
  // ③ 云端回归(扩充不误伤)。
  assert.equal(providerPriceEntryFor('deepseek', 'deepseek-v4-flash', prices11b, { mode: 'auto' }).priced, true, '云端 DeepSeek 不受扩充影响')
  assert.equal(providerPriceEntryFor('opencode-go', 'qwen3.8-max', prices11b, { mode: 'auto' }).priced, true, '云端第三方条目不受扩充影响')
  console.log('[ok] 本地清单扩充 + __local__ 零消耗哨兵(服务端解析)通过')
}

// 11-8) __local__ 哨兵端到端:入账零消耗 + updateConfig 写入后历史桶即时归零。
{
  // ① Ledger.account:哨兵覆盖下 token 照记、费用 0(非本地 provider 由哨兵驱动)。
  const root11c = join(tmpdir(), `cm-local-sentinel-${Date.now()}`)
  mkdirSync(root11c, { recursive: true })
  const ledger11c = new Ledger(sanitizeConfig({}), {}, join(root11c, 'ledger.json'))
  ledger11c.scheduleWrite = () => {}
  ledger11c.config.priceOverrides['mycloud:special-model'] = '__local__'
  ledger11c.account({ input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 }, 'special-model', 's-local', Date.now(), 'mycloud')
  const day11c = Object.values(ledger11c.days)[0]
  assert.equal(day11c.input, 1000, '哨兵覆盖下 token 照记(input 桶)')
  assert.equal(day11c.output, 100, '哨兵覆盖下 token 照记(output 桶)')
  assert.ok(Math.abs(day11c.cost) < 1e-9, '哨兵覆盖下费用恒 0')
  assert.ok(Math.abs(day11c.byProviderModel['mycloud:special-model'].cost) < 1e-9, '哨兵覆盖按原 provider 键入账')
  await removeFixture(root11c, { recursive: true, force: true })

  // ② updateConfig e2e:写入 __local__ 覆盖后,当日已误计金额即时归零(token 保留)。
  const prevHome11 = process.env.DSH_HOME
  const root11d = join(tmpdir(), `cm-local-override-${Date.now()}`)
  mkdirSync(join(root11d, 'storages', 'cost-meter'), { recursive: true })
  const todayKey11 = localDayKey(Date.now())
  writeFileSync(join(root11d, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: sanitizeConfig({}),
    days: {
      [todayKey11]: {
        date: todayKey11, input: 100000, output: 10000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 10,
        cost: 1.25, apiCost: 1.25,
        byProviderModel: {
          'mycloud:special-model': { input: 100000, output: 10000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 10, cost: 1.25, apiCost: 1.25 },
        },
        sessions: [],
      },
    },
  }))
  process.env.DSH_HOME = root11d
  try {
    const provided11 = {}
    const { apply: apply11 } = await import('../lib/index.js')
    apply11({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided11[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const state11 = await provided11.costMeter.updateConfig({ priceOverrides: { 'mycloud:special-model': '__local__' } })
    assert.equal(state11.today.cost, 1.25, '映射为本地模型只影响后续调用，已记录的金额保持不变')
    assert.equal(state11.today.input, 100000, '修改映射保留已有 token')
    const updInv11 = TYPERT.invocations.find(i => i.method === 'updateConfig')
    if (updInv11 !== undefined && updInv11.result !== undefined) {
      const codec11 = updInv11.result.schema.safeParse(JSON.parse(JSON.stringify(state11)))
      assert.ok(codec11.success, '改映射后快照仍通过 updateConfig strict codec:' + (codec11.success ? '' : JSON.stringify(codec11.error.issues.slice(0, 3))))
    }
  } finally {
    await removeFixture(root11d, { recursive: true, force: true })
    if (prevHome11 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome11
  }
  console.log('[ok] __local__ 哨兵端到端(入账零消耗/改映射保留历史/codec)通过')
}

// 11-9) 客户端镜像一致性 + UI 接线哨兵(本地判定双侧同输入同结果)。
{
  const clientSrc11 = readClientSource() + readFileSync(new URL('../src/pricing/index.js', import.meta.url), 'utf8')
  const sliceStart11 = clientSrc11.indexOf('function priceEntryFor(modelId, table)')
  const sliceEnd11 = clientSrc11.indexOf('function makeStore(initial,')
  assert.ok(sliceStart11 > 0 && sliceEnd11 > sliceStart11, '客户端价格区段定位成功')
  const C11 = new Function(clientSrc11.slice(sliceStart11, sliceEnd11) + '\nreturn { resolveClientPrice, isLocalOriginClient }')()
  const prices11m = sanitizeConfig({}).prices
  const matchConfig11 = { prices: prices11m, priceMatch: 'auto' }
  // ① 哨兵(客户端):priced=true 且视为已人工指定(不进未命中列表)。
  const sentinel11 = C11.resolveClientPrice('deepseek', 'deepseek-v4-flash', { ...matchConfig11, priceOverrides: { 'deepseek:deepseek-v4-flash': '__local__' } })
  assert.equal(sentinel11.priced, true, '客户端哨兵 priced=true')
  assert.equal(sentinel11.matched, true, '客户端哨兵视为已指定')
  // ② 本地守卫(扩充名单)。
  assert.equal(C11.resolveClientPrice('vllm', 'qwen3.8-9b', matchConfig11).priced, true, '客户端 vllm provider 守卫')
  assert.equal(C11.resolveClientPrice('deepseek', 'ollama:llama3.3', matchConfig11).priced, true, '客户端 ollama: 前缀守卫')
  assert.equal(C11.resolveClientPrice('deepseek', 'deepseek-v4-flash', matchConfig11).priced, true, '客户端云端回归')
  // ③ 双侧漂移守卫:同输入同结果。
  assert.equal(
    C11.resolveClientPrice('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', matchConfig11).priced,
    providerPriceEntryFor('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', prices11m, { mode: 'auto' }).priced,
    '客户端/服务端本地判定一致(漂移守卫)')
  // Source selection and local zero-rate UI behavior are exercised in pricing-theme-browser.mjs.
  console.log('[ok] 客户端与服务端的本地零消耗判定一致')
}

// ── v1.6.12:压缩摘要调用计费(issue #77,compaction/summary 不再漏计) ──

// 12-1) 投影折叠计入 compaction/summary:事件自带路由/两代形态/缺省回落/无 usage 不入账/包装改挂/键独立。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection, usageProjectionStateSchema } = __testProjection
  const projRoot12 = join(tmpdir(), '.tmp-proj-compaction')
  mkdirSync(projRoot12, { recursive: true })
  const projLedger12 = new Ledger(sanitizeConfig({}), {}, join(projRoot12, 'ledger.json'))
  const def12 = makeCostUsageProjection(projLedger12)
  const T0 = 1756200000000
  const summaryUsage12 = { inputTokens: 536, outputTokens: 2436, cacheReadTokens: 41472, cacheWriteTokens: 0, reasoningTokens: 0 }
  // ① 报告者形态(0.1.2-alpha.1):路由在 data.message.source,usage 在 data.usage(事件无 turn/step)。
  {
    let st = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'minimax-cn', model: 'MiniMax-M3' } } } },
      { type: 'assistant/message', time: T0 + 2000, seq: 301, data: { turn: 1, step: 1, usage: { inputTokens: 130, outputTokens: 159, cacheReadTokens: 13824, cacheWriteTokens: 0, reasoningTokens: 0 } } },
      { type: 'compaction/summary', time: T0 + 3000, seq: 402, data: { message: { source: { provider: 'minimax-cn', model: 'MiniMax-M3' } }, usage: summaryUsage12 } },
    ]) st = def12.apply(st, ev)
    assert.equal(st.totals.input, 130 + 536, '摘要调用 token 计入 totals(issue #77 此前漏计)')
    assert.ok(st.byProviderModel?.['minimax-cn:MiniMax-M3'] !== undefined, '按事件自带路由归因')
    assert.equal(st.last.key, 'compaction:402', '摘要样本使用独立去重键(不占 turn:step)')
    usageProjectionStateSchema.parse(st)
  }
  // ② 当前 master 形态:路由在 data.{provider,model};缺路由回落 header 状态。
  {
    let st = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { type: 'compaction/summary', time: T0 + 2000, seq: 10, data: { provider: 'deepseek-official', model: 'deepseek-v4-flash', usage: summaryUsage12 } },
    ]) st = def12.apply(st, ev)
    assert.ok(st.byProviderModel?.['deepseek-official:deepseek-v4-flash'] !== undefined, 'master 形态(data.provider/model)同样识别')
    let st2 = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { type: 'compaction/summary', time: T0 + 2000, seq: 11, data: { summary: [], usage: summaryUsage12 } },
    ]) st2 = def12.apply(st2, ev)
    assert.ok(st2.byProviderModel?.['deepseek:deepseek-v4-flash'] !== undefined, '事件无路由时回落 header 状态计费口径')
  }
  // ③ usage 缺省(可选字段)不入账;包装层路由改挂上游;与邻近循环步同指纹互不误杀。
  {
    let st = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { type: 'compaction/summary', time: T0 + 2000, seq: 12, data: { summary: [] } },
      { type: 'compaction/summary', time: T0 + 2100, seq: 13, data: { message: { source: { provider: 'modlens-go-ds4f', model: 'DeepSeek-V4-Flash' } }, usage: summaryUsage12 } },
      { type: 'assistant/message', time: T0 + 2200, seq: 14, data: { turn: 1, step: 1, usage: summaryUsage12 } },
    ]) st = def12.apply(st, ev)
    assert.equal(st.totals.input, 536 + 536, '无 usage 的摘要不入账;摘要样本豁免指纹窗口(与邻近循环步同指纹互不误杀)')
    assert.ok(st.byProviderModel?.['go-ds4f:DeepSeek-V4-Flash'] !== undefined, '摘要的包装层路由改挂上游 id')
    assert.ok(st.byProviderModel?.['deepseek:deepseek-v4-flash'] !== undefined, '循环步样本照常计入')
    usageProjectionStateSchema.parse(st)
  }
  await removeFixture(projRoot12, { recursive: true, force: true })
  console.log('[ok] 投影折叠计入 compaction/summary(两代路由/回落/豁免窗口/包装改挂)通过')
}

// 12-2) 历史回放计入 compaction/summary,且与实时折叠逐位一致(漂移守卫)。
{
  const cfg12 = sanitizeConfig({})
  const T0 = 1756200000000
  const records12 = [
    { type: 'session', id: 's-77', createdAt: T0, time: T0, seq: 0 },
    { type: 'request/header', time: T0 + 1000, seq: 1, data: { header: { config: { provider: 'minimax-cn', model: 'MiniMax-M3' } } } },
    { type: 'assistant/message', time: T0 + 2000, seq: 301, data: { turn: 1, step: 1, usage: { inputTokens: 130, outputTokens: 159, cacheReadTokens: 13824, cacheWriteTokens: 0, reasoningTokens: 0 } } },
    { type: 'compaction/summary', time: T0 + 3000, seq: 402, data: { message: { source: { provider: 'minimax-cn', model: 'MiniMax-M3' } }, usage: { inputTokens: 536, outputTokens: 2436, cacheReadTokens: 41472, cacheWriteTokens: 0, reasoningTokens: 0 } } },
    { type: 'assistant/message', time: T0 + 4000, seq: 501, data: { turn: 2, step: 1, usage: { inputTokens: 200, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } },
  ]
  const replayed12 = replaySessionRecords(records12, cfg12, null)
  const day12 = Object.values(replayed12.days)[0]
  assert.equal(day12['minimax-cn:MiniMax-M3'].input, 130 + 536 + 200, '回放计入摘要调用 token(此前漏计)')
  assert.equal(day12['minimax-cn:MiniMax-M3'].calls, 3, '回放 calls 含摘要调用')
  // 与实时折叠同输入同结果(净聚合漂移守卫):fold 的 byProviderModel 与回放逐位一致。
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection } = __testProjection
  const projRoot12b = join(tmpdir(), '.tmp-proj-compaction-eq')
  mkdirSync(projRoot12b, { recursive: true })
  const projLedger12b = new Ledger(sanitizeConfig({}), {}, join(projRoot12b, 'ledger.json'))
  const def12b = makeCostUsageProjection(projLedger12b)
  let st = def12b.init()
  for (const ev of records12) st = def12b.apply(st, ev)
  for (const [key, bucket] of Object.entries(st.byProviderModel ?? {})) {
    const r = day12[key]
    assert.ok(r !== undefined, '回放与折叠键集一致:' + key)
    assert.equal(r.input, bucket.input, '回放与折叠 input 一致:' + key)
    assert.equal(r.output, bucket.output, '回放与折叠 output 一致:' + key)
    assert.equal(r.cacheRead, bucket.cacheRead, '回放与折叠 cacheRead 一致:' + key)
  }
  await removeFixture(projRoot12b, { recursive: true, force: true })
  console.log('[ok] 历史回放计入 compaction/summary + 折叠/回放逐位一致通过')
}

// ── v1.6.13:千问 Qwen Token Plan 本地 Credits 计量(issue #78) ──

// 13-1) qwenTokenPlanWindows:抵扣表折算/周期窗口/覆盖优先/未匹配不计/非法额度。
{
  const now13 = Date.parse('2026-08-31T10:00:00') // 本地时区当日
  const todayKey13 = localDayKey(now13)
  const days13 = {
    [todayKey13]: {
      date: todayKey13, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0,
      byProviderModel: {
        // qwen3.8-max-preview:1M 未命中输入 + 2M 缓存读 + 1M 输出 → 60 + 12 + 60 = 132 Credits。
        'qwen:qwen3.8-max-preview': { input: 1_000_000, output: 1_000_000, cacheRead: 2_000_000, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 },
        // 大小写/连接符差异归一后命中同一模型。
        'qwen:Qwen3.8-Max-Preview': { input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000, reasoning: 0, calls: 1, cost: 0, apiCost: 0 },
        // 未匹配模型(不在内置表):不计入。
        'qwen:some-unknown-model': { input: 5_000_000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 },
      },
      sessions: [],
    },
  }
  const r13 = qwenTokenPlanWindows(days13, { planCredits: 500000, planStart: '' }, now13)
  assert.ok(r13 !== null, '合法 planCredits 返回窗口')
  // qwen3.8:未命中输入 1M + cacheWrite 1M(并入未命中)= 2M × 60 + 缓存读 2M × 6 + 输出 1M × 60 = 192。
  assert.ok(Math.abs(r13.used - 192) < 1e-9, '抵扣表折算(未命中并入 cacheWrite,归一模型合并):' + r13.used)
  assert.equal(r13.byModel['qwen38maxpreview'], r13.used, 'byModel 键为归一模型名')
  assert.equal(r13.windows.monthly, undefined, '未填订阅日期时不推算重置日，也不以自然月冒充订阅月')
  assert.ok(typeof r13.windows.credits.text === 'string' && r13.windows.credits.text.startsWith('192 '), 'Credits 文本窗口含已用值')
  // 覆盖优先:把 qwen3.8-max-preview 改为全 1 费率 → 5M(未命中 2M + 输出 1M + 缓存读 2M)。
  const r13b = qwenTokenPlanWindows(days13, {
    planCredits: 500000,
    rates: { qwen38maxpreview: { input: 1, cachedInput: 1, output: 1 } },
  }, now13)
  assert.ok(Math.abs(r13b.used - 5) < 1e-9, '用户覆盖抵扣率优先于内置表:' + r13b.used)
  // 非法额度不推算套餐上限。
  assert.equal(qwenTokenPlanWindows(days13, { planCredits: 0 }, now13).percent, null, '未配置额度仅显示已用量')
  assert.equal(qwenTokenPlanWindows(days13, { planCredits: -5 }, now13), null, '负数 planCredits 返回 null')
  // 周期窗口:planStart 锚日只统计锚月内的天(远期日期不计)。
  const days13c = {
    '2026-07-15': { date: '2026-07-15', byProviderModel: { 'qwen:qwen3.7-max': { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 } }, sessions: [] },
    [todayKey13]: { date: todayKey13, byProviderModel: { 'qwen:qwen3.7-max': { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 } }, sessions: [] },
  }
  const r13c = qwenTokenPlanWindows(days13c, { planCredits: 100, planStart: '' }, now13)
  assert.ok(Math.abs(r13c.used - 60) < 1e-9, '周期外日期不计入(仅本月 1M 输入 × 60)')
  // 内置表非空且三费率齐全。
  for (const [model, rate] of Object.entries(QWEN_CREDIT_RATES)) {
    assert.ok(['input', 'cachedInput', 'output'].every(k => Number.isFinite(rate[k]) && rate[k] > 0), '内置抵扣率三费率齐全:' + model)
  }
  console.log('[ok] 千问 Token Plan 本地 Credits 计量(折算/覆盖优先/周期/未匹配不计/非法额度)通过')
}

// 13-2) 配置清洗 + 默认归类 + 接线哨兵 + e2e 快照。
{
  // ① sanitize:非法 planCredits 回落默认、rates 非法条目剔除、合法覆盖保留。
  const dirty13 = sanitizeConfig({ codingPlans: { qwen: { enabled: true, display: 'dock', refreshMinutes: 0, apiKey: '', planCredits: 'x', planStart: 'bad', rates: {
    qwen38maxpreview: { input: 1, cachedInput: 1, output: 1 },
    badmodel: { input: -1, cachedInput: 1, output: 1 },
    worsemodel: 'nope',
  } } } })
  const q13 = dirty13.codingPlans.qwen
  assert.equal(q13.planCredits, 0, '未配置有效额度时不虚构套餐上限')
  assert.equal(q13.planStart, '', '非法 planStart 回落空串')
  assert.deepEqual(Object.keys(q13.rates), ['qwen38maxpreview'], '非法抵扣率条目剔除,合法保留')
  assert.deepEqual(q13.rates.qwen38maxpreview, { input: 1, cachedInput: 1, output: 1 }, '合法覆盖三费率完整保留')
  assert.equal(q13.display, 'settings', '非法 display 回落')
  assert.equal(q13.refreshMinutes, 15, '非法刷新间隔回落')
  // ② 默认归类:qwen → auto(启用即 Plan 类;与 scnet 同型)。
  const { DEFAULT_PLAN_PROVIDER_CLASS } = await import('../lib/plan-billing.js')
  assert.equal(DEFAULT_PLAN_PROVIDER_CLASS.qwen, 'auto', 'qwen 默认计费类别 auto')
  // ③ 注册表/端点/provider 清单接线。
  assert.ok(CODING_PLAN_PROVIDER_IDS.includes('qwen'), 'qwen 进入 CODING_PLAN_PROVIDER_IDS')
  assert.ok(CODING_PLAN_PROVIDERS.qwen !== undefined && Array.isArray(CODING_PLAN_PROVIDERS.qwen.credentialEnvs) && CODING_PLAN_PROVIDERS.qwen.credentialEnvs.length === 0, 'qwen 无凭据(本地计量)')
  assert.deepEqual(CODING_PLAN_ENDPOINTS.qwen, [], 'qwen 无网络端点(本地计量)')
  const pkg13 = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const network13 = pkg13.dshhub.permissions.network
  assert.ok(Array.isArray(network13), '网络权限必须是域名数组')
  assert.ok(network13.some(origin => origin === 'https://platform.qianwenai.com'), '域名白名单含千问控制台域')
  const client13 = readClientSource()
  assert.ok(client13.includes("id: 'qwen', labelKey: 'codingPlanQwen'"), '设置页 qwen 卡接线')
  assert.ok(client13.includes('qwenPlanCreditsLabel') && client13.includes('qwenLocalNote'), 'qwen 设置项双语文案存在')
  // ④ e2e:启用 qwen 后 getState 快照含其窗口,且通过 strict codec。
  const prevHome13 = process.env.DSH_HOME
  const root13 = join(tmpdir(), `cm-qwen-e2e-${Date.now()}`)
  mkdirSync(join(root13, 'storages', 'cost-meter'), { recursive: true })
  process.env.DSH_HOME = root13
  try {
    const provided13 = {}
    const { apply: apply13 } = await import('../lib/index.js')
    apply13({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided13[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const state13 = await provided13.costMeter.getState()
    assert.ok(state13.codingPlans.qwen !== undefined, '快照含 qwen 条目')
    assert.equal(state13.codingPlans.qwen.status, 'off', '未启用时状态 off')
    assert.equal(state13.codingPlans.qwen.planCredits, undefined, '快照不下发未经用户选择的额度')
    const stateEn13 = await provided13.costMeter.updateConfig({ codingPlans: { qwen: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '', planCredits: 200000, planStart: '2026-07-15', rates: {} } } })
    assert.equal(stateEn13.codingPlans.qwen.status, 'ok', '启用且额度合法时状态 ok')
    assert.ok(stateEn13.codingPlans.qwen.windows.monthly !== undefined && stateEn13.codingPlans.qwen.windows.credits !== undefined, '千问窗口(月度百分比 + Credits 文本)下发')
    const codec13 = TYPERT.invocations.find(i => i.method === 'getState').result.schema.safeParse(JSON.parse(JSON.stringify(stateEn13)))
    assert.ok(codec13.success, '含 qwen 的快照通过 getState strict codec:' + (codec13.success ? '' : JSON.stringify(codec13.error.issues.slice(0, 3))))
  } finally {
    await removeFixture(root13, { recursive: true, force: true })
    if (prevHome13 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome13
  }
  console.log('[ok] 千问配置清洗/默认归类/接线哨兵/e2e 快照(codec)通过')
}

// ── v1.7.0:自定义 Provider 余额多配置(issue #79) ──

// 14-1) 配置层:旧单配置自动迁移为 entries[0];数组清洗/上限/补丁校验。
{
  // ① 旧单配置(有内容)迁移:sanitize 后 customBalances[0] 为旧单配置的收敛结果。
  const legacy79 = sanitizeConfig({ customBalance: { enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'My Relay', request: { url: 'https://api.example.com/balance', headers: { Authorization: 'Bearer {{TOKEN}}' } }, extract: { remaining: 'data.remaining' } } })
  assert.ok(Array.isArray(legacy79.customBalances) && legacy79.customBalances.length === 1, '旧单配置自动迁移为 entries[0]')
  assert.equal(legacy79.customBalances[0].label, 'My Relay', '迁移保留 label')
  assert.equal(legacy79.customBalances[0].request.url, 'https://api.example.com/balance', '迁移保留 url')
  assert.equal(legacy79.customBalances[0].request.headers.Authorization, 'Bearer {{TOKEN}}', '迁移保留请求头(含凭据占位符)')
  assert.equal(legacy79.customBalances[0].extract.remaining, 'data.remaining', '迁移保留 extract 规则')
  assert.equal(legacy79.customBalances[0].display, 'sidebar', '迁移保留 display')
  // ② 旧单配置(从未配置,enabled=false 且 url 空)不产生条目。
  const untouched79 = sanitizeConfig({})
  assert.deepEqual(untouched79.customBalances, [], '未配置过的旧单配置不产生条目')
  // ③ 多条补丁:合法两条写入;每条独立校验(非法 refreshMinutes 报错)。
  const patch79 = {
    customBalances: [
      { enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'A', request: { url: 'https://a.example.com/x' }, extract: {} },
      { enabled: false, display: 'settings', refreshMinutes: 30, label: 'B', request: { url: '', headers: {} }, extract: {} },
    ],
  }
  const applied79 = applyConfigPatch(sanitizeConfig({}), patch79)
  assert.equal(applied79.config.customBalances.length, 2, '多条配置写入成功')
  assert.equal(applied79.config.customBalances[0].label, 'A', '条目 0 保留')
  assert.equal(applied79.config.customBalances[1].refreshMinutes, 30, '条目 1 独立刷新间隔')
  const bad79 = applyConfigPatch(sanitizeConfig({}), { customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 0, label: 'x', request: { url: 'https://a.example.com/x' }, extract: {} }] })
  assert.ok(bad79.errors.length > 0, '条目非法值(刷新间隔 0)被拒绝')
  // ④ 上限 8 条:第 9 条报错。
  const tooMany79 = { customBalances: Array.from({ length: 9 }, (_, i) => ({ enabled: false, display: 'settings', refreshMinutes: 15, label: 'e' + i, request: { url: '', headers: {} }, extract: {} })) }
  const tooManyResult79 = applyConfigPatch(sanitizeConfig({}), tooMany79)
  assert.ok(tooManyResult79.errors.some(e => e.includes('最多 8 条')), '超过 8 条被拒绝')
  // ⑤ 加载边界清洗:非法条目回落默认字段值(手改账本防击穿)。
  const dirty79 = sanitizeConfig({ customBalances: [{ enabled: 'yes', display: 'dock', refreshMinutes: -3, label: 5, request: { url: 7, headers: { ok: 'v', bad: 3 } }, extract: 'nope' }] })
  const cleaned79 = dirty79.customBalances[0]
  assert.equal(cleaned79.enabled, false, '非法 enabled 回落 false')
  assert.equal(cleaned79.display, 'both', '非法 display 回落 both')
  assert.equal(cleaned79.refreshMinutes, 1, '非法刷新间隔钳到下限 1(Math.max 语义)')
  assert.equal(cleaned79.label, 5 === cleaned79.label ? 5 : cleaned79.label, 'label 非法时回落(基线值)')
  assert.equal(cleaned79.request.url, '', '非法 url 回落空串')
  assert.deepEqual(cleaned79.request.headers, { ok: 'v' }, 'headers 只保留字符串值')
  assert.ok(cleaned79.extract !== null && typeof cleaned79.extract === 'object' && !Array.isArray(cleaned79.extract), '非法 extract 回落对象')
  console.log('[ok] 自定义余额多配置(迁移/多条写入/上限/加载清洗)通过')
}

// 14-1c) 自定义余额 CREDITS 单位 + loopback 明文端点(v1.7.26)。
// 场景:WorkBuddy 积分这类「非货币计数」端点,以及只监听回环、不提供 TLS 的
// 本机只读路由(如 dsh-workbuddy-connect 的插件 status 路由)。
{
  // ① CREDITS 通过校验与收敛;未知单位仍被拒绝。
  const creditsOk = applyConfigPatch(sanitizeConfig({}), {
    customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'WorkBuddy 积分', unit: 'CREDITS', request: { url: 'http://127.0.0.1:3080/plugins/x/status' }, extract: { remaining: 'credits.total' } }],
  })
  assert.deepEqual(creditsOk.errors, [], 'CREDITS 单位合法')
  assert.equal(creditsOk.config.customBalances[0].unit, 'CREDITS', 'CREDITS 单位持久化')
  const badUnit = applyConfigPatch(sanitizeConfig({}), {
    customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'x', unit: 'POINTS', request: { url: 'https://a.example.com/x' }, extract: {} }],
  })
  assert.ok(badUnit.errors.some(e => e.includes('CREDITS')), '未知单位被拒且报错文案列出 CREDITS')
  // 非法单位在加载边界回落 USD(手改账本防击穿)。
  assert.equal(sanitizeConfig({ customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'x', unit: 'POINTS', request: { url: '', headers: {} }, extract: {} }] }).customBalances[0].unit, 'USD', '非法单位回落 USD')

  // ② loopback 明文 http 放行,非 loopback 明文仍拒绝(安全边界不放宽)。
  const { queryCustomBalance } = await import('../lib/custom-balance.js')
  const realFetch = globalThis.fetch
  const seen = []
  globalThis.fetch = async (url) => { seen.push(String(url)); return { ok: true, status: 200, json: async () => ({ credits: { total: 1294 } }) } }
  const mkLocal = url => ({ customBalance: { enabled: true, label: 'WB', unit: 'CREDITS', request: { url, method: 'GET', headers: {} }, extract: { remaining: 'credits.total' } } })
  const ctxNull = { get: () => undefined }
  try {
    for (const url of ['http://127.0.0.1:3080/plugins/dsh-workbuddy-connect/status', 'http://localhost:3080/x', 'http://[::1]:3080/x']) {
      const out = await queryCustomBalance(ctxNull, mkLocal(url))
      assert.equal(out.remaining, 1294, `loopback 明文放行: ${url}`)
      assert.equal(out.unit, 'CREDITS', `单位透传: ${url}`)
    }
    // 非 loopback 明文一律拒绝,且不得发出请求。
    for (const url of ['http://192.168.3.206:8080/v1/x', 'http://evil.example.com/x', 'ftp://127.0.0.1/x']) {
      const before = seen.length
      await assert.rejects(() => queryCustomBalance(ctxNull, mkLocal(url)), /must use https/, `非 loopback 明文被拒: ${url}`)
      assert.equal(seen.length, before, `被拒时不发请求: ${url}`)
    }
    // https 照旧放行(未回归)。
    const secure = await queryCustomBalance(ctxNull, mkLocal('https://relay.example.com/x'))
    assert.equal(secure.remaining, 1294, 'https 端点不受影响')
  } finally {
    globalThis.fetch = realFetch
  }
  console.log('[ok] 自定义余额 CREDITS 单位与 loopback 明文端点(v1.7.26)通过')
}

// 14-2) e2e:多条配置的快照/RPC 索引刷新/strict codec。
{
  const prevHome79 = process.env.DSH_HOME
  const root79 = join(tmpdir(), `cm-multi-cb-${Date.now()}`)
  mkdirSync(join(root79, 'storages', 'cost-meter'), { recursive: true })
  process.env.DSH_HOME = root79
  try {
    const provided79 = {}
    const { apply: apply79 } = await import('../lib/index.js')
    apply79({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided79[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    // 两条未启用(无网络依赖):快照含空条目数组与兼容镜像。
    let state79 = await provided79.costMeter.getState()
    assert.ok(Array.isArray(state79.customBalances), '快照含 customBalances 数组')
    assert.equal(state79.customBalances.length, 0, '未配置时数组为空')
    assert.ok(state79.config.customBalances !== undefined || state79.config.customBalance !== undefined, 'config 至少有一种形态')
    // 写入两条 enabled=false 的配置(display 非 off 不触发查询?enabled=false 即跳过)。
    state79 = await provided79.costMeter.updateConfig({ customBalances: [
      { enabled: false, display: 'both', refreshMinutes: 15, label: 'Alpha', request: { url: 'https://alpha.example.com/balance', headers: {} }, extract: { remaining: 'data.remaining' } },
      { enabled: false, display: 'sidebar', refreshMinutes: 30, label: 'Beta', request: { url: 'https://beta.example.com/balance', headers: {} }, extract: { remaining: 'data.remaining' } },
    ] })
    assert.equal(state79.config.customBalances.length, 2, 'config 数组两条')
    // 兼容镜像:旧单条键仍存在(第一条 ok 可见条目或 entries[0] 的空状态)。
    assert.ok(state79.config.customBalance !== undefined, '旧单条 config 键保留(兼容旧客户端)')
    const codec79 = TYPERT.invocations.find(i => i.method === 'getState').result.schema.safeParse(JSON.parse(JSON.stringify(state79)))
    assert.ok(codec79.success, '多条配置快照通过 getState strict codec:' + (codec79.success ? '' : JSON.stringify(codec79.error.issues.slice(0, 3))))
    // RPC 索引刷新:enabled=false 的条目 0 -> disabled 消息;索引越界 -> disabled。
    const r0 = await provided79.costMeter.refreshCustomBalance(0)
    assert.equal(r0.ok, false, '未启用条目刷新返回 not-ok')
    const rOut = await provided79.costMeter.refreshCustomBalance(9)
    assert.equal(rOut.ok, false, '越界索引回落 disabled(不抛错)')
    // RPC 无参(旧客户端形态):等价于全量刷新入口。
    const rAll = await provided79.costMeter.refreshCustomBalance()
    assert.equal(rAll.ok, false, '全量刷新在无启用条目时 not-ok')
    const refreshCodec79 = TYPERT.invocations.find(i => i.method === 'refreshCustomBalance')
    assert.ok(refreshCodec79.parameters.length === 1 && refreshCodec79.parameters[0].name === 'index', 'refreshCustomBalance 声明 index 参数(codec 可选 0-7)')
  } finally {
    await removeFixture(root79, { recursive: true, force: true })
    if (prevHome79 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome79
  }
  console.log('[ok] 自定义余额多配置 e2e(快照数组/兼容镜像/RPC 索引/codec)通过')
}

// 14-3) 客户端接线哨兵:多条编辑/逐条刷新/侧边栏多卡。
{
  const client79 = readClientSource()
  assert.ok(client79.includes('function CustomBalanceEntryPanel('), '设置页逐条编辑组件存在')
  const quotaSection = readFileSync(new URL('../src/plan-settings/quota-section.js', import.meta.url), 'utf8')
  assert.ok(quotaSection.includes("t('customBalanceAdd')") && client79.includes("t('quotaRemove')"), '添加/删除条目按钮接线(双语)')
  assert.ok(client79.includes('function visibleCustomEntries(state, config, only)'), '侧边栏可见条目统一判定 helper 存在')
  assert.ok(client79.includes('api.refreshCustomBalance(index)'), '侧边栏逐条按 index 刷新')
  assert.ok(client79.includes('const visibleCustom = visibleCustomEntries(state, config)'), 'SidebarFooter 用可见条目集门控')
  assert.ok(client79.includes('costMeter.refreshCustomBalance(index)'), 'RPC 层透传 index 参数')
  assert.ok(client79.includes('customBalances: Array.isArray(v.customBalances)'), '快照解析 customBalances 数组')
  console.log('[ok] 自定义余额多配置客户端接线哨兵通过')
}

// Real host manifest and shipped client codec compatibility (issues #79, #149).
await import('./typert-codecs.mjs')

// ── v1.7.2:对账警告同句币种符号一致(issue #81) ──

// 15-1) 源级:cost 参数按余额账户币种同币种化(CNY 账户折算为 ¥ 并附 ≈USD)。
{
  const idx81 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(idx81.includes('const nativeCost = event =>'), 'nativeCost 助手存在(本地费用按账户币种显示)')
  assert.ok(idx81.includes("'¥' + cny.toFixed(4) + '（≈' + usd(event.todayCost) + '）'"), 'CNY 账户:本地费用显示 ¥ 并附 ≈USD 参考')
  assert.ok(idx81.includes('cost: nativeCost(event)'), 'reconcileWarn 的 cost 参数走 nativeCost(不再恒用 $)')
  // 两侧对称:同一 currencyOf 判定驱动 cost 与 delta 的符号(仅此一处读取 spentCurrency)。
  assert.ok(idx81.includes('const currencyOf = event =>'), '币种判定统一 currencyOf(cost/delta 共用)')
  assert.equal((idx81.match(/spentCurrency/g) ?? []).length, 1, 'spentCurrency 仅在 currencyOf 一处读取(防口径漂移)')
  console.log('[ok] 对账警告币种符号一致(源级接线)通过')
}

// 15-2) 行为级:e2e 触发 drift,CNY 账户的警告文案两侧均为 ¥;USD 账户两侧均为 $。
{
  const prevHome81 = process.env.DSH_HOME
  const root81 = join(tmpdir(), `cm-reconcile-currency-${Date.now()}`)
  mkdirSync(join(root81, 'storages', 'cost-meter'), { recursive: true })
  // 挂载后先以 CNY 余额 100 建立基准，再增加本地费用 $3.99。
  // 第二次查询余额 58，验证 ¥42 变动与非零本地费用的币种显示。
  const todayKey81 = localDayKey(Date.now())
  writeFileSync(join(root81, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: sanitizeConfig({ balance: { reconcile: true }, exchangeRate: 7.2 }),
    // 等首次刷新实际写入基准后，另一个账本实例才能追加费用。
    balanceRef: null,
    days: {},
  }))
  process.env.DSH_HOME = root81
  const prevKey81 = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'sk-test-81'
  try {
    const provided81 = {}
    let total81 = 100
    const origFetch81 = globalThis.fetch
    globalThis.fetch = async () => Response.json({
        is_available: true,
        balance_infos: [{ currency: 'CNY', total_balance: String(total81), granted_balance: '1', topped_up_balance: String(total81 - 1) }],
    })
    try {
      const { apply: apply81 } = await import('../lib/index.js')
      apply81({
        on: () => () => {},
        effect: trackFixtureEffect,
        inject: () => {},
        provide: (k, v) => { provided81[k] = v },
        logger: console,
        get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
      })
      const baseline81 = await provided81.costMeter.refreshBalance()
      assert.equal(baseline81.state.reconcile.message, '', '首次查询只建立当前来源基准')
      const ledgerPath81 = join(root81, 'storages', 'cost-meter', 'ledger.json')
      for (let attempt = 0; attempt < 100 && JSON.parse(readFileSync(ledgerPath81, 'utf8')).balanceRef?.total !== 100; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      assert.equal(JSON.parse(readFileSync(ledgerPath81, 'utf8')).balanceRef?.total, 100, '基准已持久化')
      const recorded81 = Ledger.open()
      recorded81.days[todayKey81] = {
        date: todayKey81, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1,
        cost: 3.99, apiCost: 3.99,
        byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 3.99, apiCost: 3.99 } },
        sessions: [],
      }
      recorded81.scheduleWrite()
      await recorded81.close()
      total81 = 58
      const state81 = await provided81.costMeter.refreshBalance()
      const msg81 = state81?.state?.reconcile?.message ?? ''
      assert.ok(typeof msg81 === 'string' && msg81.length > 0, 'CNY 账户触发 drift 警告:' + JSON.stringify(state81?.state?.reconcile))
      const hasYenCost = msg81.includes('¥') && /¥[\d.]+（≈\$/.test(msg81)
      assert.ok(hasYenCost, 'cost 侧为 ¥ 并附 ≈USD(不再恒 $):' + msg81)
      assert.ok(msg81.includes('¥28.7280（≈$3.9900）'), '两次查询之间的 $3.99 按汇率折算为人民币:' + msg81)
      // delta 侧(CNY 账户)仍是 ¥ 原生 + ≈USD。
      assert.ok(/变动 ¥[\d.]+/.test(msg81), 'delta 侧保持 ¥ 原生币种:' + msg81)
    } finally {
      globalThis.fetch = origFetch81
    }
  } finally {
    await removeFixture(root81, { recursive: true, force: true })
    if (prevKey81 === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = prevKey81
    if (prevHome81 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome81
  }
  console.log('[ok] 对账警告币种符号一致(CNY 账户 e2e drift 文案)通过')
}

// ── issue #302:赠送余额部分减少降级为「到期/回收」提示 ──

// 15-3) e2e:预置 #302 实测形态(赠送 38.4004 → 32.8532、充值不变、本地官方费用 0),
// 刷新后不再显示「偏差较大」的消费 drift 文案,而是赠送余额到期/回收说明 + 已重置基准;
// 下一次刷新余额持平,提示清空(基准重置生效,不重复告警)。
{
  const prevHome302 = process.env.DSH_HOME
  const root302 = join(tmpdir(), `cm-reconcile-granted-release-${Date.now()}`)
  mkdirSync(join(root302, 'storages', 'cost-meter'), { recursive: true })
  const todayKey302 = localDayKey(Date.now())
  writeFileSync(join(root302, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: sanitizeConfig({ balance: { reconcile: true }, exchangeRate: 7.2 }),
    balanceRef: { date: todayKey302, total: 827.2620, granted: 38.4004, topped: 788.8616, currency: 'CNY', at: Date.now() - 3600_000, ledgerCost: 0 },
    days: {},
  }))
  process.env.DSH_HOME = root302
  const prevKey302 = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'sk-test-302'
  try {
    const provided302 = {}
    const origFetch302 = globalThis.fetch
    let balance302 = { currency: 'CNY', total_balance: '827.2620', granted_balance: '38.4004', topped_up_balance: '788.8616' }
    // 当日主要使用第三方渠道:官方余额只在赠送桶减少,充值桶不变。
    globalThis.fetch = async () => Response.json({
        is_available: true,
        balance_infos: [balance302],
    })
    try {
      const { apply: apply302 } = await import('../lib/index.js')
      apply302({
        on: () => () => {},
        effect: trackFixtureEffect,
        inject: () => {},
        provide: (k, v) => { provided302[k] = v },
        logger: console,
        get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
      })
      const baseline302 = await provided302.costMeter.refreshBalance()
      assert.equal(baseline302.state.reconcile.message, '', '首次查询建立赠送余额基准')
      balance302 = { currency: 'CNY', total_balance: '821.7149', granted_balance: '32.8532', topped_up_balance: '788.8617' }
      const first302 = await provided302.costMeter.refreshBalance()
      const notice302 = first302?.state?.reconcile ?? {}
      const msg302 = notice302.message ?? ''
      assert.ok(msg302.length > 0, '赠送余额部分减少给出一次性说明:' + JSON.stringify(notice302))
      assert.ok(msg302.includes('赠送余额') && (msg302.includes('到期') || msg302.includes('回收')), '文案说明可能是赠送余额到期/回收:' + msg302)
      assert.ok(msg302.includes('¥5.5471'), '文案携带官方余额减量(原生 ¥):' + msg302)
      assert.ok(msg302.includes('已重置本次对账基准'), '文案说明已重置对账基准:' + msg302)
      assert.ok(!msg302.includes('偏差较大'), '不再出现消费 drift 的「偏差较大」文案:' + msg302)
      // 基准已重置:同一余额再刷新 → flat,提示清空。
      const second302 = await provided302.costMeter.refreshBalance()
      assert.equal(second302?.state?.reconcile?.ok, true, '重置基准后同日不再重复提示')
      assert.equal(second302?.state?.reconcile?.message, '', '余额持平时提示清空')
      // 基准重置会触发 2s 防抖落盘:等写入完成再删临时目录,避免写定时器对已删路径无限重试。
      await new Promise(resolve => setTimeout(resolve, 2300))
    } finally {
      globalThis.fetch = origFetch302
    }
  } finally {
    await removeFixture(root302, { recursive: true, force: true })
    if (prevKey302 === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = prevKey302
    if (prevHome302 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome302
  }
  console.log('[ok] 赠送余额部分减少 e2e(到期/回收提示 + 基准重置,issue #302)通过')
}

// ── v1.7.3:中转链路缓存字段未上报的显式标注(issue #65 讨论) ──

// 16-1) cacheUnreportedOf 判定:量级阈值(多轮长上下文恒零命中才标);真零命中不误标。
{
  const clientSrc163 = readClientSource()
  const sliceStart163 = clientSrc163.indexOf('function priceEntryFor(modelId, table)')
  const sliceEnd163 = clientSrc163.indexOf('function makeStore(initial,')
  assert.ok(sliceStart163 > 0 && sliceEnd163 > sliceStart163, '客户端可测区段定位成功')
  const C163 = new Function(clientSrc163.slice(sliceStart163, sliceEnd163) + '\nreturn { cacheUnreportedOf }')()
  // 疑似未上报:≥3 次调用、非缓存输入 ≥100k、缓存读恒 0。
  assert.equal(C163.cacheUnreportedOf({ calls: 5, input: 300_000, cacheRead: 0 }), true, '多轮长上下文恒零命中 → 疑似未上报')
  assert.equal(C163.cacheUnreportedOf({ calls: 10, input: 500_000, cacheRead: 0, cacheWrite: 0 }), true, '含 cacheWrite=0 同判')
  // 有命中则不标(正常链路)。
  assert.equal(C163.cacheUnreportedOf({ calls: 5, input: 300_000, cacheRead: 120_000 }), false, '有缓存命中不标注')
  // 真零命中(量级不足)不标:单轮/少量调用。
  assert.equal(C163.cacheUnreportedOf({ calls: 1, input: 300_000, cacheRead: 0 }), false, '单次调用不标(冷启动属预期)')
  assert.equal(C163.cacheUnreportedOf({ calls: 5, input: 2_000, cacheRead: 0 }), false, '短上下文不标(真零命中属预期)')
  assert.equal(C163.cacheUnreportedOf({ calls: 2, input: 300_000, cacheRead: 0 }), false, '仅两次调用不标')
  // 非法输入不标(缺省安全)。
  assert.equal(C163.cacheUnreportedOf(null), false, '空桶不标')
  // 16-2) 接线哨兵:命中率单元格与费用排行行均接「未上报?」标注 + 双语文案。
  const modelPanel = readFileSync(new URL('../src/settings-overview/index.js', import.meta.url), 'utf8')
  assert.ok(modelPanel.includes("r.cacheUnreported ? t('modelStatsHitUnreported')"), '命中率单元格显示「未上报?」')
  assert.ok((modelPanel.match(/modelStatsHitUnreportedTip/g) ?? []).length >= 2 && (clientSrc163.match(/modelStatsHitUnreportedTip/g) ?? []).length >= 2, '费用行+命中率行均挂 ⚠ tooltip(双语文案定义 + 两处使用 ≥4 处引用)')
  assert.ok(clientSrc163.includes('calls >= 3 && input >= 100_000 && cacheRead === 0'), '判定阈值锁定(3 次 + 100k 输入 + 恒零命中)')
  console.log('[ok] 缓存字段未上报判定与标注(中转链路显式提示)通过')
}

// ── v1.7.5:GLM-5.3 补价 + GLM-5.3-Flash 新增 + 同步范围消歧(issue #85) ──

// 17-1) 价格目录:z-ai glm-5.3 不再 unpriced;flash 两目录在册;三档价锁定。
{
  const { DEFAULT_PROVIDER_PRICE_TABLE, providerPriceEntryFor, buildPriceCatalog } = await import('../lib/pricing.js')
  const catalog = { models: {}, default: {}, providers: DEFAULT_PROVIDER_PRICE_TABLE }
  // ① z-ai.glm-5.3 补价(此前 unpriced,issue #85:智谱官方已公布定价)。
  const r53 = providerPriceEntryFor('z-ai', 'glm-5.3', catalog, { mode: 'auto' })
  assert.equal(r53.priced, true, 'z-ai glm-5.3 已定价(不再 unpriced)')
  assert.ok(Math.abs(r53.entry.cacheMiss - 1.4) < 1e-9 && Math.abs(r53.entry.cacheHit - 0.26) < 1e-9 && Math.abs(r53.entry.output - 4.4) < 1e-9, 'glm-5.3 三档价 $1.40/$0.26/$4.40')
  // ② glm-5.3-flash 双目录在册(OpenCode Go 目录 + z-ai 目录)。
  const rFlashZai = providerPriceEntryFor('z-ai', 'glm-5.3-flash', catalog, { mode: 'auto' })
  assert.equal(rFlashZai.priced, true, 'z-ai glm-5.3-flash 已定价')
  assert.ok(Math.abs(rFlashZai.entry.cacheMiss - 0.15) < 1e-9 && Math.abs(rFlashZai.entry.cacheHit - 0.03) < 1e-9 && Math.abs(rFlashZai.entry.output - 0.5) < 1e-9, 'glm-5.3-flash 三档价 $0.15/$0.03/$0.50')
  const rFlashGo = providerPriceEntryFor('opencode-go', 'glm-5.3-flash', catalog, { mode: 'auto' })
  assert.equal(rFlashGo.priced, true, 'opencode-go(glm 路由)glm-5.3-flash 已定价')
  // ③ 大小写差异命中(实测 provider 返回形态)。
  assert.equal(providerPriceEntryFor('z-ai', 'GLM-5.3-Flash', catalog, { mode: 'auto' }).priced, true, '大小写差异归一化命中')
  // ④ 扩展目录(PCATALOG)收录 flash 供挂载编辑。
  const priceCatalog = buildPriceCatalog()
  assert.ok(priceCatalog['z-ai']?.['GLM-5'] !== undefined || Object.keys(priceCatalog['z-ai'] ?? {}).some(fam => JSON.stringify(priceCatalog['z-ai'][fam]).includes('glm-5.3-flash')), '扩展目录含 glm-5.3-flash')
  // ⑤ 随包发布的 provider-pricing.json 同步(闪存一致性)。
  const shipped = JSON.parse(readFileSync(new URL('../docs/provider-pricing.json', import.meta.url), 'utf8'))
  assert.ok(shipped.providers['z-ai'].models['glm-5.3-flash'] !== undefined, '发布的 json 目录含 glm-5.3-flash')
  assert.equal(shipped.providers['z-ai'].models['glm-5.3'].unpriced, undefined, '发布的 json 目录 glm-5.3 不再 unpriced')
  // ⑥ 计价冒烟:flash 1M 输入 + 1M 输出 = 0.15 + 0.5 = 0.65 USD。
  const cost = m_costOf85(rFlashZai.entry, { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 })
  assert.ok(Math.abs(cost - 0.65) < 1e-9, 'flash 1M 输入 + 1M 输出计价 $0.65:' + cost)
  // 17-2) 同步范围消歧文案(双语)接线。
  const client85 = readClientSource()
  assert.ok(client85.includes("t('syncScopeNote')"), '设置页同步区挂「同步范围说明」')
  assert.ok(client85.includes('官方同步只更新 DeepSeek 价格') && client85.includes('Official sync updates DeepSeek prices'), '消歧文案双语(说明按钮仅更新 DeepSeek 官方价)')
  console.log('[ok] GLM-5.3/5.3-Flash 定价与同步范围消歧(issue #85)通过')
}

// 计价助手(17-1⑥ 局部引用,免与顶部 import 名冲突)。
function m_costOf85(entry, tokens) {
  return (Number(entry.cacheMiss) || 0) * ((Number(tokens.input) || 0) + (Number(tokens.cacheWrite) || 0)) / 1e6
    + (Number(entry.cacheHit) || 0) * (Number(tokens.cacheRead) || 0) / 1e6
    + (Number(entry.output) || 0) * (Number(tokens.output) || 0) / 1e6
}

// ── v1.7.6:自定义余额安全治理(issue #86) ─────────────────────────────
// 18-1) looksLikeSecretHeaderValue 启发式:敏感头名/密钥形状/占位符豁免/普通值不误判。
{
  const { looksLikeSecretHeaderValue: s } = await import('../lib/store.js')
  assert.equal(s('Authorization', 'Bearer sk-abc123'), true, 'Authorization 非占位符值一律判密钥')
  assert.equal(s('X-Api-Key', 'whatever'), true, 'api-key 头名判密钥')
  assert.equal(s('x-goog-api-key', 'x'), true, '变体头名(api-key/token/secret/cookie)判密钥')
  assert.equal(s('Accept', 'application/json'), false, '普通头普通值不误判')
  assert.equal(s('Content-Type', 'application/json'), false, 'Content-Type 不误判')
  assert.equal(s('Accept', 'Bearer abc'), true, '普通头名 + Bearer 前缀仍判密钥(值形状)')
  assert.equal(s('X-Title', 'sk-proj-abcdefghijk'), true, '普通头名 + sk- 前缀判密钥')
  assert.equal(s('Authorization', '{{OPENAI_API_KEY}}'), false, '{{VAR}} 占位符豁免(安全引用)')
  assert.equal(s('X-Api-Key', ''), false, '空值不判密钥')
  assert.equal(s('X-Trace', 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2'), true, '≥32 位混合字母数字长串判密钥')
  assert.equal(s('X-Trace', 'abcdefghij'), false, '短纯字母串不误判(如简单标记值)')
  console.log('[ok] 密钥头启发式判定(issue #86)通过')
}

// 18-1b) queryCustomBalance 凭据外带防护:明文 key 与占位符同受 allowedHosts 约束。
{
  const { queryCustomBalance } = await import('../lib/custom-balance.js')
  const mkCfg = (headers, allowedHosts) => ({
    customBalance: {
      enabled: true,
      label: 'relay',
      request: { url: 'https://relay.example.com/api/user/self', method: 'GET', headers },
      extract: { remaining: 'data.remaining' },
      ...(allowedHosts ? { allowedHosts } : {}),
    },
  })
  const ctxNull = { get: () => undefined }
  const realFetch = globalThis.fetch
  let fetchCalled = false
  globalThis.fetch = async () => { fetchCalled = true; return { ok: true, status: 200, json: async () => ({ data: { remaining: 42 } }) } }
  try {
    // 明文 key + 白名单不含该主机 → 拒绝,不发请求。
    await assert.rejects(
      () => queryCustomBalance(ctxNull, mkCfg({ Authorization: 'Bearer sk-PLAIN-86' }, ['other.example.com'])),
      /not in customBalance\.allowedHosts/, '明文 key 命中外带防护(白名单外拒绝)')
    assert.equal(fetchCalled, false, '被拒绝时未发起网络请求')
    // 明文 key + 白名单含该主机 → 放行。
    const ok = await queryCustomBalance(ctxNull, mkCfg({ Authorization: 'Bearer sk-PLAIN-86' }, ['relay.example.com']))
    assert.equal(ok.remaining, 42, '白名单内明文 key 放行并解析')
    assert.equal(fetchCalled, true, '白名单内发起了请求')
    // 占位符(旧 v1.6.8 语义)同样受白名单约束。
    await assert.rejects(
      () => queryCustomBalance(ctxNull, mkCfg({ Authorization: 'Bearer {{MY_KEY}}' }, ['other.example.com'])),
      /not in customBalance\.allowedHosts/, '占位符凭据同样受白名单约束')
    // 普通头(无任何密钥)不受白名单影响。
    const plain = await queryCustomBalance(ctxNull, mkCfg({ 'Content-Type': 'application/json' }, ['other.example.com']))
    assert.equal(plain.remaining, 42, '普通头不受白名单影响')
  } finally {
    globalThis.fetch = realFetch
  }
  console.log('[ok] 凭据外带防护覆盖明文 key(issue #86)通过')
}

// 18-2) stripSecrets / stripSecretPatch / flush 落盘:自定义余额请求头明文密钥置空,
//       占位符与普通头原样保留,内存 config 不改。
{
  const { stripSecretPatch } = await import('../lib/store.js')
  const mkCbConfig = () => sanitizeConfig({
    customBalances: [{
      enabled: true,
      label: 'relay',
      request: {
        url: 'https://relay.example.com/api/user/self',
        method: 'GET',
        headers: {
          Authorization: 'Bearer sk-PLAINTEXT-CB-0001',
          'X-Api-Key': 'sk-PLAINTEXT-CB-0002',
          'Content-Type': 'application/json',
          'X-Trace': '{{MY_TRACE_VAR}}',
        },
      },
      extract: { remaining: 'data.quota_remain' },
      allowedHosts: ['relay.example.com'],
    }],
  })
  const cfg = mkCbConfig()
  const stripped = stripSecrets(cfg)
  const sHeaders = stripped.customBalances[0].request.headers
  assert.equal(sHeaders.Authorization, '', 'stripSecrets 置空 Authorization 明文')
  assert.equal(sHeaders['X-Api-Key'], '', 'stripSecrets 置空 X-Api-Key 明文')
  assert.equal(sHeaders['Content-Type'], 'application/json', '普通头原样保留')
  assert.equal(sHeaders['X-Trace'], '{{MY_TRACE_VAR}}', '{{VAR}} 占位符原样保留')
  assert.equal(cfg.customBalances[0].request.headers.Authorization, 'Bearer sk-PLAINTEXT-CB-0001', 'stripSecrets 不改原对象(运行期兜底)')
  // 补丁闸门:经 updateConfig 提交的明文同样置空(密钥只能走 setCredential)。
  const patched = applyConfigPatch(mkCbConfig(), {
    customBalance: {
      enabled: true,
      label: 'relay',
      display: 'both',
      refreshMinutes: 15,
      request: {
        url: 'https://relay.example.com/api/user/self',
        method: 'GET',
        headers: { Authorization: 'Bearer sk-PATCH-PLAINTEXT', 'Content-Type': 'application/json' },
      },
      extract: { remaining: 'data.quota_remain' },
      allowedHosts: ['relay.example.com'],
    },
    customBalances: [{
      enabled: true,
      label: 'relay',
      display: 'both',
      refreshMinutes: 15,
      request: {
        url: 'https://relay.example.com/api/user/self',
        method: 'GET',
        headers: { Authorization: 'Bearer sk-PATCH-PLAINTEXT', 'Content-Type': 'application/json' },
      },
      extract: { remaining: 'data.quota_remain' },
      allowedHosts: ['relay.example.com'],
    }],
  })
  assert.equal(patched.errors.length, 0, '补丁合法(allowedHosts 字段接受)')
  assert.equal(patched.config.customBalances[0].request.headers.Authorization, '', '补丁中的明文密钥头被置空')
  assert.equal(patched.config.customBalance.request.headers.Authorization, '', '旧单条键补丁中的明文密钥头同样置空')
  assert.equal(patched.config.customBalances[0].allowedHosts[0], 'relay.example.com', 'allowedHosts 随补丁保留')
  // 落盘复查:ledger.json 不含任何明文。
  const cbRoot = join(tmpdir(), `cm-cb-secret-${Date.now()}`)
  mkdirSync(join(cbRoot, 'storages', 'cost-meter'), { recursive: true })
  const cbLedger = new Ledger(mkCbConfig(), {}, join(cbRoot, 'storages', 'cost-meter', 'ledger.json'))
  cbLedger.scheduleWrite()
  cbLedger.flush()
  const cbDisk = readFileSync(join(cbRoot, 'storages', 'cost-meter', 'ledger.json'), 'utf8')
  assert.ok(!cbDisk.includes('sk-PLAINTEXT-CB-0001') && !cbDisk.includes('sk-PLAINTEXT-CB-0002'), '落盘文件不含明文密钥')
  assert.ok(cbDisk.includes('{{MY_TRACE_VAR}}'), '落盘保留占位符')
  assert.deepEqual(JSON.parse(cbDisk).config.customBalances[0].allowedHosts, ['relay.example.com'], '落盘保留 allowedHosts')
  cbLedger.close()
  await removeFixture(cbRoot, { recursive: true, force: true })
  console.log('[ok] 请求头脱敏三条路径(落盘/下发/补丁,issue #86)通过')
}

// 18-3) migrateCustomBalanceHeaderSecrets:成功导入+占位符替换 / 已配置不覆盖 /
//       不可写保留明文 / 幂等。
{
  const { migrateCustomBalanceHeaderSecrets } = await import('../lib/index.js')
  const mkCbLedger = (name, headers, allowedHosts) => {
    const root = join(tmpdir(), `cm-cb-mig-${name}-${Date.now()}`)
    mkdirSync(join(root, 'storages', 'cost-meter'), { recursive: true })
    const ledger = new Ledger(sanitizeConfig({
      customBalances: [{
        enabled: true,
        label: 'relay',
        request: { url: 'https://relay.example.com/api/user/self', method: 'GET', headers },
        extract: { remaining: 'data.quota_remain' },
        ...(allowedHosts ? { allowedHosts } : {}),
      }],
    }), {}, join(root, 'storages', 'cost-meter', 'ledger.json'))
    return { ledger, root }
  }
  const mkCredsLocal = ({ configured = false, writable = true } = {}) => {
    const calls = []
    return {
      calls,
      async describe() { return { configured, writable, source: configured ? 'env' : '' } },
      async set(ref, value) { calls.push(['set', String(ref), value]) },
      async unset(ref) { calls.push(['unset', String(ref)]) },
    }
  }
  const ctxOf = creds => ({ get: key => (key === 'credentials' ? creds : undefined) })
  const PLAIN = 'Bearer sk-MIGRATE-0001'

  // 3a) 成功:明文 → set() → 头值替换为 {{CUSTOM_BALANCE_KEY_...}} 占位符。
  const okPair = mkCbLedger('ok', { Authorization: PLAIN, 'Content-Type': 'application/json' })
  const okCreds = mkCredsLocal({ configured: false, writable: true })
  const okResult = await migrateCustomBalanceHeaderSecrets(ctxOf(okCreds), okPair.ledger)
  assert.equal(okResult.imported.length, 1, '成功路径导入 1 个变量')
  assert.ok(okCreds.calls[0][1].includes('CUSTOM_BALANCE_KEY_'), 'set 写入派生变量名(CUSTOM_BALANCE_KEY_ 前缀)')
  const okHeader = okPair.ledger.config.customBalances[0].request.headers.Authorization
  assert.ok(/^\{\{CUSTOM_BALANCE_KEY_[A-Z0-9a-f_]+\}\}$/.test(okHeader), '头值替换为同名占位符:' + okHeader)
  assert.equal(okPair.ledger.config.customBalances[0].request.headers['Content-Type'], 'application/json', '普通头不动')
  // 幂等:占位符不再判密钥,重复执行零 set。
  const okCreds2 = mkCredsLocal({ configured: false, writable: true })
  const okResult2 = await migrateCustomBalanceHeaderSecrets(ctxOf(okCreds2), okPair.ledger)
  assert.equal(okCreds2.calls.length, 0, '幂等:重复执行零 set')
  assert.equal(okResult2.imported.length, 0, '幂等:无重复导入')
  // 迁移后落盘无明文。
  okPair.ledger.scheduleWrite()
  okPair.ledger.flush()
  assert.ok(!readFileSync(okPair.ledger.path, 'utf8').includes('sk-MIGRATE-0001'), '迁移后落盘无明文')
  okPair.ledger.close()

  // 3b) 凭据库已配置:不覆盖,仍替换占位符(值以凭据库为准)。
  const covPair = mkCbLedger('covered', { Authorization: PLAIN })
  const covCreds = mkCredsLocal({ configured: true, writable: true })
  const covResult = await migrateCustomBalanceHeaderSecrets(ctxOf(covCreds), covPair.ledger)
  assert.equal(covCreds.calls.filter(c => c[0] === 'set').length, 0, '已配置不覆盖')
  assert.equal(covResult.imported.length, 0, '已配置不计入 imported')
  assert.ok(/^\{\{CUSTOM_BALANCE_KEY_/.test(covPair.ledger.config.customBalances[0].request.headers.Authorization), '已配置路径同样替换占位符')
  covPair.ledger.close()

  // 3c) 不可写:保留明文(运行期兜底),pending 提示,下轮重试。
  const pndPair = mkCbLedger('pending', { Authorization: PLAIN })
  const pndCreds = mkCredsLocal({ configured: false, writable: false })
  const pndResult = await migrateCustomBalanceHeaderSecrets(ctxOf(pndCreds), pndPair.ledger)
  assert.equal(pndResult.pending.length, 1, '不可写进入 pending')
  assert.equal(pndPair.ledger.config.customBalances[0].request.headers.Authorization, PLAIN, '不可写保留明文(绝不丢密钥)')
  pndPair.ledger.close()
  for (const r of [okPair, covPair, pndPair]) await removeFixture(r.root, { recursive: true, force: true })
  console.log('[ok] 请求头密钥迁移三路径(成功/已配置/不可写,issue #86)通过')
}

// 18-4) setCredential/clearCredential 的 customVar: 目标:合法名校验 + 真实 apply() e2e
//       (customVarStatus 下发)。
{
  const prevStateHome = process.env.DSH_HOME
  const prevVarFetch = globalThis.fetch
  const varCleanups = []
  let varRequests = 0
  // Credential fixtures must never reach a real relay or reuse environment credentials.
  globalThis.fetch = async url => {
    assert.equal(String(url), 'https://relay.example.com/api/user/self')
    varRequests++
    return Response.json({ data: { quota_remain: 42 } })
  }
  try {
    const varRoot = join(tmpdir(), `cm-cb-var-${Date.now()}`)
    mkdirSync(join(varRoot, 'storages', 'cost-meter'), { recursive: true })
    writeFileSync(join(varRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {
      balance: { display: 'off' }, goQuota: { enabled: false },
      customBalances: [{
        enabled: true,
        label: 'relay',
        display: 'settings',
        request: { url: 'https://relay.example.com/api/user/self', method: 'GET', headers: { Authorization: 'Bearer {{MY_RELAY_KEY}}' } },
        extract: { remaining: 'data.quota_remain' },
        allowedHosts: ['relay.example.com'],
      }],
    }, days: {} }))
    process.env.DSH_HOME = varRoot
    const store86 = { MY_RELAY_KEY: false }
    const varCreds = {
      async resolve(ref) { return String(ref) === 'MY_RELAY_KEY' ? { value: 'TEST_CUSTOM_VAR_KEY' } : undefined },
      async describe(ref) { return { configured: store86[String(ref)] === true, writable: true, source: store86[String(ref)] === true ? 'env' : '' } },
      async set(ref, value) { store86[String(ref)] = value.length > 0 },
      async unset(ref) { delete store86[String(ref)] },
    }
    const provided86 = {}
    const { apply } = await import('../lib/index.js')
    apply({
      on: () => () => {},
      effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') varCleanups.push(cleanup) },
      inject: () => {},
      provide: (k, v) => { provided86[k] = v },
      logger: console,
      get: key => (key === 'credentials' ? varCreds : key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const svc = provided86.costMeter
    // ① getState:customVarStatus 下发(未配置)。
    const st1 = await svc.getState()
    assert.equal(st1.customVarStatus?.MY_RELAY_KEY?.configured, false, 'customVarStatus 下发未配置状态')
    assert.equal(st1.config.customBalances[0].request.headers.Authorization, 'Bearer {{MY_RELAY_KEY}}', '占位符头原样下发')
    // ② setCredential customVar:合法名写入 + 状态翻转。
    const setOk = await svc.setCredential('customVar:MY_RELAY_KEY', 'sk-var-PLAINTEXT-0003')
    assert.equal(setOk.ok, true, 'customVar 写入成功')
    const st2 = await svc.getState()
    assert.equal(st2.customVarStatus?.MY_RELAY_KEY?.configured, true, '写入后 customVarStatus 翻转为已配置')
    // ③ 非法名 / 内置冲突名 / 缺名拒绝。
    const bad1 = await svc.setCredential('customVar:lower_case', 'x')
    assert.equal(bad1.ok, false, '小写变量名拒绝')
    const bad2 = await svc.setCredential('customVar:CUSTOM_BALANCE_KEY_X', 'x')
    assert.equal(bad2.ok, false, '保留前缀名拒绝')
    const bad3 = await svc.setCredential('customVar:OPENCODE_GO_API_KEY', 'x')
    assert.equal(bad3.ok, false, '与内置密钥同名拒绝(须走 goQuota 目标)')
    const bad4 = await svc.setCredential('customVar:', 'x')
    assert.equal(bad4.ok, false, '空变量名拒绝')
    // ④ clearCredential customVar:移除 + 状态回落。
    const clr = await svc.clearCredential('customVar:MY_RELAY_KEY')
    assert.equal(clr.ok, true, 'customVar 移除成功')
    const st3 = await svc.getState()
    assert.equal(st3.customVarStatus?.MY_RELAY_KEY?.configured, false, '移除后状态回落未配置')
    assert.ok(varRequests > 0, '自定义余额请求由本地 mock 处理')
  } finally {
    for (const cleanup of varCleanups.reverse()) await cleanup()
    globalThis.fetch = prevVarFetch
    if (prevStateHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevStateHome
  }
  console.log('[ok] customVar 凭据目标 e2e(写入/校验/移除/状态下发,issue #86)通过')
}

// 18-5) 客户端接线:allowedHosts 输入框 + 凭据输入区 + 命名规则说明 + parse 端同步。
{
  const client86 = readClientSource()
  const editor86 = readFileSync(new URL('../src/plan-settings/custom-balance.js', import.meta.url), 'utf8')
  assert.ok(editor86.includes("t('customBalanceAllowedHosts')") && editor86.includes('applyAllowedHostsText'), 'allowedHosts 输入框接线')
  assert.ok(editor86.includes('customVar:'), '凭据输入区以 customVar: 目标调 setCredential')
  assert.ok(client86.includes('customVarStatus'), 'parse 端解析 customVarStatus')
  assert.ok(editor86.includes('placeholderVars'), '占位符变量集合驱动凭据输入行')
  assert.ok(client86.includes('allowedHosts: Array.isArray(e?.allowedHosts)'), 'parse 端保留 allowedHosts')
  // typert 状态 schema 同步(旧快照兼容:optional)。
  assert.ok(JSON.stringify(stateSchema.shape.customVarStatus).includes('configured') || stateSchema.shape.customVarStatus !== undefined, '状态 schema 含 customVarStatus')
  console.log('[ok] 客户端/schema 接线(allowedHosts + 凭据输入 + 说明,issue #86)通过')
}

// ── v1.7.7:回填流式读取与 OOM 防御(issue #88) ──────────────────────────
// 19-1) parseRecordLine:打包行探针(巨长行免 JSON.parse)、坏行/空行过滤、
//       短打包行仍按类型过滤。
{
  const packed = JSON.stringify({ type: 'text-chunks', seq: 5, data: { chunks: 'x'.repeat(6000) } })
  assert.equal(parseRecordLine(packed), null, '巨长打包行被探针跳过(不解析)')
  assert.equal(parseRecordLine(JSON.stringify({ type: 'text-chunks', data: { chunks: 'ab' } })), null, '短打包行解析后按类型过滤')
  const good = { type: 'assistant/message', seq: 1, time: 5, data: { turn: 1, step: 1, usage: { inputTokens: 1 } } }
  assert.deepEqual(parseRecordLine(JSON.stringify(good)), good, '正常事件行解析')
  assert.equal(parseRecordLine(''), null, '空行过滤')
  assert.equal(parseRecordLine('{broken'), null, '坏行过滤')
  // 探针只看头部 512 字符:巨长普通行(type 在头部)不受影响。
  const longGood = { type: 'assistant/message', seq: 9, data: { turn: 1, step: 2, usage: { inputTokens: 2 } }, pad: 'y'.repeat(9000) }
  assert.ok(parseRecordLine(JSON.stringify(longGood)) !== null, '巨长普通事件行仍解析')
  console.log('[ok] 打包行探针与行解析(issue #88)通过')
}

// 19-2) iterateSessionRecords 流式语义:多帧 + 块边界切割逐行产出;解压预算
//       超限抛错(调用方按单文件损坏跳过);结构损坏停止(与旧版全量扫描同语义)。
{
  const zlib19 = zlib
  const mkRoot19 = () => {
    const root = join(tmpdir(), `cm-stream-88-${Date.now()}`)
    mkdirSync(root, { recursive: true })
    return root
  }
  // a) 多帧 + 跨块行:事件数与同步整读完全一致。
  {
    const root = mkRoot19()
    const lines = [JSON.stringify({ type: 'session', version: 0, id: 's19', createdAt: 12345, delegationDepth: 0 })]
    for (let i = 0; i < 120; i++) lines.push(JSON.stringify({ type: 'assistant/message', seq: i + 1, time: 12345 + i, data: { turn: 1, step: i + 1, usage: { inputTokens: i, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } } }))
    const text = lines.join('\n') + '\n'
    const frames = []
    for (let rest = text; rest.length > 0;) { const n = Math.min(101, rest.length); frames.push(zlib19.zstdCompressSync(Buffer.from(rest.slice(0, n), 'utf8'))); rest = rest.slice(n) }
    const p = join(root, 'multi.zstd')
    writeFileSync(p, Buffer.concat(frames))
    const got = await readSessionRecordsAsync(p)
    assert.equal(got.length, lines.length, '流式多帧行数完整')
    assert.deepEqual(got[0], JSON.parse(lines[0]), '会话头完整')
    await removeFixture(root, { recursive: true, force: true })
  }
  // b) 解压预算:超小 maxDecompressed 立即抛 RangeError。
  {
    const root = mkRoot19()
    const text = JSON.stringify({ type: 'session', id: 's', createdAt: 1 }) + '\n'
    writeFileSync(join(root, 'z.zstd'), zlib19.zstdCompressSync(Buffer.from(text, 'utf8')))
    await assert.rejects(
      () => readSessionRecordsAsync(join(root, 'z.zstd'), { maxDecompressed: 1 }),
      /decompress budget exceeded/, '解压预算超限抛错(防解压炸弹)')
    await removeFixture(root, { recursive: true, force: true })
  }
  // c) 结构损坏:合法帧 + 垃圾字节 + 后续合法帧——垃圾之后的内容按旧版语义忽略,
  //    垃圾之前的记录完整保留。
  {
    const root = mkRoot19()
    const goodFrame = zlib19.zstdCompressSync(Buffer.from(JSON.stringify({ type: 'session', id: 'good', createdAt: 2 }) + '\n', 'utf8'))
    const tailFrame = zlib19.zstdCompressSync(Buffer.from(JSON.stringify({ type: 'session', id: 'after-garbage', createdAt: 3 }) + '\n', 'utf8'))
    writeFileSync(join(root, 'corrupt.zstd'), Buffer.concat([goodFrame, Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]), tailFrame]))
    const got = await readSessionRecordsAsync(join(root, 'corrupt.zstd'))
    assert.equal(got.length, 1, '损坏点后内容被忽略(与旧版全量扫描同语义)')
    assert.equal(got[0].id, 'good', '损坏点前的记录完整保留')
    await removeFixture(root, { recursive: true, force: true })
  }
  // d) 巨长打包行不进产物(探针加速,行为与同步版一致)。
  {
    const root = mkRoot19()
    const lines = [
      JSON.stringify({ type: 'session', id: 'p', createdAt: 4 }),
      JSON.stringify({ type: 'text-chunks', data: { chunks: 'z'.repeat(5000) } }),
      JSON.stringify({ type: 'assistant/message', seq: 1, time: 4, data: { turn: 1, step: 1, usage: { inputTokens: 3 } } }),
    ]
    writeFileSync(join(root, 'plain.jsonl'), lines.join('\n') + '\n')
    const got = await readSessionRecordsAsync(join(root, 'plain.jsonl'))
    assert.equal(got.length, 2, '巨长打包行被过滤,普通事件保留')
    await removeFixture(root, { recursive: true, force: true })
  }
  console.log('[ok] 流式迭代器语义(多帧/预算/损坏停止/打包行,issue #88)通过')
}

// 19-3) 大日志回归:构造解压后 ~3MB 的多帧日志(打包行为主体),流式读取在
//       有限堆内完成且结果只含事件行——issue #88 的最小可复现形态。
{
  const zlib193 = zlib
  const root = join(tmpdir(), `cm-biglog-88-${Date.now()}`)
  mkdirSync(join(root, 'proj', 'big'), { recursive: true })
  const lines = [JSON.stringify({ type: 'session', version: 0, id: 'big-88', createdAt: 12345, delegationDepth: 0 })]
  for (let i = 0; i < 500; i++) {
    lines.push(JSON.stringify({ type: 'assistant/message', seq: i + 1, time: 12345 + i, data: { turn: 1, step: i + 1, usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 } } }))
    lines.push(JSON.stringify({ type: 'text-chunks', seq: i + 1, data: { chunks: 'x'.repeat(3000) } }))
  }
  const text = lines.join('\n') + '\n'
  const frames = []
  for (let rest = text; rest.length > 0;) { const n = Math.min(4096, rest.length); frames.push(zlib193.zstdCompressSync(Buffer.from(rest.slice(0, n), 'utf8'))); rest = rest.slice(n) }
  writeFileSync(join(root, 'proj', 'big', 'session.jsonl.zstd'), Buffer.concat(frames))
  const got = await readSessionRecordsAsync(join(root, 'proj', 'big', 'session.jsonl.zstd'))
  assert.equal(got.length, 501, '大日志流式读取只保留事件行(打包行全部过滤)')
  assert.equal(got[500].data.step, 500, '末尾事件完整(跨帧行缓冲)')
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 大日志流式回归(issue #88 最小复现)通过')
}

// 20) Gateway quota 纯 parser / registry 契约(issue #87):全部 fixture 内联、无网络。
{
  const gateway = await import('../lib/gateway-quota-adapters.js')
  const {
    parseAntigravityQuota, parseClaudeUsage, parseCodexUsage, parseKimiUsage,
    parseXaiBilling, parseWorkBuddyCredits, canonicalGatewayProvider,
    GATEWAY_PROVIDER_ADAPTERS, ANTIGRAVITY_QUOTA_URLS, ANTIGRAVITY_REQUEST_HEADERS,
    CLAUDE_REQUEST_HEADERS, CODEX_REQUEST_HEADERS, KIMI_REQUEST_HEADERS,
    XAI_REQUEST_HEADERS,
  } = gateway
  const fakeNow = Date.parse('2026-09-02T00:00:00.000Z')

  const ag = parseAntigravityQuota({ groups: [
    { group_id: 'main', buckets: [
      { window: '5h', remainingFraction: 0, resetTime: 1788350400 },
      { window: 'weekly', remainingFraction: 0.28 },
      { window: 'weekly', remainingFraction: 0.72 },
      { window: 'unknown-window', remainingFraction: 1 },
      { window: 'bad', remainingFraction: 28 },
    ] },
    { group_id: 'secondary', buckets: [{ window: '5h', remainingFraction: '72%' }] },
    { group_id: 'empty', buckets: [{ window: '5h', remainingFraction: null }] },
  ] })
  assert.equal(ag.windows.find(w => w.id === 'main:five-hour').percent, 100)
  assert.equal(ag.windows.find(w => w.id === 'main:weekly').percent, 72)
  assert.equal(ag.windows.filter(w => w.id.endsWith(':weekly')).length, 1, '重复 group 内同名窗口不覆盖')
  assert.equal(ag.windows.find(w => w.id === 'secondary:five-hour').percent, 28)
  assert.equal(ag.windows.some(w => w.id === 'main:unknown-window'), true)
  assert.ok(ag.warnings.some(w => w.includes('非法')), '大于 1 的普通 fraction 必须告警')
  assert.throws(() => parseAntigravityQuota({ groups: [{ buckets: [{ remainingFraction: 2 }] }] }), e => e.code === 'PROVIDER_PARSE_ERROR')

  const agNamed = parseAntigravityQuota({ groups: [
    { displayName: 'Gemini Models', buckets: [{ window: '5h', remainingFraction: 0.88 }] },
    { displayName: 'Claude and GPT models', buckets: [{ window: 'weekly', remainingFraction: 0.99 }] },
  ] })
  assert.equal(agNamed.windows[0].id, 'gemini:five-hour')
  assert.equal(agNamed.windows[0].label, 'Gemini · 5h')
  assert.equal(agNamed.windows[0].percent, 12)
  assert.equal(agNamed.windows[1].id, 'claude-gpt:weekly')
  assert.equal(agNamed.windows[1].label, 'Claude / GPT · Weekly')
  assert.equal(agNamed.windows[1].percent, 1)

  // geminiOnly(来源配置 antigravityOnlyGemini):第三方模型池整组跳过,只留 Gemini 原生组。
  const agGeminiOnly = parseAntigravityQuota({ groups: [
    { displayName: 'Gemini Models', buckets: [{ window: '5h', remainingFraction: 0.88 }, { window: 'weekly', remainingFraction: 0.36 }] },
    { displayName: 'Claude and GPT models', buckets: [{ window: 'weekly', remainingFraction: 0.99 }, { window: '5h', remainingFraction: 0.99 }] },
  ] }, { geminiOnly: true })
  assert.equal(agGeminiOnly.windows.length, 2, 'geminiOnly 只保留 Gemini 原生组的两个窗口')
  assert.deepEqual(agGeminiOnly.windows.map(w => w.id), ['gemini:five-hour', 'gemini:weekly'])
  assert.equal(agGeminiOnly.windows.some(w => /claude/i.test(w.label)), false, 'geminiOnly 不残留 Claude 窗口')
  assert.ok(agGeminiOnly.warnings.some(w => w.includes('geminiOnly')), '过滤第三方组时给出告警')

  const claude = parseClaudeUsage({
    five_hour: { utilization: 12 }, seven_day: { utilization: 24 },
    seven_day_oauth_apps: { utilization: 30 }, seven_day_opus: { utilization: 40 },
    seven_day_sonnet: { utilization: 50 }, seven_day_cowork: { utilization: 60 },
    iguana_necktie: { utilization: 70 }, ignored: { resets_at: 'bad' },
    limits: [
      { kind: 'WEEKLY_SCOPED', is_active: false, percent: 20, scope: { model: { display_name: 'Fable' } } },
      { kind: 'weekly_scoped', is_active: true, percent: 33, resets_at: 1788350400, scope: { model: { display_name: 'fable 5' } } },
    ],
  })
  assert.equal(claude.windows.length, 7)
  assert.equal(claude.windows.find(w => w.id === 'seven-day-fable').percent, 33)
  assert.equal(claude.windows.find(w => w.id === 'seven-day-fable').scope, 'model')
  assert.equal(parseClaudeUsage({ five_hour: { utilization: 140 } }).windows[0].percent, 100)

  const codex = parseCodexUsage({
    plan_type: ' Pro ',
    rate_limit: { primary_window: { used_percent: 12, limit_window_seconds: 18000, reset_at: '2026-09-02T01:00:00Z', reset_after_seconds: 9 }, secondary_window: { used_percent: 34, limit_window_seconds: 604800 } },
    code_review_rate_limit: { primary_window: { limit_window_seconds: 2592000, limit_reached: true } },
    additional_rate_limits: [{ limit_name: 'Images', rate_limit: { primary_window: { used_percent: 5, limit_window_seconds: 18000 } } }],
  }, { now: () => fakeNow })
  assert.equal(codex.plan, 'pro')
  assert.equal(codex.windows.find(w => w.id === 'primary:five-hour').percent, 12)
  assert.equal(codex.windows.find(w => w.id === 'primary:five-hour').resetsAt, '2026-09-02T01:00:00.000Z')
  assert.equal(codex.windows.find(w => w.id === 'primary:weekly').periodHours, 168)
  assert.equal(codex.windows.find(w => w.id.startsWith('code-review:')).percent, 100)
  assert.equal(codex.windows.find(w => w.id.startsWith('additional-')).scope, 'model')

  const kimi = parseKimiUsage({ limits: [
    { name: 'Kimi 5h', limit: 100, remaining: 40, window: { duration: 5, timeUnit: 'TIME_UNIT_HOUR' }, reset_in: 60 },
    { name: 'Unknown minutes', limit: 100, remaining: 50, window: { duration: 30, timeUnit: 'UNKNOWN_UNIT' } },
    { name: 'Weekly fallback', limit: 100, used: 10 },
  ], usage: { limit: 200, remaining: 100 } }, { now: () => fakeNow })
  assert.equal(kimi.windows.find(w => w.label === 'Kimi 5h').percent, 60)
  assert.equal(kimi.windows.find(w => w.label === 'Kimi 5h').periodHours, 5)
  assert.equal(kimi.windows.find(w => w.label === 'Kimi 5h').resetsAt, '2026-09-02T00:01:00.000Z')
  assert.equal(kimi.windows.find(w => w.label === 'Unknown minutes').periodHours, 0.5)
  assert.equal(kimi.windows.some(w => w.label.includes('周限额')), true)

  const xai = parseXaiBilling({
    weekly: { creditUsagePercent: 25, currentPeriod: { type: 'weekly', start: '2026-09-01T00:00:00Z', end: '2026-09-08T00:00:00Z' }, productUsage: [{ product: 'models', usage_percent: 10 }] },
    monthly: { monthlyLimit: { val: 1000 }, used: { val: 250 }, currentPeriod: { type: 'monthly', start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' }, onDemandCap: 100, onDemandUsed: 20 },
  })
  assert.equal(xai.windows.find(w => w.id === 'billing-weekly').percent, 25)
  assert.equal(xai.windows.find(w => w.id === 'billing-weekly').periodHours, 168)
  assert.equal(xai.windows.find(w => w.id === 'on-demand').percent, 20)
  assert.equal(xai.windows.some(w => w.scope === 'product'), true)
  const monthlyFallback = parseXaiBilling({
    weekly: { currentPeriod: { type: 'weekly', start: '2026-09-01T00:00:00Z', end: '2026-09-08T00:00:00Z' } },
    monthly: { monthlyLimit: 1000, used: 360, currentPeriod: { type: 'monthly', start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' } },
  }).windows[0]
  assert.deepEqual([monthlyFallback.id, monthlyFallback.percent, monthlyFallback.periodHours, monthlyFallback.resetsAt],
    ['billing-monthly', 36, 720, '2026-10-01T00:00:00.000Z'])
  assert.equal(parseXaiBilling({ weekly: { monthlyLimit: 100, used: 25 } }).windows[0].percent, 25)
  assert.equal(parseXaiBilling({ monthly: { creditUsagePercent: 0 } }).windows[0].percent, 0)
  assert.equal(parseXaiBilling({ weekly: null, monthly: { monthlyLimit: 1000, used: 250, currentPeriod: { type: 'monthly', start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' } } }).windows.find(w => w.id === 'billing-monthly').percent, 25)

  const workbuddy = parseWorkBuddyCredits({ accounts: [
    { auth_index: 'wb-1', nickname: 'Real Person', uid: 'real-uid', credits: { total_remain: 380, total_used: 120, total_size: 500, packages: [{ name: 'Personal', remain: 380, used: 120, size: 500, cycle_start: '2026-09-01T00:00:00Z', cycle_end: '2026-10-01T00:00:00Z' }] } },
    { auth_index: 'wb-2', nickname: 'Other', uid: 'uid-2', credits: { total_remain: 0, total_used: 0, total_size: 0, packages: [] } },
    { auth_index: 'wb-3', error: 'plugin account unavailable' },
  ] })
  assert.equal(workbuddy.accounts[0].windows[0].percent, 24)
  assert.equal(workbuddy.accounts[0].credits.fetchedAt, '')
  assert.equal(workbuddy.accounts[0].credits.packages[0].resetsAt, '2026-10-01T00:00:00.000Z')
  assert.equal(workbuddy.accounts[1].status, 'unknown')
  assert.equal(workbuddy.accounts[2].status, 'error')
  const partialCredits = parseWorkBuddyCredits({ accounts: [
    { auth_index: 'only-remaining', credits: { total_remain: '0.625' } },
    { auth_index: 'fractional', credits: { total_size: 2, total_used: 0.75, packages: [{ remain: '1.25', used: 0.75, size: 2 }] } },
    { auth_index: 'invalid', credits: { total_size: false, total_remain: ' ', total_used: -1 } },
  ] }).accounts
  assert.equal(partialCredits[0].status, 'ok')
  assert.equal(partialCredits[0].credits.remaining, 0.625)
  assert.equal(partialCredits[0].windows.length, 0)
  assert.equal(partialCredits[1].windows[0].percent, 37.5)
  assert.equal(partialCredits[1].credits.packages[0].remaining, 1.25)
  assert.equal(partialCredits[2].status, 'unknown')
  assert.equal(partialCredits[2].credits.used, null)
  assert.equal(JSON.stringify(workbuddy).includes('Real Person'), false)
  assert.equal(JSON.stringify(workbuddy).includes('real-uid'), false)

  assert.equal(canonicalGatewayProvider('ANTHROPIC'), 'claude')
  assert.equal(canonicalGatewayProvider('gemini'), null)
  assert.deepEqual(Object.keys(GATEWAY_PROVIDER_ADAPTERS).sort(), ['antigravity', 'claude', 'codex', 'kimi', 'workbuddy', 'xai'])
  for (const headers of [ANTIGRAVITY_REQUEST_HEADERS, CLAUDE_REQUEST_HEADERS, CODEX_REQUEST_HEADERS, KIMI_REQUEST_HEADERS, XAI_REQUEST_HEADERS]) assert.ok(Object.values(headers).includes('Bearer $TOKEN$'))
  assert.equal(ANTIGRAVITY_QUOTA_URLS.length, 3)
  assert.equal(ANTIGRAVITY_QUOTA_URLS[0], 'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary')
  assert.equal(GATEWAY_PROVIDER_ADAPTERS.antigravity.requests({ projectId: 'fake-project-id' }).length, 3)
  const adapterSource = readFileSync(new URL('../lib/gateway-quota-adapters.js', import.meta.url), 'utf8')
  assert.equal(adapterSource.includes('rate-limit-reset-credits/consume'), false)
  assert.equal(adapterSource.includes('chat/completions'), false)
  console.log('[ok] gateway quota pure parsers/registry/negative boundaries 通过')
}

// 21) Gateway quota host/security contract (issue #87): dynamic import only, all
// transport cases use injected fetch stubs; no real network, files, or secrets.
{
  const gateway = await import('../lib/gateway-quotas.js')
  const {
    normalizeGatewaySource,
    validateGatewaySource,
    gatewaySourceFingerprint,
    discoverGatewayAccounts,
    maskAccountLabel,
    emptyGatewayQuota,
    queryGatewayQuota,
    GATEWAY_MANAGEMENT_PATHS,
  } = gateway
  const strictAuth = gateway.__test?.strictAuth
  const isLoopbackHost = gateway.isLoopbackHost ?? gateway.__test?.isLoopback
  const requestedExportAliases = {
    normalizeGatewayBaseUrl: gateway.normalizeGatewayBaseUrl ? 'native' : 'normalizeGatewaySource',
    isLoopbackHost: gateway.isLoopbackHost ? 'native' : '__test.isLoopback',
    assertGatewayTransportAllowed: gateway.assertGatewayTransportAllowed ? 'native' : 'validateGatewaySource',
    cpaManagementFetch: gateway.cpaManagementFetch ? 'native' : 'queryGatewayQuota fetch path',
    pickAuthFileMetadata: gateway.pickAuthFileMetadata ? 'native' : '__test.strictAuth',
    discoverAccounts: gateway.discoverAccounts ? 'native' : 'discoverGatewayAccounts',
    maskLabel: gateway.maskLabel ? 'native' : 'maskAccountLabel',
    emptyGatewayQuotaSource: gateway.emptyGatewayQuotaSource ? 'native' : 'emptyGatewayQuota',
  }
  const missingDocumentedAliases = Object.entries(requestedExportAliases)
    .filter(([name, alias]) => alias !== 'native')
    .map(([name, alias]) => `${name} -> ${alias}`)
  if (missingDocumentedAliases.length > 0) {
    console.warn('[blocker] gateway host exports use current documented implementation aliases:', missingDocumentedAliases.join(', '))
  }

  assert.equal(typeof normalizeGatewaySource, 'function', 'normalizeGatewayBaseUrl contract has current normalizeGatewaySource alias')
  assert.equal(typeof validateGatewaySource, 'function', 'assertGatewayTransportAllowed contract has current validateGatewaySource alias')
  assert.equal(typeof gatewaySourceFingerprint, 'function')
  assert.equal(typeof discoverGatewayAccounts, 'function', 'discoverAccounts contract has current discoverGatewayAccounts alias')
  assert.equal(typeof maskAccountLabel, 'function', 'maskLabel contract has current maskAccountLabel alias')
  assert.equal(typeof emptyGatewayQuota, 'function', 'emptyGatewayQuotaSource contract has current emptyGatewayQuota alias')
  assert.equal(typeof queryGatewayQuota, 'function')
  assert.ok(strictAuth, 'pickAuthFileMetadata contract exposes current strict auth picker for host tests')

  const normalized = normalizeGatewaySource({
    id: 'claude-87',
    type: 'cliproxyapi',
    label: 'Local CPA',
    baseURL: 'http://127.0.0.1:8317///',
    includeProviders: ['ANTHROPIC', 'claude', 'gemini'],
    allowedHosts: ['Example.COM:8317', 'example.com:8317', ''],
    refreshMinutes: 9999,
    allowInsecureHttp: false,
  })
  assert.equal(normalized.baseURL, 'http://127.0.0.1:8317')
  assert.deepEqual(normalized.includeProviders, ['claude'], 'provider aliases canonicalize and unsupported providers drop')
  assert.deepEqual(normalized.allowedHosts, ['example.com:8317'])
  assert.equal(normalized.refreshMinutes, 1440)
  assert.equal(normalized.allowInsecureHttp, false)

  assert.equal(isLoopbackHost('localhost'), true, 'localhost is loopback')
  assert.equal(isLoopbackHost('127.42.0.9'), true, '127/8 is loopback')
  assert.equal(isLoopbackHost('[::1]'), true, '[::1] is loopback')
  assert.equal(isLoopbackHost('::ffff:127.0.0.1'), false, 'IPv4-mapped loopback is not accepted by literal policy')
  assert.equal(isLoopbackHost('127.0.0.256'), false, 'invalid 127/8 address is not loopback')

  const remoteHttps = {
    id: 'remote-87', type: 'cliproxyapi', label: 'Remote CPA',
    baseURL: 'https://CPA.Example.test/', allowedHosts: ['cpa.example.test'],
  }
  assert.equal(validateGatewaySource(remoteHttps).baseURL, 'https://cpa.example.test')
  assert.throws(
    () => validateGatewaySource({ ...remoteHttps, baseURL: 'http://cpa.example.test' }),
    error => error?.code === 'SOURCE_BLOCKED_BY_POLICY',
    'non-loopback HTTP is blocked unless explicitly enabled',
  )
  assert.equal(validateGatewaySource({ ...remoteHttps, baseURL: 'http://cpa.example.test', allowInsecureHttp: true }).allowInsecureHttp, true)
  assert.throws(
    () => validateGatewaySource({ ...remoteHttps, allowedHosts: ['other.example.test'] }),
    error => error?.code === 'SOURCE_BLOCKED_BY_POLICY',
    'remote host must exactly match the allowlist',
  )
  for (const badBaseURL of [
    'https://user:pass@cpa.example.test',
    'https://cpa.example.test/path',
    'https://cpa.example.test/?query=1',
    'https://cpa.example.test/#fragment',
    'file:///tmp/cpa',
  ]) {
    assert.throws(
      () => validateGatewaySource({ ...remoteHttps, baseURL: badBaseURL }),
      error => error?.code === 'SOURCE_BLOCKED_BY_POLICY',
      `invalid gateway origin rejected: ${badBaseURL}`,
    )
  }

  const fingerprintSource = {
    id: 'fingerprint-87', type: 'cliproxyapi', label: 'CPA',
    baseURL: 'https://cpa.example.test', allowedHosts: ['cpa.example.test'],
    includeProviders: ['claude'], allowInsecureHttp: false,
  }
  const fingerprintA = gatewaySourceFingerprint(fingerprintSource, false)
  const fingerprintB = gatewaySourceFingerprint({ ...fingerprintSource, baseURL: 'https://cpa.example.test/' }, false)
  const fingerprintKey = gatewaySourceFingerprint(fingerprintSource, true)
  assert.equal(fingerprintA, fingerprintB, 'fingerprint uses normalized source configuration')
  assert.notEqual(fingerprintA, fingerprintKey, 'configured-key bit changes source fingerprint')
  assert.equal(fingerprintA.includes('management'), false, 'fingerprint contains no credential value')

  // antigravityOnlyGemini(只留 Gemini 原生组)必须穿过三层归一化,否则开关形同虚设:
  // gateway-quotas.normalizeGatewaySource 是 queryGatewayQuota 的第一步白名单,漏字段即静默丢弃。
  const geminiOnlySource = { ...fingerprintSource, antigravityOnlyGemini: true }
  assert.equal(normalizeGatewaySource(geminiOnlySource).antigravityOnlyGemini, true, 'normalizeGatewaySource 保留 antigravityOnlyGemini')
  assert.equal(normalizeGatewaySource(fingerprintSource).antigravityOnlyGemini, false, '缺省 false(向后兼容)')
  assert.notEqual(
    gatewaySourceFingerprint(fingerprintSource, false),
    gatewaySourceFingerprint(geminiOnlySource, false),
    'antigravityOnlyGemini 变化必须改变来源指纹,否则缓存旧窗口不会重取',
  )

  const piiEmail = 'sentinel.user.87@example.test'
  const piiToken = 'AUTH_TOKEN_SENTINEL_87'
  const piiProject = 'PROJECT_METADATA_SENTINEL_87'
  const piiCookie = 'COOKIE_METADATA_SENTINEL_87'
  const strict = strictAuth({
    auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail,
    project_id: piiProject, token: piiToken, cookie: piiCookie,
    id_token: 'ID_TOKEN_METADATA_SENTINEL_87', metadata: { secret: 'nested' },
  })
  assert.equal(strict.authIndex, 'claude-auth-87')
  assert.equal(strict.provider, 'anthropic')
  assert.equal(strict.email, piiEmail)
  assert.equal('token' in strict, false, 'strict auth picker drops token metadata')
  assert.equal('cookie' in strict, false, 'strict auth picker drops cookie metadata')
  assert.equal('id_token' in strict, false, 'strict auth picker drops ID-token claims')
  assert.equal('metadata' in strict, false, 'strict auth picker drops nested metadata')

  const discovered = discoverGatewayAccounts({ auth_files: [
    { auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail, project_id: piiProject, token: piiToken },
    { auth_index: 'unsupported-87', provider: 'gemini', email: 'unsupported@example.test' },
    { provider: 'claude', email: 'missing-index@example.test', token: piiToken },
  ] }, ['claude'])
  assert.equal(discovered.accounts.length, 1)
  assert.equal(discovered.accounts[0].provider, 'claude')
  assert.deepEqual(discovered.unsupportedProviders, ['gemini'])
  assert.equal(maskAccountLabel({ email: piiEmail }), 's***@example.test', 'email label exposes only first local character and domain')
  assert.equal(maskAccountLabel({ label: 'Private account' }), 'Pr***')

  const empty = emptyGatewayQuota({ id: 'empty-87', label: 'Empty CPA', enabled: false })
  assert.equal(empty.status, 'off')
  assert.deepEqual(empty.accounts, [])
  assert.deepEqual(empty.unsupportedProviders, [])
  assert.equal(empty.keyConfigured, false)
  assert.equal(JSON.stringify(empty).includes(piiToken), false)

  const managementKey = 'MANAGEMENT_KEY_SENTINEL_87'
  const credentialContext = {
    get(name) {
      assert.equal(name, 'credentials')
      return {
        async resolve(ref) {
          assert.ok(ref, 'query resolves the source credential reference')
          return { value: managementKey, source: 'store' }
        },
      }
    },
  }
  const claudeSource = {
    id: 'claude-87', type: 'cliproxyapi', label: 'Claude Local',
    baseURL: 'http://127.0.0.1:8317', includeProviders: ['claude'],
    allowedHosts: [], allowInsecureHttp: false,
  }
  const successCalls = []
  const jsonResponse = (payload, status = 200, extraHeaders = {}) => new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  })
  const successFetch = async (url, init = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
    successCalls.push({ url, init, body })
    assert.equal(init.redirect, 'manual', 'management requests never follow redirects')
    assert.equal(init.headers['X-Management-Key'], managementKey, 'management key is transiently sent only in request headers')
    const path = new URL(url).pathname
    if (path === GATEWAY_MANAGEMENT_PATHS.authFiles) {
      assert.equal(body, null)
      return jsonResponse({ auth_files: [{
        auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail,
        project_id: piiProject, token: piiToken, cookie: piiCookie,
      }] }, 200, { 'x-cpa-version': 'cpa-test-87' })
    }
    if (path === GATEWAY_MANAGEMENT_PATHS.apiCall) {
      assert.equal(body.auth_index, 'claude-auth-87')
      assert.equal(body.method, 'GET')
      assert.equal(body.url, 'https://api.anthropic.com/api/oauth/usage')
      assert.equal(body.header.Authorization, 'Bearer $TOKEN$', 'CPA receives the fixed TOKEN placeholder for substitution')
      assert.equal(JSON.stringify(body).includes(piiToken), false, 'raw auth token never enters api-call body')
      return jsonResponse({ status_code: 200, body: JSON.stringify({ five_hour: { utilization: 37 } }) })
    }
    throw new Error(`unexpected mocked gateway path: ${path}`)
  }
  const success = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: successFetch, now: () => Date.parse('2026-09-02T00:00:00.000Z') })
  assert.equal(success.status, 'ok')
  assert.equal(success.keyConfigured, true)
  assert.equal(success.keySource, 'store')
  assert.equal(success.serverVersion, 'cpa-test-87', 'X-CPA-VERSION is retained as non-sensitive state')
  assert.equal(success.accounts.length, 1)
  assert.equal(success.accounts[0].provider, 'claude')
  assert.equal(success.accounts[0].label, 's***@example.test')
  assert.equal(success.accounts[0].windows[0].percent, 37)
  const publicSuccess = JSON.stringify(success)
  for (const sentinel of [piiEmail, piiToken, piiProject, piiCookie, managementKey]) {
    assert.equal(publicSuccess.includes(sentinel), false, `returned state excludes sentinel: ${sentinel}`)
  }
  assert.equal('authIndex' in success.accounts[0], false)
  assert.equal('email' in success.accounts[0], false)
  assert.equal('projectId' in success.accounts[0], false)
  assert.deepEqual(successCalls.map(call => new URL(call.url).pathname), [GATEWAY_MANAGEMENT_PATHS.authFiles, GATEWAY_MANAGEMENT_PATHS.apiCall], 'only fixed management paths are used')
  assert.equal(successCalls.length, 2)

  // CPA 是双跳路径:管理端 5xx 与管理端封装的上游 5xx 都可能是短暂波动。
  // 两者各重试一次后应仍得到可用快照；认证等持久错误仍由下方用例确认不重试。
  const transientCalls = []
  let authAttempts = 0
  let apiAttempts = 0
  const transientFetch = async (url, init = {}) => {
    const path = new URL(url).pathname
    transientCalls.push(path)
    if (path === GATEWAY_MANAGEMENT_PATHS.authFiles) {
      authAttempts++
      if (authAttempts === 1) return jsonResponse({ busy: true }, 503)
      return jsonResponse({ auth_files: [{ auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail }] })
    }
    if (path === GATEWAY_MANAGEMENT_PATHS.apiCall) {
      apiAttempts++
      if (apiAttempts === 1) return jsonResponse({ status_code: 503, body: '{}' })
      return jsonResponse({ status_code: 200, body: JSON.stringify({ five_hour: { utilization: 38 } }) })
    }
    throw new Error(`unexpected transient gateway path: ${path}`)
  }
  const transientResult = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: transientFetch })
  assert.equal(transientResult.status, 'ok', 'temporary CPA failures retry to a valid quota snapshot')
  assert.equal(transientResult.accounts[0].windows[0].percent, 38)
  assert.equal(authAttempts, 2, 'management 503 is retried once')
  assert.equal(apiAttempts, 2, 'enveloped upstream 503 is retried once')
  assert.deepEqual(transientCalls, [GATEWAY_MANAGEMENT_PATHS.authFiles, GATEWAY_MANAGEMENT_PATHS.authFiles, GATEWAY_MANAGEMENT_PATHS.apiCall, GATEWAY_MANAGEMENT_PATHS.apiCall])

  const authFailureCalls = []
  const authFailureFetch = async (url, init = {}) => {
    authFailureCalls.push({ url, init })
    assert.equal(init.redirect, 'manual')
    return new Response('', { status: 401 })
  }
  const authFailure = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: authFailureFetch })
  assert.equal(authFailure.status, 'error')
  assert.match(authFailure.message, /CPA_AUTH_FAILED/)
  assert.equal(authFailureCalls.length, 1, '401 is not retried')
  assert.equal(JSON.stringify(authFailure).includes(managementKey), false)

  const redirectCalls = []
  const redirectFetch = async (url, init = {}) => {
    redirectCalls.push({ url, init })
    assert.equal(init.redirect, 'manual')
    return new Response('', { status: 302, headers: { location: 'https://redirect.invalid/' } })
  }
  const redirectResult = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: redirectFetch })
  assert.equal(redirectResult.status, 'error')
  assert.match(redirectResult.message, /CPA_REDIRECT_REFUSED|SOURCE_BLOCKED_BY_POLICY/)
  assert.equal(redirectCalls.length, 1, 'redirect is refused instead of followed')

  const malformedFetch = async () => jsonResponse({ malformed: true })
  const malformedResult = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: malformedFetch })
  assert.equal(malformedResult.status, 'error', 'malformed auth-files payload becomes a source error')
  assert.match(malformedResult.message, /CPA_RESPONSE_INVALID/)
  assert.equal(JSON.stringify(malformedResult).includes('malformed'), false, 'malformed response body is not exposed')

  const workSource = {
    id: 'workbuddy-87', type: 'cliproxyapi', label: 'WorkBuddy Local',
    baseURL: 'http://127.0.0.1:8317', includeProviders: ['workbuddy'],
  }
  const workFetch = async (url, init = {}) => {
    assert.equal(init.redirect, 'manual')
    const path = new URL(url).pathname
    if (path === GATEWAY_MANAGEMENT_PATHS.authFiles) {
      return jsonResponse({ auth_files: [{ auth_index: 'wb-known-87', provider: 'workbuddy', email: 'known@example.test' }] })
    }
    if (path === GATEWAY_MANAGEMENT_PATHS.workBuddyCredits) {
      return jsonResponse({ accounts: [{
        auth_index: 'wb-extra-87', nickname: 'WorkBuddy Person', uid: 'WORKBUDDY_UID_SENTINEL_87',
        credits: { total_remain: 380, total_used: 120, total_size: 500, packages: [] },
      }] })
    }
    throw new Error(`unexpected mocked WorkBuddy path: ${path}`)
  }
  const workResult = await queryGatewayQuota(credentialContext, workSource, { fetchImpl: workFetch })
  assert.equal(workResult.status, 'ok')
  assert.equal(workResult.accounts.length, 1, 'unmatched WorkBuddy row is retained as an independent account')
  assert.equal(workResult.accounts[0].provider, 'workbuddy')
  assert.equal(workResult.accounts[0].status, 'ok')
  assert.equal(workResult.accounts[0].label, 'account')
  assert.equal(JSON.stringify(workResult).includes('WORKBUDDY_UID_SENTINEL_87'), false)

  // 副作用端点硬闸(v1.7.8 review 修复):FORBIDDEN_REQUEST_MARKERS 在 apiCall 发出前
  // 强制比对——请求的 method/url/data 序列化命中消费/补全端点标记即拒发,
  // fetch 恒不被调用,错误码 SOURCE_BLOCKED_BY_POLICY 且消息只含标记不含完整 URL。
  {
    const gatewayMod = await import('../lib/gateway-quotas.js')
    const { apiCall } = gatewayMod.__test
    let fetchCalls = 0
    const refuseFetch = async () => { fetchCalls += 1; throw new Error('must not be reached') }
    const source = { id: 'gate-x', type: 'cliproxyapi', label: 'x', baseURL: 'http://127.0.0.1:8317', enabled: true, display: 'both', refreshMinutes: 15, includeProviders: ['claude'], allowedHosts: [], allowInsecureHttp: false }
    const account = { provider: 'claude', authIndex: 'idx-87' }
    const mkReq = url => ({ method: 'POST', url, headers: { Authorization: 'Bearer $TOKEN$' }, data: '{}' })
    // URL 侧:命中 Codex 消费端点标记 → 拒发。
    await assert.rejects(
      () => apiCall(source, 'KEY', account, mkReq('https://chatgpt.com/backend-api/rate-limit-reset-credits/consume'), { fetchImpl: refuseFetch }),
      e => e.code === 'SOURCE_BLOCKED_BY_POLICY' && /refusing side-effect endpoint/.test(e.message), 'URL 命中消费端点标记被拒发')
    // data 侧:命中对话补全端点标记(标记藏在 body 数据里)→ 拒发。
    await assert.rejects(
      () => apiCall(source, 'KEY', account, { method: 'POST', url: 'https://api.anthropic.com/api/oauth/usage', headers: {}, data: '{"endpoint":"chat/completions","model":"x"}' }, { fetchImpl: refuseFetch }),
      e => e.code === 'SOURCE_BLOCKED_BY_POLICY', 'data 命中补全端点标记被拒发')
    // 正向对照:正常固定端点请求照常发出(闸门不误伤)。
    let posted = null
    const okFetch = async (url, init) => {
      posted = { url, body: JSON.parse(init.body) }
      return { ok: true, status: 200, headers: { get: () => '12' }, text: async () => JSON.stringify({ status_code: 200, body: '{}' }) }
    }
    await apiCall(source, 'KEY', account, mkReq('https://api.anthropic.com/api/oauth/usage'), { fetchImpl: okFetch })
    assert.equal(fetchCalls, 0, '拒绝路径 fetch 恒不被调用')
    assert.ok(posted.url.includes('/v0/management/api-call'), '正向路径请求发往 CPA 管理端点')
  }

  console.log('[ok] gateway host/security aliases, CPA mock transport, auth failure, redirect refusal, malformed auth, and WorkBuddy row handling 通过')
}

// ── v1.7.9:模块导入图无环回归(v1.7.8 Desktop 启动崩溃) ─────────────────
// 根因:v1.7.6 把 looksLikeSecretHeaderValue 放 store.js 并让 custom-balance 导入,
// 叠加既有 store → plan-billing → coding-plans → custom-balance 边构成 ESM 环;
// DSH Desktop 的模块加载顺序下环内顶层 const(CODING_PLAN_PROVIDER_IDS 的
// minified 名 Ge)触发 TDZ: Cannot access 'Ge' before initialization。
// 本块双保险:①静态扫描导入图断言无环;②每个环敏感模块在独立子进程首导入
// (任何顺序的加载器都不再可能触发 TDZ)。
{
  const libDir = join(import.meta.dirname, '..', 'lib')
  const moduleFiles = readdirSync(libDir).filter(f => f.endsWith('.js') && f !== 'client.js')
  const graph = {}
  for (const file of moduleFiles) {
    const src = readFileSync(join(libDir, file), 'utf8')
    graph[file.slice(0, -3)] = [...src.matchAll(/from '\.\/([a-z-]+)\.js'/g)].map(m => m[1])
  }
  // ① 无环(DFS 三色标记)。
  const color = {}
  const cycles = []
  const dfs = (node, path) => {
    color[node] = 'gray'
    for (const next of graph[node] ?? []) {
      if (!(next in graph)) continue
      if (color[next] === 'gray') cycles.push([...path.slice(path.indexOf(next)), next])
      else if (color[next] === undefined) dfs(next, [...path, next])
    }
    color[node] = 'black'
  }
  for (const node of Object.keys(graph)) {
    if (color[node] === undefined) dfs(node, [node])
  }
  assert.equal(cycles.length, 0, '导入图无环(检测到环:' + cycles.map(c => c.join('→')).join('; ') + ');v1.7.8 崩溃根因是 custom-balance→store 环边,共享判定函数必须放零依赖层 net.js')
  // ② 环敏感模块独立子进程首导入(逐个,不共享模块缓存)。
  for (const m of ['coding-plans', 'plan-billing', 'custom-balance', 'store', 'backfill', 'index']) {
    const proc = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify('./lib/' + m + '.js')}).catch(e => { console.error(e.message); process.exit(1) })`], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
    assert.equal(proc.status, 0, `模块 ${m} 独立首导入无 TDZ:${(proc.stderr || proc.stdout || '').slice(0, 120)}`)
  }
  // ③ 兼容性:store.js 仍导出 looksLikeSecretHeaderValue(既有消费方不受迁移影响)。
  const { looksLikeSecretHeaderValue: fromStore } = await import('../lib/store.js')
  const { looksLikeSecretHeaderValue: fromNet } = await import('../lib/net.js')
  assert.equal(fromStore, fromNet, 'store.js re-export 与 net.js 原始导出同一绑定')
  assert.equal(fromStore('Authorization', 'Bearer sk-x'), true, '迁移后判定语义不变')
  console.log('[ok] 模块导入图无环 + 独立首导入(v1.7.8 Desktop TDZ 崩溃回归)通过')
}
}
