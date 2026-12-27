// Shared with the lazily mounted client. Only presets, never destinations or
// credential references, cross the request boundary.
export const modelActions = ['status', 'save', 'discover', 'connect', 'clear']
export const modelResults = ['ready', 'saved', 'cleared', 'found', 'connected', 'invalid', 'invalid-key',
  'missing', 'exists', 'stale', 'unavailable', 'conflict', 'store-error', 'settings-error', 'auth', 'network', 'empty', 'transport', 'unsupported']
export const modelCredentials = ['quota', 'model', 'official', 'env', 'none']

export const officialKeyName = id => id.replaceAll('-', '_').toUpperCase() + '_API_KEY'

// Accept a single copied key or authorization line. Never interpret curl,
// shell commands, multiline snippets, URL parameters or unrelated env vars.
export function keyFromInput(value, preset) {
  if (typeof value !== 'string') return
  const text = value.trim()
  if (/[\r\n]/.test(text)) return
  const match = /^(?:(?:authorization:\s*)?bearer\s+|x-(?:goog-)?api-key:\s*|((?:[a-z0-9]+_)*api_key)\s*=\s*)(\S+)$/i.exec(text)
  if (match?.[1] && !['API_KEY', officialKeyName(preset.id)].includes(match[1].toUpperCase())) return
  return match ? match[2].replace(/^(["'])(.+)\1$/, '$2') : text
}

export function acceptsKey(preset, value) {
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(value)
    || /^(?:mgpat_|vela_ctrl_|sk-admin-|sk-ant-oat|AKIA|LTAI|ASIA|Bearer[:+]|Cookie:|eyJ[^.]+\.[^.]+\.)/i.test(value)
    || /[;{}"'<>]|=[^=]|:\/\//.test(value)) return false
  if (preset.id === 'kimi-coding' && !value.startsWith('sk-kimi-')) return false
  if (!preset.id.startsWith('kimi-coding') && value.startsWith('sk-kimi-')) return false
  if (value.startsWith('sk-ant-') && preset.id !== 'anthropic') return false
  if (value.startsWith('sk-or-v1-') && preset.id !== 'openrouter') return false
  if (value.startsWith('gsk_') && preset.id !== 'groq') return false
  if (value.startsWith('AIza') && preset.id !== 'google') return false
  if ((preset.id === 'scnet') !== value.startsWith('sk-tp-')) return false
  if ((preset.id === 'bailian-token-plan') !== value.startsWith('sk-sp-')) return false
  if (preset.id.startsWith('xiaomi-token-plan-') !== /^t{1,2}p-/.test(value)) return false
  return true
}

// Keep names such as org/model:free, but reject URLs, traversal and accidental
// pastes of secrets. IDs become public profile data and may later enter a ledger.
export function validModelId(id) {
  return typeof id === 'string' && id.length <= 192
    && /^[a-zA-Z0-9][a-zA-Z0-9._+@:/-]*$/.test(id) && !/\/\/|\.{2}|[/:]$/.test(id)
    && !/(?:^|[/:])(?:sk[-_]|rk-|gsk_|mgpat_|mgsk_|vela_ctrl_|eyJ[A-Za-z0-9_-]{10}|AKIA[A-Z0-9]{12}|AIza|gh[pousr]_|xox[bap]-|(?:t|tt)p-[a-z0-9]{12})/i.test(id)
    && !/(?:^|[/:])[A-Za-z0-9_-]{48,}$/.test(id)
}

export function validModelRequest(body) {
  if (!body || !modelActions.includes(body.action) || typeof body.preset !== 'string'
    || !/^[a-z][a-z0-9-]{0,63}$/.test(body.preset) || typeof body.accountId !== 'string'
    || !/^(?:default|[a-z0-9][a-z0-9-]{7,63})$/.test(body.accountId)
    || Object.keys(body).some(key => !['preset', 'action', 'accountId', 'models', 'apiKey'].includes(key))) return false
  if (body.apiKey !== undefined && (!['save', 'connect', 'discover'].includes(body.action)
    || typeof body.apiKey !== 'string' || body.apiKey.length > 4096)) return false
  return body.action === 'connect'
    ? Array.isArray(body.models) && body.models.length > 0 && body.models.length <= 100 && body.models.every(validModelId)
    : body.models === undefined
}

export function validModelResult(value) {
  const validList = list => list === undefined || Array.isArray(list) && list.length <= 1000 && list.every(validModelId)
  return value && modelResults.includes(value.status)
    && Object.keys(value).every(key => ['status', 'configured', 'credential', 'stored', 'installed', 'models', 'added', 'provider'].includes(key))
    && [value.configured, value.stored].every(item => item === undefined || typeof item === 'boolean')
    && (value.credential === undefined || modelCredentials.includes(value.credential))
    && (value.provider === undefined || typeof value.provider === 'string' && /^[a-z][a-z0-9-]{0,95}$/.test(value.provider))
    && (value.added === undefined || Number.isInteger(value.added) && value.added >= 0 && value.added <= 100)
    && validList(value.models) && validList(value.installed)
}

export function modelDescriptor(pkg, service) {
  const codec = (name, check) => {
    const schema = { parse(value) {
      if (!check(value)) throw Error('Invalid model access data')
      return value
    } }
    return { mode: 'strict', typeSymbol: pkg + '#' + name, schema, create: () => schema }
  }
  return {
    id: pkg + '#' + service + '/quotaModelAccess', service, namespace: service, method: 'quotaModelAccess',
    invocation: { kind: 'direct' },
    parameters: [{ name: 'request', wire: 'request', source: 'json', codec: codec('QuotaModelQuery', validModelRequest) }],
    result: codec('QuotaModelResult', validModelResult),
  }
}
