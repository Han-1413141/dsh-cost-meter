import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { repairRetryHistory } from '../lib/backfill.js'
import { advancePricingHistory } from '../lib/billing-history.js'
import { Ledger, localDayKey, sanitizeConfig } from '../lib/store.js'

const root = await mkdtemp(join(tmpdir(), 'cm-retry-history-'))
const path = join(root, 'ledger.json'), logs = join(root, 'sessions')
const provider = 'deepseek', model = 'fixture', key = provider + ':' + model
const at = new Date(2026, 11, 26, 15).getTime(), date = localDayKey(at)
const fail = { type: 'assistant/attempt', data: { turn: 1, step: 1, usage: { inputTokens: 15 } } }
const success = { type: 'assistant/message', data: { turn: 1, step: 1, usage: { inputTokens: 70 } } }
const logsFor = (id, events) => [{ type: 'session', id, createdAt: at - 1 }, ...[
  { type: 'request/header', data: { header: { config: { provider, model } } } },
  { type: 'step/start', data: { turn: 1, step: 1 } }, ...events,
].map((event, seq) => ({ ...event, seq, time: at + seq }))]
const ledger = new Ledger(sanitizeConfig({ prices: { models: { fixture: { cacheMiss: 10, cacheHit: 1, output: 20 } } } }), {}, path)
async function fixture(id, events, charged, extra = {}) {
  const folder = join(logs, 'project', id)
  await mkdir(folder, { recursive: true })
  const records = logsFor(id, events)
  Object.assign(records[0], extra)
  await writeFile(join(folder, 'session.v4.jsonl'), records.map(row => JSON.stringify(row)).join('\n') + '\n')
  for (const input of charged) ledger.account({ input }, model, id, at, provider)
}
try {
  await fixture('missing', [fail, success], [70])
  await fixture('covered', [fail, success], [15, 70])
  await fixture('ambiguous', [fail, { ...success, data: fail.data }], [15])
  await fixture('unknown', [{ ...fail, data: { turn: 1, step: 1 } }, success], [70])
  await fixture('fork', [fail, success], [70], { seedLength: 3, isSeeded: true })
  await fixture('unmatched', [fail, success], [45])
  await fixture('auxiliary', [fail, success, { type: 'session/title-llm-request', data: { route: { provider, model } } }], [70])
  const historical = ledger.days[date].sessions.find(s => s.id === 'covered').cost
  const updated = structuredClone(ledger.config)
  updated.prices.models.fixture.cacheMiss = 25
  advancePricingHistory(ledger.pricingHistory, updated, at + 86400000)
  ledger.config = updated
  ledger.flush(5000)
  const before = await readFile(path)
  const preview = await repairRetryHistory(ledger, logs, null, { date })
  assert.equal(preview.recovered, 1, JSON.stringify(preview))
  assert.equal(preview.input, 15)
  assert.equal(preview.classified, 3)
  assert.equal(preview.unknown, 1)
  assert.equal(preview.alreadyCounted.attempts.failed.calls, 1)
  assert.equal(preview.alreadyCounted.attempts.retried.calls, 2)
  assert.equal(preview.attempts.failed.calls, 1)
  assert.equal(preview.attempts.failed.cost, preview.cost)
  assert.ok(preview.cost > 0)
  assert.ok(Math.abs(preview.cost - historical * 15 / 85) < 1e-12, 'use the original price, not the new table')
  assert.equal(preview.applied, false)
  assert.deepEqual(await readFile(path), before)
  const cliPath = fileURLToPath(new URL('../lib/billing-storage-cli.js', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cliPath, 'repair-retries', '--ledger', path, '--sessions', logs, ...args], { encoding: 'utf8' })
  const cli = (...args) => {
    const { status, stdout, stderr } = run(...args)
    assert.equal(status, 0, stderr)
    return JSON.parse(stdout)
  }
  assert.deepEqual(cli('--date', date), preview)
  const catalogDrift = JSON.parse(before)
  catalogDrift.config.prices.models.fixture.cacheMiss = 55
  await writeFile(path, JSON.stringify(catalogDrift))
  assert.deepEqual(cli('--date', date), preview, 'the current catalog must not invalidate or reprice saved history')
  await writeFile(path, before)
  assert.equal(cli('--session', 'covered').classified, 2)
  assert.equal(cli('--session', 'covered').recovered, 0)
  assert.equal(cli('--date', '2026-12-25').scanned, 0)
  assert.equal(run('--date', '2026-02-30', '--apply').status, 1)
  assert.equal(run('--apply', '--dry-run').status, 1)
  assert.deepEqual(await readFile(path), before)
  const options = { apply: true, date, sessionIds: new Set(['missing']) }
  const select = { listSessions: async () => [{ id: 'missing' }] }
  const source = readRecords => repairRetryHistory(ledger, logs, { ...select, readRecords }, options)
  const clean = logsFor('missing', [fail, success])
  const midnight = logsFor('missing', [fail, { ...success }])
  midnight.at(-1).time = at + 86400000
  assert.equal((await source(async () => midnight)).applied, false)
  const wrapped = structuredClone(clean)
  wrapped[1].data.header.config.provider = 'modlens-deepseek'
  assert.equal((await source(async () => wrapped)).applied, false)
  await writeFile(path, JSON.stringify({ ...JSON.parse(before), historyReset: { id: 'reset', at: at + 100 } }))
  assert.equal((await source(async () => clean)).applied, false)
  const incomplete = JSON.parse(before)
  delete incomplete.pricingHistory
  await writeFile(path, JSON.stringify(incomplete))
  assert.equal((await source(async () => clean)).applied, false)
  await writeFile(path, before)
  let seen = 0
  await assert.rejects(source(async () => ++seen === 1 ? clean : midnight), /会话记录已变化/)
  const changed = JSON.stringify({ ...JSON.parse(before), historyReset: { id: 'racing', at: at + 100 } })
  await assert.rejects(source(async () => { await writeFile(path, changed); return clean }), /账本或会话已变化/)
  assert.equal(await readFile(path, 'utf8'), changed)
  await writeFile(path, before)
  const applied = await repairRetryHistory(ledger, logs, null, { apply: true })
  assert.equal(applied.applied, true)
  assert.deepEqual(await readFile(applied.backup), before)
  const day = ledger.days[date], prior = JSON.parse(before).days[date]
  assert.equal(day.calls, prior.calls + 1)
  assert.equal(day.input, prior.input + 15)
  for (const target of [day, day.byProviderModel[key]]) {
    assert.equal(target.attempts.failed.calls, 2)
    assert.equal(target.attempts.retried.calls, 2)
  }
  for (const row of day.sessions) {
    if (['covered', 'missing'].includes(row.id)) {
      assert.equal(row.input, 85)
      assert.equal(row.attempts.failed.calls, 1)
      assert.equal(row.attempts.retried.calls, 1)
    } else assert.deepEqual(row, prior.sessions.find(s => s.id === row.id))
  }
  const after = await readFile(path)
  await writeFile(path, before)
  const written = cli('--date', date, '--apply')
  assert.equal(written.applied, true)
  assert.deepEqual(await readFile(written.backup), before)
  assert.deepEqual(await readFile(path), after)
  assert.equal(cli('--apply').applied, false)
  const again = await repairRetryHistory(ledger, logs, null, { apply: true })
  assert.equal(again.recovered, 0)
  assert.equal(again.classified, 0)
  assert.equal(again.applied, false)
  assert.deepEqual(await readFile(path), after)
} finally {
  await ledger.close()
  await rm(root, { force: true, recursive: true })
}
console.log('历史失败与重试：验证补记、仅补分类、未知与冲突跳过、备份及重入通过')
