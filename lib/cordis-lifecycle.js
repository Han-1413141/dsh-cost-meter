// Cordis 4.3.1 marks permanent disposal before the fiber leaves ACTIVE.
// Only legacy settings entries can lack both readiness indicators.
export function isReadyFiber(fiber, allowUnknown = false) {
  if (!fiber || fiber.isDisposed === true || fiber.isLive === false) return false
  if (typeof fiber.isReady === 'boolean') return fiber.isReady
  return fiber.state === 2 || (allowUnknown && fiber.state === undefined)
}
