import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
let fullManifest
function full() {
  return fullManifest ??= require('./typert.host.js').TYPERT
}

// DSH validates the dispatch table at startup. Older gateways read .schema,
// newer ones call create(). Both get the canonical, fully validated Zod codec.
function codec(typeSymbol, read) {
  return { mode: 'strict', typeSymbol, get schema() { return read().schema }, create: () => read().create() }
}

function dispatch() {
  const table = require('./typert-dispatch.json')
  const invocations = table.invocations.map((method, index) => ({
    ...method,
    parameters: method.parameters.map((parameter, position) => ({
      ...parameter,
      codec: codec(parameter.codec, () => full().invocations[index].parameters[position].codec),
      ...(parameter.strictCodec && { strictCodec: codec(parameter.strictCodec, () => full().invocations[index].parameters[position].strictCodec) }),
    })),
    result: codec(method.result, () => full().invocations[index].result),
  }))
  return { ...table, invocations }
}

export const TYPERT = process.features.require_module ? dispatch() : (await import('./typert.host.js')).TYPERT
export default TYPERT
