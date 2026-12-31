import assert from 'node:assert/strict'
import { channel } from 'node:diagnostics_channel'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, __testProjection } from '../lib/index.js'
import { stateSchema, sessionBillingSchema, turnCostSchema } from '../lib/typert.host.js'
import { collectBillingExport, encodeBillingExport } from '../lib/billing-export.js'
import { sanitizeConfig } from '../lib/store.js'
import { inspectCall } from '../lib/call-inspection.js'
import { modelStatisticsAggregate } from '../lib/model-statistics.js'
import { replaySessionRecords } from '../lib/backfill.js'

const previous = process.env.DSH_HOME
const root = mkdtempSync(join(tmpdir(), 'cm-retry-stream-'))
const listeners = {}, services = {}, cleanup = [], log = []
const route = { provider: 'deepseek-account', model: 'deepseek-flash' }
const session = { id: 'retry-test', header: { id: 'retry-test', createdAt: Date.now() },
  requestHeader: () => ({ config: route }), snapshotEvents: () => log }
const ctx = {
  on(name, handler) { (listeners[name] ??= []).push(handler); return () => {} },
  effect(setup) { const dispose = setup(); if (typeof dispose === 'function') cleanup.push(dispose) },
  inject() {},
  provide(key, value) { services[key] = value },
  get: key => key === 'sessions' ? { get: id => id === session.id ? session : null, list: () => [session] } : services[key],
}
const emit = (type, step, data = {}) => {
  const event = { type, time: Date.now(), seq: log.length, data: { turn: 1, step, ...data } }
  log.push(event)
  for (const listener of listeners['session/event']) listener(session, event)
  return event
}
const usage = { inputTokens: 10, outputTokens: 100, cacheReadTokens: 500, totalTokens: 610 }
const failure = { type: 'finish', reason: { kind: 'error', failure: { code: 'INVALID_TOOL_ARGUMENTS', message: 'PRIVATE' } } }
const finish = { type: 'finish', reason: { kind: 'stop' } }
const raw = () => {
  const request = { method: 'POST', origin: 'https://api.deepseek.com', path: '/anthropic/v1/messages' }
  const publish = (key, extra = {}) => channel('undici:request:' + key).publish({ request, ...extra })
  publish('create')
  publish('headers', { response: { statusCode: 200, headers: ['content-type', 'text/event-stream'] } })
  const events = [{ type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 500 } } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 100 } }, { type: 'message_stop' }]
  publish('bodyChunkReceived', { chunk: Buffer.from(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('')) })
}
const run = async (chunks, { source = route, wire = false, early = false } = {}) => {
  const stream = listeners['llm/stream'][0]({ sessionId: session.id, ...source }, async function* () {
    if (wire) raw()
    yield* chunks
  })
  const out = []
  for await (const chunk of stream) {
    out.push({ type: 'chunk', time: Date.now(), chunk })
    if (early && chunk.type === 'finish') break
  }
  return out
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, a + ' != ' + b)
const message = { message: { source: route, content: [{ type: 'text', text: 'PRIVATE' }] }, usage }
const receipt = { type: 'usage', usage }
try {
  process.env.DSH_HOME = root
  apply(ctx)
  const service = services.costMeter
  emit('request/header', 1, { header: { config: route } })
  const start = emit('turn/start', 1)
  emit('step/start', 1)
  const recovered = await run([failure], { wire: true })
  assert.deepEqual(recovered.map(r => r.chunk), [receipt, failure])
  assert.equal(recovered[1].chunk, failure)
  const failed = emit('assistant/attempt', 1, { stream: recovered })
  emit('llm/retry', 1)
  emit('llm/retry-started', 1)
  const absent = await run([failure])
  assert.deepEqual(absent.map(r => r.chunk), [failure])
  emit('assistant/attempt', 1, { stream: absent })
  // Resend without a retry-started notification. Final receipt plus stream is one bill.
  const final = await run([receipt, finish], { early: true })
  emit('assistant/message', 1, { ...message, stream: final })
  emit('tool/result', 1, { message: { isError: true } })
  emit('step/end', 1)
  emit('step/start', 2)
  const normal = await run([receipt, finish], { early: true })
  emit('assistant/message', 2, { ...message, stream: normal })
  emit('step/end', 2)
  emit('step/start', 3)
  // A host extension can discard a successful finish before committing it.
  const discarded = await run([receipt, finish])
  emit('assistant/attempt', 3, { stream: discarded })
  emit('llm/retry', 3) // Cancelled backoff never creates a charge.
  emit('step/end', 3)
  emit('step/start', 4)
  // Middleware short circuit: no observed stream, terminal event only.
  emit('assistant/message', 4, { ...message, interrupted: true })
  emit('step/end', 4)
  const end = emit('turn/end', 4)
  const state = stateSchema.parse(await service.getState())
  const { total } = state
  assert.equal(total.calls, 5)
  assert.equal(total.output, 500)
  assert.ok(total.cost > 0)
  for (const row of [state.today, state.month, total, state.history[0], state.today.sessions[0]]) {
    assert.equal(row.attempts.failed.calls, 3)
    assert.equal(row.attempts.retried.calls, 1)
    assert.equal(row.attempts.unknown, 1)
    near(row.attempts.failed.cost, total.cost * 3 / 5)
    near(row.attempts.retried.cost, total.cost / 5)
  }
  const filtered = modelStatisticsAggregate(total, { ...state.config, modelStatistics: { 'deepseek-account:deepseek-flash': { summary: false } } }, 'summary')
  assert.equal(filtered.attempts, undefined)
  assert.equal(total.attempts.failed.calls, 3)
  const records = [ { type: 'session', ...session.header }, ...log ]
  const proj = __testProjection.makeCostUsageProjection({ config: sanitizeConfig({}) })
  const folded = records.reduce((current, event) => proj.apply(current, event), proj.init(session.header, 0))
  assert.equal(folded.totals.output, 500, 'retry must not overwrite the previous attempt')
  const turn = turnCostSchema.parse(await service.getTurnCost(session.id, start.seq, end.seq))
  const query = { sessionId: session.id, provider: route.provider, model: route.model, format: 'json', displayCurrency: 'USD' }
  const detail = sessionBillingSchema.parse(await service.getSessionBilling(query))
  for (const row of [turn, detail]) {
    assert.deepEqual(row.calls.map(r => [!!r.failed, !!r.retry]), [[true,false], [false,true], [false,false], [true,false], [true,false]])
    assert.equal(row.attempts.unknown, 1)
    near(row.cost, total.cost)
    near(row.attempts.failed.cost, total.attempts.failed.cost)
  }
  const firstCall = detail.calls.find(call => call.logSeq === failed.seq)
  assert.ok((await inspectCall(log, firstCall.logSeq, 0, firstCall.logAtMs ?? firstCall.atMs)).found)
  assert.equal((await inspectCall(log, failed.seq)).output, '', 'must not grab the following successful reply')
  const ledger = { config: sanitizeConfig({}), days: { [state.today.date]: state.today }, path: join(root, 'export.json') }
  const data = await collectBillingExport(ledger, ctx, query)
  assert.equal(data.sessions[0].calls.length, 5)
  assert.equal(data.sessions[0].calls[0].failed, true)
  assert.equal(data.sessions[0].calls[1].retry, true)
  assert.equal(data.totals.attempts.failed.calls, 3)
  assert.equal(data.sessions[0].recorded.attempts.unknown, 1)
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE/)
  assert.match(encodeBillingExport(data, 'csv-summary'), /其中失败费用/)
  assert.match(encodeBillingExport(data, 'csv-calls'), /"true","false"\r\n/)
  // Two identical wrapper receipts at the same step are different requests.
  const wrapper = { provider: 'modlens-opencode-go', model: 'deepseek-v4-flash' }
  emit('step/start', 5)
  const first = await run([receipt, failure], { source: wrapper, wire: true })
  assert.equal(first.length, 2)
  emit('assistant/attempt', 5, { stream: first })
  emit('assistant/message', 5, { usage, message: { source: wrapper }, stream: await run([receipt, finish], { source: wrapper }) })
  const updated = await service.getSessionCost(session.id)
  assert.equal(updated.own.calls, 7)
  assert.equal(updated.own.attempts.retried.calls, 2)

  // Legacy hosts emit per-chunk receipts. Two independent streams may reuse
  // one step without emitting either assistant/attempt or llm/retry-started.
  const offset = log.length
  const streamChunks = async chunks => {
    for (const { chunk } of await run(chunks)) emit('assistant/chunk', 6, { chunk })
  }
  const input = inputTokens => ({ type: 'usage', usage: { inputTokens } })
  emit('step/start', 6)
  emit('request/header', 6, { header: { config: route } })
  await streamChunks([input(9000), input(12000), failure])
  await streamChunks([input(2000), input(3000), finish])
  emit('assistant/message', 6, { usage: input(3000).usage, message: { source: route } })
  emit('step/end', 6)
  const events = log.slice(offset)
  const live = (await service.getSessionCost(session.id)).own
  assert.equal(live.calls - updated.own.calls, 2)
  assert.equal(live.input - updated.own.input, 15000)
  const replay = replaySessionRecords([records[0], ...events], state.config, null, true)
  assert.deepEqual(replay.samples.map(row => row.buckets.input), [12000, 3000])
  const cost = replay.samples.reduce((sum, row) => sum + row.cost, 0)
  assert.ok(cost > 0)
  near(cost, live.cost - updated.own.cost)
  const projection = __testProjection.makeCostUsageProjection({ config: state.config })
  const restored = events.reduce((prior, event) => projection.stateSchema.parse(
    JSON.parse(JSON.stringify(projection.apply(prior, event)))), projection.init(session.header, 0))
  assert.equal(restored.totals.input, 15000)
  near(restored.totals.cost, cost)
} finally {
  for (const dispose of cleanup.reverse()) await dispose()
  if (previous === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previous
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] attempt receipts: live stream, durable events, projection, totals, detail and exports')
