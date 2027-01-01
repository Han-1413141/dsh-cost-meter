// Register per-service wrappers immediately. Global HTTP diagnostics, journals,
// and usage accounting start when the first native search or tool actually runs.
export function watchNativeSearch(ctx, start) {
  let tracker, observedBeforeUse = 0
  const attach = value => {
    tracker = value
    while (observedBeforeUse > 0) {
      tracker.coverage.observe('webObserved')
      observedBeforeUse--
    }
    return tracker
  }
  const active = () => tracker ?? attach(start())
  ctx.on?.('session/event', (session, event) => {
    if (event?.type === 'web/deepseek-search-llm-request') active().monitor.signal(session, event)
    else tracker?.monitor.signal(session, event)
  }, { global: true })
  // Tool-scoped direct APIs have a session, but ordinary model requests in that
  // scope are already handled by TokenMeter and must not be counted here.
  ctx.on?.('tools/execute', (exec, next) => active().monitor.run(next, exec.agent?.session ?? ctx.get?.('agents')?.currentInitiator?.()?.session, true), { global: true })
  const observations = new Map()
  const observe = (service, webCtx = ctx, method = 'search') => {
    if (!service) return
    // Cordis returns a different caller-scoped proxy on every service lookup.
    // Observe the underlying instance once, including isolated web services.
    const web = service[Symbol.for('cordis.original')] ?? service
    let methods = observations.get(web)
    if (methods?.has(method)) return
    const own = Object.getOwnPropertyDescriptor(web, method)
    let descriptor = own, proto = web
    while (!descriptor && (proto = Object.getPrototypeOf(proto))) descriptor = Object.getOwnPropertyDescriptor(proto, method)
    const original = descriptor?.value
    if (typeof original !== 'function' || own?.configurable === false) return
    let live = true
    const wrapped = function (...args) {
      if (!live) return Reflect.apply(original, this, args)
      let session
      try { session = this?.ctx?.get?.('agents')?.currentInitiator?.()?.session ?? webCtx.get?.('agents')?.currentInitiator?.()?.session } catch {}
      // Only text search can use the legacy Messages-based search provider.
      return active().monitor.run(() => Reflect.apply(original, this, args), session, method !== 'search')
    }
    if (!Reflect.defineProperty(web, method, { configurable: true, writable: true, value: wrapped })) return
    if (!methods) observations.set(web, methods = new Map())
    if (tracker) tracker.coverage.observe('webObserved')
    else observedBeforeUse++
    const restore = () => {
      // Another plugin may still delegate to the saved wrapper after unload.
      if (!live) return
      live = false
      methods.delete(method)
      if (!methods.size) observations.delete(web)
      if (Object.getOwnPropertyDescriptor(web, method)?.value !== wrapped) return
      if (own) Object.defineProperty(web, method, own)
      else delete web[method]
    }
    // Cordis removes this effect from the provider when its disposer is called.
    // Either plugin can unload first, so keep the disposer in our own cleanup.
    const dispose = webCtx.effect(() => restore, 'cost-meter: web search observation')
    methods.set(method, typeof dispose === 'function' ? dispose : restore)
  }
  const observeWeb = (service, webCtx) => {
    observe(service, webCtx)
    observe(service, webCtx, 'searchImages')
    observe(service, webCtx, 'fetch')
  }
  ctx.effect(() => () => {
    for (const methods of observations.values()) for (const restore of methods.values()) restore()
    observations.clear()
  }, 'cost-meter: native search hooks')
  // A root injection only resolves the root's web scope. Tool presets and other
  // plugins can own separate instances, loaded before or after this observer.
  ctx.on?.('internal/service', function (name, service) {
    if (name === 'web') observeWeb(service, this)
  }, { global: true })
  for (const runtime of ctx.registry?.values?.() ?? []) {
    for (const fiber of runtime.fibers ?? []) {
      // Cordis 4.0.6 separates provided services from committed injections.
      // Scan the provider's own records so an unrelated dependent cannot own
      // observation cleanup. Earlier hosts keep provisions in fiber.store.
      if (fiber.provisions) {
        for (const provision of fiber.provisions) if (provision.name === 'web') observeWeb(provision.value, provision.ctx)
      } else observeWeb(fiber.store?.web?.value, fiber.ctx)
    }
  }
  ctx.inject(['web'], (webCtx) => {
    observeWeb(webCtx.web, webCtx)
  })
  return attach
}
