import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { importLegacyHistory, listSessionLogs, readSessionRecordsAsync, recomputeLedgerPricingBasis, replaySessionRecords } from '../lib/backfill.js'
import { __testProjection, runStartupImports } from '../lib/index.js'
import { createSessionRecordSource, probeSessionStorage } from '../lib/session-storage-compat.js'
import { Ledger, localDayKey, sanitizeConfig } from '../lib/store.js'
import { getCallInspection } from '../lib/call-inspection.js'
import { getSessionTrajectory } from '../lib/trajectory.js'
import { sessionUsageRecords, turnCostFromRecords } from '../lib/turn-cost.js'

const req = createRequire(join(resolve(process.env.DSH_TEST_NODE_MODULES), '__history_test.cjs'))
const work = await mkdtemp(join(tmpdir(), 'cm-dsh-023-'))
const alpha = process.argv.includes('--alpha-source')
  ? await (await import('./dsh-04-source.mjs')).loadAlphaHost(work)
  : undefined
const host = name => alpha ? alpha[name] : import(pathToFileURL(req.resolve('@deepseek-ai/' + name)).href)
const version = alpha?.getDshRuntimeVersion() ?? req('@deepseek-ai/dsh-session/package.json').version
const hasContinuation = req('semver').gte(version, '0.4.0-0')
const { Context } = await host('cordis')
const { default: legacyStore, SESSION_FORMAT_VERSION } = await host('dsh-session')
const SessionStore = legacyStore ?? (await host('dsh-session-store')).default
assert.equal(SESSION_FORMAT_VERSION, 4)
const at = Date.parse('2026-11-20T08:00:00Z'), date = localDayKey(at)
const config = sanitizeConfig({ prices: { models: { mock: { cacheHit: 1, cacheMiss: 10, output: 20 } } } })

function turnLog(turn, start, input, toolEvents = []) {
  const text = { type: 'text', text: 'hello' }
  const events = [
    { type: 'turn/start', data: { turn } },
    { type: 'user/message', surfaceOp: 'append', data: { id: 'user-' + turn, role: 'user', content: [text], source: { kind: 'user' } } },
    { type: 'step/start', data: { turn, step: 1 } },
    { type: 'assistant/message', surfaceOp: 'append', data: {
      turn, step: 1, usage: { inputTokens: input, outputTokens: 1 },
      message: { id: 'assistant-' + turn, role: 'assistant', content: [text], source: { kind: 'model', provider: 'mock', model: 'mock' } },
      stream: [
        { type: 'chunk', time: at, chunk: { type: 'block-start', index: 0, blockType: 'text' } },
        { type: 'text-chunks', time0: at, index: 0, dt: [], texts: ['hello'] },
        { type: 'chunk', time: at, chunk: { type: 'block-end', index: 0, block: text } },
        { type: 'chunk', time: at, chunk: { type: 'finish', reason: { kind: 'stop' } } },
      ],
    } },
    ...toolEvents,
    { type: 'step/end', data: { turn, step: 1 } },
    { type: 'turn/end', data: { turn, reason: { kind: 'completed' } } },
  ]
  return events.map((row, i) => ({ ...row, time: at, seq: start + i }))
}

const parent = turnLog(1, 0, 100)
const boundary = { type: 'session/end-seed', seq: 6, time: at, data: { inherited: true } }
const child = turnLog(2, 7, 20)
const legacy = rows => rows.filter(row => row.type !== 'session/end-seed')
  .map(row => row.type === 'session' ? { type: 'session', id: row.id, createdAt: row.createdAt } : row)
const inputFor = (ledger, id) => ledger.days[date]?.sessions.find(row => row.id === id)?.input

async function checkBackend(backend) {
  const home = join(work, backend), sessionsRoot = join(home, 'sessions')
  process.env.DSH_HOME = home
  await mkdir(sessionsRoot, { recursive: true })
  const ctx = new Context()
  const ledger = new Ledger(structuredClone(config), {}, join(home, 'test-ledger.json'))
  try {
    await ctx.plugin(SessionStore)
    const source = createSessionRecordSource(ctx, sessionsRoot)
    assert.notEqual(source.mode, 'rdb')
    await ctx.plugin(await host('dsh-session-persistence-' + backend), { root: sessionsRoot, compression: 'none' })
    assert.equal(source.mode, backend === 'sqlite' ? 'rdb' : 'jsonl')
    const persistence = ctx.get('sessionPersistence')
    if (backend === 'sqlite') {
      ledger.config.legacyAutoImportedAt = at
      ledger.migrations.push('imported-session-days-v1')
      await runStartupImports(ledger, sessionsRoot, source)
      assert.ok(!ledger.migrations.includes('dsh-023-sqlite-history-v1'), 'an empty database does not consume the upgrade scan')
    }
    const header = (id, isSeeded) => ({ id, version: SESSION_FORMAT_VERSION, isSeeded, createdAt: at, cwd: home, delegationDepth: 0 })
    async function save(id, events, inherited) {
      // 0.4 reads the shared prefix from the parent and accepts only the continuation.
      const fork = hasContinuation ? { continuation: [boundary] } : { events: [...parent, boundary] }
      const options = inherited && { inheritedEventCount: 6, parentSource: { sessionId: 'parent', endSeq: 6, ...fork } }
      const handle = await persistence.create(header(id, inherited), options || undefined)
      try { await handle.append(events); await handle.flush() } finally { await handle.close() }
    }
    await save('parent', parent, false)
    // Test both command-only tools using the actual session storage backends.
    const shellCalls = [
      { name: 'bash', command: 'printf PRIVATE-COMMAND', output: 'PRIVATE-COMMAND' },
      { name: 'pwsh', command: 'Write-Output PRIVATE-COMMAND', output: 'PRIVATE-COMMAND\n[still running after 120000ms; moved to background job pwsh-7]' },
    ].map(({ name, command, output }) => ({
      data: { turn: 2, step: 1, callId: name + '-1', name, arguments: JSON.stringify({ command }) }, output,
    }))
    const childWithShell = turnLog(2, 7, 20, shellCalls.flatMap(({ data, output }) => [
      { type: 'tool/call', data },
      { type: 'tool/result', surfaceOp: 'append', data: { turn: 2, step: 1, message: {
        id: 'result-' + data.name, role: 'tool', toolCallId: data.callId, source: { kind: 'tool', callId: data.callId },
        content: [{ type: 'text', text: output }],
      } } },
    ]))
    const assistant = childWithShell.find(event => event.type === 'assistant/message')
    for (const { data } of shellCalls) {
      assistant.data.message.content.push({ type: 'tool-call', id: data.callId, name: data.name, arguments: data.arguments })
    }
    await save('child', childWithShell, true)
    if (!legacyStore) {
      // In DSH 0.3 the state map lives in sessionData. Read the same stored
      // fork through the new registry and the plugin's history importer.
      await ctx.plugin((await host('dsh-session-data-persisted')).default)
      await ctx.plugin((await host('dsh-session-projection')).default)
      await ctx.sessionProjections.register(__testProjection.makeCostUsageProjection(ledger))
      for (const [id, expected] of [['parent', 100], ['child', 20]]) {
        const data = await ctx.sessionData.open(id, { mode: 'read' })
        const projection = ctx.sessionProjections.getProjections(data, ['costUsage'])
        assert.equal(projection.meta.costUsage.error, false)
        assert.equal(projection.values.costUsage.input, expected)
      }
    }
    assert.deepEqual((await source.listSessionIds()).sort(), ['child', 'parent'])
    if (backend === 'sqlite') {
      assert.equal(probeSessionStorage(ctx).backendName, 'session-persistence-sqlite')
      assert.deepEqual(listSessionLogs(sessionsRoot), [])
    }
    const detail = await sessionUsageRecords(ctx, 'child', ledger.path)
    assert.equal(turnCostFromRecords(detail, config, 0, 5).inherited, true)
    const own = turnCostFromRecords(detail, config, 7, childWithShell.at(-1).seq)
    assert.equal(own.calls.length, 1)
    assert.equal(own.rows.find(row => row.bucket === 'input').tokens, 20)

    const trajectory = await getSessionTrajectory(ledger, ctx, { sessionId: 'child' })
    assert.equal(trajectory.totalCalls, 1, 'neither tool adds a second model charge')
    assert.equal(trajectory.cost, own.cost)
    assert.equal(trajectory.steps[0].operationKey, 'command')
    assert.deepEqual(trajectory.steps[0].tools, ['bash', 'pwsh'])
    assert.doesNotMatch(JSON.stringify(trajectory), /PRIVATE-COMMAND/)
    const inspection = await getCallInspection(ctx, { sessionId: 'child', seq: assistant.seq, atMs: assistant.time })
    assert.equal(inspection.totalTools, 2)
    assert.deepEqual(inspection.tools.map(tool => tool.arguments), shellCalls.map(({ data }) => data.arguments))
    assert.deepEqual(inspection.tools.map(tool => tool.status), ['complete', 'background'])

    if (backend === 'jsonl') {
      let coldObservations = 0
      ctx.provide('sessionQuery', { observeSession() { coldObservations++; throw Error('unexpected background observation') } })
      const file = listSessionLogs(sessionsRoot, new Set(['child']))[0]
      const raw = await readSessionRecordsAsync(file)
      assert.equal(raw[0].seedLength, undefined, 'on-disk v4 forks carry the boundary as an event')
      const oldSource = { listSessions: source.listSessions, readRecords: async id => legacy(await source.readRecords(id)) }
      await importLegacyHistory(ledger, sessionsRoot, oldSource)
      assert.equal(inputFor(ledger, 'child'), 120)
      const unmatched = new Ledger(structuredClone(config), structuredClone(ledger.days), '')
      unmatched.days[date].sessions.find(row => row.id === 'child').input++
      assert.equal((await importLegacyHistory(unmatched, sessionsRoot)).forks, undefined)
      assert.equal(inputFor(unmatched, 'child'), 121, 'unmatched recorded usage is preserved')
      const repaired = await importLegacyHistory(ledger, sessionsRoot)
      assert.equal(repaired.forks, 1)
      assert.equal(inputFor(JSON.parse(await readFile(repaired.backup, 'utf8')), 'child'), 120)
      coldObservations = 0
      const imported = new Ledger(structuredClone(config), {}, join(home, 'imported-ledger.json'))
      try {
        await importLegacyHistory(imported, sessionsRoot, source)
        assert.equal(inputFor(imported, 'parent'), 100)
        assert.equal(inputFor(imported, 'child'), 20)
        assert.equal(coldObservations, 0, 'background billing imports must not open desktop conversations')
      } finally { await imported.close() }
    } else {
      // Old plugin versions marked an empty JSONL scan as complete on SQLite.
      await runStartupImports(ledger, sessionsRoot, source)
      assert.ok(ledger.migrations.includes('dsh-023-sqlite-history-v1'))
    }
    assert.equal(inputFor(ledger, 'parent'), 100)
    assert.equal(inputFor(ledger, 'child'), 20)
    assert.equal(ledger.days[date].input, 120)
    assert.equal(ledger.days[date].calls, 2)
    assert.equal((await importLegacyHistory(ledger, sessionsRoot, source)).forks, undefined)
    assert.equal(ledger.days[date].input, 120, 'repeated imports preserve totals')
    if (backend === 'sqlite') {
      const oldCost = ledger.days[date].cost
      ledger.config.prices.models.mock.cacheMiss *= 2
      const recosted = await recomputeLedgerPricingBasis(ledger, sessionsRoot, undefined, null, true, '', source)
      assert.equal(recosted.recostedSessions, 2)
      assert.ok(ledger.days[date].cost > oldCost)
      ledger.resetHistory()
      ledger.migrations = ledger.migrations.filter(id => id !== 'dsh-023-sqlite-history-v1')
      await runStartupImports(ledger, sessionsRoot, source)
      assert.deepEqual(ledger.days, {}, 'the automatic SQLite upgrade respects an explicit history reset')
    }
    if (req('semver').gte(version, '0.4.0-alpha.2')) {
      // Alpha.2 forks before the parent's turn/end. DSH then closes the
      // inherited turn in the child, immediately after the inherited marker.
      const cut = parent.find(row => row.type === 'turn/end').seq
      const handle = await persistence.create(header('mid-turn', true), {
        inheritedEventCount: cut,
        parentSource: { sessionId: 'parent', endSeq: cut, continuation: [{ ...boundary, seq: cut }] },
      })
      const own = turnLog(2, cut + 2, 100)
      own.find(row => row.type === 'assistant/message').data.message.source.provider = 'modlens-mock'
      try {
        await handle.append([
          { ...parent.at(-1), seq: cut + 1, data: { turn: 1, reason: { kind: 'forked' } } },
          ...own,
        ])
        await handle.flush()
      } finally { await handle.close() }
      const data = await ctx.sessionData.open('mid-turn', { mode: 'read' })
      const projection = ctx.sessionProjections.getProjections(data, ['costUsage'])
      assert.equal(projection.values.costUsage.input, 100)
      // The importer intentionally omits turn boundaries. Read the same
      // session through the detail API for the two turn-level checks.
      const turns = await sessionUsageRecords(ctx, 'mid-turn', ledger.path)
      assert.equal(turnCostFromRecords(turns, config, 0, cut + 1).inherited, true)
      assert.equal(turnCostFromRecords(turns, config, cut + 2, own.at(-1).seq).calls.length, 1)
      const replay = replaySessionRecords(await source.readRecords('mid-turn'), config)
      assert.equal(replay.seedDays[date]['mock:mock'].input, 100)
      assert.equal(replay.days[date]['mock:mock'].input, 100)
      assert.equal(replay.days[date]['mock:mock'].calls, 1)
      console.log('[ok] ' + backend + ' mid-turn fork keeps equal child usage after wrapper deduplication')
    }
  } finally {
    await ledger.close()
    await ctx.fiber.dispose()
  }
}

async function checkInterruptedAppend(compression) {
  const home = join(work, 'interrupted-' + compression), root = join(home, 'sessions')
  process.env.DSH_HOME = home
  await mkdir(root, { recursive: true })
  const createHost = async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(await host('dsh-session-persistence-jsonl'), { root, compression })
    return ctx
  }
  const writer = await createHost()
  try {
    const handle = await writer.get('sessionPersistence').create({ id: 'interrupted', version: 4, isSeeded: false, createdAt: at, cwd: home, delegationDepth: 0 })
    try { await handle.append(parent); await handle.flush() } finally { await handle.close() }
  } finally { await writer.fiber.dispose() }
  const [path] = listSessionLogs(root)
  const bytes = await readFile(path)
  if (compression === 'zstd') await writeFile(path, bytes.subarray(0, -1))
  else {
    const lines = bytes.toString('utf8').split('\n')
    const last = lines.findIndex(line => line && JSON.parse(line).type === 'assistant/message')
    assert.ok(last > 0)
    await writeFile(path, lines.slice(0, last + 1).join('\n'))
  }
  const reader = await createHost()
  try {
    const handle = await reader.get('sessionPersistence').open('interrupted', 'read')
    let events
    try { events = (await handle.read(0)).events } finally { await handle.close() }
    const input = rows => rows.filter(row => row.type === 'assistant/message').map(row => row.data.usage.inputTokens)
    assert.deepEqual(input(events), compression === 'zstd' ? [100] : [])
    const source = createSessionRecordSource(reader, join(home, 'unused-default'))
    assert.deepEqual(await source.listSessionIds(), ['interrupted'], 'use the active native storage directory')
    assert.deepEqual(input(await source.readRecords('interrupted')), input(events))
  } finally { await reader.fiber.dispose() }
}

async function checkColdSqlite() {
  const home = join(work, 'cold-sqlite'), root = join(home, 'sessions')
  process.env.DSH_HOME = home
  await mkdir(root, { recursive: true })
  const dbPath = join(root, '.segments', 'sessions.sqlite'), id = '61000000-0000-4000-8000-000000000001'
  const { DatabaseSync } = await import('node:sqlite')
  const { setTimeout: pause } = await import('node:timers/promises')
  const ledger = new Ledger(structuredClone(config), {}, join(home, 'ledger.json'))
  let ctx, db
  const start = async (provider, options = {}) => {
    if (ctx) await ctx.fiber.dispose()
    ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(await host('dsh-session-persistence-' + provider), { root, compression: 'none', ...options })
    return ctx.get('sessionPersistence')
  }
  try {
    let persistence = await start('jsonl')
    let handle = await persistence.create({ id, version: 4, createdAt: at, cwd: home, delegationDepth: 0, isSeeded: false })
    try { await handle.append(parent); await handle.flush() } finally { await handle.close() }
    persistence = await start('sqlite', { coldAfterDays: 0, recovery: 'report' })
    handle = await persistence.open(id, 'write')
    try { await handle.append(turnLog(2, 6, 20)); await handle.flush() } finally { await handle.close() }
    await ctx.fiber.dispose(); ctx = null
    db = new DatabaseSync(dbPath)
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='cold_segments'").get()) return
    db.prepare('UPDATE sessions SET last_opened_at=1').run()
    persistence = await start('sqlite', { coldAfterDays: 1, recovery: 'report' })
    await persistence.start()
    const archived = db.prepare('SELECT archive FROM cold_segments')
    const deadline = Date.now() + 10000
    while (!archived.get() && Date.now() < deadline) await pause(30)
    const file = join(dbPath + '.cold', archived.get().archive + '.jsonl.zst')
    const source = createSessionRecordSource(ctx, root), intact = await readFile(file)
    assert.deepEqual(await source.listSessionIds(), [id])
    assert.ok(archived.get(), 'listing keeps the session cold')
    await writeFile(file, intact.subarray(0, -1))
    await assert.rejects(source.readRecords(id), { code: 'CM_SQLITE_HISTORY_READ' })
    await assert.rejects(runStartupImports(ledger, root, source), { code: 'CM_SQLITE_HISTORY_READ' })
    assert.ok(!ledger.migrations.includes('dsh-023-sqlite-history-v1'))
    assert.equal(inputFor(ledger, id), undefined)
    await writeFile(file, intact)
    await runStartupImports(ledger, root, source)
    assert.equal(inputFor(ledger, id), 120, 'retry reads both turns from the restored canonical archive')
    assert.ok(ledger.migrations.includes('dsh-023-sqlite-history-v1'))
  } finally {
    await ledger.close()
    if (ctx) await ctx.fiber.dispose()
    db?.close()
  }
}

try {
  await checkBackend('jsonl')
  await checkBackend('sqlite')
  if (version !== '0.2.3-alpha.2') await checkColdSqlite()
  await checkInterruptedAppend('none')
  await checkInterruptedAppend('zstd')
  const header = { type: 'session', id: 'nested', isSeeded: true, createdAt: at }
  const restart = { type: 'session/end-seed', time: at, seq: 20, data: {} }
  const nested = [header, ...parent, boundary, ...child, { ...boundary, seq: 13 }, ...turnLog(3, 14, 5), restart]
  assert.equal(turnCostFromRecords(nested, config, 7, 12).inherited, true)
  assert.equal(turnCostFromRecords(nested, config, 14, 19).calls.length, 1)
  assert.equal(turnCostFromRecords([{ ...header, isSeeded: false }, ...parent, restart], config, 0, 5).calls.length, 1)
  const skewed = nested.map(row => row.seq >= 14 ? { ...row, time: at - 1 } : row)
  assert.equal(replaySessionRecords(skewed, config).days[date]['mock:mock'].input, 5)
  console.log('[ok] DSH v4 JSONL and SQLite history, command-only Bash and pwsh with background handoff, inherited turns, ledger upgrades, nested forks and restarts')
} finally {
  await rm(work, { recursive: true, maxRetries: 5, retryDelay: 200 })
}
