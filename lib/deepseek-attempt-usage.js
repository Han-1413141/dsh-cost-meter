/**
 * DSH checks tool JSON before yielding its accumulated usage. Observe only the
 * official Messages response in this stream's pull context. Never modify HTTP
 * dispatch, inspect request headers/body or retain response content in a receipt.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { channel } from 'node:diagnostics_channel'

const current = new AsyncLocalStorage()
const requests = new WeakMap()
const MAX_FRAME = 64 * 1024
const MAX_RESPONSE = 16 * 1024 * 1024
const fields = {
  input_tokens: 'inputTokens', output_tokens: 'outputTokens',
  cache_read_input_tokens: 'cacheReadTokens', cache_creation_input_tokens: 'cacheWriteTokens',
}

function isPlainSse(response) {
  if (!Number.isInteger(response?.statusCode) || response.statusCode < 200 || response.statusCode >= 300) return false
  const headers = response.headers
  if (!Array.isArray(headers) || headers.length % 2) return false
  let sse = false
  for (let i = 0; i < headers.length; i += 2) {
    const name = String(headers[i]).toLowerCase()
    if (name === 'content-encoding' && String(headers[i + 1]).trim().toLowerCase() !== 'identity') return false
    if (name === 'content-type') {
      if (sse || String(headers[i + 1]).split(';', 1)[0].trim().toLowerCase() !== 'text/event-stream') return false
      sse = true
    }
  }
  return sse
}

// As in DSH translate(), usage updates are cumulative and cache counts are
// disjoint from input_tokens. Never add a provisional output count to the final one.
function update(usage, wire) {
  if (!wire || typeof wire !== 'object' || Array.isArray(wire)) return false
  for (const [key, target] of Object.entries(fields)) {
    if (!Object.hasOwn(wire, key)) continue
    if (!Number.isSafeInteger(wire[key]) || wire[key] < 0) return false
    usage[target] = wire[key]
  }
  return true
}

function createReader() {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const usage = {}
  let bytes = 0, partial = '', event = '', data = '', skipLF = false
  let started = false, finalOutput = false, result

  function accept(frame) {
    if (!frame || typeof frame.type !== 'string' || (event && event !== frame.type) || result) return false
    switch (frame.type) {
      case 'message_start':
        if (started || !update(usage, frame.message?.usage) || usage.inputTokens === undefined) return false
        started = true
        return true
      case 'message_delta':
        if (!started || !update(usage, frame.usage)) return false
        finalOutput = Object.hasOwn(frame.usage, 'output_tokens')
        return true
      case 'message_stop': {
        if (!started || !finalOutput) return false
        const totalTokens = Object.values(usage).reduce((sum, n) => sum + n, 0)
        if (!Number.isSafeInteger(totalTokens)) return false
        result = { ...usage, totalTokens }
        return true
      }
      case 'error': return false
      default: return true
    }
  }

  function line(value) {
    if (!value) {
      if (data && !accept(JSON.parse(data))) return false
      event = data = ''
    } else if (value.startsWith('event:')) {
      if (event || data) return false
      event = value.slice(6).trim()
    } else if (value.startsWith('data:')) {
      // Named text, reasoning and tool frames never need JSON decoding.
      if (event && event !== 'message_start' && event !== 'message_delta' && event !== 'message_stop') {
        return event !== 'error'
      }
      if (data.length + value.length > MAX_FRAME) return false
      data += (data ? '\n' : '') + value.slice(5)
    }
    return true
  }

  return {
    read(chunk) {
      if (!(chunk instanceof Uint8Array) || (bytes += chunk.byteLength) > MAX_RESPONSE) return false
      const text = decoder.decode(chunk, { stream: true })
      if (!text) return true
      const breaks = /\r\n?|\n/g
      let from = skipLF && text[0] === '\n' ? 1 : 0
      skipLF = text.endsWith('\r')
      breaks.lastIndex = from
      for (let match; (match = breaks.exec(text)); from = breaks.lastIndex) {
        if (partial.length + match.index - from > MAX_FRAME || !line(partial + text.slice(from, match.index))) return false
        partial = ''
      }
      if (partial.length + text.length - from > MAX_FRAME) return false
      partial += text.slice(from)
      return true
    },
    receipt: () => result,
  }
}

function discard(state) {
  state.closed = true
  state.reader = undefined
}

// Only creation is guaranteed to run in the caller's async context. Socket
// callbacks, including those on reused connections, follow the request identity.
function observe(name, message) {
  let state
  try {
    if (name === 'create') {
      state = current.getStore()
      if (!state || state.closed) return
      const request = message.request
      if (request.method !== 'POST' || String(request.origin) !== 'https://api.deepseek.com'
          || request.path !== '/anthropic/v1/messages') return
      if (state.matched) return discard(state)
      state.matched = true
      requests.set(request, state)
      return
    }
    state = requests.get(message.request)
    if (!state || state.closed) return
    if (name === 'headers') {
      if (state.reader || !isPlainSse(message.response)) return discard(state)
      state.reader = createReader()
    } else if (name === 'bodyChunkReceived') {
      if (!state.reader?.read(message.chunk)) discard(state)
    } else if (!state.reader?.receipt()) {
      // A reader may be cancelled by the adapter after a complete message_stop.
      discard(state)
    }
  } catch {
    // A diagnostics callback must never throw into the host.
    if (state) discard(state)
  }
}

const channels = ['create', 'headers', 'bodyChunkReceived', 'error', 'trailers'].map(name => ({
  source: channel('undici:request:' + name), listener: message => observe(name, message),
}))
let active = 0

/** Caller uses the receipt only for INVALID_TOOL_ARGUMENTS without normal usage. */
export function createDeepSeekAttemptScope(options) {
  if (!['deepseek-account', 'deepseek-official'].includes(options?.provider) || options.purpose !== undefined) return
  const state = {}
  if (++active === 1) for (const { source, listener } of channels) source.subscribe(listener)
  let disposed = false
  return {
    run: fn => current.run(state, fn),
    receipt: () => state.reader?.receipt(),
    dispose() {
      if (disposed) return
      disposed = true
      discard(state)
      if (--active === 0) for (const { source, listener } of channels) source.unsubscribe(listener)
    },
  }
}
