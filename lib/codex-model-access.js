// ChatGPT subscriptions use the host's own pi-ai route and OAuth store.
// Never turn a grant, connector login or balance API key into an API route.
import * as credentialsApi from '@deepseek-ai/dsh-credentials'
import { validModelId, validModelRequest } from './quota-model-wire.js'

const ns = 'llm-pi-ai'
const provider = 'openai-codex'
const path = ['providers', provider]
const error = status => ({ status })

export async function codexModelAccess(ctx, body, ready) {
  if (!validModelRequest(body) || body.preset !== provider || body.accountId !== 'default'
    || body.apiKey !== undefined || !['status', 'connect'].includes(body.action)) return error('invalid')
  try {
    if (!ready()) return error('stale')
    const llm = ctx.get('llm'), settings = ctx.get('settings'), credentials = ctx.get('credentials')
    if (!llm?.listConfigurableProviders || !llm.listProviders || !llm.discoverModels || !settings?.describe
      || !credentials?.describeRecord || !credentialsApi.credentialKey) return error('unavailable')
    const native = () => {
      const specs = llm.listConfigurableProviders().filter(item => item.provider === provider)
      const spec = specs[0]
      return specs.length === 1 && spec.declared === false && !spec.error && spec.settingsNs === ns
        && spec.settingsPath?.length === 2 && path.every((part, i) => spec.settingsPath[i] === part)
    }
    // With no base URL or key the native discovery API only reads its installed catalog.
    if (!native()) return error('conflict')
    const rows = await llm.discoverModels(ns, { provider })
    const catalog = [...new Set(rows.map(row => row.id).filter(validModelId))].slice(0, 1000)
    if (!catalog.length) return error('empty')
    const login = await credentials.describeRecord(credentialsApi.credentialKey(ns, provider))
    if (!login?.configured || login.kind !== 'grant' || !ready()) return error('stale')
    if (!native()) return error('conflict')
    const section = settings.describe({ redactSecrets: true }).find(row => row.ns === ns)
    if (!Number.isSafeInteger(section?.revision) || !section.value?.providers) return error('unavailable')
    const profile = section.value.providers[provider]
    // A profile with no explicit list already exposes the entire catalog.
    // Never narrow it or redirect an existing custom provider to a new account.
    if (!profile && (llm.listProviders().some(row => row.id === provider)
      || section.user?.providers?.[provider] || section.base?.providers?.[provider])) return error('conflict')
    if (profile && (profile.apiKeyEnv != null || profile.baseURL != null || profile.api != null
      || Object.keys(profile.headers ?? {}).length || Object.keys(profile.modelOverrides ?? {}).length)) return error('conflict')
    const models = section.user?.providers?.[provider]?.models ?? profile?.models ?? []
    if (!Array.isArray(models) || models.length > 1000 || models.some(row => !validModelId(row?.id))
      || models.length !== (profile?.models?.length ?? 0)) return error('conflict')
    const installed = profile && !models.length ? catalog : models.map(row => row.id)
    const result = { provider, models: catalog, installed, configured: true }
    if (body.action === 'status') return { ...result, status: 'ready' }
    if (body.models.some(id => !catalog.includes(id))) return error('unsupported')
    const add = [...new Set(body.models)].filter(id => !installed.includes(id))
    if (add.length === 0) return { ...result, status: 'connected', added: 0 }
    if (installed.length + add.length > 1000) return error('invalid')
    if (!settings.mutate || settings.writable === false) return error('unavailable')
    const next = [...models, ...add.map(id => ({ id }))]
    const op = profile ? { op: 'set', path: [...path, 'models'], value: next }
      : { op: 'set', path, value: { models: next } }
    try {
      await settings.mutate(ns, [op], section.revision)
      return { ...result, status: 'connected', installed: [...installed, ...add], added: add.length }
    } catch (e) {
      return error(['SETTINGS_CONFLICT', 'settings/conflict'].includes(e?.code) ? 'stale' : 'settings-error')
    }
  } catch { return error('unavailable') }
}
