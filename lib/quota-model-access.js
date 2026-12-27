import { createHash } from 'node:crypto'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { writeCredential } from './credential-write.js'
import { QUOTA_MODEL_CATALOG } from './quota-model-catalog.js'
import { validModelId, validModelRequest, keyFromInput, acceptsKey, officialKeyName } from './quota-model-wire.js'
import { queryAccountTarget, selectedQueryAccount } from './query-accounts.js'
import { secretRefOf, SECRET_TARGETS } from './secret-refs.js'
import { readJsonBounded } from './net.js'

const NS = 'llm-pi-ai'
const protocols = { openai: 'openai-completions', responses: 'openai-responses', anthropic: 'anthropic-messages', gemini: 'google-generative-ai' }
const presets = new Map(QUOTA_MODEL_CATALOG.map(row => [row.id, row]))
const quotaRefs = new Set(SECRET_TARGETS.map(secretRefOf))
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const isAmbient = source => /env/i.test(source ?? '')

// Never infer permission to use a quota credential from the provider label,
// a user-edited URL, a backup, or a "configured" flag from a CLI login.
function accountOf(config, preset, accountId) {
  const source = preset.source === 'codingPlans.volcengine-agent' ? 'codingPlans.volcengine' : preset.source
  if (accountId !== selectedQueryAccount(config, source)) return
  const account = config.queryAccounts?.[source]?.accounts?.find(row => row.id === accountId)
  if (accountId !== 'default' && !account) return
  const suffix = account ? '-cm-' + createHash('sha256').update(accountId).digest('hex').slice(0, 16) : ''
  // Go's native provider supplies a session header and chooses a protocol per
  // model. A second, renamed route cannot preserve this provider behaviour.
  const provider = preset.id === 'opencode-go' ? preset.id : preset.id + suffix
  const ref = preset.shared
    ? queryAccountTarget(config, source + '@' + accountId, secretRefOf)?.ref
    : 'DSH_COST_METER_MODEL_' + officialKeyName(provider)
  if (!ref) return
  return { source, ref, accountId, provider, displayName: preset.name + (account ? ' · ' + account.label : '') }
}

function safeId(id, key, preset) {
  return validModelId(id) && !id.includes(key) && (preset.id !== 'clinepass' || id.startsWith('cline-pass/'))
}

// Discovery runs only for the chosen service. No stored headers, redirects, remote names, prices,
// error bodies or arbitrary endpoints are accepted from either side.
async function discover(preset, key, fetchImpl, signal) {
  const anthropic = preset.protocol === 'anthropic'
  const gemini = preset.protocol === 'gemini'
  const url = preset.id === 'opencode-go' ? 'https://opencode.ai/inference/go/v1/models'
    : preset.baseURL.replace(/\/+$/, '') + (anthropic ? '/v1/models' : '/models')
  const headers = anthropic ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : gemini ? { 'x-goog-api-key': key } : { authorization: 'Bearer ' + key }
  try {
    const response = await fetchImpl(url, { method: 'GET', redirect: 'error', credentials: 'omit',
      headers: { ...headers, accept: 'application/json' }, signal })
    if (!response.ok || response.redirected) {
      await response.body?.cancel?.()
      return { status: [401, 403].includes(response.status) ? 'auth' : 'network' }
    }
    const body = await readJsonBounded(response, 4 * 1024 * 1024, { signal })
    const entries = Array.isArray(body?.data) ? body.data : Array.isArray(body?.models) ? body.models
      : object(body?.models) ? Object.keys(body.models) : []
    const ids = new Set()
    for (const row of entries) {
      if (gemini && (!Array.isArray(row?.supportedGenerationMethods) || !row.supportedGenerationMethods.includes('generateContent'))) continue
      const id = gemini ? row?.name?.replace(/^models\//, '') : typeof row === 'string' ? row : row?.id
      if (safeId(id, key, preset)) ids.add(id)
      if (ids.size >= 1000) break
    }
    return ids.size ? { status: 'found', models: [...ids] } : { status: 'empty' }
  } catch { return { status: 'network' } }
}

function sameRoute(profile, preset, ref) {
  if (profile?.apiKeyEnv !== ref || Object.keys(profile.headers ?? {}).length
    || Object.keys(profile.modelOverrides ?? {}).length || !Array.isArray(profile.models) || !profile.models.length) return false
  if (preset.id === 'opencode-go') return profile.api === undefined && profile.baseURL === undefined
  return (profile.baseURL === preset.baseURL || profile.baseURL === preset.baseURL + '/') && profile.api === protocols[preset.protocol]
}

// An explicit action reads a fresh, redacted settings revision. It is never
// part of the periodic balance refresh. Only append to a compatible explicit
// list. Turning an implicit catalog into a one-model list would hide models.
function readRoute(ctx, preset, account) {
  const settings = ctx.get('settings'), llm = ctx.get('llm')
  if (!settings?.describe || !settings.mutate || settings.writable === false
    || !llm?.listProviders || !llm.listConfigurableProviders) return { status: 'unavailable' }
  const sections = settings.describe({ redactSecrets: true })
  const section = sections.find(row => row.ns === NS)
  if (!section || !Number.isSafeInteger(section.revision) || !object(section.value?.providers)) return { status: 'unavailable' }
  let { provider, ref, displayName } = account
  const specs = llm.listConfigurableProviders()
  const live = llm.listProviders()
  // Respect the exact route created by DSH Models. Never follow arbitrary
  // API key references, import a management token or delete an official key.
  const primary = section.value.providers[provider]
  const conventional = officialKeyName(provider)
  const alternate = provider + '-cm-quick'
  const ownedAlternate = sameRoute(section.value.providers[alternate], preset, ref)
  if (!ownedAlternate && !preset.shared && account.accountId === 'default' && !quotaRefs.has(conventional)
    && sameRoute(primary, preset, conventional)) ref = conventional
  // Built-ins often imply an entire catalog. Leave that and other unrelated
  // routes intact. Never create an alias for Go, which needs native headers.
  if (preset.id !== 'opencode-go' && (ownedAlternate || (primary && !sameRoute(primary, preset, ref))
    || (!primary && live.some(row => row.id === provider))
    || specs.some(row => row.provider === provider && row.settingsNs !== NS))) {
    provider = alternate
    displayName += ' · Quick'
  }
  const active = live.some(row => row.id === provider)
  const spec = specs.find(row => row.provider === provider)
  const owns = spec?.settingsNs === NS && spec.settingsPath?.length === 2
    && spec.settingsPath[0] === 'providers' && spec.settingsPath[1] === provider
  const profile = section.value.providers[provider]
  if (spec && !owns || active && (!profile || !owns) || !profile && (section.user?.providers?.[provider] || section.base?.providers?.[provider])) {
    return { status: 'conflict' }
  }
  if (preset.id === 'opencode-go' && (!owns || spec.declared === true)) return { status: 'unavailable' }
  if (profile && !sameRoute(profile, preset, ref)) return { status: 'conflict' }

  // Refuse to provision a reference that an unrelated, pre-existing route
  // could immediately pick up. Do not infer trust from a hostname suffix.
  for (const [id, row] of Object.entries(section.value.providers)) {
    if (id !== provider && row?.apiKeyEnv === ref && !sameRoute(row, preset, ref)) return { status: 'conflict' }
  }
  for (const row of specs) {
    if (!row.settingsNs || row.settingsNs === NS) continue
    let config = sections.find(section => section.ns === row.settingsNs)?.value
    for (const part of row.settingsPath ?? []) config = config?.[part]
    if (config?.apiKeyEnv === ref && config.baseURL !== preset.baseURL) return { status: 'conflict' }
  }

  const models = section.user?.providers?.[provider]?.models ?? profile?.models ?? []
  if (!Array.isArray(models) || models.some(row => !validModelId(row?.id))
    || models.length > 1000 || profile && models.length !== profile.models.length) return { status: 'conflict' }
  const installed = models.map(row => row.id)
  return {
    installed, provider, ref,
    async append(requested) {
      const fresh = [...new Set(requested)].filter(id => !installed.includes(id))
      if (!fresh.length) return { status: 'connected', added: 0, installed }
      if (models.length + fresh.length > 1000) return { status: 'invalid' }
      const path = ['providers', provider]
      const next = [...models, ...fresh.map(id => ({ id }))]
      const op = profile ? { op: 'set', path: [...path, 'models'], value: next }
        : { op: 'set', path, value: {
          displayName, apiKeyEnv: ref, models: next,
          ...(preset.id === 'opencode-go' ? {} : { baseURL: preset.baseURL, api: protocols[preset.protocol] }),
        } }
      try {
        await settings.mutate(NS, [op], section.revision)
        return { status: 'connected', installed: [...installed, ...fresh], added: fresh.length }
      } catch (error) {
        return { status: ['SETTINGS_CONFLICT', 'settings/conflict'].includes(error?.code) ? 'stale' : 'settings-error' }
      }
    },
  }
}

export function createQuotaModelAccess({ ctx, config, onSaved = () => {},
  active = () => true, fetchImpl = (...args) => fetch(...args) }) {
  return async function access(body) {
    if (!validModelRequest(body)) return { status: 'invalid' }
    const { action, accountId } = body
    const preset = presets.get(body.preset)
    if (!preset) return { status: 'invalid' }
    const account = accountOf(config(), preset, accountId)
    if (!account || !active()) return { status: 'stale' }
    const { ref, provider } = account
    const current = () => active() && accountOf(config(), preset, accountId)?.ref === ref
    const summary = { provider }
    const done = status => ({ ...summary, status })
    const submitted = keyFromInput(body.apiKey, preset)
    if (body.apiKey !== undefined && !acceptsKey(preset, submitted)) return done('invalid-key')
    if (action === 'clear' && preset.shared) return done('invalid')
    if (action === 'save' && !submitted) return done('missing')

    async function run() {
      if (!current()) return done('stale')
      const store = ctx.get('credentials')
      if (!store?.describe || !store.resolve) return done('unavailable')
      let route
      try { route = readRoute(ctx, preset, account) } catch { route = { status: 'unavailable' } }
      const official = route.ref && route.ref !== ref
      const slot = credentialRef(route.ref ?? ref)
      if (route.provider) summary.provider = route.provider
      const describe = async () => {
        const info = await store.describe(slot)
        if (typeof info?.configured !== 'boolean') throw Error('Credential status unavailable')
        summary.configured = info.configured
        summary.credential = !info.configured ? 'none' : isAmbient(info.source) ? 'env' : official ? 'official' : preset.shared ? 'quota' : 'model'
        return info
      }
      const info = await describe()
      if (!current()) return done('stale')
      if (action === 'clear') {
        if (info.writable === false || !store.unset || summary.credential !== 'model') return done('invalid')
        await store.unset(slot)
        await describe()
        return done('cleared')
      }
      if (route.installed) summary.installed = route.installed
      if (action === 'status') return done(route.status ?? 'ready')
      if (submitted && info.configured) return done('exists')
      if (route.status) return done(route.status)
      // Native Go routes have different wire protocols per model. The installed
      // DSH catalog is authoritative, so an unknown ID must not store a key.
      if (preset.id === 'opencode-go' && ['discover', 'connect'].includes(action)) {
        const llm = ctx.get('llm')
        if (llm.discoverModels) {
          let rows
          try { rows = await llm.discoverModels(NS, { provider }) } catch { return done('unavailable') }
          const ids = rows.map(row => row.id).filter(validModelId).slice(0, 1000)
          if (!current()) return done('stale')
          if (action === 'discover') return { ...summary, status: ids.length ? 'found' : 'empty', models: ids }
          if (body.models.some(id => !ids.includes(id))) return done('unsupported')
        }
      }
      const key = submitted ?? (info.configured ? (await store.resolve(slot))?.value : null)
      if (!key) return done('missing')
      if (!acceptsKey(preset, key)) return done('invalid-key')
      if (!current()) return done('stale')
      if (action === 'discover') {
        const result = await discover(preset, key, fetchImpl, AbortSignal.timeout(12000))
        if (!current() || !submitted && (await store.resolve(slot))?.value !== key) return done('stale')
        return { ...summary, ...result }
      }
      if (body.models?.some(id => !safeId(id, key, preset))) return done('invalid')
      if (submitted) {
        if (info.writable === false || !store.set) return done('unavailable')
        await store.set(slot, submitted)
        if ((await store.resolve(slot))?.value !== submitted) return done('store-error')
        summary.stored = true
        summary.configured = true
        summary.credential = official ? 'official' : preset.shared ? 'quota' : 'model'
        if (preset.shared) onSaved(account)
      }
      if (!current()) return done('stale')
      if (action === 'save') return done('saved')
      return { ...summary, ...await route.append(body.models) }
    }
    try {
      // Use the same per-ref queue as the plain credential editor. Discovery
      // never blocks key rotation and discards a stale reply after a rotation.
      return await (['status', 'discover'].includes(action) ? run() : writeCredential(ref, run))
    } catch { return done('store-error') }
  }
}
