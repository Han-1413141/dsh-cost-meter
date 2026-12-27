    function GoConnection({ state, draft, setDraft }) {
      const settings = draft?.goQuota ?? state.config.goQuota
      const quota = state.goQuota ?? {}
      const en = resolveLocale(state.config) === 'en'
      const group = state.config.queryAccounts?.goQuota
      const account = group?.accounts?.find(row => row.id === group.selected)?.label || quota.accountLabel || (en ? 'Default account' : '默认账号')
      const source = ({
        auto: en ? 'OpenCode CLI login' : 'OpenCode CLI 登录凭据',
        env: en ? 'Host environment variable' : '宿主环境变量',
        legacy: en ? 'Legacy configuration' : '旧配置',
      })[quota.keySource] || (en ? 'DSH credential store' : 'DSH 凭据库')
      return el('fieldset', { className: 'cm-field' },
        el('legend', null, en ? 'OpenCode Go connection' : 'OpenCode Go 连接'),
        el('label', { className: 'cm-check' },
          el('input', { type: 'checkbox', checked: settings?.useCliLogin === true, disabled: !draft,
            onChange: event => setDraft({ ...draft, goQuota: { ...settings, useCliLogin: event.target.checked } }) }),
          en ? 'Allow OpenCode CLI login data' : '允许使用 OpenCode CLI 登录信息'),
        el('p', { className: 'cm-note' }, en
          ? 'When quota checks are on and the default account has no DSH or environment key, read OPENCODE_AUTH_CONTENT or auth.json and send the Go key to opencode.ai for quota checks.'
          : '开启额度查询后，如果默认账号没有宿主凭据或环境变量密钥，插件会读取 OPENCODE_AUTH_CONTENT 或 auth.json，使用其中的 Go 密钥向 opencode.ai 查询额度。'),
        el('p', null, account, ' · ', quota.keyConfigured ? [source, quota.keyRef].filter(Boolean).join(' · ') : en ? 'No credential found' : '未找到凭据'),
        el('p', null, quota.lastSuccessAt
          ? (en ? 'Last successful quota check: ' : '上次成功查询额度：') + new Date(quota.lastSuccessAt).toLocaleString()
          : en ? 'Quota credential has not been verified.' : '额度凭据尚未验证。'),
        el('p', null, quota.routeConfigured
          ? en ? 'Go model profile detected. Test inference in Models.' : '已找到 Go 模型配置，可在「模型」中测试调用。'
          : en ? 'Use Add models to add a Go provider and select models here.' : '点击「接入模型」即可添加 Go 提供商并选择模型。'),
        el('p', null, en ? 'Create a personal API key in OpenCode Console → Account, then copy it to the host credential field below. ' : '在 OpenCode Console 的 Account 页面创建个人 API Key，复制到下方凭据栏后保存在 DSH 宿主。'),
        el('a', { href: 'https://opencode.ai/docs/console/harnesses/#get-an-api-key', target: '_blank', rel: 'noopener noreferrer' }, en ? 'OpenCode setup guide' : 'OpenCode 官方配置说明'),
        el('p', { className: 'cm-note' }, en ? 'Accounts here select which quota to query. Configure inference accounts in your model provider.' : '这里的账号用于查询额度。模型调用使用的账号在模型提供商中设置。'),
        el('p', { className: 'cm-note' }, en ? 'When Extra Usage is enabled, Console can charge credits after a limit is reached. DSH token usage does not report that per-request charge. Check Console for actual charges.' : '开启 Extra Usage 后，达到限额的请求可扣除 Console 余额。DSH 提供的 Token 用量没有这笔扣费明细，实际支出请查看 Console。'))
    }
    // Use the same channel identity as the price resolver, without altering the model ID.
    const priceChannel = id => String(id ?? '').trim().toLowerCase().replace(/^llm-/, '')
    function quotaPriceKeys(state, base, selection) {
      const directory = state.modelDirectory
      const providers = directory?.providers && new Set(directory.providers.map(priceChannel))
      const missing = new Set((directory?.missingModels ?? []).map(key => key.replace(/^[^:]+/, priceChannel)))
      const models = new Set()
      const add = (id, model) => {
        const channel = priceChannel(id)
        if (!channel || typeof model !== 'string' || !model || model === '*' || (providers && !providers.has(channel))) return
        const key = channel + ':' + model
        if (channel === 'deepseek-official' && /^deepseek-(web-(search|fetch)|(search|fetch)-api|search-server)$/.test(model)) return
        if (key.length <= 512 && !missing.has(key)) models.add(key)
      }
      const current = selection?.next ?? selection?.lastUsed
      add(current?.provider, current?.model)
      add(directory?.selection?.provider, directory?.selection?.model)
      for (const bucket of [state.today, state.month, state.total]) {
        const used = bucket?.byProviderModel ?? {}
        for (const key of Object.keys(used).sort((a, b) => (used[b]?.calls ?? 0) - (used[a]?.calls ?? 0))) {
          const split = key.indexOf(':')
          if (split > 0) add(key.slice(0, split), key.slice(split + 1))
        }
      }
      for (const key of [...Object.keys(base.priceOverrides ?? {}), ...(directory?.priceModels ?? [])]) {
        const split = key.indexOf(':')
        if (split > 0) add(key.slice(0, split), key.slice(split + 1))
      }
      return [...models]
    }

    function QuotaRateAction({ choices, channels, en, openPrice, name, custom }) {
      const [picked, setPicked] = useState('')
      const target = choices.includes(picked) ? picked : choices[0]
      const label = key => key.replace(':', ' · ')
      const hint = channels.length
        ? (en ? 'Use a model on this channel first.' : '使用此渠道调用模型后可调整倍率')
        : custom ? (en ? 'Expand and enter the DSH provider ID.' : '展开此项，填写 DSH 归属渠道')
          : (en ? 'Link a DSH channel first.' : '请先关联 DSH 渠道')
      return el('div', { className: 'cm-quota-rate' },
        choices.length > 1
          ? el('select', { className: 'cm-rate-model', 'aria-label': name + (en ? ' · Channel and model' : ' · 渠道和模型'),
            value: target, title: label(target), onChange: e => setPicked(e.target.value) },
            ...choices.map(key => el('option', { key, value: key }, label(key))))
          : el('span', { className: 'cm-rate-model', title: target ? label(target) : hint }, target ? label(target) : hint),
        el('button', { type: 'button', className: 'cm-btn small cm-rate-open', disabled: !target,
          title: target ? label(target) : hint, onClick: () => { if (target) openPrice(target) } },
          el('svg', { width: 14, height: 14, viewBox: '0 0 20 20', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' },
            el('path', { d: 'M2 6h3m4 0h9M2 14h9m4 0h3' }), el('circle', { cx: 7, cy: 6, r: 2 }), el('circle', { cx: 13, cy: 14, r: 2 })),
          en ? 'Adjust API multiplier' : '去调整 API 倍率'))
    }

    const modelBySource = /* MODEL_BY_SOURCE */ {}
    const sharedModelKeys = /* MODEL_SHARED */ []
    /** 额度区总装:四类来源归一成同一串卡片,已启用的排前面(顺序纯由 enabled 派生,不落盘)。 */
    function QuotasSection(props) {
      const { state, api, t, draft, setDraft } = props
      const config = state.config
      const base = draft ?? config
      const selection = props.useSessions?.(list => list.projectionsBySession?.[props.visibleSessionId(list)]?.values?.modelSelection)
      let priceKeys
      const plans = base.codingPlans ?? {}
      const sources = base.gatewayQuotas?.sources ?? []
      const entries = draft?.customBalances ?? config.customBalances ?? []
      const [removed, setRemoved] = useState(null)
      const [access, setAccess] = useState(null)
      const anchor = useRef(null), launcher = useRef(null)
      const version = useRef(0)
      useEffect(() => {
        if (!access) return
        anchor.current?.scrollIntoView?.({ block: 'start' })
        anchor.current?.focus?.({ preventScroll: true })
      }, [access])
      const launch = id => event => {
        launcher.current = event.currentTarget
        setAccess({ id, version: ++version.current })
      }
      const closePanel = () => {
        setAccess(null)
        launcher.current?.focus?.()
      }
      // 多配置形态(v1.7.0,issue #79):entries 为运行期真源;旧单配置 customBalance
      // 由 parseConfig/sanitizeConfig 迁移包装为 entries(编辑写回也走数组,单条键
      // 由服务端镜像),旧宿主快照自动兼容。
      const setEntries = (next, showSidebar = false) => {
        if (draft === null) return
        setDraft({ ...draft, ...(showSidebar ? { hideCustomBalance: false } : {}), customBalances: next, ...(next.length === 0 ? { customBalance: { ...(config.customBalance ?? {}), enabled: false, request: { url: '', headers: {} } } } : {}) })
      }
      const identities = useRef({ next: 0, keys: [] }).current
      while (identities.keys.length < entries.length) identities.keys.push(identities.next++)
      identities.keys.length = entries.length
      const removeEntry = index => {
        if (!draft) return
        setRemoved({ kind: 'custom', source: entries[index], index })
        identities.keys.splice(index, 1)
        setEntries(entries.filter((_, i) => i !== index))
      }
      const setSources = next => setDraft({ ...draft, gatewayQuotas: { ...(base.gatewayQuotas ?? {}), sources: next } })
      const removeGateway = index => {
        if (!draft) return
        setRemoved({ kind: 'gateway', source: sources[index], index })
        setSources(sources.filter((_, i) => i !== index))
      }
      const restore = (kind, source, index) => {
        if (!draft) return
        const gateway = kind === 'gateway', list = gateway ? sources : entries
        if (list.length >= (gateway ? 4 : 8) || gateway && list.some(row => row.id === source.id)) return
        const position = Number.isSafeInteger(index) ? Math.min(index, list.length) : list.length
        const next = [...list.slice(0, position), source, ...list.slice(position)]
        if (gateway) setSources(next)
        else { identities.keys.splice(position, 0, identities.next++); setEntries(next) }
        setRemoved(null)
      }
      const setEntry = (index, patch, showSidebar) => setEntries(entries.map((e, i) => i === index ? { ...e, ...patch } : e), showSidebar)
      const addEntry = (adapter = 'custom') => {
        if (entries.length >= 8) return
        if (adapter === 'openai-credits') {
          if (entries.some(entry => entry.adapter === adapter)) return
          setEntries([...entries, { adapter, enabled: false, label: 'OpenAI API 赠送额度（预估）', labelEn: 'OpenAI API credits (estimate)',
            grantAmount: 0, grantStart: '', grantExpiry: '', display: 'both', unit: 'USD', refreshMinutes: 15,
            dashboardUrl: 'https://platform.openai.com/settings/organization/billing/credit-grants',
            request: { url: 'https://api.openai.com/v1/organization/costs', method: 'GET', headers: {} }, extract: {} }])
          return
        }
        if (adapter === 'workbuddy2api') {
          setEntries([...entries, { enabled: false, label: 'WorkBuddy2API 积分', labelEn: 'WorkBuddy2API credits', display: 'both', unit: 'CREDITS', refreshMinutes: 15,
            request: { url: 'http://127.0.0.1:8790/api/credits/expiry?package_limit=1', method: 'GET', headers: { 'X-Admin-Token': '{{WORKBUDDY2API_ADMIN_TOKEN}}' } },
            extract: { remaining: 'summary.available_remaining' }, allowedHosts: ['127.0.0.1:8790'], allowInsecureHttp: false }])
          return
        }
        setEntries([...entries, {
          ...(adapter !== 'custom' ? { adapter } : {}),
          enabled: false,
          label: adapter === 'tokenrhythm' ? 'Token Rhythm' : adapter === 'aliyun' ? '千问 / 阿里云' : '',
          labelEn: adapter === 'tokenrhythm' ? 'Token Rhythm' : adapter === 'aliyun' ? 'Qianwen / Alibaba Cloud' : '',
          display: 'both',
          unit: adapter !== 'custom' ? 'CNY' : 'USD',
          refreshMinutes: 15,
          request: { url: adapter === 'tokenrhythm' ? 'https://tokenrhythm.studio/api/wallet/summary' : adapter === 'aliyun' ? 'https://business.aliyuncs.com/' : '', method: adapter === 'aliyun' ? 'POST' : 'GET', headers: {} },
          extract: {},
          allowedHosts: [],
        }])
      }
      const addGateway = (type = 'cliproxyapi') => {
        if (sources.length >= 4 || draft === null) return
        const agyLink = type === 'agy-link', agyAcp = type === 'antigravity-acp', subs = type === 'subscriptions', manager = type === 'antigravity-manager', magpie = type === 'magpie', superGrok = type === 'supergrok'
        const label = superGrok ? 'SuperGrok' : subs ? 'dsh-plugin-subscriptions' : agyAcp ? 'Antigravity ACP' : agyLink ? 'Antigravity' : manager ? 'Antigravity-Manager' : magpie ? 'Magpie' : 'CLIProxyAPI'
        const baseURL = agyLink || agyAcp || subs || superGrok ? '' : manager ? 'http://127.0.0.1:8045' : magpie ? '' : 'http://127.0.0.1:8317'
        setDraft({
          ...draft,
          gatewayQuotas: {
            ...(draft.gatewayQuotas ?? config.gatewayQuotas ?? {}),
            sources: [...sources, { id: superGrok ? 'supergrok' : subs ? 'subscriptions' : agyAcp ? 'antigravity-acp' : agyLink ? 'agy-link' : 'gateway-' + Date.now().toString(36), type, label, baseURL, enabled: agyLink || agyAcp || subs || superGrok, display: 'both', refreshMinutes: 15, includeProviders: superGrok ? ['xai'] : subs ? ['codex', 'claude', 'antigravity', 'xai'] : manager || agyLink || agyAcp ? ['antigravity'] : magpie ? [] : GATEWAY_PROVIDERS, allowedHosts: [], allowInsecureHttp: false }],
          },
        })
      }
      const locale = resolveLocale(config)
      const en = locale === 'en', canConnect = !!(props.modelPage && api?.loadQuotaModels)
      const items = [
        ...sources.map((source, index) => ({ kind: 'gateway', key: 'gw-' + source.id, index, config: source,
          name: source.label || source.id || t('gatewayQuotaTitle') })),
        { kind: 'go', key: 'go', config: base.goQuota, name: t('goQuotaTitle') },
        ...CODING_PLAN_ROWS.map(({ id, labelKey }) => ({ kind: 'plan', key: 'plan-' + id, planId: id, labelKey,
          config: plans[id], name: t(labelKey) })),
        ...entries.map((entry, index) => ({ kind: 'custom', key: 'cb-' + identities.keys[index], index, config: entry,
          name: '#' + (index + 1) + ' · ' + (resolveCustomBalanceLabel(entry, locale) || t('customBalanceTitle')) })),
      ].map(item => ({ ...item, enabled: item.kind === 'go' ? item.config?.enabled !== false : item.config?.enabled === true }))
      // 仅提升未启用的赞助项，启用后沿用所有来源的原有排序。
      const visible = sortQuotaCards(items.filter(item => !item.config?.settingsHidden))
      const sponsor = visible.findIndex(item => item.planId === 'modelgo' && !item.enabled)
      const firstDisabled = visible.findIndex(item => !item.enabled)
      if (sponsor > firstDisabled) visible.splice(firstDisabled, 0, ...visible.splice(sponsor, 1))
      const setHidden = (item, settingsHidden) => {
        if (!draft) return
        const next = { ...item.config, settingsHidden }
        if (item.kind === 'go') setDraft({ ...draft, goQuota: next })
        else if (item.kind === 'plan') setDraft({ ...draft, codingPlans: { ...plans, [item.planId]: next } })
        else if (item.kind === 'gateway') setSources(sources.map((source, i) => i === item.index ? next : source))
        else setEntry(item.index, { settingsHidden })
      }
      const hidden = items.filter(item => item.config?.settingsHidden)
      const cardOf = item => {
        const shared = { key: item.key, state, api, t, draft, setDraft, onHide: draft ? () => setHidden(item, true) : undefined }
        const source = item.config
        const preset = modelBySource[item.kind === 'go' ? 'goQuota' : item.kind === 'plan' ? 'codingPlans.' + item.planId
          : item.kind === 'custom' ? 'custom:' + source.adapter : '']
        const command = item.planId === 'commandcode' && config.codingPlans?.commandcode?.enabled === true
        if (canConnect && (item.enabled || item.planId === 'modelgo') && (preset || command)) {
          const label = en ? 'Add models' : '接入模型'
          const shareKey = sharedModelKeys.includes(preset)
          if (shareKey) {
            // Reuse the credential saved by the original quota editor. Never
            // pass a key, cookie or token through the model panel props.
            const source = item.kind === 'go' ? 'goQuota' : 'codingPlans.' + item.planId
            shared.api = { ...api, async setCredential(target, value) {
              const result = await api.setCredential(target, value)
              const [savedSource, accountId = 'default'] = target.split('@')
              const selected = result?.state?.config?.queryAccounts?.[source]?.selected ?? 'default'
              if (result?.ok && savedSource === source && selected === accountId) {
                launcher.current = null
                setAccess({ id: preset, version: ++version.current, accountId })
              }
              return result
            } }
          }
          shared.modelAction = el('div', { className: 'cm-model-entry' },
            el('button', { type: 'button', className: 'cm-btn small', 'data-connect-model': preset ?? 'commandcode',
              'aria-label': label + ' · ' + item.name, onClick: command ? props.openCommandCode : launch(preset) }, label),
            shareKey && el('span', { className: 'cm-hint' }, en
              ? 'Saving this API key also loads the model list.' : '保存此额度的 API Key 后会自动获取模型列表。'),
            item.planId === 'modelgo' && el('span', { className: 'cm-hint' }, en
              ? 'Use a model API key. Balance checks are optional.' : '只需模型 API Key，可单独接入，无需开启余额查询。'))
        }
        if (item.enabled && props.openPrice && (item.kind === 'custom'
          || item.kind === 'gateway' && ['cliproxyapi', 'magpie', 'antigravity-manager'].includes(source.type)
          || ['modelgo', 'openrouter', 'siliconflow', 'tokenplus'].includes(item.planId))) {
          const id = item.planId ?? (item.kind === 'custom' ? item.index : source.id)
          const saved = item.kind === 'custom' ? config.customBalances?.[id]
            : item.kind === 'gateway' ? config.gatewayQuotas?.sources?.find(s => s.id === id) : config.codingPlans?.[id]
          // A removed or edited entry can reuse a previous index before autosave completes.
          const same = saved?.enabled && saved.request?.url === source.request?.url && saved.dashboardUrl === source.dashboardUrl
            && saved.baseURL === source.baseURL && saved.label === source.label && saved.labelEn === source.labelEn
            && JSON.stringify(saved.channels ?? []) === JSON.stringify(source.channels ?? [])
          const directory = state.modelDirectory
          const linked = same ? directory?.routes?.[item.kind + ':' + id] : null
          const ids = linked ?? (directory?.routes && directory.providers ? [] : source.channels?.length
            ? source.channels : [item.planId, source.label, source.labelEn, source.id, source.type, source.adapter])
          const channels = ids.map(priceChannel).filter(Boolean)
          priceKeys ??= quotaPriceKeys(state, base, selection)
          const choices = priceKeys.filter(key => {
            const split = key.indexOf(':'), channel = key.slice(0, split)
            return channels.includes(channel) && props.billingClassOfLocal?.(channel, key.slice(split + 1), base) !== 'plan'
          })
          shared.priceAction = el(QuotaRateAction, { choices, channels,
            en: locale === 'en', openPrice: props.openPrice, name: item.name, custom: item.kind === 'custom' })
        }
        if (item.kind === 'plan') return el(QuotaSettingsCard, { ...shared, planId: item.planId, labelKey: item.labelKey, targeted: item.planId === props.targetPlan })
        if (item.kind === 'go') return el(GoQuotaCard, { ...shared, connection: el(GoConnection, { state, draft, setDraft }),
          accountRows: el(Fragment, null, state.goQuota?.accountQuotas?.map(row => el(AccountQuotaRow, { key: row.accountId, row, planId: 'go', api, t, config })), shared.modelAction) })
        if (item.kind === 'gateway') return el(QuotaSettingsCard, { ...shared, mode: 'gateway', index: item.index, onRemove: () => removeGateway(item.index) })
        return el(CustomBalanceEntryPanel, { ...shared, entry: entries[item.index], index: item.index, canRemove: true,
          sidebarHidden: base.hideCustomBalance, onPatch: (patch, showSidebar) => setEntry(item.index, patch, showSidebar),
          onRemove: () => removeEntry(item.index),
        })
      }
      return el('div', null,
        el('div', { className: 'cm-budget-head cm-quota-intro' }, el('p', { className: 'cm-note' }, en
          ? 'Enabled sources appear first. Select a name for settings. You can add up to 8 custom balances and 4 gateways.'
          : '勾选后置顶，点击名称展开设置。最多可添加 8 条自定义余额和 4 个网关。'),
          canConnect && el('button', { type: 'button', className: 'cm-btn small primary', 'aria-expanded': !!access,
            'data-connect-model': 'all', onClick: access ? closePanel : launch('') },
            access ? (en ? 'Close setup' : '收起接入') : (en ? 'Add API key & models' : '添加密钥和模型')),
          el('button', { type: 'button', className: 'cm-btn small', onClick: props.openDisplay }, t('quotaOpenDisplay'))),
        access && el('div', { className: 'cm-model-anchor', ref: anchor, tabIndex: -1 },
          el(props.modelPage, { key: access.version, api, state, draft, en, initialId: access.id, savedAccount: access.accountId,
            onClose: closePanel, load: api.loadQuotaModels })),
        el('label', { className: 'cm-check', title: t('translateGatewayQuotaLabelsHint') },
          el('input', { type: 'checkbox', checked: base.translateGatewayQuotaLabels !== false,
            onChange: event => setDraft({ ...base, translateGatewayQuotaLabels: event.target.checked }) }),
          t('translateGatewayQuotaLabels')),
        el(QuotaSettingsCard, { mode: 'recovery', api, sources, entries, removed, restore, locale: resolveLocale(config) }),
        el('div', { className: 'cm-quota-list' }, visible.map(cardOf)),
        el('div', { className: 'cm-buttons' },
          el('button', { className: 'cm-btn small', onClick: () => addGateway(), disabled: sources.length >= 4 }, t('gatewaySourceAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addGateway('antigravity-manager'), disabled: sources.length >= 4 }, t('managerQuotaAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addGateway('magpie'), disabled: sources.length >= 4 || sources.some(source => source.type === 'magpie') }, resolveLocale(config) === 'en' ? 'Add Magpie gateway' : '添加 Magpie 网关'),
          el('button', { className: 'cm-btn small', onClick: () => addGateway('agy-link'), disabled: sources.length >= 4 || sources.some(source => source.type === 'agy-link') }, t('agyLinkQuotaAdd')),
          el('button', { type: 'button', className: 'cm-btn small', onClick: () => addGateway('antigravity-acp'), disabled: sources.length >= 4 || sources.some(source => source.type === 'antigravity-acp') }, t('antigravityAcpQuotaAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addGateway('subscriptions'), disabled: sources.length >= 4 || sources.some(source => source.type === 'subscriptions') }, t('subscriptionsQuotaAdd')),
          el('button', { type: 'button', className: 'cm-btn small', onClick: () => addGateway('supergrok'), disabled: sources.length >= 4 || sources.some(source => source.type === 'supergrok') }, resolveLocale(config) === 'en' ? 'Add native SuperGrok' : '添加原生 SuperGrok'),
          el('button', { className: 'cm-btn small', disabled: entries.length >= 8,
            onClick: () => setEntries([...entries, { adapter: 'manual-quota', enabled: false, label: '手动套餐账号', labelEn: 'Manual plan account', display: 'both', unit: 'CREDITS', refreshMinutes: 15,
              request: { url: '', method: 'GET', headers: {} }, extract: {} }]) }, resolveLocale(config) === 'en' ? 'Add any plan account manually' : '添加任意套餐账号（手动记录）'),
          el('button', { className: 'cm-btn small', onClick: () => addEntry(), disabled: entries.length >= 8 }, t('customBalanceAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('aliyun'), disabled: entries.length >= 8 }, t('aliyunBalanceAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('tokenrhythm'), disabled: entries.length >= 8 }, t('tokenRhythmBalanceAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('openai-credits'), disabled: entries.length >= 8 || entries.some(entry => entry.adapter === 'openai-credits') }, t('openAiCreditAdd')),
          el(QuotaSettingsCard, { mode: 'add-fireworks', disabled: entries.length >= 8, onAdd: entry => setEntries([...entries, entry]) }),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('workbuddy2api'), disabled: entries.length >= 8 }, t('workBuddyBalanceAdd')),
          el('p', { className: 'cm-note' }, t('workBuddyBalanceNote'))),
        hidden.length > 0 && el('details', { className: 'cm-quota-hidden' },
          el('summary', null, t('quotaHiddenGroup') + ' (' + hidden.length + ')'),
          hidden.map(item => el('div', { key: item.key, className: 'cm-budget-head' }, el('span', null, item.name),
            el('button', { type: 'button', className: 'cm-btn small', disabled: !draft,
              'aria-label': t('quotaShow') + ' · ' + item.name, onClick: () => setHidden(item, false) }, t('quotaShow'))))))
    }
