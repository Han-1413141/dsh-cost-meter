import { setImmediate } from 'node:timers/promises'

// Let a sibling commit after the real writer releases its lock and before
// the host can process the IPC acknowledgement. No wall-clock sleeps.
export function delayNextLedgerReply(ledger) {
  const start = ledger.startWrite
  let committed
  const reply = new Promise(resolve => { committed = resolve })
  ledger.startWrite = (payload, receive) => {
    ledger.startWrite = start
    const task = start(payload, committed)
    return {
      wait: () => false,
      promise: task.promise.then(async () => {
        await setImmediate()
        receive(await reply)
      }),
    }
  }
  return reply
}

export async function commitBeforeReply(ledger) {
  if (ledger.backgroundWrite) await ledger.backgroundWrite.promise
  const committed = delayNextLedgerReply(ledger)
  ledger.scheduleWrite()
  void ledger.flushAsync()
  const result = await committed
  if (result.error) throw new Error(result.error.message)
}
