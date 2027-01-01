// qoder2api-hub 的 GET /accounts?realm=all 返回的是缓存快照。只在
// POST /panel/login 发送面板密码，查询仅携带 X-Panel-Token。
// 不请求 /usage 或触发上游刷新的 /accounts/credits。
export const MAX_QODER_ACCOUNTS = 128
export const MAX_QODER_POOLS = 32

function num(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value)
    if (Number.isFinite(n)) return n
  }
  return null
}

function str(value, max = 160) {
  if (typeof value !== 'string') return ''
  return value.slice(0, max)
}

/** expires_at 可能是 epoch 秒/毫秒或 ISO 字符串，统一成 host 要的字符串。 */
export function qoderResetsAt(value) {
  if (value === null || value === undefined || value === '') return ''
  const n = num(value)
  if (n !== null && n >= 1_000_000_000 && n <= 4_102_444_800) return new Date(n * 1000).toISOString()
  if (n !== null && n >= 1_000_000_000_000 && n <= 4_102_444_800_000) return new Date(n).toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    const iso = new Date(Date.parse(value)).toISOString()
    return iso.slice(0, 19) + 'Z'
  }
  return str(value, 40)
}

const POOL_KIND_LABELS = new Map([['plan', '基础额度'], ['pack', '资源包'], ['sota', 'SOTA']])

function poolLabel(item, kind, index) {
  if (POOL_KIND_LABELS.has(kind)) return POOL_KIND_LABELS.get(kind)
  let label = str(item.name, 40).trim().replace(/\s+credits$/i, '').trim()
  if (label.length > 4) for (let i = 0; i < 2; i++) label = label.replace(/(积分|额度|专属)$/, '').trim()
  return label.slice(0, 12) || `积分包${index}`
}

function available(pool) {
  return pool && typeof pool === 'object' && (!Object.hasOwn(pool, 'available') || pool.available === true)
}

// remain_effective 包含组织共享余额，不能与个人 size/used 搭配，也不能跨账号求和。
function creditCounts(pool) {
  if (!available(pool)) return null
  const limit = num(pool.size)
  const used = num(pool.used)
  const remaining = num(pool.remain)
  if (limit === null || limit <= 0 || used === null && remaining === null) return null
  return {
    creditLimit: limit,
    creditUsed: Math.max(0, used ?? limit - remaining),
    creditRemaining: Math.max(0, remaining ?? limit - used),
  }
}

function creditWindow(id, label, counts, expiresAt) {
  const window = {
    id, label, unit: 'credits', resetsAt: qoderResetsAt(expiresAt), periodHours: null, scope: '',
  }
  if (!counts) return { ...window, reading: '∞' }
  const { creditLimit, creditUsed, creditRemaining } = counts
  return {
    ...window, ...counts,
    reading: `${Math.round(creditRemaining)} / ${Math.round(creditLimit)}`,
    percent: Math.min(100, Math.round(creditUsed / creditLimit * 1000) / 10),
  }
}

function creditBreakdown(credits) {
  const windows = []
  if (!credits || typeof credits !== 'object') return { windows, truncated: false }
  const items = Array.isArray(credits.composition) && credits.composition.length
    ? credits.composition : Array.isArray(credits.packages) ? credits.packages : []
  const labels = new Map()
  let shared = credits.shared
  let total = creditCounts(credits)
  let truncated = false
  let complete = true
  const sum = { creditLimit: 0, creditUsed: 0, creditRemaining: 0 }
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const kind = str(item.kind, 16).trim().toLowerCase()
    // 新版 composition.kind 和旧版 packages.name 均可能重复列出 credits.shared。
    if (kind === 'shared' || item.name === '共享额度' || item.name === '共享额度池') {
      shared ??= item
      continue
    }
    if (!available(item)) continue
    const counts = creditCounts(item)
    if (!counts) {
      if (num(item.size) !== 0) complete = false
      continue
    }
    sum.creditLimit += counts.creditLimit
    sum.creditUsed += counts.creditUsed
    sum.creditRemaining += counts.creditRemaining
    if (windows.length >= MAX_QODER_POOLS) {
      truncated = true
      continue
    }
    const index = windows.length + 1
    const base = poolLabel(item, kind, index)
    const seen = (labels.get(base) || 0) + 1
    labels.set(base, seen)
    const id = `qoder-pool-${POOL_KIND_LABELS.has(kind) ? kind : 'item'}-${index}`
    windows.push(creditWindow(id, seen > 1 ? `${base} ${seen}` : base, counts, item.expires_at))
  }
  // 只有明细时仍可展示个人总额。明细截断仅限制下发数量，求和使用全部有效池。
  if (!total && complete && sum.creditLimit > 0 && Object.values(sum).every(Number.isFinite)
    && (!num(credits.size) || num(credits.size) === sum.creditLimit)) total = sum
  if (total) windows.unshift(creditWindow('qoder-credits', '合计额度', total, credits.expires_at))
  if (available(shared)) {
    const unlimited = shared.unlimited === true || num(shared.size) === -1
    const counts = unlimited ? null : creditCounts(shared)
    if (unlimited || counts) windows.push(creditWindow('qoder-shared', '共享池', counts, shared.expires_at))
  }
  return { windows, truncated }
}

export function qoderWindows(credits) {
  return creditBreakdown(credits).windows
}

/** /accounts → 归一化账号，UID 只用于生成稳定 ID 和脱敏回退名。 */
export function qoderAccountRows(payload) {
  if (!Array.isArray(payload?.accounts)) return null
  const rows = []
  for (const item of payload.accounts) {
    const uid = str(item?.uid, 256).trim()
    const nickname = str(item?.nickname, 160).trim()
    if (!uid && !nickname) continue
    if (rows.length === MAX_QODER_ACCOUNTS) return { rows, truncated: true }
    const enabled = item.enabled !== false
    rows.push({
      uid, nickname, enabled,
      realm: str(item.realm, 16).trim(),
      plan: str(item.plan || item.plan_type, 40).trim(),
      failed: item.creditsRefreshState === 'failed' || Boolean(item.creditsDegraded),
      ...creditBreakdown(enabled ? item.credits : null),
    })
  }
  return { rows, truncated: false }
}
