import assert from 'node:assert/strict'
import { queryCodingPlan } from '../lib/coding-plans.js'
import { __testServerMessages } from '../lib/index.js'

const credentials = { accessKeyId: 'TEST_AK_681', secretAccessKey: 'TEST_SK_682' }
const translate = (locale, code, vars) => __testServerMessages[locale][code].replace(/\{(\w+)\}/g, (_, key) => vars[key])
const query = (id = 'volcengine', locale = 'zh') => queryCodingPlan(id, credentials, locale, translate)
const savedFetch = globalThis.fetch
const actions = []
let reply
globalThis.fetch = async (url, init) => {
  assert.equal(init.redirect, 'manual')
  const action = new URL(url).searchParams.get('Action')
  actions.push(action)
  return reply(action)
}

try {
  // #682: the primary API reports a reclaimed subscription with no QuotaUsage.
  reply = () => Response.json({ Result: { Status: 'Reclaimed', HasReward: false, UpdateTimestamp: 1797245473 } })
  await assert.rejects(query(), error => error.soft && /Reclaimed.*没有生效的额度窗口.*Agent Plan/.test(error.message))
  assert.deepEqual(actions, ['GetCodingPlanUsage'])
  await assert.rejects(query('volcengine-agent'), error => /Reclaimed/.test(error.message) && !error.message.includes('请关闭此卡'))
  reply = () => Response.json({ Result: { Status: 'Running', QuotaUsage: [] } })
  await assert.rejects(query(), error => error.soft && /没有生效的额度窗口/.test(error.message))
  await assert.rejects(query('volcengine-agent', 'en'), /no active quota windows/)

  for (const status of [200, 403]) {
    reply = action => action === 'GetCodingPlanUsage'
      ? Response.json({ ResponseMetadata: { Error: { Code: 'AccessDenied', Message: 'Action not allowed for this user.' } } }, { status })
      : new Response(null, { status: 400 })
    await assert.rejects(query(), /GetCodingPlanUsage.*AccessDenied.*Action not allowed for this user/)
  }
  reply = () => Response.json({
    ResponseMetadata: { Error: { Code: 'InvalidSignature', Message: 'Signed by TEST_AK_681 TEST_SK_682 token=PRIVATE' } },
  })
  await assert.rejects(query('volcengine-agent'), error => {
    assert.match(error.message, /GetAFPUsage.*InvalidSignature/)
    assert.doesNotMatch(error.message, /TEST_AK|TEST_SK|PRIVATE/)
    return true
  })

  reply = () => Response.json({
    ResponseMetadata: { RequestId: 'PRIVATE' },
    Result: { Status: 'Running', QuotaUsage: [{ newField: 'TEST_SK_682' }], PRIVATE: 'TEST_AK_681' },
  })
  await assert.rejects(query(), error => {
    assert.match(error.message, /接口结构可能已变化.*GetCodingPlanUsage.*QuotaUsage\[1\]/)
    assert.doesNotMatch(error.message, /TEST_AK|TEST_SK|PRIVATE/)
    return true
  })
  reply = action => action === 'GetCodingPlanUsage'
    ? Response.json({ ResponseMetadata: { Error: { Code: 'InvalidAction' } } })
    : Response.json({ Result: { QuotaUsage: [{ Level: 'weekly', Percent: 17 }] } })
  assert.equal((await query()).windows.weekly.percent, 17)
} finally {
  globalThis.fetch = savedFetch
}
console.log('[ok] Volcano Ark quota states, sanitized API errors, diagnostics and action fallback')
