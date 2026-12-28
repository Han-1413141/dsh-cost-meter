// #761. Run in a small heap so retaining every decoded row fails independently
// of the machine's memory. The fixture occupies only a few MiB on disk.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { constants, zstdCompressSync } from 'node:zlib'
import { backfillLegacyLedger, importLegacyHistory, repairForkSeed, replaySessionRecords } from '../lib/backfill.js'
import { recordNativeSearchUsage } from '../lib/native-search-history.js'
import { createSessionRecordSource } from '../lib/session-storage-compat.js'
import { Ledger, localDayKey, sanitizeConfig } from '../lib/store.js'

const root = mkdtempSync(join(tmpdir(), 'cm-backfill-memory-'))
const at = Date.parse('2026-12-20T08:00:00Z'), date = localDayKey(at)
const header = id => ({ type: 'session', version: 4, id, isSeeded: false, createdAt: at })
const title = value => ({ type: 'session/title', data: { title: value } })
const frame = row => zstdCompressSync(JSON.stringify(row) + '\n')
const start = { type: 'step/start', time: at + 10, seq: 1, data: { turn: 1, step: 1 } }
const message = { type: 'assistant/message', time: at + 20, seq: 2, data: {
  turn: 1, step: 1, stream: [{ type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 42 } } }],
} }
const config = sanitizeConfig({})
const opens = []
const persistence = {
  name: 'session-persistence-jsonl', root,
  async open(id) {
    opens.push(id)
    return { header: header(id), read: async offset => ({ events: offset ? [] : [start, message] }) }
  },
}
const query = { observeSession(id) { opens.push('observe:' + id) } }
const ctx = { get: name => name === 'sessionPersistence' ? persistence : name === 'sessionQuery' ? query : undefined }
const source = createSessionRecordSource(ctx, join(root, 'unused'))
const session = id => {
  const directory = join(root, 'project', id)
  mkdirSync(directory, { recursive: true })
  return join(directory, 'session.v4.jsonl')
}
try {
  // 17,408 frames, about 305 MiB decoded. No individual frame or line is big.
  const file = session('long') + '.zstd'
  const body = frame({ type: 'tool/result', data: { output: 'x'.repeat(18340) } })
  const bytes = Buffer.concat([
    frame(header('long')), frame(title('old')), ...Array(17408).fill(body),
    frame(start), frame(message), frame(title(' 最新标题 ')), frame(title('  ')),
  ])
  assert.ok(bytes.length < 4 * 1024 * 1024, 'compressed size alone is not an adequate guard')
  writeFileSync(file, bytes)
  writeFileSync(session('short'), [header('short'), start, message].map(row => JSON.stringify(row)).join('\n') + '\n')
  for (const reader of [null, source]) {
    const long = { id: 'long', at }, short = { id: 'short', title: 'keep' }
    const ledger = { config, path: join(root, 'ledger.json'), days: { [date]: { sessions: [long, short] } }, scheduleWrite() {} }
    const result = await backfillLegacyLedger(ledger, root, reader)
    assert.equal(result.titles, 1)
    assert.equal(result.times, 1)
    assert.equal(long.title, '最新标题')
    assert.equal(long.at, at)
    assert.equal(short.title, 'keep')
    assert.equal(short.at, start.time)
    assert.equal((await backfillLegacyLedger(ledger, root, reader)).scanned, 0)
    assert.equal((await repairForkSeed(ledger, root, reader)).sessions, 0)
  }
  const projected = await source.readRecords('long')
  assert.equal(projected.length, 4)
  assert.equal(replaySessionRecords(projected, config).days[date]['deepseek:default'].input, 42)
  assert.deepEqual(opens, ['short', 'short'], 'native reads are limited to small logs')

  // Native migration of even a tiny v3 parent can open a very large subagent.
  const parent = session('parent').replace('.v4.', '.v3.')
  writeFileSync(parent, [JSON.stringify({ ...header('parent'), version: 3 }), JSON.stringify(title('parent')), ''].join('\n'))
  assert.equal((await source.readRecords('parent')).at(-1).data.title, 'parent')
  const live = createSessionRecordSource({ get: name => name === 'sessions'
    ? { get: () => ({ header: header('long'), snapshotEvents: () => [title('live')] }) } : ctx.get(name) }, root)
  assert.equal((await live.readRecords('long', { titleOnly: true })).at(-1).data.title, 'live')

  // Never bill an over-budget prefix or retry a full host snapshot, even when
  // the prefix contains valid usage and a separate search journal is present.
  const large = frame({ type: 'cost-meter/example', data: { value: 'x'.repeat(1024 * 1024) } })
  writeFileSync(file, Buffer.concat([frame(header('long')), frame(message), ...Array(33).fill(large), frame(title('last'))]))
  await assert.rejects(source.readRecords('long'), /billing records exceed byte limit/)
  assert.equal((await source.readRecords('long', { titleOnly: true })).at(-1).data.title, 'last')
  const ledger = new Ledger(structuredClone(config), {}, join(root, 'retry.json'))
  try {
    recordNativeSearchUsage(ledger.path, 'long', {
      provider: 'deepseek-official', model: 'deepseek-test', startedAtMs: at + 30,
      requestId: 'af000000-0000-4000-8000-000000000001',
      usage: { inputTokens: 7, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 },
    })
    const retry = () => importLegacyHistory(ledger, root, source, { onlySessionIds: new Set(['long']) })
    assert.equal((await retry()).unread, 1)
    assert.deepEqual(ledger.days, {}, 'a rejected log is not a deleted log')

    // Many rows in one frame followed by a torn checksum. The native reader
    // recovers every complete line, ignoring only the final unfinished row.
    const rows = (JSON.stringify({ type: 'tool/result', data: { output: 'x'.repeat(5000) } }) + '\n').repeat(1024)
    const prefix = Buffer.concat([frame(header('long')), frame(title('old')), zstdCompressSync(rows)])
    const end = zstdCompressSync([start, message, title('recovered'), title('unfinished')].map(row => JSON.stringify(row)).join('\n'), {
      params: { [constants.ZSTD_c_checksumFlag]: 1 },
    }).subarray(0, -1)
    writeFileSync(file, Buffer.concat([prefix, zstdCompressSync('broken\n'), end]))
    assert.equal((await retry()).unread, 1)
    assert.deepEqual(ledger.days, {})
    writeFileSync(file, Buffer.concat([prefix, end]))
    assert.equal((await source.readRecords('long', { titleOnly: true })).at(-1).data.title, 'recovered')
    assert.equal((await retry()).sessions, 1)
    assert.equal(ledger.days[date].calls, 2)
    assert.equal(ledger.days[date].input, 49)
    assert.equal((await retry()).sessions, 0)

    // The native directory name is escaped, while the header and ledger use
    // the original session ID. Both full and targeted scans must agree.
    const id = 'a:b~中'
    writeFileSync(session('a~003Ab~007E~4E2D') + '.zstd', Buffer.concat([frame(header(id)), zstdCompressSync(rows), end]))
    assert.deepEqual(await source.listSessionIds(new Set([id])), [id])
    assert.equal((await source.readRecords(id, { titleOnly: true })).at(-1).data.title, 'recovered')
    const imported = new Ledger(structuredClone(config), {}, join(root, 'escaped.json'))
    try {
      await importLegacyHistory(imported, root, source)
      assert.equal(imported.days[date].sessions.find(row => row.id === id)?.input, 42)
    } finally { await imported.close() }
  } finally { await ledger.close() }
  assert.deepEqual(opens, ['short', 'short', 'short'])
  console.log('[ok] #761 bounded JSONL title, timestamp, billing and fork reads')
} finally {
  rmSync(root, { recursive: true, force: true })
}
