// The standalone plugin and Cost Meter can run together in the same host.
// Only completion signals are shared across bundles. A signal never resolves
// to the result of an operation or its error (which could contain a secret).
const lockId = Symbol.for('dsh-model-connect.credential-writes.v1')
const writes = globalThis[lockId] ??= new Map()

export async function writeCredential(ref, operation) {
  const previous = writes.get(ref)
  let release
  const signal = new Promise(resolve => { release = resolve })
  writes.set(ref, signal)
  try {
    if (previous) await previous
    return await operation()
  } finally {
    release()
    if (writes.get(ref) === signal) writes.delete(ref)
  }
}
