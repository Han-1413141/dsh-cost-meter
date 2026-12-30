// https://modelgo.com/docs/public-api/balance and https://modelgo.ai/docs/public-api/balance
// Both sites issue mgpat_ tokens. Bind each credential to one host, with no cross-site fallback.
import { fetchWithRetry, readJsonBounded } from './net.js'

export const MODELGO_SITES = Object.freeze({
  modelgo: Object.freeze({
    endpoint: 'https://modelgo-web-api.modelgo.ai/api/openapi/v1/user/balance',
    tokenRef: 'MODELGO_ACCESS_TOKEN',
  }),
  'modelgo-cn': Object.freeze({
    endpoint: 'https://modelgo-web-api.modelgo.com/api/openapi/v1/user/balance',
    tokenRef: 'MODELGO_CN_ACCESS_TOKEN',
  }),
})
export const MODELGO_IDS = Object.freeze(Object.keys(MODELGO_SITES))
export const isModelGo = id => Object.hasOwn(MODELGO_SITES, id)
export const isModelGoTokenRef = name => MODELGO_IDS.some(id => MODELGO_SITES[id].tokenRef === name.toUpperCase())

export function validModelGoToken(value) {
  return typeof value === 'string' && /^mgpat_[A-Za-z0-9._~+/-]+=*$/.test(value.trim())
}

export function normalizeModelGoTenantId(value = '') {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) return null
  const id = value.trim()
  if (/^(?:mgpat_|mgk_|sk-)/i.test(id)) return null
  return /^[A-Za-z0-9._:-]{0,128}$/.test(id) ? id : null
}

// Keep decimal strings exact, including small credits and negative balances in arrears.
function amountText(value) {
  if (typeof value !== 'string' && !Number.isFinite(value)) return null
  let amount = String(value)
  // JSON numbers may stringify as 1.2e-7. Expand only the number's own
  // representation, leaving provider decimal strings and their digits intact.
  if (typeof value === 'number' && amount.includes('e')) {
    const [mantissa, exponent] = String(Math.abs(value)).split('e')
    const digits = mantissa.replace('.', '')
    const point = 1 + Number(exponent)
    amount = (value < 0 ? '-' : '') + (point <= 0
      ? '0.' + '0'.repeat(-point) + digits
      : digits.padEnd(point, '0'))
  }
  if (amount.length > 64 || !/^-?\d+(?:\.\d+)?$/.test(amount)) return null
  const [units, fraction = ''] = amount.split('.')
  return units + '.' + fraction.replace(/0+$/, '').padEnd(2, '0')
}

function balanceWindow(payload, tenant, failure) {
  let row = payload
  if (!tenant) {
    const items = payload?.items
    if (!Array.isArray(items)) throw failure('modelGoUnavailable')
    const matches = items.length === 1 ? items : items.filter(item => item?.is_personal === true)
    if (matches.length !== 1) throw failure('modelGoChooseTenant', true)
    row = matches[0]
  } else if (payload?.tenant_id !== tenant) {
    throw failure('modelGoUnavailable')
  }
  // Both fields are already net of reserved funds. Never substitute total or sum tenants.
  const amount = amountText(row?.balance ?? row?.available)
  if (row?.balance_status === 'unavailable' || amount === null || !['USD', 'CNY'].includes(row.currency)) {
    throw failure('modelGoUnavailable')
  }
  return { text: row.currency + ' ' + amount, resetsAt: '' }
}

export async function queryModelGoBalance(token, locale, t, { provider = 'modelgo', tenantId, signal } = {}) {
  const failure = (code, soft = false) => Object.assign(new Error(t(locale, code)), { soft })
  if (!isModelGo(provider)) throw failure('modelGoUnavailable')
  const { endpoint } = MODELGO_SITES[provider]
  if (!validModelGoToken(token)) throw failure('modelGoTokenInvalid', true)
  const tenant = normalizeModelGoTenantId(tenantId)
  if (tenant === null) throw failure('modelGoTenantInvalid', true)
  const headers = { authorization: 'Bearer ' + token.trim(), accept: 'application/json' }
  if (tenant) headers['x-tenant-id'] = tenant
  let response, payload
  try {
    response = await fetchWithRetry(endpoint, {
      method: 'GET', headers, redirect: 'manual', signal,
    }, { timeoutMs: 15000, attempts: 1 })
    if (response.ok) payload = await readJsonBounded(response, 262144, { signal })
    else await response.body?.cancel?.()
  } catch {
    signal?.throwIfAborted()
    throw failure('modelGoUnavailable')
  }
  signal?.throwIfAborted()
  if (response.status === 401) throw failure('modelGoTokenInvalid', true)
  if (response.status === 403) throw failure('modelGoForbidden', true)
  if (response.status === 429) {
    const seconds = Number(response.headers?.get?.('retry-after'))
    const delay = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 86400) : 60
    throw Object.assign(failure('modelGoRateLimited'), { retryAfterUntil: Date.now() + delay * 1000 })
  }
  if (!response.ok) throw failure('modelGoUnavailable')
  return { endpoint, windows: { balance: balanceWindow(payload, tenant, failure) } }
}
