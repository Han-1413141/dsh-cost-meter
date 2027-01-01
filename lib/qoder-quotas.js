// qoder2api-hub 网关适配（issue: 支持 qoder 的费用查询）。纯解析模块，
// 不依赖 gateway-quotas.js（脱敏 / 稳定 id 由其调用方完成），与
// magpie-credits.js 的单向依赖模式一致。
//
// 数据源是本地 qoder_proxy（默认 http://127.0.0.1:8790），只读两个端点：
//   GET /usage?realm=all    → 全区域聚合计数（requests / credit / cost_usd / by_model）
//   GET /accounts?realm=all → 账号列表（nickname / realm / enabled / credits 快照）
// 鉴权：面板路由（/usage /accounts）要 POST /panel/login 换会话 token，再以
// X-Panel-Token 下发（见 gateway-quotas.js 的 qoderPanelToken）；凭据即 hub 的
// 面板密码。Authorization: Bearer <password> 仅保留兼容只认 QODER_PROXY_KEYS
// 的旧 hub（新 hub 忽略该头）。绝不调用 /accounts/credits（会触发上游强刷），
// 只用 hub 已缓存的 credits 快照。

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

/**
 * 单账号 credits 快照 → 额度窗口（个人池 + 共享池）。
 * hub 结构：{remain, remain_effective, used, size, usage_pct, expires_at, shared:{...}}
 */
export function qoderWindows(credits) {
  const record = credits && typeof credits === 'object' ? credits : null
  if (!record) return []
  const rows = []
  const pushPool = (pool, id, label) => {
    if (!pool || typeof pool !== 'object') return
    const limit = num(pool.size)
    if (limit === null || limit <= 0) return
    const rawUsed = num(pool.used)
    const remain = num(pool.remain)
    const used = Math.max(0, rawUsed ?? (remain !== null ? Math.max(0, limit - remain) : 0))
    const fallback = Math.max(0, limit - used)
    const remaining = Math.max(0, num(pool.remain_effective ?? pool.remain) ?? fallback)
    // 不用 usage_pct：上游 totalUsagePercentage 量纲不稳定（实测 0.55 与 1.0/100.0
    // 并存），used/limit 才与展示的 creditUsed/creditLimit 自洽。
    const percent = Math.min(100, Math.max(0, (used / limit) * 100))
    rows.push({
      id,
      label,
      unit: 'credits',
      reading: `${Math.round(remaining)} / ${Math.round(limit)}`,
      creditUsed: used,
      creditLimit: limit,
      creditRemaining: remaining,
      percent: Math.round(percent * 10) / 10,
      resetsAt: qoderResetsAt(pool.expires_at),
      periodHours: null,
      scope: '',
    })
  }
  pushPool(record, 'qoder-credits', '额度')
  pushPool(record.shared && typeof record.shared === 'object' ? record.shared : null, 'qoder-shared', '共享池')
  return rows
}

/** /usage 聚合快照 → "网关汇总"行的窗口（请求数 / 消耗积分 / 参考费用）。 */
export function qoderUsageWindows(payload) {
  if (!payload || typeof payload !== 'object') return []
  const windows = []
  const requests = num(payload.requests)
  const credit = num(payload.credit)
  const cost = num(payload.cost_usd)
  if (requests !== null) {
    windows.push({
      id: 'qoder-requests', label: '请求数', unit: '',
      reading: String(Math.round(Math.max(0, requests))),
      resetsAt: '', periodHours: null, scope: '',
    })
  }
  if (credit !== null) {
    windows.push({
      id: 'qoder-credit', label: '累计积分消耗', unit: 'credits',
      reading: String(Math.round(Math.max(0, credit))),
      creditUsed: Math.max(0, credit),
      resetsAt: '', periodHours: null, scope: '',
    })
  }
  if (cost !== null) {
    windows.push({
      id: 'qoder-cost', label: '参考费用', unit: 'usd',
      reading: '$' + Math.max(0, cost).toFixed(2),
      creditUsed: Math.max(0, cost),
      resetsAt: '', periodHours: null, scope: '',
    })
  }
  return windows
}

/** usage 快照里的 since（统计起点）文案，用于汇总行 label。 */
export function qoderUsageSince(payload) {
  return str(payload?.since, 32)
}

/**
 * /accounts 响应 → 归一化账号行（未脱敏，调用方负责 mask）。
 * 返回 null 表示响应形状不合法（没有 accounts 数组）。
 */
export function qoderAccountRows(payload) {
  const list = payload && Array.isArray(payload.accounts) ? payload.accounts : null
  if (!list) return null
  const rows = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const uid = str(item.uid, 64)
    const nickname = str(item.nickname, 80)
    if (!uid && !nickname) continue
    rows.push({
      uid,
      nickname,
      realm: str(item.realm, 12),
      enabled: item.enabled !== false,
      plan: str(item.plan || item.plan_type || '', 40),
      windows: item.enabled === false ? [] : qoderWindows(item.credits),
    })
  }
  return rows
}
