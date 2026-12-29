/** Codex subscription compatibility (spec contract E): one-time prompt + settings panel.
 *  Loaded on demand as `client.codex.js` so the always-loaded client.js stays under the
 *  DSH STORE 256 KiB per-file bound. Text lives here as local zh/en pairs instead of the
 *  main bundle MESSAGES table (the main table would be billed against client.js). */
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.codex.js',
  factory: (require, defineStyles) => {
    const uiMode = locale => locale?.text ? locale : locale === 'en'
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    function stylesheetText() {
      let text = '.cm-codex-compat-dialog{width:min(560px,94vw)}.cm-codex-compat{display:flex;flex-direction:column;gap:8px;font-size:13px}.cm-codex-compat :is(h3,p){margin:0}.cm-codex-compat h3{font-size:14px;font-weight:600}'
      // dsh-pocket 手机端适配(task-10):弹窗铺满窄屏、安全区内边距;桌面端规则不变。
      text += '@media (max-width:1023px){.cm-codex-compat-dialog{width:calc(100vw - 32px)}.cm-codex-compat{padding:0 2px}}body[data-dsh-pocket-layout="mobile"] .cm-codex-compat-dialog{width:calc(100vw - 32px)}'
      text += '.cm-footer-stack.compact .cm-mm-row.cm-codex-timeline{flex-wrap:wrap;gap:3px 6px;min-width:0;grid-column:1/-1;font-variant-numeric:tabular-nums}'
      text += '.cm-codex-timeline .cm-codex-elapsed{font-size:11px;color:var(--dsw-alias-label-tertiary)}.cm-codex-timeline .cm-bbox-pct{margin-left:auto}'
      text += '.cm-footer-stack.compact .cm-mm-row.cm-codex-timeline .cm-bbox-bar{flex:0 0 100%;position:relative;overflow:visible;background:var(--dsw-alias-border-l1);height:5px;margin:0 0 2px}'
      text += '.cm-codex-timeline .cm-bbox-fill{position:absolute;top:0}.cm-codex-tick{position:absolute;top:-2px;bottom:-2px;width:2px;transform:translateX(-50%);border-radius:2px;background:var(--dsw-alias-label-primary);box-shadow:0 0 0 1px var(--dsw-alias-bg-layer-1)}'
      text += '.cm-codex-credits{font-size:11px;white-space:nowrap;grid-column:1/-1}.cm-codex-timeline .cm-codex-elapsed{white-space:normal;min-width:0}'
      text += '.cm-mm-row .cm-bbox-bar:has(>.cm-forecast-marker){position:relative;overflow:visible}'
      text += '.cm-forecast-marker{position:absolute;top:50%;transform:translate(-50%,-50%);display:grid;place-items:center;width:12px;height:10px;z-index:1;cursor:pointer}.cm-forecast-marker:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:1px}'
      return text + 'RESET_ALERT_STYLES'
    }
    const sheet = defineStyles?.(stylesheetText)
    const React = require('react')
    const { createElement: el, useState, useEffect, useRef } = React
    /* SUBSCRIPTIONS_QUOTA_SOURCE */
    const readSubsCodex = typeof readSubscriptionsCodexQuota === 'function' ? readSubscriptionsCodexQuota : async () => null

    // Cancel unused error bodies so keep-alive responses do not hold pipe descriptors until GC.
    async function discardBody(response) {
      try {
        if (typeof response?.body?.cancel === 'function') await response.body.cancel()
        else if (typeof response?.text === 'function') await response.text()
      } catch {}
    }

    // Fetch dsh-codex-connect auth status and release non-2xx bodies before parsing.
    async function readConnectStatus(path, parseStatus) {
      const response = await fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
      if (!response.ok) { await discardBody(response); return null }
      return parseStatus(await response.json())
    }

    // Read quota through the signed-in plugin; only window facts leave this helper.
    async function readChatgptQuota(force = false, meta = {}) {
      try {
        const response = await fetch('/api/dsh-chatgpt-subscription/' + (force ? 'quota/refresh' : 'status'), {
          credentials: 'same-origin', signal: AbortSignal.timeout(8000),
          headers: { accept: 'application/json', ...(force ? { 'content-type': 'application/json' } : {}) },
          ...(force ? { method: 'POST', body: '{}' } : {}),
        })
        if (!response.ok) { await discardBody(response); return null }
        const result = await response.json()
        if (result?.ok !== true) return null
        const quota = force ? result.value : result.value?.quota
        if ((!force && result.value?.authenticated !== true) || !['ready', 'stale'].includes(quota?.state)) return null
        const bucket = Array.isArray(quota.buckets) ? quota.buckets.find(row => row?.id === 'codex') : null
        if (!Array.isArray(bucket?.windows)) return null
        meta.stale = quota.state === 'stale'
        const out = {}
        for (const window of bucket.windows) {
          const key = window?.windowDurationMins === 300 ? 'five' : window?.windowDurationMins === 10080 ? 'weekly' : null
          const used = window?.usedPercent
          if (!key || typeof used !== 'number' || !Number.isFinite(used) || used < 0 || used > 100) continue
          const reset = new Date(typeof window.resetsAt === 'number' && window.resetsAt > 0 ? window.resetsAt * 1000 : NaN)
          out[key] = { percent: Math.round(used * 10) / 10, resetsAt: Number.isFinite(reset.getTime()) ? reset.toISOString() : '' }
        }
        return out
      } catch { return null }
    }

    // This similarly named plugin exposes binding status, not a quota HTTP route.
    // Confirm its active binding before asking our host for sanitized quota facts.
    async function readChatgptSubQuota(readQuota) {
      try {
        const response = await fetch('/_dsh/dsh-chatgpt-sub/getCodexBridgeStatus', {
          credentials: 'same-origin', redirect: 'error', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000),
        })
        if (!response.ok) { await discardBody(response); return null }
        const status = await response.json()
        if (status?.ok !== true || status.bound !== true || status.routeConfigured !== true) return null
        const result = await readQuota?.()
        return result?.ok === true ? result.value : null
      } catch { return null }
    }

    // Dialog geometry/head/body are reused from the always-loaded .cm-stat-dialog rules;
    // the chunk narrows the width itself (chunk bytes are not billed against client.js).
    const DIALOG_CLASS = 'cm-stat-dialog cm-codex-compat-dialog'
    if (typeof document !== 'undefined') {
      const style = document.createElement('style')
      if (!sheet?.managed) {
        style.textContent = stylesheetText()
        document.head.appendChild(style)
        sheet?.track(style)
      }
    }

    // Keep dismissal independent of the host, including during a pending write.
    const DISMISSED_KEY = 'dsh-cost-meter:codex-compat-prompt-dismissed'
    const dismissalListeners = new Set()
    let dismissed = false
    function wasDismissed() {
      if (dismissed) return true
      try { return window.localStorage.getItem(DISMISSED_KEY) === '1' } catch (_) { return false }
    }
    function rememberDismissal() {
      dismissed = true
      try { window.localStorage.setItem(DISMISSED_KEY, '1') } catch (_) { /* Closing works without browser storage. */ }
      for (const update of dismissalListeners) update(true)
    }

    // Pending/error state belongs to reclassification, never to closing the dialog.
    function useCodexAction() {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const pending = useRef(false)
      const run = action => {
        if (pending.current) return
        pending.current = true
        setBusy(true)
        setError(null)
        Promise.resolve().then(action).catch(failure => setError(failure?.message ?? String(failure)))
          .finally(() => { pending.current = false; setBusy(false) })
      }
      return [busy, error, run]
    }

    // One-time prompt: mounted in sidebar.footer.action, gated by state.codexCompat.promptDue.
    // × / Keep status quo / ESC all persist promptDismissed; only the primary button
    // reclassifies the historical baseline, so a maybe-later answer never rewrites the ledger.
    function CodexCompatPrompt(props) {
      const state = props.state
      const compat = state?.codexCompat
      const api = props.api
      const en = uiMode(props.locale)
      const text = (zh, english) => uiText(en, zh, english)
      const dialog = useRef(null)
      const [busy, error, run] = useCodexAction()
      const [closed, setClosed] = useState(wasDismissed)
      const show = compat?.enabled === true && compat?.promptDue === true && !closed
      useEffect(() => {
        dismissalListeners.add(setClosed)
        return () => dismissalListeners.delete(setClosed)
      }, [])
      // Native modal: browser owns backdrop/focus; ESC is routed to onCancel.
      useEffect(() => {
        if (show && dialog.current && !dialog.current.open) dialog.current.showModal()
      }, [show])
      if (!show) return null
      const usage = compat.usage ?? {}
      const dismiss = () => {
        dialog.current?.close()
        setClosed(true)
        rememberDismissal()
        // A failed or missing RPC must not keep the modal open or show it again.
        Promise.resolve().then(() => api.dismissCodexCompat()).catch(() => {})
      }
      return el('dialog', {
        ref: dialog,
        className: DIALOG_CLASS,
        'aria-label': text('兼容修复', 'Compatibility fix'),
        onCancel: event => { event.preventDefault(); dismiss() },
      },
        el('header', { className: 'cm-stat-dialog-head' },
          text('兼容修复', 'Compatibility fix'),
          el('button', { type: 'button', className: 'cm-btn', 'aria-label': text('关闭', 'Close'), onClick: dismiss }, '×')),
        el('div', { className: 'cm-stat-dialog-body' },
          el('p', null, text(
            '检测到 dsh-codex-subscription {version}。Codex 订阅用量不计入 API 费用；为兼容本插件，新产生的 Codex 用量已自动归类为 Plan。是否将历史 codex 类模型的计费统一归类为 Plan（订阅额度，不计入 API 费用）？',
            'Detected dsh-codex-subscription {version}. Codex subscription usage is not billed as API usage; for compatibility this plugin now defaults new Codex usage to Plan. Reclassify the billing of historical codex-class models as Plan (subscription quota, excluded from API usage)?',
          ).replace('{version}', 'v' + (compat.version ?? ''))),
          usage.calls > 0
            ? el('p', { className: 'cm-note' }, text('历史 Codex 用量：{calls} 次调用 · {cost} · {days} 天', 'Historical Codex usage: {calls} calls · {cost} · {days} days')
              .replace('{calls}', usage.calls).replace('{cost}', '$' + Number(usage.cost ?? 0).toFixed(2)).replace('{days}', usage.days))
            : null,
          error
            ? el('div', { className: 'cm-msg err' }, text('失败：', 'Failed: ') + error)
            : null,
          el('div', { className: 'cm-buttons' },
            el('button', { type: 'button', className: 'cm-btn', onClick: dismiss }, text('保持现状', 'Keep status quo')),
            el('button', { type: 'button', className: 'cm-btn primary', disabled: busy, onClick: () => run(api.applyCodexCompatHistory) }, text('统一归类为 Plan', 'Reclassify as Plan'))),
          el('p', { className: 'cm-note' }, text('之后可在 设置 → 费用 → Codex 订阅兼容 中处理。', 'You can change this later in Settings → Cost → Codex subscription compatibility.'))))
    }

    // Settings panel: read-only echo of the contract C fields, no client-side recompute.
    function CodexCompatPanel(props) {
      const state = props.state
      const compat = state?.codexCompat
      const [busy, error, run] = useCodexAction()
      // Legacy hosts have no codexCompat; CostSection hides the tab, this guard is a backstop.
      if (compat?.installed !== true || compat?.enabled !== true) return null
      const api = props.api
      const t = props.t
      const en = uiMode(props.locale)
      const text = (zh, english) => uiText(en, zh, english)
      const usage = compat.usage ?? {}
      const applied = compat.historyAppliedAt > 0
      const planClass = compat.planClass === 'plan' ? t('billingClassPlan') : compat.planClass === 'api' ? t('billingClassApi') : t('billingClassAuto')
      return el('div', { className: 'cm-codex-compat' },
        el('h3', null, text('Codex 订阅兼容', 'Codex subscription compatibility')),
        el('p', null, text('检测版本：{version}', 'Detected version: {version}').replace('{version}', 'v' + (compat.version ?? ''))),
        el('p', null, text('当前计费方式：{planClass}', 'Current billing class: {planClass}').replace('{planClass}', planClass)),
        el('p', null, text('历史用量：{calls} 次调用 · {cost} · {tokens} tokens · {days} 天', 'Historical usage: {calls} calls · {cost} · {tokens} tokens · {days} days')
          .replace('{calls}', usage.calls).replace('{cost}', '$' + Number(usage.cost ?? 0).toFixed(2))
          .replace('{tokens}', Number(usage.tokens ?? 0).toLocaleString(en ? 'en-US' : 'zh-CN')).replace('{days}', usage.days)),
        error ? el('div', { className: 'cm-msg err', role: 'alert' }, text('失败：', 'Failed: ') + error) : null,
        applied
          ? el('p', { className: 'cm-note' }, text('已归类于 {time}', 'Reclassified at {time}').replace('{time}', new Date(compat.historyAppliedAt).toLocaleString()))
          : el('p', null, text('历史用量未归类。', 'Historical usage is not reclassified yet.')),
        !applied && usage.providers?.length
          ? el('p', { className: 'cm-note' }, text('来源：{providers}', 'Sources: {providers}').replace('{providers}', usage.providers.join(', ')))
          : null,
        applied
          ? null
          : el('div', { className: 'cm-buttons' },
            el('button', { type: 'button', className: 'cm-btn primary', disabled: busy, onClick: () => run(api.applyCodexCompatHistory) }, text('统一归类为 Plan', 'Reclassify as Plan'))),
        // Dismissed before applying: keep a note that applying remains available anytime.
        !applied && compat.promptDismissed === true
          ? el('p', { className: 'cm-note' }, text('此前选择保持现状，可随时统一归类。', 'You chose Keep status quo earlier; you can reclassify anytime.'))
          : null)
    }

    const hour = 3600000
    const durationOf = key => (key === 'five' ? 5 : 168) * hour
    const shortOf = key => key === 'five' ? '5h' : '7d'
    const tones = {
      ok: 'var(--dsw-alias-state-business-primary,#4d6bfe)',
      warn: 'var(--dsw-alias-state-warn-primary,#c58a12)',
      over: 'var(--dsw-alias-state-error-primary,#d84a4a)',
    }
    const urgency = ms => ms < hour ? 'over' : ms < 24 * hour ? 'warn' : 'ok'
    const position = (instant, end, duration) => Math.max(0, Math.min(100, (1 - (end - instant) / duration) * 100))
    const formatters = new Map()
    function hongKongTime(ms, en) {
      const locale = en ? 'en-HK' : 'zh-CN'
      if (!formatters.has(locale)) formatters.set(locale, new Intl.DateTimeFormat(locale, {
        timeZone: 'Asia/Hong_Kong', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
      }))
      const { year, month, day, hour, minute, second } = Object.fromEntries(
        formatters.get(locale).formatToParts(ms).map(part => [part.type, part.value]))
      return year + '-' + month + '-' + day + ' ' + hour + ':' + minute + ':' + second + ' HKT'
    }

    function leadTime(ms, en) {
      const seconds = Math.ceil(ms / 1000)
      const values = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
      const units = [uiText(en, '天', 'd'), uiText(en, '小时', 'h'), uiText(en, '分', 'm'), uiText(en, '秒', 's')]
      return values.map((n, i) => n ? n + units[i] : '').filter(Boolean).slice(0, 2).join(en ? ' ' : '')
    }

    // Only future boundaries from the published response can trigger a refresh.
    // A remount may find one already passed while the card and strip were hidden.
    const timers = new WeakMap()
    const windowCooldowns = new WeakMap()
    function watchQuota(cache, fetchQuota) {
      if (typeof recordQuotaPace === 'function') recordQuotaPace(cache)
      if (timers.has(cache)) {
        clearTimeout(timers.get(cache))
        timers.delete(cache)
      }
      if (cache.status === 'idle') windowCooldowns.delete(cache)
      if (!cache.listeners.length || cache.status !== 'ok' || cache.inFlight) return
      const { request, source, windows, resetCredits, fetchedAt } = cache
      // Repeated relative deadlines can stay just one second away on every read.
      // Throttle that window alone, never a separate credit expiry or a manual read.
      let cooldown = windowCooldowns.get(cache)
      if (!cooldown || cooldown.source !== source) {
        cooldown = { source }
        windowCooldowns.set(cache, cooldown)
      }
      const deadlines = Object.entries(windows).map(([key, win]) => [key, Date.parse(win.resetsAt)])
      let next = Infinity
      for (const [key, end] of deadlines) {
        if (end > fetchedAt) next = Math.min(next, Math.max(end, cooldown[key] ?? 0))
      }
      for (const end of resetCredits?.expiresAt ?? []) {
        if (end > fetchedAt && end < next) next = end
      }
      const delay = next - Date.now()
      // The normal five-minute polling cycle will reschedule distant boundaries.
      if (delay > 2147483647) return
      timers.set(cache, setTimeout(() => {
        timers.delete(cache)
        if (cache.request !== request || !cache.listeners.length) return
        const now = Date.now()
        for (const [key, end] of deadlines) {
          if (end > fetchedAt && end <= now) cooldown[key] = now + 60_000
        }
        void fetchQuota(true, true, source)
      }, Math.max(0, delay)))
    }

    let forecast
    /* RESET_ADVICE_SOURCE */

    function quotaAdvice(snap, info, config, en, now, inNotice = false) {
      if (snap.stale) return uiText(en, '额度是上次的读数，请刷新后再安排任务。', 'Last known quota. Refresh before planning work.')
      const feed = (config.codexResetForecast || config.codexResetAlerts !== false) && activeForecast(forecast, now)
      if (feed?.events?.some(event => event.kind === 'global' && event.at >= snap.fetchedAt && event.at <= now && event.at > now - 2 * hour)) {
        return uiText(en, '上次查额度后有全局重置记录，先刷新核对，再决定是否用券。', 'A global reset was reported since the last quota check. Refresh before using a credit.')
      }
      return resetAdvice(snap, info, feed?.announcement, en, now, inNotice)
    }

    function creditInfo(snap, en, now = Date.now(), config) {
      const { windows, resetCredits, fetchedAt } = snap
      const text = (zh, english) => uiText(en, zh, english)
      const format = ms => hongKongTime(ms, en)
      const raw = resetCredits?.availableCount
      const count = Number.isSafeInteger(raw) && raw >= 0 ? raw : null
      const dates = Array.isArray(resetCredits?.expiresAt) ? resetCredits.expiresAt
        .filter(n => Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000).slice(0, count ?? 0) : []
      const active = dates.filter(end => end > now).sort((a, b) => a - b)
      const available = count == null ? null : count - (dates.length - active.length)
      const label = available == null ? '' : text('重置券', 'Reset credits') + ' ×' + available
      const color = tones[urgency((active[0] ?? Infinity) - now)]
      const badge = available > 0 ? el('span', { className: 'cm-codex-credits', style: { color } }, label) : null
      const detail = [label], ends = [], shortResets = {}, resets = {}
      for (const key of ['five', 'weekly']) {
        const end = Date.parse(windows?.[key]?.resetsAt)
        if (!Number.isFinite(end)) continue
        const name = shortOf(key)
        const local = new Date(end)
        resets[key] = local.toLocaleString()
        shortResets[key] = local.toLocaleString('zh-CN', {
          month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
        })
        if (end <= now) continue
        ends.push({ name, end })
        if (available && windows[key].percent > 0) {
          const lead = leadTime(end - now, en)
          detail.push(name + ' · ' + text('符合用券条件时可提前 ' + lead + ' 重置', 'If eligible, reset ' + lead + ' early'))
        }
      }
      const groups = new Map()
      for (const end of active) {
        const date = format(end)
        const group = groups.get(date) ?? { end, n: 0 }
        group.n++
        groups.set(date, group)
      }
      for (const [date, { end, n }] of groups) {
        const anytime = ends.filter(w => end >= w.end).map(w => w.name)
        const note = anytime.length ? ' · ' + (ends.length > 1 ? anytime.join('/') + ' ' : '') + text('到期不早于本轮恢复', 'expires at or after this refresh') : ''
        detail.push(text('券到期 ', 'Credit expires ') + date + ' ×' + n + note)
      }
      if (available > active.length) detail.push(text('未提供到期时间', 'Expiry unknown') + ' ×' + (available - active.length))
      if (available) detail.push(
        text('用券后，适用窗口恢复至 100%，已满的窗口不重新计时。', 'A credit refills covered windows. Full windows keep their timers.'),
        text('券过期不会自动重置额度。', 'Credit expiry does not automatically reset quota.'))
      if (active.length && ends.length) detail.push(text('▽ 为券到期位置，最右端表示到期不早于窗口重置。', '▽ marks credit expiry. At the right edge, expiry is at or after the window reset.'))
      const summary = label + (active.length ? text(' · 最早到期 ', ' · Earliest expiry ') + format(active[0]) : '')
      const advice = config && typeof resetAdvice === 'function'
        ? quotaAdvice(snap, { available, active }, config, en, now) : ''
      return { available, label, active, color, badge, summary, shortResets, resets, advice,
        fetched: !snap.stale && fetchedAt > 0 ? new Date(fetchedAt).toLocaleTimeString() : '', detail: detail.join('\n') }
    }

    const link = {
      href: 'https://codex-reset.com/', target: '_blank', rel: 'noopener noreferrer',
      onClick: event => event.stopPropagation(), onKeyDown: event => event.stopPropagation(),
    }
    function sourceLink(en) {
      return el('a', { ...link, className: 'cm-reset-forecast', style: { color: 'inherit', textDecoration: 'underline' } },
        (uiText(en, '数据来自 ', 'Data from ')) + 'codex-reset.com')
    }

    const forecastClocks = new Map()
    function forecastInfo(config, en, now = Date.now()) {
      if (config?.codexQuotaEnabled !== true || !forecast || !activeForecast(forecast, now)) return
      if (config.codexResetForecast !== true) {
        // Attribute only the strong signal used by local advice. Detailed
        // probabilities and timeline markers still require explicit opt-in.
        const signal = forecast.announcement
        if (config.codexResetAlerts !== false && ((signal?.strong && signal.kind === 'global' && signal.deadline > now)
          || forecast.events.some(e => e.kind === 'global' && e.at <= now && e.at > now - 2 * hour))) return { tooltip: sourceLink(en) }
        return
      }
      const { deadline, updatedAt, probability: p, global, announcement } = forecast
      if (!forecastClocks.has(en)) forecastClocks.set(en, new Intl.DateTimeFormat(en ? 'en-GB' : 'zh-CN', {
        month: en ? 'short' : '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Shanghai',
      }))
      const format = time => forecastClocks.get(en).format(time)
      const target = announcement?.kind === 'global' ? (uiText(en, '全局重置', 'Global reset'))
        : announcement?.kind === 'banked' ? (uiText(en, '发放重置券', 'New reset credit')) : (uiText(en, '重置或发券', 'Reset or grant'))
      const upcoming = deadline > now ? (en ? target + ' expected by ' + format(deadline) : '预计 ' + format(deadline) + ' 前' + target) + ' UTC+8' : ''
      if (!upcoming && !p) return forecast.events.length ? { tooltip: sourceLink(en) } : undefined
      const odds = (pair, combined) => {
        const model = combined ? (uiText(en, '全局重置或新发券', 'Global reset or new reset credit')) : (uiText(en, '仅全局重置', 'Global reset only'))
        return model + (uiText(en, '预测 · ', ' forecast · ')) + '24h ' + pair.p24 + '% · 48h ' + pair.p48 + '%'
      }
      const tip = [upcoming && '◆ ' + upcoming, p && odds(p, p.combined), global && odds(global, false),
        (uiText(en, '更新于 ', 'Updated ')) + format(updatedAt) + ' (UTC+8)',
        uiText(en, '第三方预测，非官方，可能延迟或误报。以账户为准。', 'Unofficial estimate. May be late or wrong. Check your account.')].filter(Boolean).join('\n')
      const tooltip = sourceLink(en)
      function marker(key, win) {
        if (!upcoming || config.sidebarTextOnly || (key !== 'five' && key !== 'weekly')) return
        const end = Date.parse(win.resetsAt)
        const duration = durationOf(key)
        // Unlike credit expiry, a deadline outside this window must never snap to its edge.
        if (!(end >= deadline && end - now <= duration)) return
        const label = upcoming + (uiText(en, ' · 第三方 · ', ' · Unofficial · ')) + 'codex-reset.com'
        return el('a', { ...link, className: 'cm-forecast-marker', 'aria-label': label, title: label,
          style: { left: position(deadline, end, duration) + '%' } },
          el('svg', { width: 10, height: 10, viewBox: '0 0 10 10', 'aria-hidden': true },
            el('path', { d: 'M5 .6 9.4 5 5 9.4 .6 5Z', fill: '#9333ea', stroke: '#fff', strokeLinejoin: 'round' })))
      }
      return { tip, tooltip, marker }
    }

    function renderCard(props, views, snap, info, title, BillingStatistics) {
      const { wide, state: { config } } = props
      const timeline = wide !== false && config.sidebarStyle === 'compact' && !config.sidebarSimple && props.api?.loadCodex
      const standard = el(React.Fragment, null,
        el('div', { className: 'cm-bbox-head cm-codex-head' },
          el('div', { className: 'cm-mm-title' }, title),
          el('div', { className: 'cm-codex-resets' }, ...views.filter(v => v.reset).map(v =>
            el('span', { key: v.key, className: 'cm-mm-reset' }, (views.length > 1 ? v.short + ' · ' : '') + v.reset)))),
        info?.badge,
        ...views.map(v => v.row))
      const body = timeline ? el(BillingStatistics, { ...props, load: timeline, view: 'timeline', views, resetCredits: snap.resetCredits, fallback: standard, quiet: true }) : standard
      const rail = el(React.Fragment, null, ...views.map(v => el('div', { key: v.key, className: 'cm-bbox-rail cm-num cm-mm-row ' + v.level }, el('span', { className: 'cm-bbox-pct' }, v.text))))
      return wide === false ? rail : body
    }

    function stripTip(snap, t, en, forecastView, config) {
      const info = creditInfo(snap, en, Date.now(), config)
      const lines = [t('codexQuotaTitle')]
      for (const key of ['five', 'weekly']) {
        const win = snap.windows[key]
        if (!win) continue
        const name = key === 'five' ? '5h' : t('codingPlanRemain7d')
        const time = info.resets[key]
        lines.push(name + ': ' + t('quotaRemaining', { pct: 100 - Math.round(win.percent) })
          + (time ? ' · ' + t('goResetAt', { time }) : ''))
      }
      return [...lines, info.advice, info.summary, info.fetched && t('goQuotaFetchedAt', { time: info.fetched }), forecastView?.tip].filter(Boolean).join('\n')
    }

    // Keep the tips at their true positions. Only merge when neither lane fits.
    function creditMarkers(active, key, end, width, now = Date.now()) {
      if (!(end > now)) return []
      const markers = [], last = [null, null]
      for (const expiry of active) {
        if (!Number.isSafeInteger(expiry) || expiry <= now) continue
        const x = position(Math.min(expiry, end), end, durationOf(key))
        const lane = last.findIndex(prev => !prev || (x - prev.x) * width / 100 >= 9)
        if (lane < 0) {
          const nearest = last[0].x > last[1].x ? last[0] : last[1]
          nearest.count++
        } else {
          last[lane] = { x, lane, color: tones[urgency(expiry - now)], count: 1 }
          markers.push(last[lane])
        }
      }
      return markers
    }

    // Both edges move to the right: the colored remainder starts at usage, not at zero.
    function CodexTimeline({ views, state, resolveLocale, resetCredits }) {
      const en = uiMode(resolveLocale(state.config))
      const track = useRef(null)
      const [width, setWidth] = useState(200)
      useEffect(() => {
        if (!track.current || typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
        observer.observe(track.current)
        return () => observer.disconnect()
      }, [state.config.sidebarTextOnly, views[0]?.key])
      const now = Date.now()
      const info = creditInfo({ resetCredits }, en, now)
      return views.map(({ key, short, win, text, pct, level, marker }, index) => {
        const duration = durationOf(key)
        const end = Date.parse(win.resetsAt)
        const remainingMs = end - now
        // Do not imply a fresh or completed window for an expired or inconsistent snapshot.
        const elapsed = remainingMs > 0 && remainingMs <= duration ? position(now, end, duration) : null
        const time = elapsed === null ? null : uiText(en, '已过 ', '') + Math.round(elapsed) + (en === true ? '% elapsed' : '%')
        const markers = creditMarkers(info.active, key, end, width, now)
        const lanes = markers.some(m => m.lane) ? 2 : markers.length ? 1 : 0
        return el('div', { key, className: 'cm-mm-row cm-codex-timeline ' + level },
          el('span', { className: 'cm-bbox-label' }, 'Codex ' + short),
          (time || info.badge) && el('span', { className: 'cm-codex-elapsed' }, time, time && info.badge && ' · ', info.badge),
          el('span', { className: 'cm-bbox-pct' }, text),
          !state.config.sidebarTextOnly && pct !== null && el('div', {
            ref: index ? undefined : track, className: 'cm-bbox-bar', 'aria-hidden': marker ? undefined : true,
            style: lanes ? { marginTop: 3 + lanes * 7 } : undefined,
          },
            el('div', { className: 'cm-bbox-fill', style: { left: pct + '%', right: 0 } }),
            time && el('span', { className: 'cm-codex-tick', style: { left: elapsed + '%' } }),
            marker,
            ...markers.map(({ x, lane, color, count }, i) => el('svg', {
              key: i, 'data-cm-credit-count': count, width: 8, height: 6, viewBox: '0 0 8 6', fill: 'none',
              style: { position: 'absolute', left: x + '%', bottom: 'calc(100% + ' + (3 + lane * 7) + 'px)', transform: 'translateX(-50%)' },
            }, el('path', { d: 'M.7 .6H7.3L4 5.4Z', stroke: color, strokeWidth: 1.1, strokeLinejoin: 'round' })))))
      })
    }

    function mount() {
      return props => el(props.view === 'timeline' ? CodexTimeline : props.view === 'prompt' ? CodexCompatPrompt : CodexCompatPanel, props)
    }
    return { monitor: typeof monitor === 'function' ? monitor : null, decodeForecast: typeof decodeForecast === 'function' ? decodeForecast : null,
      forecastInfo, renderCard, creditInfo, creditMarkers, watchQuota, stripTip, mount, CodexCompatPrompt, CodexCompatPanel, readChatgptQuota, readChatgptSubQuota, readConnectStatus, readSubscriptionsCodexQuota: readSubsCodex }
  },
})
