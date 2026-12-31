/** Lazy, single-account SuperGrok OAuth controls for the native quota source. */
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.supergrok-auth.js',
  factory: (require, defineStyles) => {
    const uiMode = locale => locale?.text ? locale : locale === 'en'
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    defineStyles?.(() => `
      .cm-sg-auth{display:grid;gap:10px;margin:0 0 12px;padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;min-width:0}
      .cm-sg-auth-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
      .cm-sg-auth-row .cm-input{flex:1 1 280px;min-width:0}
      .cm-sg-auth-status{font-weight:600;overflow-wrap:anywhere}
      .cm-sg-auth-note{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}
    `)
    const { createElement: el, useEffect, useRef, useState } = require('react')
    const authQuerySchema = { parse(value) {
      if (!value || !['status', 'login', 'manual', 'cancel', 'logout'].includes(value.action)
        || value.input !== undefined && (typeof value.input !== 'string' || value.input.length > 16384)) throw Error('Invalid SuperGrok auth request')
      return { action: value.action, ...(typeof value.input === 'string' ? { input: value.input } : {}) }
    } }
    const authStateSchema = { parse(value) {
      if (!value || ['available', 'connected', 'busy'].some(key => typeof value[key] !== 'boolean')
        || !['idle', 'discovery', 'waiting', 'finalizing'].includes(value.phase)
        || ['account', 'authorizeUrl', 'code', 'message'].some(key => typeof value[key] !== 'string')
        || typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt)) throw Error('Invalid SuperGrok auth state')
      return value
    } }
    const codec = (name, schema) => ({ mode: 'strict', typeSymbol: 'dsh-cost-meter#' + name, schema, create: () => schema })
    const CONTRIBUTION = {
      package: 'dsh-cost-meter-supergrok', face: 'host', descriptors: [{
        id: 'dsh-cost-meter#costMeter/superGrokAuth', service: 'costMeter', namespace: 'costMeter', method: 'superGrokAuth', invocation: { kind: 'direct' },
        parameters: [{ name: 'request', wire: 'request', source: 'json', codec: codec('SuperGrokAuthQuery', authQuerySchema) }],
        result: codec('SuperGrokAuthState', authStateSchema),
      }],
    }
    const note = value => el('p', { className: 'cm-sg-auth-note' }, value)
    // The host reports a stable reason key; render it in the UI language, because the
    // host locale (DSH preference) can differ from the browser under language "auto".
    const STATUS = {
      connected: ['SuperGrok 已连接。', 'SuperGrok is connected.'],
      disconnected: ['尚未连接 SuperGrok。', 'SuperGrok is not connected.'],
      cancelled: ['已取消登录。', 'Login cancelled.'],
      manual: ['回调地址无效或不属于本次登录，请粘贴完整回调 URL。', 'The callback is invalid or belongs to another attempt. Paste the complete callback URL.'],
      denied: ['Grok 登录被拒绝或已取消。', 'Grok authorization was denied or cancelled.'],
      entitlement: ['当前 X/xAI 套餐不包含 Grok CLI/API OAuth 权限。', 'This X/xAI plan does not include Grok CLI/API OAuth entitlement.'],
      invalid: ['授权服务返回了无效数据，请重试。', 'The authorization service returned invalid data. Retry.'],
      discovery: ['无法读取或验证 xAI OIDC 配置。', 'Could not read or validate xAI OIDC discovery.'],
      timeout: ['登录超时，请重试。', 'Login timed out. Retry.'],
      transport: ['无法连接 xAI/Grok 服务，请检查网络后重试。', 'Could not reach the xAI/Grok service. Check the network and retry.'],
      expired: ['SuperGrok 登录已过期或已撤销，请重新登录。', 'The SuperGrok login expired or was revoked. Sign in again.'],
      refresh: ['SuperGrok 令牌刷新失败，请稍后重试。', 'Could not refresh the SuperGrok token. Retry later.'],
      conflict: ['另一个 SuperGrok 登录或刷新已先完成，已保留较新的授权。', 'A newer SuperGrok login or refresh completed first and has been preserved.'],
      port: ['无法启动 Grok 回调监听，请关闭占用回调端口的程序后重试。', 'Could not start the Grok callback listener. Close the program using its port and retry.'],
      storage: ['无法保存 SuperGrok 授权，请检查 DSH 凭据存储。', 'Could not save the SuperGrok grant. Check DSH credential storage.'],
      billing: ['SuperGrok 额度服务暂时不可用，请稍后重试。', 'The SuperGrok billing service is temporarily unavailable. Retry later.'],
      billingAuth: ['SuperGrok 登录无法读取额度，请重新登录。', 'This SuperGrok login cannot read billing quota. Sign in again.'],
      unknown: ['上游暂未返回有效的额度百分比。', 'Upstream did not return a valid usage percentage.'],
      unavailable: ['当前 DSH 宿主不支持安全授权记录，无法使用原生 SuperGrok。可继续使用 dsh-plugin-subscriptions。', 'This DSH host lacks secure grant storage. Use dsh-plugin-subscriptions instead.'],
    }
    // Shared by the quota cards: the host reports only a reason code.
    const statusText = (status, en) => STATUS[status?.code]?.[en ? 1 : 0] ?? status?.message ?? ''
    const reasonText = (code, en) => STATUS[code]?.[en ? 1 : 0] ?? ''
    const button = (label, onClick, disabled = false, primary = false) => el('button', {
      type: 'button', className: 'cm-btn small' + (primary ? ' primary' : ''), disabled, onClick,
    }, label)

    function SuperGrokAuthPanel({ api, sourceId, locale = 'zh', onQuotaRefresh }) {
      const en = uiMode(locale)
      const text = (zh, english) => uiText(en, zh, english)
      const [status, setStatus] = useState(null)
      const [callback, setCallback] = useState('')
      const [actionBusy, setActionBusy] = useState(false)
      const mounted = useRef(true), action = useRef(null)
      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])
      const latest = useRef(null)
      const call = async request => {
        const previous = latest.current
        const polling = request.action === 'status'
        if (polling && action.current) return
        const value = await api.superGrokAuth(request)
        // A delayed poll must not restore a finished attempt or repeat its refresh.
        if (!mounted.current || !value || (polling && (action.current || previous !== latest.current))) return
        latest.current = value
        setStatus(value)
        if (value.connected) setCallback('')
        const completingLogin = polling ? previous?.busy : request.action === 'login' || request.action === 'manual'
        if (completingLogin && value.connected && !value.busy) await onQuotaRefresh?.()
        return value
      }
      useEffect(() => { call({ action: 'status' }).catch(() => {}) }, [api])
      useEffect(() => {
        if (!status?.busy) return
        const timer = setInterval(() => { call({ action: 'status' }).catch(() => {}) }, 1500)
        return () => clearInterval(timer)
      }, [api, status?.busy])
      async function run(kind) {
        if (action.current) return
        action.current = kind
        setActionBusy(true)
        try {
          if (kind === 'login') {
            const value = await call({ action: 'login' })
            if (value?.authorizeUrl) window.open(value.authorizeUrl, '_blank', 'noopener,noreferrer')
          } else if (kind === 'manual') {
            const input = callback.trim()
            if (!input) return
            await call({ action: 'manual', input })
            setCallback('')
          } else if (kind === 'logout') {
            await call({ action: 'logout' })
            await onQuotaRefresh?.()
          } else if (kind === 'cancel') await call({ action: 'cancel' })
        } catch { /* The next status read exposes only the host's sanitized message. */ }
        finally {
          action.current = null
          if (mounted.current) setActionBusy(false)
        }
      }
      const disabled = actionBusy || status?.available === false
      return el('section', { className: 'cm-sg-auth', 'data-supergrok-auth': true },
        el('div', { className: 'cm-sg-auth-row' },
          el('span', { className: 'cm-sg-auth-status' }, 'SuperGrok'),
          status?.connected ? el('span', { className: 'cm-hint' }, status.account || text('已连接', 'Connected')) : null,
          status?.busy ? el('span', { className: 'cm-hint' }, text('授权进行中', 'Authorization in progress')) : null),
        statusText(status, en) ? note(statusText(status, en)) : note(text('使用浏览器 OAuth 登录一个 Grok 账号，只读取订阅档位和额度，不注册模型或推理渠道。', 'Sign in to one Grok account with browser OAuth. Only plan and quota are read; no model or inference route is registered.')),
        status?.expiresAt > 0 && status.connected ? note(text('访问令牌到期时间：', 'Access token expiry: ') + new Date(status.expiresAt).toLocaleString()) : null,
        !status?.connected && !status?.busy ? el('div', { className: 'cm-sg-auth-row' },
          button(text('登录并打开授权页', 'Sign in and open authorization'), () => run('login'), disabled, true)) : null,
        status?.busy && status.authorizeUrl ? el('div', { className: 'cm-sg-auth-row' },
          button(text('重新打开授权页', 'Reopen authorization page'), () => window.open(status.authorizeUrl, '_blank', 'noopener,noreferrer'), actionBusy),
          button(text('取消', 'Cancel'), () => run('cancel'), actionBusy)) : null,
        status?.busy && status.authorizeUrl ? el('label', { className: 'cm-sg-auth-row' },
          el('span', { className: 'cm-sg-auth-note' }, text('完整回调 URL', 'Complete callback URL')),
          el('input', {
            className: 'cm-input', type: 'url', value: callback, autoComplete: 'off', spellCheck: false,
            placeholder: 'http://127.0.0.1:56121/callback?code=…&state=…',
            onChange: event => setCallback(event.target.value),
          })) : null,
        status?.busy && status.authorizeUrl ? el('div', { className: 'cm-sg-auth-row' },
          button(text('提交回调并完成登录', 'Submit callback and finish'), () => run('manual'), disabled || !callback.trim(), true)) : null,
        status?.connected ? el('div', { className: 'cm-sg-auth-row' },
          button(text('退出 SuperGrok', 'Log out of SuperGrok'), () => run('logout'), actionBusy)) : null,
        status?.busy && status.authorizeUrl && note(text('远程登录时，粘贴本次登录的完整回调 URL。', 'For remote sign-in, paste the full callback URL for this attempt.')))
    }

    /** Load-time mount: register the auth RPC once, then expose the panel component. */
    async function mount(ctx, _store, _locale, { mountRemote } = {}) {
      const unmount = await (mountRemote ? mountRemote(CONTRIBUTION) : ctx.get('remote').$mount(CONTRIBUTION))
      ctx.effect(() => () => unmount(), 'cost-meter: SuperGrok auth contribution')
      return SuperGrokAuthPanel
    }
    return { mount, Panel: SuperGrokAuthPanel, reasonText, CONTRIBUTION }
  },
})
