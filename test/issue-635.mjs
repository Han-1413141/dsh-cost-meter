import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import * as zlib from 'node:zlib'
import { Ledger, sanitizeConfig } from '../lib/store.js'
import { restoreDailyModelUsage } from '../lib/backfill.js'

const root = mkdtempSync(join(tmpdir(), 'cm-issue-635-'))
const path = join(root, 'ledger.json'), logs = join(root, 'sessions')
const session = 'session-with-missing-usage', date = '2026-12-04'
const at = new Date(date + 'T13:00:00').getTime()
const provider = 'deepseek-official', model = 'deepseek-flash'
const restore = apply => restoreDailyModelUsage(path, logs, { date, model: provider + ':' + model, apply })
const records = [
  { type: 'session', id: session, createdAt: at - 86400000 },
  ...Array.from({ length: 121 }, (_, step) => ({
    type: 'assistant/message', seq: step + 1, time: at + step,
    data: { turn: 1, step, message: { source: { provider, model } },
      usage: { inputTokens: 100 + step, outputTokens: 9, cacheReadTokens: 3200 } },
  })),
]
try {
  const directory = join(logs, 'project', session)
  mkdirSync(directory, { recursive: true })
  const lines = records.map(record => JSON.stringify(record) + '\n')
  if (typeof zlib.zstdCompressSync === 'function') {
    writeFileSync(join(directory, 'session.v4.jsonl.zstd'), Buffer.concat(lines.map(line => zlib.zstdCompressSync(line))))
  } else writeFileSync(join(directory, 'session.v4.jsonl'), lines.join(''))
  const ledger = new Ledger(sanitizeConfig({}), {}, path)
  ledger.account({ input: 215 }, model, session, at - 86400000, provider)
  await ledger.close()
  const before = readFileSync(path)
  assert.equal((await restore(false)).addedCalls, 121)
  assert.deepEqual(readFileSync(path), before)
  const result = await restore(true)
  assert.deepEqual(readFileSync(result.backup), before)
  const day = JSON.parse(readFileSync(path)).days[date]
  assert.equal(day.sessions[0].calls, 121)
  assert.equal(day.cacheRead, 121 * 3200)
  assert.equal(day.input, 121 * 160)
  assert.equal((await restore(true)).applied, false)

  writeFileSync(path, before)
  const partial = Ledger.load(path)
  partial.account({ input: 100, output: 9, cacheRead: 3200 }, model, session, at, provider)
  await partial.close()
  assert.equal((await restore(true)).addedCalls, 120)
  assert.deepEqual(JSON.parse(readFileSync(path)).days[date], day)

  writeFileSync(path, before)
  const ambiguous = Ledger.load(path)
  ambiguous.account({ input: 111 }, model, session, at, provider)
  await ambiguous.close()
  const original = readFileSync(path)
  await assert.rejects(restore(true), /前缀/)
  assert.deepEqual(readFileSync(path), original)
} finally {
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] restore-day verifies session prefixes, preserves other days and retries without duplicate usage')
