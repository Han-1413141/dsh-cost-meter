import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ledger, sanitizeConfig, zeroDay } from '../lib/store.js'
import { mergeLedger } from '../lib/ledger-persistence.js'
import { repairDailyModelRemainder } from '../lib/backfill.js'

const root = mkdtempSync(join(tmpdir(), 'cm-daily-remainder-'))
const path = join(root, 'ledger.json'), logs = join(root, 'sessions')
const date = '2026-11-30', earlier = '2026-11-27', model = 'trae:Kimi-K3'
const at = new Date(date + 'T09:00:00').getTime()
const ledger = new Ledger(sanitizeConfig({}), {}, path)
const charge = id => ledger.account({ input: 10, output: 20 }, 'Kimi-K3', id, at, 'trae')

try {
  charge('moving')
  const base = ledger.snapshot()
  const moved = structuredClone(base)
  moved.days[earlier] = { ...moved.days[date], date: earlier }
  moved.days[date] = zeroDay(date)
  for (let i = 0; i < 226; i++) charge('moving')
  const live = ledger.snapshot()
  for (const [left, right] of [[moved, live], [live, moved]]) {
    const merged = mergeLedger(base, left, right, [])
    assert.equal(merged.days[earlier].calls, 1)
    const day = merged.days[date]
    assert.equal(day.calls, 226)
    assert.equal(day.sessions.length, 1)
    assert.equal(day.sessions[0].id, 'moving')
    assert.equal(day.sessions[0].calls, day.calls)
    assert.equal(day.byProviderModel[model].output, day.sessions[0].byProviderModel[model].output)
  }

  // Issue-shaped persisted ledger. The selected seven calls crossed midnight
  // from a session created on the 27th; keep their original prices and FX.
  ledger.days = {}
  for (let i = 0; i < 226; i++) charge(undefined)
  for (let i = 0; i < 7; i++) charge('retained')
  ledger.account({ input: 40 }, 'other', undefined, at, 'relay')
  const initial = ledger.snapshot()
  initial.balanceRef = { date }
  writeFileSync(path, JSON.stringify(initial))
  const directory = join(logs, 'project', 'retained')
  mkdirSync(directory, { recursive: true })
  const records = [
    { type: 'session', id: 'retained', createdAt: new Date(earlier + 'T11:00:00').getTime() },
    { type: 'request/header', data: { header: { config: { provider: 'trae', model: 'Kimi-K3' } } } },
    ...Array.from({ length: 7 }, (_, step) => ({ type: 'assistant/message', time: at + step, data: { turn: 1, step, usage: { inputTokens: 10, outputTokens: 20 } } })),
  ]
  const file = join(directory, 'session.v3.jsonl')
  const jsonl = records.map(row => JSON.stringify(row)).join('\n')
  const repair = apply => repairDailyModelRemainder(path, logs, { date, model, apply })
  writeFileSync(file, jsonl.slice(0, -1))
  await assert.rejects(repair(true))
  writeFileSync(file, jsonl.split('\n').slice(0, -1).join('\n'))
  await assert.rejects(repair(true), /会话用量/)
  writeFileSync(file, jsonl)
  const preview = await repair(false)
  assert.equal(preview.beforeCalls, 233)
  assert.equal(preview.afterCalls, 7)
  assert.equal(preview.applied, false)
  assert.deepEqual(JSON.parse(readFileSync(path)), initial)
  const result = await repair(true)
  assert.equal(result.removed.calls, 226)
  assert.deepEqual(JSON.parse(readFileSync(result.backup)), initial)
  const saved = JSON.parse(readFileSync(path))
  const day = saved.days[date]
  assert.equal(day.calls, 8)
  assert.equal(day.output, 140)
  assert.deepEqual(day.sessions, initial.days[date].sessions)
  assert.deepEqual(day.byProviderModel[model], day.sessions[0].byProviderModel[model])
  assert.deepEqual(day.byProviderModel['relay:other'], initial.days[date].byProviderModel['relay:other'])
  assert.equal(saved.balanceRef, null)
  assert.equal((await repair(true)).applied, false)
  console.log('[ok] concurrent session date repair retains new calls; scoped JSONL repair, backup and retry')
} finally {
  clearTimeout(ledger.writeTimer)
  ledger.closed = true
  rmSync(root, { recursive: true, force: true })
}
