// A mounted quota surface owns the subscription. Preview cards, collapsed
// wallet entries and other sessions do not poll. Only one surface shows UI.
const viewers = new Map()
let clock

function startForecastClock({ read, notify, interval }) {
  let closed = false, pending = false, due = 0, nextPoll, expiryTimer
  const publish = () => {
    const now = Date.now()
    clearTimeout(expiryTimer)
    const boundaries = [forecast?.deadline, forecast?.expiresAt,
      ...(forecast?.events ?? []).map(e => e.at + 2 * hour)]
    const next = Math.min(...boundaries.filter(time => time > now))
    if (Number.isFinite(next)) expiryTimer = setTimeout(publish, next - now)
    notify()
  }
  const poll = async () => {
    clearTimeout(nextPoll)
    if (closed || document.hidden || pending || !interval) return
    if (due > Date.now()) {
      nextPoll = setTimeout(poll, due - Date.now())
      return
    }
    pending = true
    let value
    try { value = await read() } catch {}
    if (closed) return
    pending = false
    forecast = decodeForecast(value)
    const delay = forecast ? Math.max(60_000, Math.min(interval, forecast.expiresAt - Date.now())) : interval
    due = Date.now() + delay
    publish()
    if (!document.hidden) nextPoll = setTimeout(poll, delay)
  }
  const onVisibility = () => {
    clearTimeout(nextPoll)
    if (!document.hidden) {
      if (!activeForecast(forecast, Date.now())) forecast = null
      publish()
      void poll()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)
  void poll()
  return { interval, read, stop() {
    closed = true
    document.removeEventListener('visibilitychange', onVisibility)
    clearTimeout(nextPoll)
    clearTimeout(expiryTimer)
    forecast = null
  } }
}

// Independent React roots can switch preferences in different commits. Do not
// leave the old 10-minute (or local-only) clock alive across such transitions.
function syncClock() {
  let fastest
  for (const view of viewers.values()) {
    if (!fastest || (view.interval && (!fastest.interval || view.interval < fastest.interval))) fastest = view
  }
  if (clock && clock.read === fastest?.read && clock.interval === fastest?.interval) return
  clock?.stop()
  clock = fastest && startForecastClock(fastest)
}

function watchForecast(read, notify, setOwner, interval) {
  setOwner(!viewers.size)
  viewers.set(setOwner, { read, notify, interval })
  syncClock()
  return () => {
    const owner = viewers.keys().next().value === setOwner
    viewers.delete(setOwner)
    if (owner) viewers.keys().next().value?.(true)
    syncClock()
  }
}

const noticeKey = 'dsh-cost-meter:codex-reset-notices-v1'
let shown = []
function rememberNotice(id) {
  // Only bounded event stamps, never a quota reading, account or source URL.
  try {
    const previous = JSON.parse(window.localStorage.getItem(noticeKey))
    if (Array.isArray(previous)) shown = [...new Set([...shown, ...previous.slice(-24)
      .filter(key => typeof key === 'string' && /^(global|banked|expiry)-(upcoming|reported|announced|local)-\d{1,16}$/.test(key))])]
  } catch {}
  if (shown.includes(id)) return false
  shown = [...shown.slice(-23), id]
  try { window.localStorage.setItem(noticeKey, JSON.stringify(shown)) } catch {}
  return true
}

function monitor(config, api, snap, en, notify) {
  if (config?.codexQuotaEnabled !== true || snap.status !== 'ok' || !api?.readForecast) return null
  const interval = config.codexResetAlerts !== false ? 60_000 : config.codexResetForecast ? 600_000 : 0
  if (!interval && !config.codexResetExpiryAlerts) return null
  return el(ResetMonitor, { config, api, snap, en, notify, interval })
}

function ResetMonitor({ config, api, snap, en, notify, interval }) {
  const [owner, setOwner] = useState(false)
  const [open, setOpen] = useState(null)
  const [editing, setEditing] = useState(false)
  useEffect(() => watchForecast(api.readForecast, notify, setOwner, interval), [api.readForecast, interval, notify])
  const now = Date.now()
  const fresh = !snap.stale && snap.fetchedAt <= now && snap.fetchedAt > now - 10 * 60_000
  const expiry = owner && fresh && config.codexResetExpiryAlerts ? creditInfo(snap, en, now).active[0] : null
  const events = owner ? resetEvents(config, forecast, expiry, now) : []
  const visible = events.find(event => event.id === open?.id)
  const keys = events.map(event => event.id).join(',')
  useEffect(() => {
    if (!owner || document.hidden || editing) return
    // A new global signal takes priority even when an expiry notice was left open.
    const higher = visible ? events.slice(0, events.indexOf(visible)) : events
    const next = higher.find(event => rememberNotice(event.id))
    if (next || !visible) setOpen(next ?? null)
  }, [owner, open, keys, editing, document.hidden])
  if (!owner || (!visible && !editing)) return null
  return el(ResetNotice, { key: open.id, event: visible ?? open, snap, config, api, en,
    settings: editing, setSettings: setEditing, dismiss: () => { setEditing(false); setOpen(null) } })
}

function ResetNotice({ event, snap, config, api, en, dismiss, settings, setSettings }) {
  const text = (zh, english) => en?.text ? en.text(zh, english) : en ? english : zh
  const [busy, error, run] = useCodexAction()
  const [draft, setDraft] = useState({})
  const box = useRef(null)
  const expiry = event.kind === 'expiry'
  const upcoming = event.phase === 'upcoming'
  const banked = event.kind === 'banked'
  const title = expiry ? text('Codex 重置券即将到期', 'Codex reset credit expiring')
    : banked ? text('Codex 发券消息', 'Codex reset credit update')
    : upcoming ? text('Codex 全局重置预告', 'Codex global reset expected')
    : text('Codex 已有全局重置记录', 'Codex global reset reported')
  const time = hongKongTime(event.time, en).replace(/:\d\d HKT$/, ' UTC+8')
  const lead = leadTime(Math.abs(event.time - Date.now()), en)
  const message = expiry ? text('最早一张券将在 ' + lead + ' 后到期。过期不会刷新额度。', 'First credit expires in ' + lead + '. Expiry does not refresh quota.')
    : banked ? upcoming
      ? text('预计在上述时间前发放重置券。发券不会自动恢复额度，请以账户实际到账为准。', 'A grant is expected by this time. Check your account. Receiving a credit does not refill quota.')
      : event.phase === 'announced'
        ? text('有新的发券公告，尚无明确到账时间。发券不会自动恢复额度，请查看账户中的可用次数。', 'A grant was announced without a firm delivery time. Check your account. Receiving a credit does not refill quota.')
        : text('第三方已观察到发券。请查看账户中的可用次数和期限，发券不会自动恢复额度。', 'A grant has been reported. Check availability and expiry. Receiving a credit does not refill quota.')
    : upcoming ? text('距预计截止还有 ' + lead + '，也可能提前。若本账户适用，剩余额度不会累加。', 'Up to ' + lead + ' left. It may happen earlier. Unused quota won’t stack if your account is covered.')
    : text('第三方记录了全局重置，可能分批生效。请先刷新额度核实，避免重复用券。', 'Rollout may be gradual. Refresh your quota and check coverage before using a credit.')
  const info = creditInfo(snap, en)
  const advice = !upcoming && !expiry ? '' : quotaAdvice(snap, info, config, en, Date.now(), upcoming && !banked)
  const remaining = snap.stale ? [] : ['five', 'weekly'].flatMap(key => {
    const used = snap.windows[key]?.percent
    return Number.isFinite(used) ? [shortOf(key) + ' ' + text('剩余 ', 'left ') + Math.round((100 - used) * 10) / 10 + '%'] : []
  })
  const save = patch => run(async () => {
    if (!Object.keys(patch).length) return dismiss()
    const result = await api.updateConfig(patch)
    if (!result?.config || Object.keys(patch).some(key => result.config[key] !== patch[key])) {
      throw new Error(text('设置未保存，请重试。', 'Settings were not saved. Please retry.'))
    }
    dismiss()
  })
  const button = (label, onClick, primary = false) => el('button', {
    type: 'button', className: 'cm-btn' + (primary ? ' primary' : ''), disabled: busy, onClick,
  }, label)
  const toggle = (key, label) => el('label', { className: 'cm-reset-option' },
    el('input', { type: 'checkbox', checked: draft[key] ?? (key === 'codexResetAlerts' ? config[key] !== false : config[key] === true),
      disabled: busy, onChange: e => setDraft({ ...draft, [key]: e.target.checked }) }), label)
  // Non-modal top layer: leave focus and keystrokes in the composer. On older
  // engines the portal and fixed positioning provide the same interaction.
  useEffect(() => {
    const node = box.current
    if (typeof node?.showPopover === 'function' && !node.matches(':popover-open')) {
      node.setAttribute('popover', 'manual')
      try { node.showPopover() } catch { node.removeAttribute('popover') }
    }
  }, [])
  const content = el('section', {
    ref: box, className: 'cm-codex-alert', role: 'dialog', 'aria-label': title, 'data-plugin': 'dsh-cost-meter',
    onKeyDown: e => { if (e.key === 'Escape') { e.stopPropagation(); dismiss() } },
  },
    el('header', null, el('strong', null, settings ? text('Codex 提醒设置', 'Codex alert settings') : title),
      el('button', { type: 'button', className: 'cm-btn', 'aria-label': text('关闭弹窗', 'Dismiss'), onClick: dismiss }, '×')),
    settings ? el(React.Fragment, null,
      toggle('codexResetAlerts', text('全局重置和发券提醒', 'Global reset and grant alerts')),
      toggle('codexResetForecast', text('在额度条显示预告和 24h / 48h 预测', 'Show deadlines and 24h / 48h forecasts')),
      toggle('codexResetExpiryAlerts', text('已知的券到期前 24 小时提醒', 'Alert 24h before a known credit expiry')),
      el('p', { className: 'cm-reset-note' }, text(
        '前两项会在显示 Codex 额度时匿名查询 codex-reset.com。网站可见 IP 和插件标识，收不到账号、凭据或额度。关闭两项即停查。到期提醒仅用本地额度数据。',
        'The first two options query codex-reset.com while quota is displayed. The site sees your IP and plugin identifier, never account details, credentials or quota. Turn both off to stop requests. Expiry alerts are local.')),
      el('p', { className: 'cm-reset-note' }, text('也可前往 设置 → 费用 → 显示 → 侧栏或输入区 → Codex 额度。', 'Also in Settings → Cost → Display → Sidebar or Composer → Codex quota.')),
      el('div', { className: 'cm-reset-actions' }, button(text('返回', 'Back'), () => setSettings(false)),
        button(text('保存设置', 'Save settings'), () => save(draft), true)))
    : el(React.Fragment, null,
      el('div', { role: 'status' },
        el('div', { className: 'cm-reset-time' }, (expiry ? text('到期 ', 'Expires ') : upcoming ? text('预计不晚于 ', 'Expected by ') : text('记录于 ', 'Reported ')) + time),
        el('p', null, message),
        (upcoming || expiry) && el('p', { className: 'cm-reset-balance' }, [...remaining, info.label].filter(Boolean).join(' · ')),
        advice && el('p', { className: 'cm-reset-advice' }, advice)),
      (!expiry || (forecast?.announcement?.strong && forecast.announcement.kind === 'global')) && el('p', { className: 'cm-reset-note' }, sourceLink(en), text(' · 第三方消息，可能延迟或误报，以账户为准。', ' · Unofficial. May be delayed or incorrect. Check your account.')),
      el('div', { className: 'cm-reset-actions' },
        button(text('详细设置', 'Settings'), () => setSettings(true)),
        button(expiry ? text('关闭到期提醒', 'Disable expiry alerts') : text('关闭重置提醒', 'Disable reset alerts'),
          () => save({ [expiry ? 'codexResetExpiryAlerts' : 'codexResetAlerts']: false })),
        button(text('保留提醒', 'Keep alerts'), dismiss, true))),
    error && el('p', { role: 'alert' }, error))
  let portal
  try { portal = require('react-dom')?.createPortal } catch {}
  return portal ? portal(content, document.body) : content
}
