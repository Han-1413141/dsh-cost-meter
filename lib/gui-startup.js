import { installStepBilling } from './session-step-billing.js'
import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { readLedgerConfigBackup } from './ledger-config-backup.js'
import { installBillionAuto } from './billion-context-auto.js'
import { watchNativeSearch } from './native-search-hooks.js'
import { registerCostMeterTypert } from './register-typert.js'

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
  function start() {
    if (disposed) throw new Error('Cost Meter has been unloaded')
    if (!runtime) {
      runtime = loadCore().applyCore(ctx, startup)
      attachNative(runtime.nativeSearch)
      releaseProxy?.()
    }
    return runtime
  }
  const service = Object.fromEntries(manifest.invocations.map(({ method }) => [method, (...args) => {
    // The client requests its first local snapshot after DSH has opened the selected history.
    if (method === 'getLocalState' && !historyVisible) {
      historyVisible = true
      afterOpen?.()
      afterOpen = undefined
    }
    return start().service[method](...args)
  }]))
  Object.defineProperty(service, 'registerPriceCalculator', { value: spec => start().service.registerPriceCalculator(spec) })
  Object.defineProperty(service, 'typertRemote', { value: { service, serviceKey: 'costMeter', namespace: 'costMeter' } })
  ctx.effect(() => () => { disposed = true; afterOpen = undefined; releaseProxy?.() }, 'cost-meter: GUI host')
  installStepBilling(ctx, start)
  attachNative = watchNativeSearch(ctx, () => start().nativeSearch)
  registerCostMeterTypert(ctx, manifest)
  let config
  try { config = readLedgerConfigBackup(path)?.config } catch {}
  if (config?.billionContextEnabled !== false) releaseProxy = installBillionAuto(start)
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
