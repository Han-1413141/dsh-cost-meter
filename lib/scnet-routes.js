import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { readProviderProfileSection, unwrapVolatile } from './host-settings.js'

const CACHE_MS = 15_000
const LOOKUP_MS = 200
const empty = () => ({ plans: new Set(), payg: new Set(), unknown: new Set() })

// Match the original spelling of the path. URL normalization alone accepts
// traversal, backslashes, empty userinfo and empty query/fragment delimiters.
function officialEndpoint(url) {
  const match = typeof url === 'string' && /^https:\/\/api\.scnet\.cn(?::443)?(\/.*)$/i.exec(url)
  return !!match && /^\/api\/llm\/(?:v1|anthropic)\/?$/.test(match[1])
}

// DSH's provider directory already resolves precedence between the dictionary
// and standalone rows. A shadowed dictionary entry must never supply the key.
function configuredRoutes(ctx) {
  const refs = new Map()
  const sections = new Map()
  const section = ns => {
    if (!sections.has(ns)) sections.set(ns, readProviderProfileSection(ctx, ns, true))
    return sections.get(ns)
  }
  const add = (id, profile) => {
    if (!id || typeof id !== 'string' || id.includes(':') || id.includes('/')) return
    if (!officialEndpoint(unwrapVolatile(profile?.baseURL))) return
    const ref = unwrapVolatile(profile.apiKeyEnv)
    refs.set(id, typeof ref === 'string' && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ref) ? ref : null)
  }
  const rows = ctx?.get?.('llm')?.listConfigurableProviders?.()
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const { provider, settingsNs, settingsPath, error } = row ?? {}
      if (error || !settingsNs || !Array.isArray(settingsPath)) continue
      try {
        if (!settingsPath.length) {
          const profile = section(settingsNs)
          if (unwrapVolatile(profile?.provider) === provider) add(provider, profile)
        } else if (settingsPath.length === 2 && settingsPath[0] === 'providers' && settingsPath[1] === provider) {
          const dict = unwrapVolatile(section(settingsNs)?.providers)
          if (dict && Object.hasOwn(dict, provider)) add(provider, unwrapVolatile(dict[provider]))
        }
      } catch { /* An optional settings row may disappear during reload. */ }
    }
  } else {
    // Older hosts without a directory only expose the pi-ai dictionary.
    const dict = unwrapVolatile(section('llm-pi-ai')?.providers)
    for (const [id, profile] of Object.entries(dict ?? {})) add(id, unwrapVolatile(profile))
  }
  return refs
}

async function classify(ctx) {
  const routes = configuredRoutes(ctx)
  const result = empty()
  if (!routes.size) return result
  const refs = new Set(routes.values())
  refs.delete(null)
  // DSH can publish the provider directory while the credential store is
  // still reading its file. Give the store a bounded chance to mount, and
  // never carry this provisional classification past service activation.
  let credentials = ctx.get('credentials')
  if (refs.size) {
    for (const ms of [0, 10, 30, 60]) {
      if (credentials) break
      await new Promise(resolve => setTimeout(resolve, ms))
      credentials = ctx.get('credentials')
    }
    result.waitingForStore = !credentials
  }
  // Resolve only explicitly named references from verified routes. Keep
  // equality comparisons local to this bounded read, never in the cache.
  let timer
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, LOOKUP_MS) })
  const keys = new Map()
  try {
    await Promise.all([...refs].map(async ref => {
      try {
        const lookup = credentials?.resolve(credentialRef(ref))
        const hit = await Promise.race([lookup, deadline])
        if (typeof hit?.value === 'string') keys.set(ref, hit.value.trim())
      } catch { /* Missing or unavailable credentials leave the route unclassified. */ }
    }))
    let planKey
    let ambiguous = false
    for (const [provider, ref] of routes) {
      const key = keys.get(ref)
      if (/^sk-tp-\S+$/.test(key)) {
        planKey ??= key
        if (key !== planKey) ambiguous = true
        result.plans.add(provider)
      } else if (/^sk-(?!tp-)\S+$/.test(key)) result.payg.add(provider)
      else result.unknown.add(provider)
    }
    if (ambiguous) {
      for (const id of result.plans) result.unknown.add(id)
      result.plans.clear()
    }
    return result
  } finally {
    clearTimeout(timer)
    keys.clear()
  }
}

export function createScnetRouteReader(ctx) {
  let pending, cached, expires = 0
  async function read(force = false) {
    if (!pending && (force || !cached || Date.now() >= expires || cached.waitingForStore && ctx.get('credentials'))) {
      const task = classify(ctx).catch(empty)
      pending = task
      task.then(result => {
        if (pending !== task) return
        cached = result
        expires = Date.now() + CACHE_MS
        pending = undefined
      })
    }
    if (pending) {
      const result = await pending
      // An invalidated read must not publish a stale account selection.
      if (result !== cached) return read()
    }
    return { plans: new Set(cached.plans), payg: new Set(cached.payg), unknown: new Set(cached.unknown) }
  }
  return { read, invalidate() { pending = cached = undefined; expires = 0 } }
}
