import { readProviderProfileSection, unwrapVolatile } from './host-settings.js'

// A wallet identifies a service, not a model. Never use a model alias, a
// gateway's upstream account list, or the selected model to infer a route.
const services = {
  modelgo: ['modelgo.ai'],
  'modelgo-cn': ['modelgo.com'],
  openrouter: ['openrouter.ai'],
  siliconflow: ['siliconflow.cn', 'siliconflow.com'],
  tokenplus: ['tokenplus.cn'],
}
const array = value => Array.isArray(value) ? value : []
const cleanId = id => typeof id === 'string' && id.length <= 200 && /^[\p{L}\p{N}_.-]+$/u.test(id)
const routeId = id => id.toLowerCase().replace(/^llm-/, '')
const label = value => typeof value === 'string' ? value.trim().toLowerCase() : ''
const modelId = value => typeof value === 'string' && value.trim() && value.length <= 512 && !/[\x00-\x1f]|:\/\/|[?#@]/.test(value)
const subscriptions = new Set(['openai-codex', 'dsh-openai-codex', 'codex', 'codex-chatgpt', 'go', 'zen',
  'opencode-go', 'opencode-go-plus', 'dsh-opencode-go', 'kimi-coding', 'kimi-code', 'supergrok', 'deepseek-account'])
const subscription = id => subscriptions.has(id) || /(?:^|[-_.])(?:subscription|plan)(?:$|[-_.])/.test(id)

function endpoint(value) {
  if (typeof value !== 'string' || value.length > 4096 || !/^https?:\/\//i.test(value) || /[\\\s]/.test(value)) return
  try {
    const url = new URL(value)
    if (url.username || url.password || url.hash) return
    // Do not keep paths, query parameters, or even the original URL.
    const host = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? 'localhost' : url.hostname
    return { host, protocol: url.protocol, port: url.port }
  } catch { /* An invalid endpoint is not evidence for a channel. */ }
}

function enabledSources(config) {
  const sources = []
  for (const [id, domains] of Object.entries(services)) {
    if (config?.codingPlans?.[id]?.enabled !== true) continue
    const names = [id, ...domains]
    if (id === 'siliconflow') names.push('硅基流动')
    sources.push({ key: 'plan:' + id, names, domains })
  }
  array(config?.customBalances).forEach((entry, index) => {
    if (entry?.enabled !== true) return
    sources.push({ key: 'custom:' + index, channels: array(entry.channels), names: [label(entry.label), label(entry.labelEn)].filter(Boolean),
      endpoints: [endpoint(entry.request?.url), endpoint(entry.dashboardUrl)].filter(Boolean) })
  })
  for (const source of array(config?.gatewayQuotas?.sources ?? config?.gatewayQuotas)) {
    if (source?.enabled !== true || !cleanId(source.id) || !['cliproxyapi', 'magpie', 'antigravity-manager'].includes(source.type ?? 'cliproxyapi')) continue
    sources.push({ key: 'gateway:' + source.id, names: [label(source.id), label(source.label)],
      endpoints: [endpoint(source.baseURL)].filter(Boolean) })
  }
  return sources
}

function providerDirectory(ctx, llm, config, sources) {
  let live, configurable
  try { live = llm?.listProviders?.() } catch {}
  try { configurable = llm?.listConfigurableProviders?.() } catch {}
  const onlyBound = sources.every(source => source.channels?.length)
  const bound = new Set(sources.flatMap(source => source.channels ?? []).filter(cleanId).map(routeId))
  const profiles = new Map(array(configurable).filter(row => row?.provider).map(row => [row.provider, row]))
  const sections = new Map(), providers = new Map()
  for (const row of array(live)) {
    const id = row?.id
    if (!cleanId(id) || subscription(routeId(id)) || config?.planBilling?.providers?.[id] === 'plan') continue
    if (onlyBound && !bound.has(routeId(id))) continue
    const spec = profiles.get(id)
    let baseURL, models
    try {
      // Pi-ai supports both a providers dictionary and independent adapter rows.
      // Skip settings.describe(), which can synchronously reload every plugin.
      const ns = spec?.settingsNs
      if (ns && Array.isArray(spec.settingsPath)) {
        if (!sections.has(ns)) sections.set(ns, readProviderProfileSection(ctx, ns))
        let node = sections.get(ns)
        for (const part of spec.settingsPath) {
          node = node && Object.hasOwn(node, part) ? unwrapVolatile(node[part]) : undefined
        }
        baseURL = unwrapVolatile(node?.baseURL)
        models = unwrapVolatile(node?.models)
      }
    } catch { /* Older adapters may only expose a name. */ }
    const address = baseURL || spec?.defaultBaseURL
    providers.set(id, { id, name: label(row.name || spec?.displayName), address: endpoint(address), configured: !!address, models })
  }
  return [...providers.values()]
}

function match(source, providers) {
  if (source.channels?.length) {
    const ids = new Set(source.channels.filter(cleanId).map(routeId))
    return providers.filter(row => ids.has(routeId(row.id)))
  }
  const named = row => source.names.includes(routeId(row.id)) || (row.name && source.names.includes(row.name))
  if (source.domains) {
    const matches = providers.filter(({ address }) => address?.protocol === 'https:' && !address.port
      && source.domains.some(domain => address.host === domain || address.host.endsWith('.' + domain)))
    if (matches.length) return matches
  } else {
    for (const target of source.endpoints) {
      const matches = providers.filter(({ address }) => address?.host === target.host
        && address.port === target.port && address.protocol === target.protocol)
      if (matches.length) {
        const exact = matches.filter(named)
        return exact.length ? exact : matches
      }
    }
  }
  // A display name cannot override a conflicting endpoint (including another port).
  return providers.filter(row => named(row) && (!row.configured || source.endpoints?.length === 0))
}

export function quotaPriceRoutes(ctx, config) {
  const routes = {}, sources = enabledSources(config)
  if (!sources.length) return { routes }
  let llm
  try { llm = ctx?.get?.('llm') } catch {}
  const providers = providerDirectory(ctx, llm, config, sources)
  const priceModels = new Set()
  for (const source of sources) {
    const matched = match(source, providers)
    if (!matched.length) continue
    routes[source.key] = matched.map(row => row.id)
    // Declared models are available before the first call. Never trigger network discovery.
    for (const row of matched) for (const item of array(row.models).slice(0, 128)) {
      if (priceModels.size >= 512) break
      const id = unwrapVolatile(unwrapVolatile(item)?.id)
      if (modelId(id)) priceModels.add(row.id + ':' + id)
    }
  }
  const result = priceModels.size ? { routes, priceModels: [...priceModels] } : { routes }
  try {
    const current = ctx?.get?.('agentDefaultModel')?.currentSelection?.()
    if (cleanId(current?.provider) && modelId(current.model)) {
      result.selection = { provider: current.provider, model: current.model }
    }
  } catch { /* No default selection in older hosts. */ }
  return result
}
