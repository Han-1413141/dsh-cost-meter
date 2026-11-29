import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { TYPERT } from './typert-registration.js'
import { readLedgerConfigBackup } from './ledger-config-backup.js'
import { installBillionAuto } from './billion-context-auto.js'
import { installNativeSearchBilling } from './native-search-billing.js'
import { registerCostMeterTypert } from './register-typert.js'

// Keep the accounting entry points available while Desktop or Web restores the conversation.
// A real model call starts billing synchronously, even before a client connects.
export function applyGui(ctx, loadCore) {
  let runtime, afterOpen, historyVisible = false, disposed = false, releaseProxy
  const path = join(resolveDshHome(), 'storages', 'cost-meter', 'ledger.json')
  const nativeLedger = { path, account: (...args) => start().ledger.account(...args) }
  const startup = { nativeLedger, afterHistory(schedule) {
    if (historyVisible) schedule()
    else afterOpen = schedule
  } }
  function start() {
    if (disposed) throw new Error('Cost Meter has been unloaded')
    if (!runtime) {
      runtime = loadCore().applyCore(ctx, startup)
      releaseProxy?.()
    }
    return runtime
  }
  const service = Object.fromEntries(TYPERT.invocations.map(({ method }) => [method, (...args) => {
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
  ctx.on('llm/stream', (options, next) => start().billStream(options, next), { global: true })
  installNativeSearchBilling(ctx, nativeLedger)
  registerCostMeterTypert(ctx, TYPERT)
  // An enabled model adapter has to be discoverable before the first user request.
  // Older ledgers without a usable independent config keep the eager provider setup.
  let config, needsProviders
  try {
    config = readLedgerConfigBackup(path)?.config
    needsProviders = config ? config.commandCodeProvider?.enabled === true : existsSync(path)
  } catch { needsProviders = true }
  if (config?.billionContextEnabled !== false) releaseProxy = installBillionAuto(start)
  ctx.provide('costMeter', service)
  if (needsProviders) start()
}
