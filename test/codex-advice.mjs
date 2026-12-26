import assert from 'node:assert/strict'
import test from 'node:test'
import { resetAdvice, recordQuotaPace } from '../src/codex/advice.js'

const now = Date.parse('2030-04-01T00:00:00Z')
const minute = 60_000, hour = 60 * minute
const win = (percent, remainingHours) => ({ percent, resetsAt: new Date(now + remainingHours * hour).toISOString() })
const credit = left => ({ available: 1, active: [now + left * hour] })
const normal = credit(72)
const global = { kind: 'global', at: now - hour, deadline: now + hour, strong: true }
const advice = (windows, info = normal, announcement = null, en = false, patch = {}) =>
  resetAdvice({ status: 'ok', windows, fetchedAt: now, ...patch }, info, announcement, en, now)

test('projects from observation time, compares independent rates and supports weekly-only plans', () => {
  const five = win(80, 3), weekly = win(96, 144)
  assert.match(advice({ five, weekly }), /5 小时额度约 04-01 08:30 UTC\+8 用尽.*最早到期/)
  assert.match(advice({ five, weekly: win(99, 144) }), /周额度约 04-01 08:14/)
  assert.match(advice({ weekly }), /周额度约 04-01 09:00/)
  // 115 min elapsed at the sample, hence 28.75 min remaining at 80% used.
  assert.match(advice({ five }, normal, null, true, { fetchedAt: now - 5 * minute }), /5h quota may run out around 04-01 08:23 UTC\+8/)
  assert.match(advice({ five: win(99, 3) }, normal, null, false, { fetchedAt: now - 5 * minute }), /可能已用尽.*刷新/)
})

test('a single depleted allowance blocks work, both depleted need the later refresh', () => {
  const five = win(100, 0.1), weekly = win(100, 24)
  assert.match(advice({ five, weekly: win(0, 168) }), /08:06.*自然恢复/)
  assert.match(advice({ five, weekly }), /两项额度已用尽.*现在用/)
  assert.match(advice({ five, weekly: win(100, 0.2) }), /08:12.*自然恢复/)
  assert.match(advice({ five: win(99, 0.2) }), /自然恢复/)
  assert.match(advice({ weekly }, { available: 1, active: [] }), /现在用券.*确认有效期/)
})

test('manual redemption uses strict boundaries and never restarts a full allowance', () => {
  assert.match(advice({ five: win(20, 3) }), /低于 80%.*48 小时.*低于 100%/)
  assert.match(advice({ five: win(20, 3) }, credit(48)), /首张券/)
  assert.match(advice({ five: win(0, 3), weekly: win(0, 24) }, credit(0.5)), /额度已满/)
  assert.doesNotMatch(advice({ five: win(20.1, 3) }), /低于 80%/)
  assert.doesNotMatch(advice({ five: win(0, 4), weekly: win(85, 144) }), /低于 80%/)
})

test('when a credit expires before the predicted stop, review before expiry', () => {
  const info = { available: 2, active: [now + 20 * minute, now + 24 * hour] }
  const windows = { five: win(80, 3) }
  assert.match(advice(windows, info), /08:20 UTC\+8 到期.*到期前/)
  assert.doesNotMatch(advice(windows, info), /08:30/)
  assert.match(advice(windows, credit(2)), /08:30.*最早到期/)
  assert.match(advice({ weekly: win(50, 108) }, credit(49)), /04-03 09:00 UTC\+8 到期/)
  assert.match(advice({ five: win(100, 3) }, credit(0.1)), /现在用/)
  for (const available of [0, null]) assert.equal(advice(windows, { available, active: [] }), '')
})

test('a strong upcoming global reset suggests bringing work forward even without credits', () => {
  const windows = { weekly: win(40, 96) }
  assert.equal(advice(windows, normal, global, false, { stale: true }), '')
  const msg = advice(windows, normal, global)
  assert.match(msg, /全局重置可能.*09:00 UTC\+8.*不叠加.*提前.*留券/)
  assert.match(advice(windows, null, global), /提前做必要任务/)
  assert.doesNotMatch(advice(windows, null, global), /券/)
  assert.match(advice(windows, credit(0.5), global), /08:30.*别等到过期/)
  assert.match(advice({ weekly: win(100, 24) }, normal, global), /现在用.*全局重置是否生效/)
  assert.match(advice({ five: win(80, 3) }, normal, global), /08:30.*若能等到.*09:00/)
  assert.match(advice({ weekly: win(100, 24) }, normal, { ...global, deadline: now + 5 * minute }), /能等就留券/)
  assert.doesNotMatch(advice({ five: win(40, 0.5) }, normal, global), /全局/)
})

test('grants, expired signals, unknown or weak announcements cannot replace refreshes', () => {
  const windows = { weekly: win(40, 96) }
  const plain = advice(windows)
  assert.match(plain, /自然恢复/)
  for (const patch of [{ kind: 'banked' }, { kind: 'unknown' }, { strong: false }, { deadline: now }, { deadline: Infinity }]) {
    assert.equal(advice(windows, normal, { ...global, ...patch }), plain)
  }
})

test('ignore stale, invalid and expired snapshots and skip unreliable extrapolation', () => {
  const windows = { five: win(80, 3) }
  for (const patch of [{ status: 'idle' }, { fetchedAt: 0 }, { fetchedAt: now + 1 }, { fetchedAt: now - 11 * minute }]) {
    assert.equal(advice(windows, normal, global, false, patch), '')
  }
  for (const five of [win(50, 0), win(-1, 3), win(101, 3), win(NaN, 3)]) assert.equal(advice({ five }), '')
  for (const five of [win(80, 4.9), win(80, 6), { percent: 60 }]) assert.match(advice({ five }), /暂难估算/)
  assert.match(advice({ weekly: win(88, 163) }), /暂难估算/)
  assert.match(advice({ weekly: win(4, 168 - 6) }), /低于 80%/)
  assert.doesNotMatch(advice({ weekly: win(88, 163) }, normal, null, true), /[\u4e00-\u9fff]/)
})

test('a nearly empty window takes priority over a likely global reset', () => {
  const soon = { ...global, deadline: now + 10 * minute }
  const low = advice({ five: win(99, 3) }, normal, soon)
  assert.match(low, /08:01.*用尽.*留券/)
  assert.doesNotMatch(low, /提前做/)
  assert.match(advice({ five: win(99, 4.95) }, normal, soon), /余量不多/)
})

test('bounded recent pace spots sustained acceleration and rejects isolated jumps and source changes', () => {
  function simulate(values, patch) {
    const cache = { source: 'auto', provider: 'subscription', status: 'ok' }
    for (const [i, percent] of values.entries()) {
      cache.fetchedAt = now - (values.length - i - 1) * 5 * minute
      cache.windows = { weekly: win(percent, 96) }
      if (i === values.length - 1) Object.assign(cache, patch)
      recordQuotaPace(cache)
      recordQuotaPace(cache) // another viewer of this snapshot
    }
    return resetAdvice(cache, normal, null, false, now)
  }
  assert.match(simulate([60, 65, 70]), /近 10 分钟.*周额度约 04-01 08:30/)
  for (const change of [{ stale: true }, { provider: 'pi-ai' }, { source: 'subscription' }, { windows: { weekly: win(70, 95) } }]) {
    assert.doesNotMatch(simulate([60, 65, 70], change), /近 10 分钟/)
  }
  for (const values of [[60, 60, 70], [60, 65, 40], [60, 61, 62], [60, 65, 70, 70], [20, 22, 24]]) {
    assert.doesNotMatch(simulate(values), /若延续/)
  }
})
