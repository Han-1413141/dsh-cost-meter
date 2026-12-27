import assert from 'node:assert/strict'
import { channel } from 'node:diagnostics_channel'
import { createDeepSeekAttemptScope } from '../lib/deepseek-attempt-usage.js'

const names = ['create', 'headers', 'bodyChunkReceived', 'trailers', 'error']
const source = name => channel('undici:request:' + name)
const before = names.map(name => source(name).hasSubscribers)
const publish = (name, request, extra) => source(name).publish({ request, ...extra })
const options = { provider: 'deepseek-account' }
const requestOf = (overrides = {}) => ({
  method: 'POST', origin: 'https://api.deepseek.com', path: '/anthropic/v1/messages', ...overrides,
  get headers() { assert.fail('request headers are private') },
  get body() { assert.fail('request body is private') },
})
const headers = ['Content-Type', 'text/event-stream; charset=utf-8'].map(value => Buffer.from(value))
const response = { statusCode: 200, headers }
const frame = (type, body = {}) => 'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...body }) + '\n\n'
const start = frame('message_start', { message: { usage: { input_tokens: 12, output_tokens: 1, cache_read_input_tokens: 30, cache_creation_input_tokens: 7 } } })
const delta = (output, rest) => frame('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: output, ...rest } })
const stop = frame('message_stop')
const content = frame('content_block_delta', { delta: { text: '中文\ndata: {"type":"message_delta","usage":{"output_tokens":999}}' } })
const good = start + ': keepalive\n\n' + content + delta(3) + delta(5) + stop
const expected = { inputTokens: 12, outputTokens: 5, cacheReadTokens: 30, cacheWriteTokens: 7, totalTokens: 54 }

function read(text = good, { http = response, target, split = false, duplicate = false, unscoped = false } = {}) {
  const scope = createDeepSeekAttemptScope(options)
  const req = requestOf(target)
  try {
    const create = () => publish('create', req)
    if (unscoped) create()
    else scope.run(create)
    publish('headers', req, { response: http })
    const bytes = Buffer.from(text)
    if (split) {
      for (const byte of bytes) publish('bodyChunkReceived', req, { chunk: Uint8Array.of(byte) })
    } else publish('bodyChunkReceived', req, { chunk: bytes })
    if (duplicate) scope.run(() => publish('create', requestOf()))
    publish('trailers', req)
    return scope.receipt()
  } finally {
    scope.dispose()
    scope.dispose()
    assert.equal(scope.receipt(), undefined)
  }
}

for (const unrelated of [undefined, {}, { provider: 'deepseek' }, { ...options, purpose: 'title' }, { provider: 'deepseek-account-other' }]) {
  assert.equal(createDeepSeekAttemptScope(unrelated), undefined)
}
assert.deepEqual(read(), expected)
for (const end of ['\n', '\r', '\r\n']) {
  assert.deepEqual(read(good.replaceAll('\n', end), { split: true }), expected)
}
assert.deepEqual(read(good.replace(/^event: .+\n/gm, '')), expected)
assert.deepEqual(read(start + delta(11, { input_tokens: 14, cache_read_input_tokens: 26, extra: 'discard' }) + stop),
  { ...expected, inputTokens: 14, outputTokens: 11, cacheReadTokens: 26, totalTokens: 58 })
for (const target of [{ method: 'GET' }, { origin: 'https://api.deepseek.com.example' }, { path: '/v1/messages' }, { path: '/anthropic/v1/messages?x' }]) {
  assert.equal(read(good, { target }), undefined)
}
for (const http of [
  { statusCode: 429, headers }, { statusCode: 200, headers: [] },
  { statusCode: 200, headers: ['content-type', 'application/json'] },
  ...['gzip', 'deflate', 'br', 'zstd'].map(value => ({ statusCode: 200, headers: [...headers, 'Content-Encoding', value] })),
]) assert.equal(read(good, { http }), undefined)
assert.equal(read(good, { duplicate: true }), undefined)
assert.equal(read(good, { unscoped: true }), undefined)
for (const bad of [
  delta(5) + stop, start + stop, start + delta(5), good.slice(0, -1), start + good, good + stop,
  good.replace('"input_tokens":12', '"input_tokens":null'), good.replace('"cache_read_input_tokens":30', '"cache_read_input_tokens":"30"'),
  start + 'event: message_delta\ndata: {}\n\n' + stop, start + frame('error') + delta(5) + stop,
  start + 'data: {bad}\n\n' + delta(5) + stop, start + delta(3) + delta(undefined) + stop,
  start + delta(5, { cache_creation_input_tokens: -2 }) + stop, 'data: ' + ' '.repeat(65536) + '\n\n' + good,
  ...[null, '52', -1, 3.5, 2 ** 53, Number.MAX_SAFE_INTEGER].map(value => start + delta(value) + stop),
]) assert.equal(read(bad), undefined)

// Interleaved socket callbacks may run outside the request's original context.
const scopes = [createDeepSeekAttemptScope(options), createDeepSeekAttemptScope({ provider: 'deepseek-official' })]
const requests = await Promise.all(scopes.map(scope => scope.run(async () => {
  await Promise.resolve()
  const request = requestOf()
  publish('create', request)
  return request
})))
for (const req of requests) {
  publish('headers', req, { response })
  publish('bodyChunkReceived', req, { chunk: Buffer.from(start) })
}
for (const i of [1, 0]) {
  const req = requests[i]
  publish('bodyChunkReceived', req, { chunk: Buffer.from(delta(5 + i) + stop) })
  publish('error', req) // Adapter abort after message_stop may replace trailers.
  assert.deepEqual(scopes[i].receipt(), { ...expected, outputTokens: 5 + i, totalTokens: 54 + i })
  scopes[i].dispose()
}
assert.deepEqual(names.map(name => source(name).hasSubscribers), before)
console.log('DeepSeek failed-attempt numeric receipts passed')
