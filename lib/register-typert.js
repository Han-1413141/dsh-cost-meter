export function registerCostMeterTypert(ctx, manifest) {
  ctx.inject(['typert'], typertCtx => {
    const registry = typertCtx.typert
    if (!registry.getPackage('dsh-cost-meter', 'host')) {
      // Developer reloaders attach fiber.entry after registry.plugin() returns.
      // Their apply() runs without an entry, so file-only detection misses RPC.
      if (!ctx.fiber?.entry || ctx.fiber.entry.options.name?.startsWith('file:')) registry.register(manifest)
      return
    }
    // The host caches ./typert until restart. A hot upgrade can load the new
    // service while retaining an older manifest, leaving these endpoints at 404.
    // Add only missing compatibility methods; keep the original owner's lifetime.
    const missing = manifest.invocations.filter(def =>
      ['applyCodexCompatHistory', 'dismissCodexCompat', 'getCodexResetForecast', 'getPiAiCodexQuota', 'getChatgptSubQuota', 'getOpenDesignState', 'commandCodeAuth', 'commandCodeRuntime', 'superGrokAuth'].includes(def.method)
      && !registry.local.get(def.namespace + '/' + def.method))
    if (missing.length) registry.register({
      package: 'dsh-cost-meter-codex-compat', face: 'host', schemas: [],
      model: { services: [], events: [], objects: [] },
      invocations: missing.map(def => ({ ...def, id: 'dsh-cost-meter-codex-compat#costMeter/' + def.method })),
    })
  })
}
