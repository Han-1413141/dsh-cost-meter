// Run the published DSH Web service and Search API provider with a local transport.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { installNativeSearchBilling, nativeSearchReconcile } from '../lib/native-search-billing.js'
import { nativeSearchRecordsFor } from '../lib/native-search-history.js'
import { Ledger, sanitizeConfig } from '../lib/store.js'

const req = createRequire(resolve(process.env.DSH_TEST_NODE_MODULES, 'image-search.cjs'))
const load = name => import(pathToFileURL(req.resolve('@deepseek-ai/' + name)).href)
const [{ Context }, { default: Web }, { DeepSeekSearchApiProvider, DeepSeekFetchApiProvider }] =
  await Promise.all(['cordis', 'dsh-web', 'dsh-web-deepseek-api'].map(load))
const ctx = new Context()
const root = await mkdtemp(join(tmpdir(), 'cm-image-search-'))
const ledger = new Ledger(sanitizeConfig({}), {}, join(root, 'ledger.json'))
const official = 'https://api.deepseek.com/v1/tools/search'
const fetchEndpoint = 'https://api.deepseek.com/v1/tools/fetch'
let endpoint = official
const nativeFetch = globalThis.fetch
const requests = []
const page = { title: 'Page', url: 'https://fixture.test/page', snippet: '', date: null }
const result = { ...page, image: { url: 'https://fixture.test/image', thumbnail_url: 'https://fixture.test/thumbnail' } }
let session = { id: 'direct' }, status = 200, results = [result, result], race
try {
  globalThis.fetch = async (url, init) => {
    assert.equal(init.method, 'POST')
    const { type } = JSON.parse(init.body)
    requests.push(type)
    if (race) {
      // #827: the second request fails only once the first is in flight.
      if (type === 'image_to_image') {
        await race.sent.promise
        return Response.json({ error: { message: 'fixture' } }, { status: 429 })
      }
      race.sent.resolve()
      await race.finish.promise
      if (url === fetchEndpoint) return Response.json({ content: 'page' })
      assert.equal(url, official)
      return Response.json({ type, results: [result, result] })
    }
    assert.equal(url, endpoint)
    if (status !== 200) return Response.json({ error: { message: 'fixture' } }, { status })
    return Response.json({ type, results })
  }
  ctx.provide('agents', { currentInitiator: () => ({ session }) })
  await ctx.use(Web).await()
  const provider = new DeepSeekSearchApiProvider(() => ({
    auth: { sources: [{ kind: 'api-key', configured: async () => true, resolve: async () => ({ endpoint, headers: {} }) }] },
    count: 5, requestsPerSecond: 30,
    guidance: { subject: 'Search', plugin: 'web-deepseek-api', custom: false, baseURLField: 'searchBaseURL', apiKeyEnvField: 'searchApiKeyEnv' },
  }))
  ctx.web.registerSearchProvider(provider)
  ctx.web.registerFetchProvider(new DeepSeekFetchApiProvider(() => ({
    auth: { sources: [{ kind: 'api-key', configured: async () => true, resolve: async () => ({ endpoint: fetchEndpoint, headers: {} }) }] },
    guidance: { subject: 'Fetch', plugin: 'web-deepseek-api', custom: false, baseURLField: 'fetchBaseURL', apiKeyEnvField: 'fetchApiKeyEnv' },
  })))
  const observer = ctx.use(c => installNativeSearchBilling(c, ledger))
  await observer.await()
  const byText = () => ctx.web.searchImages({ query: 'private query' })
  const byImage = () => ctx.web.searchImages({ image: { kind: 'bytes', data: new Uint8Array([1, 2, 3, 4]) } })
  assert.equal((await byText()).sources.length, 2)
  assert.equal((await byImage()).sources.length, 2)
  assert.deepEqual(requests, ['text_to_image', 'image_to_image'])
  const records = await nativeSearchRecordsFor(ledger.path, session.id)
  assert.deepEqual(records.map(row => row.data.webSource), ['search-api', 'search-api'])
  assert.doesNotMatch(JSON.stringify(records), /private query|AQIDBA==|fixture\.test/)
  session = { id: 'tool' }
  await ctx.waterfall('tools/execute', { agent: { session } }, byText)
  assert.equal((await nativeSearchRecordsFor(ledger.path, session.id)).length, 1, 'nested tool and Web scopes charge once')
  endpoint = 'https://gateway.test/v1/tools/search'
  assert.equal((await byText()).sources.length, 2)
  assert.equal(ledger.sumDays().calls, 3, 'a custom gateway does not inherit official pricing')
  endpoint = official
  results = [{ ...page, image: {} }]
  assert.equal((await byText()).sources.length, 0, 'DSH hides results without an image URL')
  assert.equal(ledger.sumDays().calls, 4, 'fees follow the raw response even when DSH hides a result')
  results = []
  assert.equal((await byImage()).sources.length, 0)
  status = 429
  await assert.rejects(byText())
  assert.equal(requests.length, 7)
  const totals = ledger.sumDays()
  assert.equal(totals.calls, 4, 'one fee per successful nonempty official response')
  assert.ok(Math.abs(totals.costCny - 0.02) < 1e-10)
  assert.equal(totals.input, 0)
  assert.equal(totals.output, 0)

  for (const [id, operation, owner, expected] of [
    ['images', byText, 'images', 'search-api'],
    ['fetch', () => ctx.web.fetch({ url: page.url }), undefined, 'fetch-api'],
    ['text', () => ctx.web.search({ query: 'fixture' }), undefined, 'search-api'],
    ['parent', byText, 'child', 'search-api'],
  ]) {
    const before = ledger.sumDays()
    session = owner ? { id: owner } : undefined
    race = { sent: Promise.withResolvers(), finish: Promise.withResolvers() }
    let slow
    try {
      await assert.rejects(ctx.waterfall('tools/execute', { agent: { session: { id } } }, () => {
        slow = operation()
        return Promise.all([slow, byImage()])
      }))
      assert.equal(ledger.sumDays().calls, before.calls, 'no speculative charge at tool exit')
      session = { id: 'other' }
    } finally {
      race.finish.resolve()
    }
    const value = await slow
    if (expected === 'fetch-api') assert.equal(value.body.content, 'page')
    else assert.equal(value.sources.length, 2)
    const after = ledger.sumDays()
    const rows = await nativeSearchRecordsFor(ledger.path, owner ?? id)
    assert.equal(after.calls - before.calls, 1, id)
    assert.ok(Math.abs(after.costCny - before.costCny - 0.005) < 1e-10, id)
    assert.equal(after.input + after.output, 0)
    assert.deepEqual(rows.map(row => row.data.webSource), [expected], id)
    if (owner && owner !== id) assert.equal((await nativeSearchRecordsFor(ledger.path, id)).length, 0)
  }
  assert.equal((await nativeSearchRecordsFor(ledger.path, 'other')).length, 0)
  assert.equal(requests.length, 15)
  assert.equal(nativeSearchReconcile(ledger, 'en', null), null, 'no spurious incomplete-response warning')
  await observer.dispose()
  assert.equal(Object.hasOwn(ctx.web, 'searchImages'), false, 'unload restores the host method')
  console.log('[ok] DSH text/image search, per-session request fees, nested tool scope, empty/error responses and unload')
} finally {
  globalThis.fetch = nativeFetch
  await ctx.fiber.dispose()
  await ledger.close()
  await rm(root, { recursive: true, force: true })
}
