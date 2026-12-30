// In-memory inputs for lib/trajectory.js. Each synthetic log event already
// carries the priced call from the billing fixture, so no ledger is required.
export const cachedStatistics = async (_ledger, _key, { build }) => ({
  value: await build(), generatedAt: Date.now(), refreshing: false, refreshFailed: false,
})
export const resolveDshHome = () => 'sample'
export const setImmediate = () => Promise.resolve()
export const nativeSearchRecordsFor = () => []
export const billionRecordsFor = () => []
export const withDsBotSamples = samples => samples
export const sessionCostView = (_ledger, ctx, [id]) => ({
  scopes: new Map([[id, new Set([id, ...ctx.calls.map(call => call.sessionId)])]]),
  samples: new Map(), dsIds: new Set(),
})
export const readSessionHeaders = ctx => ctx.headers
export const refreshSessionTitles = (_ids, ctx) => ctx.headers
export const sessionUsageRecords = (ctx, id) => ctx.calls.filter(call => call.sessionId === id).flatMap(call => {
  const data = { turn: call.turn, step: call.step }
  const events = [{ type: 'assistant/message', seq: call.logSeq, data, call }]
  const names = ctx.toolBySeq.get(call.logSeq)
  for (const name of [].concat(names || [])) events.push({ type: 'tool/call', seq: call.logSeq,
    data: { ...data, name, callId: call.logSeq + '-' + name } })
  return events
})
export const replaySessionRecords = records => ({ samples: records.filter(record => record.call).map(record => record.call) })
export const costFromSamples = calls => ({
  calls, rows: calls.flatMap(call => call.rows),
  cost: calls.reduce((sum, call) => sum + call.cost, 0),
  apiCost: calls.reduce((sum, call) => sum + call.apiCost, 0),
})
// No persisted cache to validate or fingerprint.
export const sessionCostSource = () => { throw Error('A sample cannot access session storage') }
export const trajectorySchema = { safeParse: sessionCostSource }
