import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ledger, localDayKey, sanitizeConfig } from '../lib/store.js'
import { importLegacyHistory } from '../lib/backfill.js'
import { runStartupImports } from '../lib/index.js'
import { turnCostFromRecords } from '../lib/turn-cost.js'

const home = mkdtempSync(join(tmpdir(), 'cm-install-day-'))
const books = []
const now = Date.now
const at = new Date(2026, 11, 29, 10).getTime(), date = localDayKey(at)
const id = 'mid-turn', provider = 'deepseek', model = 'deepseek-v4-flash'
const log = join(home, 'sessions', 'project', id)
const start = (step, time) => ({ type: 'step/start', time, data: { turn: 1, step } })
const usage = (step, time, inputTokens) => ({ type: 'assistant/message', time, data: { turn: 1, step, usage: { inputTokens, outputTokens: 50 } } })
const events = [
  { type: 'session', id, createdAt: at - 100 },
  { type: 'request/header', time: at - 90, data: { header: { config: { provider, model } } } },
  { type: 'turn/start', time: at - 80, data: { turn: 1 } },
  start(1, at), { type: 'assistant/chunk', time: at + 100, data: { turn: 1, step: 1, chunk: { type: 'usage', usage: { inputTokens: 60 } } } },
  usage(1, at + 200, 400),
  start(2, at + 1000), usage(2, at + 1200, 1500),
  { type: 'turn/end', time: at + 1250, data: { turn: 1 } },
].map((row, seq) => ({ ...row, seq }))
const source = (records = events) => ({ mode: 'rdb', listSessions: async () => [{ id }], readRecords: async () => structuredClone(records) })
const book = (input = 1500) => {
  const path = join(home, 'ledger-' + books.length + '.json')
  const ledger = new Ledger(sanitizeConfig({ peakEnabled: false }), {}, path)
  books.push(ledger)
  // Live metering starts slightly later than the host's step/start timestamp.
  if (input !== null) ledger.account({ input, output: 50 }, model, id, at + 1010, provider)
  return ledger
}
try {
  const offset = at + 2000 - now()
  Date.now = () => now() + offset
  mkdirSync(log, { recursive: true })
  writeFileSync(join(log, 'session.jsonl'), events.map(event => JSON.stringify(event)).join('\n') + '\n')
  const root = join(home, 'sessions')
  // A repeated listing must not turn two calls into four, even with no live entry.
  for (const conflicting of [false, true]) {
    const empty = book(null)
    const input = source()
    input.listSessions = async () => [{ id }, { id }, { id }]
    let read = 0
    input.readRecords = async () => {
      const records = structuredClone(events)
      if (++read === 2 && conflicting) records[5].data.usage.inputTokens++
      return records
    }
    const result = await importLegacyHistory(empty, root, input)
    assert.equal(empty.today().calls, conflicting ? 0 : 2)
    assert.equal(empty.today().input, conflicting ? 0 : 1900)
    if (conflicting) assert.equal(result.skipped, 1)
  }
  const fresh = book(), turn = turnCostFromRecords(events, fresh.config, 2, 8)
  assert.equal(turn.calls.length, 2)
  assert.ok(fresh.today().cost < turn.cost)
  fresh.balanceRef = { date, total: 100, granted: 0, topped: 100, currency: 'CNY', at, ledgerCost: fresh.today().cost }
  void fresh.flushAsync()
  await runStartupImports(fresh, root)
  assert.equal(fresh.backgroundWrite, null, 'startup repair joins the previous routine save')
  const day = fresh.today()
  assert.equal(day.calls, 2, 'include the completed pre-install step of this same turn once')
  assert.equal(day.cost, turn.cost)
  assert.equal(day.apiCost, turn.apiCost)
  assert.equal(day.costCny, turn.costCny)
  assert.equal(day.sessions[0].at, at)
  assert.equal(day.sessions[0].input, 1900)
  assert.deepEqual(day.sessions[0].byProviderModel, day.byProviderModel)
  assert.equal(fresh.balanceRef, null)
  await runStartupImports(fresh, root)
  await importLegacyHistory(fresh, root)
  fresh.flush(5000)
  assert.deepEqual(fresh.today(), day)
  assert.equal(JSON.parse(readFileSync(fresh.path)).days[date].calls, 2)

  const old = book()
  old.config.legacyAutoImportedAt = at + 2000
  old.migrations.push('dsh-023-fork-prefix-v1', 'imported-session-days-v1')
  await runStartupImports(old, root, source())
  assert.equal(old.today().input, 1900)
  assert.ok(old.migrations.includes('install-day-prefix-v1'))
  assert.equal((await importLegacyHistory(old, root, source())).sessions, 0)

  const racing = book(null)
  const duringRead = source()
  duringRead.readRecords = async () => {
    racing.account({ input: 1500, output: 50 }, model, id, at + 1010, provider)
    return structuredClone(events)
  }
  const repaired = await importLegacyHistory(racing, root, duringRead)
  assert.equal(repaired.restored, 1)
  assert.equal(JSON.parse(readFileSync(repaired.backup)).days[date].calls, 1)
  assert.equal(racing.today().calls, 2)

  // A is scanned first. Its next live receipt arrives while B is being read.
  for (const alreadyLive of [false, true]) {
    const late = book(alreadyLive ? 1500 : null)
    let reads = 0
    const newer = [...events.slice(0, -1), { ...start(3, at + 1500), seq: 8 }, { ...usage(3, at + 1700, 500), seq: 9 }]
    const input = {
      mode: 'rdb',
      listSessions: async ids => [{ id }, { id: 'other' }].filter(s => !ids || ids.has(s.id)),
      readRecords: async key => {
        if (key === id) return structuredClone(++reads === 1
          ? alreadyLive ? events : events.slice(0, 6)
          : alreadyLive ? newer : events)
        late.account({ input: alreadyLive ? 500 : 1500, output: 50 }, model, id, at + (alreadyLive ? 1510 : 1010), provider)
        return [{ type: 'session', id: key, createdAt: at }]
      },
    }
    const completed = await importLegacyHistory(late, root, input)
    assert.equal(late.today().input, alreadyLive ? 2400 : 1900)
    assert.equal(reads, 2, 'recheck only the changed session once')
    assert.equal(completed.restored, 1)
    assert.ok(!completed.pendingInstall)
  }

  const midnight = book()
  const spanning = structuredClone(events)
  const yesterday = new Date(2026, 11, 28, 23, 59).getTime()
  spanning[0].createdAt = yesterday - 100
  for (const event of spanning.slice(1, 6)) event.time += yesterday - at
  await importLegacyHistory(midnight, root, source(spanning))
  assert.equal(midnight.today().input, 1500, 'the previous day stays out of Today')
  assert.equal(midnight.days[localDayKey(yesterday)].input, 400)
  assert.equal(turnCostFromRecords(spanning, midnight.config, 2, 8).calls.length, 2)

  // B receives its first charge while A is being re-read. A second catch-up
  // pass here could starve the UI on a busy host, so defer B to startup.
  const busy = book(null), other = 'during-recheck'
  const both = {
    mode: 'rdb',
    listSessions: async ids => [{ id }, { id: other }].filter(s => !ids || ids.has(s.id)),
    readRecords: async key => {
      const current = busy.today().sessions?.some(row => row.id === key)
      if (key === other && !current) busy.account({ input: 1500, output: 50 }, model, id, at + 1010, provider)
      if (key === id && current && busy.today().calls === 1) busy.account({ input: 1500, output: 50 }, model, other, at + 1010, provider)
      const records = structuredClone(current ? events : events.slice(0, 6))
      records[0].id = key
      return records
    },
  }
  const partial = await importLegacyHistory(busy, root, both)
  assert.equal(partial.pendingInstall, true)
  assert.equal(partial.restored, 1)
  busy.config.legacyAutoImportedAt = at + 2000
  busy.migrations.push('dsh-023-fork-prefix-v1', 'imported-session-days-v1')
  await runStartupImports(busy, root, both)
  assert.equal(busy.today().input, 3800)
  assert.ok(busy.migrations.includes('install-day-prefix-v1'))

  for (const scenario of ['mismatch', 'reset', 'missing-tail', 'other-day', 'overlap', 'duplicate', 'repeated-receipt', 'out-of-order', 'extra-charge', 'unrelated-gap']) {
    const ledger = book(scenario === 'mismatch' ? 1400 : 1500)
    let records = structuredClone(events)
    if (scenario === 'reset') ledger.historyReset = { id: 'reset', at: at + 300 }
    if (scenario === 'missing-tail') records = records.slice(0, 6)
    if (scenario === 'other-day') ledger.config.legacyAutoImportedAt = at - 86400000
    if (scenario === 'unrelated-gap') ledger.config.legacyAutoImportedAt = at - 1000
    if (scenario === 'overlap') records[5].time = at + 1010
    if (scenario === 'repeated-receipt') records.push({ ...records[5], seq: 9 })
    if (scenario === 'out-of-order') records[7].seq = records[5].seq
    if (scenario === 'extra-charge') ledger.account({ input: 400, output: 50 }, model, null, at, provider)
    const input = source(records)
    if (scenario === 'duplicate') input.listSessions = async () => [{ id }, { id }]
    const before = structuredClone(ledger.days)
    await importLegacyHistory(ledger, root, input)
    assert.deepEqual(ledger.days, before, scenario)
  }
  console.log('[ok] installation day: full turn, frozen money, replay deduplication and unsafe overlaps')
} finally {
  for (const ledger of books) await ledger.close()
  Date.now = now
  rmSync(home, { recursive: true, force: true })
}
