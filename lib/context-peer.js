import { setImmediate } from 'node:timers/promises'

const pending = new WeakMap()

// DSH 0.3 implements listBundles with synchronous manifest reads. Ask only
// for the integration peer, and share overlapping calls from multiple views.
async function inspectContextPeer(ctx) {
  await setImmediate()
  const manager = ctx.get('pluginManager')
  if (typeof manager?.listBundles !== 'function') return { version: '', compatible: false, reason: 'unavailable' }
  const bundles = await manager.listBundles({ names: ['dsh-context'] })
  const peer = bundles.find(row => row.name === 'dsh-context' && row.enabled && !row.error)
  if (!peer) return { version: '', compatible: false, reason: 'missing' }
  const version = typeof peer.version === 'string' ? peer.version : ''
  return { version, compatible: true, reason: 'ready' }
}

export function getContextIntegration(ctx) {
  if (!ctx || typeof ctx.get !== 'function') return Promise.resolve({ version: '', compatible: false, reason: 'unavailable' })
  const existing = pending.get(ctx)
  if (existing) return existing
  const task = inspectContextPeer(ctx)
    .catch(() => ({ version: '', compatible: false, reason: 'unavailable' }))
    .finally(() => pending.delete(ctx))
  pending.set(ctx, task)
  return task
}
