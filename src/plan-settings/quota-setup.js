    // updateConfig starts the first check. Read the result through the normal
    // snapshot path, never force a second upstream request on activation.
    function useFirstQuotaCheck(config, api) {
      const previous = useRef(null)
      useEffect(() => {
        const active = new Set()
        const add = (key, value) => {
          if (value?.enabled && (value.display !== 'off' || value.showInComposer)) active.add(key)
        }
        add('go', config.goQuota)
        for (const [key, plan] of Object.entries(config.codingPlans ?? {})) add(key, plan)
        for (const source of config.gatewayQuotas?.sources ?? []) add('gw-' + source.id, source)
        config.customBalances?.forEach((entry, index) => {
          if (entry.adapter !== 'manual-quota') add('cb-' + index, entry)
        })
        const before = previous.current
        previous.current = active
        if (before && [...active].some(key => !before.has(key))) void api.reload?.({ quota: true })
      }, [config])
    }

    function FinderCodex({ useCodexQuota, refreshCodex, source, sources, quickModel, text }) {
      const live = useCodexQuota(true, source)
      const [checking, setChecking] = useState(false)
      const recheck = refreshCodex && el('button', { type: 'button', className: 'cm-qf-link', disabled: checking,
        onClick: async () => {
          setChecking(true)
          try { await refreshCodex(true, true, source) } finally { setChecking(false) }
        } }, checking ? text('正在查询…', 'Checking…') : text('重新查额度', 'Refresh quota'))
      if (live.status === 'unavailable') return el('small', { role: 'status' }, live.message ||
        text('未读到额度。请在 DSH「模型」中登录 openai-codex，或选择已登录的订阅插件。', 'No quota found. Sign in to openai-codex in DSH Models or select your subscription plugin.'), recheck)
      if (live.status !== 'ok') return el('small', { role: 'status' }, text('正在检查 Codex 登录…', 'Checking your Codex login…'))
      const label = sources.find(([key]) => key === live.provider)?.[1]
      const native = live.provider === 'pi-ai' && !live.stale
      return el(Fragment, null,
        el('small', { role: 'status' }, text('额度来源 · ', 'Quota source · '), label,
          !native && text('。请在对应连接插件中管理模型。', '. Manage models in that connector.'), recheck),
        native && !checking && quickModel('openai-codex', live.fetchedAt))
    }

    function FinderOfficial({ row, base, draft, setDraft, state, api, t, text, openDisplay, openBalance, BalancePanel, offerModel, useCodexQuota, refreshCodex, quickModel }) {
      const update = patch => { if (draft) setDraft({ ...draft, ...patch }) }
      const button = (label, onClick, primary = false) => el('button', {
        type: 'button', className: primary ? 'cm-qf-primary' : 'cm-qf-link', onClick, disabled: !draft,
      }, label)
      const display = button(text('显示设置', 'Display settings'), () => openDisplay(row.id))
      if (row.id === 'deepseek') {
        const hidden = base.hideOfficialBalance || base.balance?.display === 'off'
        const waiting = state.config.hideOfficialBalance || state.config.balance?.display === 'off'
        const restore = () => update({ hideOfficialBalance: false,
          ...(base.balance?.display === 'off' ? { balance: { ...base.balance, display: 'settings' } } : {}) })
        return el(Fragment, null,
          el('div', { className: 'cm-qf-groups' },
            hidden ? button(text('恢复并配置余额', 'Restore and configure balance'), restore, true)
              : openBalance && button(text('打开概览', 'Open Overview'), openBalance), display),
          !hidden && !waiting && BalancePanel && el(BalancePanel, { state, api, t, draft, setDraft }),
          !hidden && !waiting && offerModel('balance', state.balance))
      }
      const enabled = base.codexQuotaEnabled === true
      const visible = base.codexQuotaSidebar !== false || base.quotaStrip?.enabled && base.codexQuotaStrip !== false
      const source = base.codexQuotaSource ?? 'auto'
      const sources = [['auto', text('自动检测', 'Auto-detect')], ['pi-ai', text('DSH pi-ai 登录', 'DSH pi-ai login')],
        ['chatgpt-sub', 'dsh-chatgpt-sub'], ['connect', 'dsh-codex-connect'], ['subscription', 'dsh-codex-subscription'],
        ['chatgpt', '@eddyskywalker/dsh-chatgpt-subscription'], ['subscriptions', 'dsh-plugin-subscriptions']]
      return el(Fragment, null,
        el('div', { className: 'cm-qf-groups' },
          el('label', { className: 'cm-qf-source' }, text('数据源', 'Data source'),
            el('select', { className: 'cm-input', value: source, disabled: !draft,
              onChange: e => update({ codexQuotaSource: e.target.value }) },
              ...sources.map(([value, label]) => el('option', { key: value, value }, label)))),
          enabled && visible ? button(text('关闭查询', 'Disable checks'), () => update({ codexQuotaEnabled: false }))
            : button(visible ? text('启用查询', 'Enable checks') : text('启用并显示在侧栏', 'Enable in sidebar'),
              () => update({ codexQuotaEnabled: true, ...(!visible ? { codexQuotaSidebar: true } : {}) }), true),
          display),
        enabled && visible && useCodexQuota && state.config.codexQuotaEnabled && source === (state.config.codexQuotaSource ?? 'auto')
          && el(FinderCodex, { key: source, useCodexQuota, refreshCodex, source, sources, quickModel, text }),
        (base.codexResetAlerts !== false || base.codexResetForecast) && el('small', null,
          text('显示额度时，重置提醒或预测会向 codex-reset.com 发送匿名查询，网站可见 IP 和插件标识。可在显示设置中关闭。',
            'While quota is visible, reset alerts or forecasts let codex-reset.com see your IP and plugin ID. Turn them off in Display settings.')))
    }

    // Only offer shortcuts for known credential slots. User-defined request
    // headers, remote hosts and model routes remain in their own editors.
    function finderConnection(row, state, base, live, saved, text) {
      const { id, item } = row
      const cfg = item.config ?? {}
      const shared = id === 'volcengine' || id === 'volcengine-agent'
      const source = item.kind === 'go' ? 'goQuota' : 'codingPlans.' + (shared ? 'volcengine' : id)
      const group = base.queryAccounts?.[source]
      const selected = group?.selected ?? 'default'
      const account = group?.accounts?.find(a => a.id === selected)?.label
      const switching = selected !== (state.config.queryAccounts?.[source]?.selected ?? 'default')
      const field = (target, label, optional = false) => ({ target, label, optional })
      const variable = (name, label, optional) => state.customVarStatus?.[name]?.configured
        ? null : field('customVar:' + name, label, optional)
      const connection = (fields = [], extra = {}) => ({ fields: fields.filter(Boolean), account, switching, ...extra })
      if (item.kind === 'custom' && (saved?.adapter !== cfg.adapter || saved?.request?.url !== cfg.request?.url)) return null
      if (id === 'qwen' && cfg.quotaSource === 'aliyun-ak' && saved?.quotaSource !== cfg.quotaSource) return null
      if (id === 'aliyun' || id === 'qwen' && cfg.quotaSource === 'aliyun-ak') {
        const keys = [variable('ALIBABA_CLOUD_ACCESS_KEY_ID', 'AccessKey ID'), variable('ALIBABA_CLOUD_ACCESS_KEY_SECRET', 'AccessKey Secret')]
        if (keys.some(Boolean)) keys.push(variable('ALIBABA_CLOUD_SECURITY_TOKEN', text('Security Token（仅 STS）', 'Security Token (STS only)'), true))
        return connection(keys, { note: text('与千问及阿里云余额共用 RAM 凭据。', 'RAM credentials are shared by Qwen and Alibaba Cloud balance.') })
      }
      if (id === 'qwen') return connection([], { local: !cfg.quotaSource || cfg.quotaSource === 'local' })
      if (['workbuddy', 'trae', 'scnet', 'manual-quota'].includes(id)) return connection()
      if (item.kind === 'gateway') {
        if (['agy-link', 'antigravity-acp', 'subscriptions', 'supergrok'].includes(id) || id === 'magpie' && !cfg.baseURL) return connection()
        const port = { cliproxyapi: 8317, 'antigravity-manager': 8045, qoder: 8790 }[id]
        if (!port || !saved?.keyVar || saved.type !== id || cfg.baseURL !== 'http://127.0.0.1:' + port || cfg.baseURL !== saved.baseURL) return null
        if (id === 'qoder') return connection([variable(saved.keyVar, text('面板密码', 'Panel password'))], {
          note: text('面板密码仅发往 ', 'Panel password sent only to ') + cfg.baseURL,
        })
        return connection([variable(saved.keyVar, text('管理密钥', 'Management key'))], { note: cfg.baseURL })
      }
      if (item.kind === 'custom') {
        if (id === 'workbuddy2api' && !cfg.relogin && cfg.request?.method === 'GET') {
          return connection([variable('WORKBUDDY2API_ADMIN_TOKEN', text('管理令牌', 'Admin token'))], { note: '127.0.0.1:8790' })
        }
        if (id === 'tokenrhythm') {
          const ready = name => state.customVarStatus?.['TOKENRHYTHM_' + name]?.configured
          return ready('COOKIE') || ready('ACCOUNT') && ready('PASSWORD') ? connection() :
            connection([variable('TOKENRHYTHM_COOKIE', 'Cookie')], { passwordLogin: true })
        }
        if (id === 'openai-credits' && cfg.grantAmount > 0 && cfg.grantStart && cfg.grantExpiry > cfg.grantStart)
          return connection([variable('DSH_OPENAI_COST_ADMIN_KEY', 'OpenAI Admin API Key')])
        return null
      }
      if (live?.keyConfigured || saved?.keyConfigured) return connection([], { note: text('已检测到凭据', 'Credential detected') })
      const named = selected !== 'default'
      if (shared) return connection(['ak', 'sk'].map((part, index) =>
        field(source + '.' + part + '@' + selected, index ? 'Secret Access Key' : 'Access Key ID')), { tryExisting: !named })
      const modelGo = id === 'modelgo' || id === 'modelgo-cn'
      const labels = {
        anthropic: 'Claude OAuth Token', factory: 'Factory Token', opendesign: 'Cookie / Control Key',
        tokenplus: 'Cookie · www.tokenplus.cn', 'baidu-coding': 'Cookie · console.bce.baidu.com', mimo: 'Cookie · mimo.mi.com',
        commandcode: 'CommandCode API Key (user_…)',
      }
      const label = modelGo ? text('个人访问令牌 (mgpat_…)', 'Personal access token (mgpat_…)') : labels[id] ?? 'API Key'
      return connection([field(modelGo ? source : source + '@' + selected, label)], {
        tryExisting: !named && ['anthropic', 'zai'].includes(id),
        cli: !named && id === 'go', device: id === 'opendesign',
        note: modelGo ? text('令牌有账号管理权限，仅用于查询本站余额。', 'The token grants account management access. Only this site’s balance is queried.') : '',
      })
    }

    // This form is mounted only for a selected source. Secrets never enter a
    // draft, component state, storage, telemetry or the model setup flow.
    function FinderConnect({ row, state, base, live, saved, draft, text, api, editItem, saveError, hidden, destinationBlocked }) {
      const { item, id } = row
      const setup = finderConnection(row, state, base, live, saved, text)
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')
      const [passwordLogin, setPasswordLogin] = useState(false)
      const current = useRef(null), writing = useRef(false), authorize = useRef(false)
      const enable = (extra = {}) => editItem(item, {
        ...(item.kind === 'plan' ? planEnablePatch(item.config) : { enabled: true }), ...extra,
      })
      const blocked = !draft || hidden || setup?.switching || saveError || destinationBlocked
      useLayoutEffect(() => {
        current.current = { enable, blocked, enabled: item.enabled }
        return () => { current.current = null }
      })
      // Only an explicit sign-in action can start authorization. The host
      // rejects it until the account's enable switch has been persisted.
      useEffect(() => {
        if (!authorize.current) return
        if (blocked || !item.enabled) {
          authorize.current = false
          setBusy(false)
          return
        }
        if (!saved?.enabled || saved.display === 'off' && !saved.showInComposer) return
        authorize.current = false
        const fail = () => setMessage(text('授权未完成，请在卡片内重试。', 'Authorization did not finish. Retry on the card.'))
        api.loginOpenDesign().then(result => {
          if (!result?.ok) result?.message ? setMessage(result.message) : fail()
        }, fail).finally(() => setBusy(false))
      }, [blocked, item.enabled, saved])
      if (item.enabled || !setup || id === 'manual-quota' && !item.config.quotaReading) {
        return busy || message ? el('small', { role: 'status' }, message || text('正在接入…', 'Connecting…')) : null
      }
      const usePassword = setup.passwordLogin && passwordLogin
      const fields = usePassword
        ? ['ACCOUNT', 'PASSWORD'].filter(key => !state.customVarStatus?.['TOKENRHYTHM_' + key]?.configured)
          .map(key => ({ target: 'customVar:TOKENRHYTHM_' + key, label: key === 'ACCOUNT' ? text('账号', 'Account') : text('密码', 'Password') }))
        : setup.fields
      const submit = async event => {
        event.preventDefault()
        if (writing.current || blocked || busy) return
        if (!fields.length) return enable()
        const form = event.currentTarget
        const pending = fields.map(field => {
          const value = form.elements.namedItem('qf-' + field.target).value
          return { ...field, value: id === 'qoder' ? value : value.trim() }
        })
        const missing = pending.find(field => !field.optional && !field.value)
        if (missing) {
          form.elements.namedItem('qf-' + missing.target).focus()
          setMessage(text('请填写', 'Enter ') + missing.label)
          return
        }
        writing.current = true
        setBusy(true)
        setMessage('')
        form.reset()
        let written = 0
        try {
          for (const field of pending) {
            if (!field.value) continue
            const result = await api.setCredential(field.target, field.value)
            if (!result?.ok) throw Error()
            written++
            // Changing account, site or card invalidates this action. Never
            // reapply the old draft over edits made during a credential write.
            if (!current.current || current.current.enabled) return
            if (current.current.blocked) throw Error()
          }
          current.current.enable()
        } catch {
          setMessage(written ? text('部分凭据已保存，查询未开启。请检查后重试。', 'Some credentials were saved. Checks are still off. Review and retry.')
            : text('凭据未保存，查询未开启。请检查后重试。', 'Credential not saved. Checks are still off. Review and retry.'))
        } finally {
          writing.current = false
          setBusy(false)
        }
      }
      const secondary = (label, onClick) => el('button', { type: 'button', className: 'cm-qf-link', disabled: blocked || busy, onClick }, label)
      const primary = fields.length ? text('保存并启用查询', 'Save and enable checks')
        : setup.local ? text('启用本地估算', 'Use local estimate')
        : id === 'manual-quota' ? text('启用额度', 'Enable quota') : text('启用并查询', 'Enable and check')
      return el('div', { className: 'cm-qf-connect' },
        (setup.note || setup.account) && el('small', null, [setup.account, setup.note].filter(Boolean).join(' · ')),
        el('form', { className: 'cm-qf-fields', autoComplete: 'off', onSubmit: submit, 'data-qf-connect': id },
          ...fields.map(({ target, label }) => el('label', { key: target }, label,
            el('input', { type: 'password', name: 'qf-' + target, className: 'cm-input', disabled: blocked || busy,
              autoComplete: 'new-password', 'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true' }))),
          el('button', { className: 'cm-qf-primary', type: 'submit', disabled: blocked || busy },
            busy ? text('正在保存…', 'Saving…') : primary),
          setup.passwordLogin && secondary(usePassword ? text('改用 Cookie', 'Use cookie') : text('改用账号密码', 'Use password'),
            () => { setMessage(''); setPasswordLogin(!usePassword) }),
          setup.tryExisting && secondary(id === 'anthropic' ? text('使用 Claude Code 登录', 'Use Claude Code login')
            : text('尝试已有凭据', 'Try existing credentials'), () => enable()),
          setup.cli && secondary(text('允许读取 OpenCode CLI 并查询', 'Allow OpenCode CLI login and check'), () => enable({ useCliLogin: true })),
          setup.device && secondary(text('启用并授权设备', 'Enable and authorize device'), () => {
            authorize.current = true
            setBusy(true)
            enable()
          })),
        message && el('span', { role: 'alert', className: 'cm-msg err' }, message))
    }
