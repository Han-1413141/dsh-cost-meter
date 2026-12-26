// Optional dsh-scnet-plan integration. Only read that plugin's public, structured
// get_scnet_plan result. Authentication and refresh policy stay with its owner.
const MAX_AGE = 24 * 60 * 60_000
const TIMEOUT = 8000

function timestamp(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 && value <= 8.64e15 ? value : NaN
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?$/.test(value)) return NaN
  // SCNet can return zone-less dates in Beijing time. The plugin stamps fetchedAt in UTC.
  return Date.parse(value.replace(' ', 'T') + (/(?:Z|[+-]\d\d:\d\d)$/.test(value) ? '' : '+08:00'))
}

export function parseScnetConsole(data, now = Date.now()) {
  if (data?.needsCookie === true || data?.source === 'catalog') return { error: 'login' }
  if (data?.ok !== true || data.stale === true || data.source !== 'console') return { error: 'unavailable' }
  if (!['active', 'exhausted'].includes(data.status)) return { error: 'inactive' }
  const fetchedAt = timestamp(data.fetchedAt)
  if (!(fetchedAt <= now && now - fetchedAt <= MAX_AGE)) return { error: 'unavailable' }
  const start = data.periodStart ? timestamp(data.periodStart) : null
  if (start !== null && !(start <= fetchedAt)) return { error: 'inactive' }
  const resets = [data.resetAt, data.expiresAt].filter(t => t != null && t !== '').map(timestamp)
  if (resets.some(t => !(t > now))) return { error: 'inactive' }
  const { usedCredits: used, totalCredits: total } = data
  if (!Number.isFinite(used) || used < 0 || !Number.isFinite(total) || total <= 0) return { error: 'unavailable' }
  return { used, total, resetAt: resets.length ? Math.min(...resets) : null, fetchedAt }
}

export function scnetConsoleMessage(code, locale) {
  const messages = {
    missing: ['未找到 dsh-scnet-plan 的额度工具，请检查插件是否启用。', 'Enable the quota tool in dsh-scnet-plan.'],
    login: ['请先在 dsh-scnet-plan 中登录超算互联网。', 'Sign in to SCNet in dsh-scnet-plan first.'],
    inactive: ['dsh-scnet-plan 未返回生效中的套餐，请核对账号和有效期。', 'No current plan from dsh-scnet-plan. Check the account and dates.'],
    unavailable: ['暂时无法从 dsh-scnet-plan 读取有效额度。', 'A fresh dsh-scnet-plan reading is unavailable.'],
  }
  return messages[code]?.[locale === 'en' ? 1 : 0] ?? ''
}

async function query(tool, signal) {
  let cancel
  const aborted = new Promise(resolve => {
    cancel = () => resolve(null)
    signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    const result = await Promise.race([tool.execute({}, { signal }), aborted])
    return parseScnetConsole(result)
  } catch {
    return { error: 'unavailable' }
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export function createScnetConsoleReader(ctx) {
  let slot = {}
  function invalidate() {
    slot.controller?.abort()
    slot = {}
  }
  function peek() {
    const now = Date.now()
    return now < slot.until && (!slot.value?.resetAt || now < slot.value.resetAt) ? slot.value : null
  }
  return {
    invalidate, peek,
    async read({ force, localOnly }) {
      let tool
      try { tool = ctx.get?.('tools')?.get?.('get_scnet_plan') } catch { /* No tool registry in this profile. */ }
      if (tool !== slot.tool) { invalidate(); slot.tool = tool }
      if (typeof tool?.execute !== 'function') return { error: 'missing' }
      const fresh = peek()
      if (fresh && (!force || localOnly)) return fresh
      if (localOnly) return null
      if (slot.pending) return slot.pending
      const current = slot
      const now = Date.now()
      const controller = current.controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), TIMEOUT)
      current.pending = query(tool, controller.signal).then(value => {
        if (current !== slot) return null
        current.value = value
        current.until = Math.min(Date.now() + 60_000, (value.fetchedAt ?? now) + MAX_AGE)
        return value
      }).finally(() => { clearTimeout(timer); delete current.pending; delete current.controller })
      return current.pending
    },
  }
}
