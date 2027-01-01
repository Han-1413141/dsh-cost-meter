    function GoConnection({ state, draft, setDraft }) {
      const settings = draft?.goQuota ?? state.config.goQuota
      const quota = state.goQuota ?? {}
      const en = uiMode(resolveLocale(state.config))
      const group = state.config.queryAccounts?.goQuota
      const account = group?.accounts?.find(row => row.id === group.selected)?.label || quota.accountLabel || (uiText(en, '默认账号', 'Default account'))
      const source = ({
        auto: uiText(en, 'OpenCode CLI 登录凭据', 'OpenCode CLI login'),
        env: uiText(en, '宿主环境变量', 'Host environment variable'),
        legacy: uiText(en, '旧配置', 'Legacy configuration'),
      })[quota.keySource] || (uiText(en, 'DSH 凭据库', 'DSH credential store'))
      return el('fieldset', { className: 'cm-field' },
        el('legend', null, uiText(en, 'OpenCode Go 连接', 'OpenCode Go connection')),
        el('label', { className: 'cm-check' },
          el('input', { type: 'checkbox', checked: settings?.useCliLogin === true, disabled: !draft,
            onChange: event => setDraft({ ...draft, goQuota: { ...settings, useCliLogin: event.target.checked } }) }),
          uiText(en, '允许使用 OpenCode CLI 登录信息', 'Allow OpenCode CLI login data')),
        el('p', { className: 'cm-note' }, uiText(en, '启用后，默认账号缺少 DSH 或环境变量密钥时，读取 OPENCODE_AUTH_CONTENT 或 auth.json 中的 Go 密钥向 opencode.ai 查额度。', 'When quota checks are on and the default account has no DSH or environment key, read OPENCODE_AUTH_CONTENT or auth.json and send the Go key to opencode.ai for quota checks.')),
        el('p', null, account, ' · ', quota.keyConfigured ? [source, quota.keyRef].filter(Boolean).join(' · ') : uiText(en, '未找到凭据', 'No credential found')),
        el('p', null, quota.lastSuccessAt
          ? (uiText(en, '上次成功查询额度：', 'Last successful quota check: ')) + new Date(quota.lastSuccessAt).toLocaleString()
          : uiText(en, '额度凭据尚未验证。', 'Quota credential has not been verified.')),
        quota.routeConfigured && el('p', { className: 'cm-note' }, uiText(en, '已找到 Go 模型配置，可在「模型」中测试调用。', 'Go model profile detected. Test inference in Models.')),
        el('a', { href: 'https://opencode.ai/docs/console/harnesses/#get-an-api-key', target: '_blank', rel: 'noopener noreferrer' }, uiText(en, '获取 Go 个人密钥 ↗', 'Get a personal Go key ↗')),
        el('p', { className: 'cm-note' }, uiText(en, '这里的账号用于查询额度。模型调用使用的账号在模型提供商中设置。', 'Accounts here select which quota to query. Configure inference accounts in your model provider.')),
        el('p', { className: 'cm-note' }, uiText(en, '开启 Extra Usage 后，达到限额的请求可扣除 Console 余额。DSH 提供的 Token 用量没有这笔扣费明细，实际支出请查看 Console。', 'When Extra Usage is enabled, Console can charge credits after a limit is reached. DSH token usage does not report that per-request charge. Check Console for actual charges.')))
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

    function quotaPriceActions(props, items, selection, en) {
      const actions = new Map()
      if (!props.openPrice) return actions
      const { state, draft } = props, config = state.config, base = draft ?? config
      let priceKeys
      for (const item of items) {
        const source = item.config
        if (source?.settingsHidden || !item.enabled || !(item.kind === 'custom'
          || item.kind === 'gateway' && ['cliproxyapi', 'magpie', 'qoder', 'antigravity-manager'].includes(source.type)
          || ['modelgo', 'modelgo-cn', 'openrouter', 'siliconflow', 'tokenplus'].includes(item.planId))) continue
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
        actions.set(item.key, el(QuotaRateAction, { choices, en, openPrice: props.openPrice, name: item.name }))
      }
      return actions
    }

    function QuotaRateAction({ choices, en, openPrice, name }) {
      const [picked, setPicked] = useState('')
      const target = choices.includes(picked) ? picked : choices[0]
      const label = key => key.replace(':', ' · ')
      return el('div', { className: 'cm-quota-rate' },
        choices.length > 1
          ? el('select', { className: 'cm-rate-model', 'aria-label': name + (uiText(en, ' · 渠道和模型', ' · Channel and model')),
            value: target, title: label(target), onChange: e => setPicked(e.target.value) },
            ...choices.map(key => el('option', { key, value: key }, label(key))))
          : target && el('span', { className: 'cm-rate-model', title: label(target) }, label(target)),
        el('button', { type: 'button', className: 'cm-btn small cm-rate-open', disabled: !target,
          title: target && label(target), onClick: () => { if (target) openPrice(target) } },
          el('svg', { width: 14, height: 14, viewBox: '0 0 20 20', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' },
            el('path', { d: 'M2 6h3m4 0h9M2 14h9m4 0h3' }), el('circle', { cx: 7, cy: 6, r: 2 }), el('circle', { cx: 13, cy: 14, r: 2 })),
          uiText(en, '去调整 API 倍率', 'Adjust API multiplier')))
    }

    const modelBySource = /* MODEL_BY_SOURCE */ {}
    const sharedModelKeys = /* MODEL_SHARED */ []
    const workBuddyQuotaUrl = 'http://127.0.0.1:8790/api/credits/expiry?package_limit=1'
    /* QUOTA_SETUP */
    /* QUOTA_FINDER */
    // On finder edits only visibility and the active guide change.
    const FinderCard = React.memo?.(({ render, item }) => render(item),
      (a, b) => a.page === b.page && a.selection === b.selection && a.access === b.access
        && a.guided === b.guided && a.addingQuota === b.addingQuota && a.hidden === b.hidden)

    /** 额度区总装:四类来源归一成同一串卡片,已启用的排前面(顺序纯由 enabled 派生,不落盘)。 */
    function QuotasSection(props) {
      const { state, api, t, draft, setDraft } = props
      const config = state.config
      const base = draft ?? config
      const selection = props.useSessions?.(list => list.projectionsBySession?.[props.visibleSessionId(list)]?.values?.modelSelection)
      const plans = base.codingPlans ?? {}
      const sources = base.gatewayQuotas?.sources ?? []
      const entries = draft?.customBalances ?? config.customBalances ?? []
      useFirstQuotaCheck(config, api)
      const [removed, setRemoved] = useState(null)
      const [access, setAccess] = useState(null)
      const [newQuota, setNewQuota] = useState(null)
      const [focusKey, setFocusKey] = useState(null)
      const [finderForm, setFinderForm] = useState(false)
      const searchInput = useRef(null)
      const backToGrid = () => {
        setFocusKey(null)
        searchInput.current?.focus?.({ preventScroll: true })
        searchInput.current?.scrollIntoView?.({ block: 'nearest' })
      }
      const launcher = useRef(null)
      const version = useRef(0)
      const closePanel = () => {
        version.current++
        setAccess(null)
        launcher.current?.focus?.({ preventScroll: true })
        launcher.current = null
      }
      const togglePanel = (key, id) => event => {
        if (access?.key === key) return closePanel()
        if (focusKey === 'endpoint') setFocusKey(null)
        const button = event.currentTarget
        launcher.current = button
        setAccess({ key, id, version: ++version.current, top: access && button.getBoundingClientRect().top })
      }
      // Collapsing an earlier card can move the newly clicked button above
      // the viewport. Preserve its visual position in the host scroll area.
      useLayoutEffect(() => {
        const button = launcher.current
        if (access?.top == null || !button?.isConnected) return
        const delta = button.getBoundingClientRect().top - access.top
        if (delta >= -1) return
        let parent = button.parentElement
        const doc = button.ownerDocument
        while (parent && parent !== doc.scrollingElement) {
          if (parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(doc.defaultView.getComputedStyle(parent).overflowY)) break
          parent = parent.parentElement
        }
        if (parent) parent.scrollTop += delta
      }, [access])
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
      const addQuotaProvider = entry => {
        if (!draft || entries.length >= 8) return
        setNewQuota('cb-' + identities.next)
        setEntries([...entries, entry])
      }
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
        if (adapter === 'manual-quota' || adapter === 'fireworks') {
          const manual = adapter === 'manual-quota'
          setEntries([...entries, { adapter, enabled: false, display: 'both', refreshMinutes: 15,
            ...manual ? { label: '手动套餐账号', labelEn: 'Manual plan account', unit: 'CREDITS',
              request: { url: '', method: 'GET', headers: {} }, extract: {} }
            : { label: 'Fireworks.ai', labelEn: 'Fireworks.ai', unit: 'USD', channels: ['fireworks'],
              dashboardUrl: 'https://app.fireworks.ai/account/billing', allowedHosts: [],
              request: { url: '', method: 'GET', headers: { Authorization: 'Bearer {{FIREWORKS_API_KEY}}' } }, extract: { remaining: 'balance' } }
          }])
          return
        }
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
            request: { url: workBuddyQuotaUrl, method: 'GET', headers: { 'X-Admin-Token': '{{WORKBUDDY2API_ADMIN_TOKEN}}' } },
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
      const addGateway = (type = 'cliproxyapi', useConnector = false) => {
        if (sources.length >= 4 || draft === null) return
        const agyLink = type === 'agy-link', agyAcp = type === 'antigravity-acp', subs = type === 'subscriptions', manager = type === 'antigravity-manager', magpie = type === 'magpie', superGrok = type === 'supergrok', qoder = type === 'qoder'
        const label = superGrok ? 'SuperGrok' : subs ? 'dsh-plugin-subscriptions' : agyAcp ? 'Antigravity ACP' : agyLink ? 'Antigravity' : manager ? 'Antigravity-Manager' : magpie ? 'Magpie' : qoder ? 'Qoder2API' : 'CLIProxyAPI'
        const baseURL = agyLink || agyAcp || subs || superGrok ? '' : manager ? 'http://127.0.0.1:8045' : magpie ? '' : qoder ? 'http://127.0.0.1:8790' : 'http://127.0.0.1:8317'
        const id = superGrok ? 'supergrok' : subs ? 'subscriptions' : agyAcp ? 'antigravity-acp' : agyLink ? 'agy-link' : 'gateway-' + Date.now().toString(36)
        setDraft({
          ...draft,
          gatewayQuotas: {
            ...(draft.gatewayQuotas ?? config.gatewayQuotas ?? {}),
            sources: [...sources, { id, type, label, baseURL, enabled: agyLink || agyAcp || subs || superGrok || (magpie && useConnector), display: 'both', refreshMinutes: 15, includeProviders: superGrok ? ['xai'] : subs ? ['codex', 'claude', 'antigravity', 'xai'] : manager || agyLink || agyAcp ? ['antigravity'] : magpie || qoder ? [] : GATEWAY_PROVIDERS, allowedHosts: [], allowInsecureHttp: false }],
          },
        })
        return 'gw-' + id
      }
      const locale = resolveLocale(config)
      const en = uiMode(locale), canConnect = !!(props.modelPage && api?.loadQuotaModels)
      const planName = (id, labelKey) => {
        if (id === 'modelgo-cn') return uiText(en, 'ModelGo 中国站', 'ModelGo China')
        if (id === 'modelgo') return uiText(en, 'ModelGo 国际站', 'ModelGo Global')
        return t(labelKey)
      }
      // Refresh on the same page snapshots as FinderCard.
      const items = React.useMemo(() => [
        ...sources.map((source, index) => ({ kind: 'gateway', key: 'gw-' + source.id, index, config: source,
          name: source.label || source.id || t('gatewayQuotaTitle') })),
        { kind: 'go', key: 'go', config: base.goQuota, name: t('goQuotaTitle') },
        ...CODING_PLAN_ROWS.map(({ id, labelKey }) => ({ kind: 'plan', key: 'plan-' + id, planId: id, labelKey,
          config: plans[id], name: planName(id, labelKey) })),
        ...entries.map((entry, index) => ({ kind: 'custom', key: 'cb-' + identities.keys[index], index, config: entry,
          name: '#' + (index + 1) + ' · ' + (resolveCustomBalanceLabel(entry, locale) || t('customBalanceTitle')) })),
      ].map(item => ({ ...item, enabled: item.kind === 'go' ? item.config?.enabled !== false : item.config?.enabled === true })), [props, locale])
      const priceActions = React.useMemo(() => quotaPriceActions(props, items, selection, en), [props, items, selection, en])
      const finder = useQuotaFinder(items, en)
      const searchOrder = finder.searching ? new Map(finder.matches.map((row, index) => [row.key, index])) : null
      // 仅提升未启用的赞助项，启用后沿用所有来源的原有排序。
      const visible = sortQuotaCards(items.filter(item => !item.config?.settingsHidden))
      const sponsor = visible.findIndex(item => item.planId === 'modelgo' && !item.enabled)
      const firstDisabled = visible.findIndex(item => !item.enabled)
      if (sponsor > firstDisabled) visible.splice(firstDisabled, 0, ...visible.splice(sponsor, 1))
      // Keep the new card and its first query result next to the add form.
      const recent = visible.findIndex(item => item.key === newQuota)
      if (recent > 0) visible.unshift(...visible.splice(recent, 1))
      if (searchOrder) {
        const rank = item => searchOrder.get(item.key) ?? searchOrder.size
        visible.sort((a, b) => rank(a) - rank(b))
      }
      // Keep all editors mounted, including unsaved credential and JSON fields.
      const focused = items.find(item => item.key === focusKey)
      const guided = focused && !focused.config?.settingsHidden
      // Lift one keyed editor for this selection only. The next render restores
      // the native order, including changes to enabled sources made while editing.
      if (guided) visible.unshift(...visible.splice(visible.indexOf(focused), 1))
      const editItem = (item, patch) => {
        if (!draft) return
        const next = { ...item.config, ...patch }
        if (item.kind === 'go') setDraft({ ...draft, goQuota: next })
        else if (item.kind === 'plan') setDraft({ ...draft, codingPlans: { ...plans, [item.planId]: next } })
        else if (item.kind === 'gateway') setSources(sources.map((source, i) => i === item.index ? next : source))
        else setEntry(item.index, patch, ['both', 'sidebar'].includes(patch.display))
      }
      const setHidden = (item, settingsHidden) => editItem(item, { settingsHidden })
      const addFromFinder = (type, gateway, useConnector) => {
        if (!draft || (gateway ? sources.length >= 4 : entries.length >= 8)) return
        if (gateway) setFocusKey(addGateway(type, useConnector))
        else {
          setFocusKey('cb-' + identities.next)
          addEntry(type)
        }
      }
      useEffect(() => {
        if (focusKey && !focused && /^(gw-|cb-)/.test(focusKey)) setFocusKey(null)
      }, [focusKey, !!focused])
      const hidden = items.filter(item => item.config?.settingsHidden && (!searchOrder || searchOrder.has(item.key)))
      const presetFor = item => item.planId === 'commandcode' && item.enabled && config.codingPlans?.commandcode?.enabled === true && api.loadCommandCode
        ? 'commandcode' : modelBySource[item.kind === 'go' ? 'goQuota' : item.kind === 'plan' ? 'codingPlans.' + item.planId
          : item.kind === 'custom' ? 'custom:' + item.config.adapter : '']
      const canOpen = item => canConnect && !!presetFor(item)
      const globalOpen = access?.key === 'all'
      const addingQuota = focusKey === 'endpoint'
      const available = !access || globalOpen || visible.some(item => item.key === access.key && canOpen(item) && presetFor(item) === access.id)
      useEffect(() => {
        if (!available) {
          launcher.current = null
          setAccess(null)
        }
      }, [available])
      const modelPanel = () => el(props.modelPage, {
        key: access.version, api, state, draft, en, initialId: access.id, savedAccount: access.accountId,
        inline: !globalOpen, onClose: closePanel, load: access.id === 'commandcode' ? api.loadCommandCode : api.loadQuotaModels,
      })
      // Only a successful check with an eligible API key can offer the
      // shortcut. The host still verifies the exact account and key slot.
      const quickModel = (preset, key = preset) => !access && canConnect && draft && !props.saveError && el(props.modelPage, {
        key, api, state, draft, en, initialId: preset, inline: true, quick: true, quiet: true, load: api.loadQuotaModels,
      })
      const offerModel = (source, live) => {
        const preset = modelBySource[source]
        if (!preset || live?.status !== 'ok') return null
        // A separate model credential is eligible only on its own route. The
        // model page suppresses the shortcut when the region is ambiguous.
        if (!sharedModelKeys.includes(preset)) return quickModel(preset)
        if (!live.keyConfigured || ['auto', 'legacy'].includes(live.keySource)
          || preset === 'kimi-coding' && live.windows?.balance
          || preset === 'opencode-go' && live.keyRef && live.keyRef !== 'OPENCODE_GO_API_KEY') return null
        return quickModel(preset)
      }
      const editableName = item => item.kind === 'custom' || item.kind === 'gateway'
      const hiddenBySearch = item => searchOrder
        ? item !== focused && !searchOrder.has(item.key)
        : editableName(item) ? null : false
      const cardOf = item => {
        // Hide unmatched editors in place, preserving unsaved fields. A guide
        // may also open a new custom entry or a sibling with shared credentials.
        const shared = { key: item.key, state, api, t, draft, setDraft, priceAction: priceActions.get(item.key),
          searchProps: searchOrder && {
            hidden: hiddenBySearch(item),
            ...(editableName(item) ? finder.cardEvents(item.key) : {}),
          },
          onCloseGuide: focused === item ? backToGrid : undefined, onHide: draft ? () => setHidden(item, true) : undefined }
        const preset = presetFor(item)
        if (canOpen(item) && sharedModelKeys.includes(preset)) {
          // Reuse the credential saved by the original quota editor. A late
          // save must not reopen a card after the user switched to another.
          const accountSource = item.kind === 'go' ? 'goQuota' : 'codingPlans.' + item.planId
          shared.api = { ...api, async setCredential(target, value) {
            const pending = ++version.current
            const result = await api.setCredential(target, value)
            const [savedSource, accountId = 'default'] = target.split('@')
            const selected = result?.state?.config?.queryAccounts?.[accountSource]?.selected ?? 'default'
            if (result?.ok && savedSource === accountSource && selected === accountId && version.current === pending) {
              launcher.current = null
              setAccess({ key: item.key, id: preset, version: pending, accountId })
            }
            return result
          } }
        }
        if (canOpen(item)) {
          const expanded = access?.key === item.key && access.id === preset
          const label = expanded ? (uiText(en, '收起接入', 'Close setup')) : (uiText(en, '接入模型', 'Add models'))
          shared.modelSetup = {
            trigger: el('button', { type: 'button', className: 'cm-btn small cm-model-toggle', 'data-connect-model': preset,
              'aria-label': label + ' · ' + item.name, 'aria-expanded': expanded, onClick: togglePanel(item.key, preset) }, label),
            panel: expanded && el('div', { className: 'cm-model-inline', 'data-model-card': item.key }, modelPanel()),
          }
        }
        if (item.kind === 'plan') return el(QuotaSettingsCard, { ...shared, planId: item.planId, name: item.name, labelKey: item.labelKey, targeted: item.planId === props.targetPlan })
        if (item.kind === 'go') return el(GoQuotaCard, { ...shared, Editor: QuotaEditor, en, connection: el(GoConnection, { state, draft, setDraft }),
          accountRows: state.goQuota?.accountQuotas?.map(row => el(AccountQuotaRow, { key: row.accountId, row, planId: 'go', api, t, config })) })
        if (item.kind === 'gateway') return el(QuotaSettingsCard, { ...shared, mode: 'gateway', index: item.index, onRemove: () => removeGateway(item.index) })
        return el(CustomBalanceEntryPanel, { ...shared, entry: entries[item.index], index: item.index, canRemove: true,
          sidebarHidden: base.hideCustomBalance, onPatch: (patch, showSidebar) => setEntry(item.index, patch, showSidebar),
          onRemove: () => removeEntry(item.index),
        })
      }
      const choose = key => {
        if (key && key === focusKey) return setFocusKey(null)
        if (key && key !== access?.key) {
          // The new guide takes focus. Cancel any pending panel open as well.
          launcher.current = null
          closePanel()
        }
        if (key === 'endpoint') setFinderForm(true)
        setFocusKey(key)
      }
      const gatewayButton = (type, label, unique = true) => el('button', {
        type: 'button', className: 'cm-btn small', onClick: () => addGateway(type),
        disabled: sources.length >= 4 || unique && sources.some(source => source.type === type),
      }, label)
      const cards = visible.map(item => FinderCard
        ? el(FinderCard, { key: item.key, page: props, selection, access, addingQuota, guided: focused === item,
          hidden: hiddenBySearch(item), render: cardOf, item })
        : cardOf(item))
      const finishProvider = event => {
        setFinderForm(false)
        if (focusKey !== 'endpoint') return
        if (event) backToGrid()
        else setFocusKey(newQuota)
      }
      // The header and + menu share one keyed editor, even while it is hidden.
      if (finderForm) {
        cards.splice(addingQuota ? 0 : cards.length, 0, el('div', { key: 'finder-form', hidden: !addingQuota },
          el(QuotaProviderForm, { en, api, config, entries, onAdd: addQuotaProvider, setDraft,
            onClose: finishProvider, saveError: props.saveError })))
      }
      if (focusKey) {
        const guide = el(FinderDetails, { key: 'guide', rows: finder.rows, state, base, draft, en, focusKey, editItem, addFromFinder,
          api, t, setDraft, BalancePanel: props.BalancePanel, offerModel, useCodexQuota: props.useCodexQuota, refreshCodex: props.refreshCodex, quickModel,
          choose, backToGrid, targetIndex: guided ? 0 : -1, sessionPlan: props.sessionPlanIdOf?.(selection, base, state),
          openDisplay: props.openDisplay, openBalance: props.openBalance, saveError: props.saveError })
        cards.unshift(guide)
      }
      cards.unshift(el(FinderGrid, { key: 'finder', finder, en, choose, focusKey, searchInput }))
      return el('div', { className: 'cm-quota-settings', 'data-quota-search': finder.searching || undefined,
        'data-finder': !focusKey ? undefined : guided ? 'edit' : 'guide' },
        el('div', { className: 'cm-budget-head cm-quota-intro' },
          el(QuotaSettingsCard, { mode: 'recovery', api, sources, entries, removed, restore, locale }),
          el('div', { className: 'cm-quota-actions' },
            el('button', { type: 'button', className: 'cm-btn small', disabled: !draft,
              'aria-label': addingQuota ? uiText(en, '收起添加', 'Close form') : uiText(en, '添加额度服务商', 'Add quota provider'),
              'aria-expanded': addingQuota, 'data-add-quota-provider': true, onClick: () => choose('endpoint') },
              addingQuota ? uiText(en, '收起添加', 'Close') : uiText(en, '添加接口', 'Add API')),
            canConnect && el('button', { type: 'button', className: 'cm-btn small', 'aria-expanded': globalOpen,
              'data-connect-model': 'all', onClick: togglePanel('all', '') },
              globalOpen ? (uiText(en, '收起接入', 'Close setup')) : (uiText(en, '接入模型', 'Add models'))),
            el('button', { type: 'button', className: 'cm-btn small', onClick: props.openDisplay }, t('quotaOpenDisplay')))),
        globalOpen && modelPanel(),
        el('div', { className: 'cm-quota-list', ...finder.listEvents }, cards),
        !finder.searching && el('div', { className: 'cm-buttons' },
          gatewayButton('cliproxyapi', t('gatewaySourceAdd'), false),
          gatewayButton('antigravity-manager', t('managerQuotaAdd'), false),
          gatewayButton('magpie', uiText(en, '添加 Magpie 网关', 'Add Magpie gateway')),
          gatewayButton('qoder', uiText(en, '添加 Qoder2API 网关', 'Add Qoder2API gateway'), false),
          gatewayButton('agy-link', t('agyLinkQuotaAdd')),
          gatewayButton('antigravity-acp', t('antigravityAcpQuotaAdd')),
          gatewayButton('subscriptions', t('subscriptionsQuotaAdd')),
          gatewayButton('supergrok', uiText(en, '添加原生 SuperGrok', 'Add native SuperGrok')),
          el('button', { className: 'cm-btn small', disabled: entries.length >= 8,
            onClick: () => addEntry('manual-quota') }, uiText(en, '添加任意套餐账号（手动记录）', 'Add any plan account manually')),
          el('button', { className: 'cm-btn small', onClick: () => addEntry(), disabled: entries.length >= 8 }, t('customBalanceAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('aliyun'), disabled: entries.length >= 8 }, t('aliyunBalanceAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('tokenrhythm'), disabled: entries.length >= 8 }, t('tokenRhythmBalanceAdd')),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('openai-credits'), disabled: entries.length >= 8 || entries.some(entry => entry.adapter === 'openai-credits') }, t('openAiCreditAdd')),
          el('button', { type: 'button', className: 'cm-btn small', disabled: entries.length >= 8, onClick: () => addEntry('fireworks') }, '+ Fireworks.ai'),
          el('button', { className: 'cm-btn small', onClick: () => addEntry('workbuddy2api'), disabled: entries.length >= 8 }, t('workBuddyBalanceAdd')),
          el('p', { className: 'cm-note' }, t('workBuddyBalanceNote'))),
        hidden.length > 0 && el('details', { className: 'cm-quota-hidden' },
          el('summary', null, t('quotaHiddenGroup') + ' (' + hidden.length + ')'),
          hidden.map(item => el('div', { key: item.key, className: 'cm-budget-head' }, el('span', null, item.name),
            el('button', { type: 'button', className: 'cm-btn small', disabled: !draft,
              'aria-label': t('quotaShow') + ' · ' + item.name, onClick: () => setHidden(item, false) }, t('quotaShow'))))))
    }
