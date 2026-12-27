import { installStepBilling } from './session-step-billing.js'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { readLedgerConfigBackup } from './ledger-config-backup.js'
import { hasBillionPeer } from './billion-context-peer.js'
import { installBillionAuto } from './billion-context-auto.js'
import { watchNativeSearch } from './native-search-hooks.js'
import { registerCostMeterTypert } from './register-typert.js'
import { getContextIntegration } from './context-peer.js'

// Keep the accounting entry points available while Desktop or Web restores the conversation.
// A real model call starts billing synchronously, even before a client connects.
export function applyGui(ctx, loadCore, manifest) {
  let runtime, afterOpen, historyVisible = false, disposed = false, releaseProxy
  const path = join(resolveDshHome(), 'storages', 'cost-meter', 'ledger.json')
  let attachNative
  const startup = { get historyVisible() { return historyVisible }, afterHistory(schedule) {
    if (historyVisible) schedule()
    else afterOpen = schedule
  } }
  function start(tryOpen = false) {
    if (disposed) throw new Error('Cost Meter has been unloaded')
    if (!runtime) {
      runtime = loadCore().applyCore(ctx, startup, tryOpen === true)
      if (!runtime) return null
      attachNative(runtime.nativeSearch)
      releaseProxy?.()
    }
    return runtime
  }
  // Only the GUI RPCs may wait. Stream hooks still start synchronously so a
  // billable event arriving before the first snapshot is never dropped.
  let waiting
  async function waitForLedger() {
    const deadline = Date.now() + 5000
    // Share a nonblocking Windows PID check only within this batch of retries.
    if (process.platform === 'win32') startup.lockProbe = {}
    do {
      await delay(50)
      const ready = start(true)
      if (ready) return ready
    } while (Date.now() < deadline)
    throw Object.assign(new Error('Ledger is busy; retry the request. Check $DSH_HOME/storages/cost-meter/ledger.json.lock on the host. '
      + 'Only move the lock directory after stopping all writers and confirming the owner is gone.'), { code: 'EBUSY' })
  }
  const service = Object.fromEntries(manifest.invocations.map(({ method }) => [method, (...args) => {
    // A slot/visibility check can run before the first conversation is open.
    // It needs neither the billing runtime nor the synchronous ledger lock.
    if (method === 'getContextIntegration' && !disposed) return getContextIntegration(ctx)
    // The client requests its first local snapshot after DSH has opened the selected history.
    if (method === 'getLocalState' && !historyVisible) {
      historyVisible = true
      afterOpen?.()
      afterOpen = undefined
    }
    const ready = waiting ? null : start(true)
    if (ready) return ready.service[method](...args)
    waiting ??= waitForLedger().finally(() => { waiting = undefined; startup.lockProbe = undefined })
    return waiting.then(core => core.service[method](...args))
  }]))
  Object.defineProperty(service, 'registerPriceCalculator', { value: spec => start().service.registerPriceCalculator(spec) })
  Object.defineProperty(service, 'typertRemote', { value: { service, serviceKey: 'costMeter', namespace: 'costMeter' } })
  ctx.effect(() => () => { disposed = true; afterOpen = undefined; releaseProxy?.() }, 'cost-meter: GUI host')
  installStepBilling(ctx, start)
  attachNative = watchNativeSearch(ctx, () => start().nativeSearch)
  registerCostMeterTypert(ctx, manifest)
  let config
  try { config = readLedgerConfigBackup(path)?.config } catch {}
  if (config?.billionContextEnabled !== false) {
    const syncProxy = () => {
      if (disposed || runtime) return
      if (hasBillionPeer(ctx)) releaseProxy ??= installBillionAuto(start)
      else {
        releaseProxy?.()
        releaseProxy = undefined
      }
    }
    syncProxy()
    ctx.on('plugin-manager/changed', syncProxy)
  }
  if (config?.commandCodeProvider?.enabled) {
    // The configured adapter only needs settings. Its registration can race with
    // the first billable request, so whichever path gets there first owns it.
    let provider, liveLedger
    startup.useCommandCodeLedger = ledger => { liveLedger = ledger; return provider }
    void import(new URL('./commandcode-provider.js', import.meta.url).href).then(({ installCommandCodeProvider }) => {
      if (!disposed && !liveLedger) provider = installCommandCodeProvider(ctx, { get config() { return liveLedger?.config ?? config } })
    }).catch(error => { if (!disposed) console.warn('[dsh-cost-meter] Command Code:', error.message) })
  }
  ctx.provide('costMeter', service)
}
