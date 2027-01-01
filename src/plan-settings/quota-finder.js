    const finderLogos = /* FINDER_LOGOS */ {}
    const finderPaths = {
      search: 'M20 20l-5-5M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0',
      plus: 'M12 5v14M5 12h14', clear: 'M6 6l12 12M18 6 6 18',
      right: 'M9 6l6 6-6 6', back: 'M20 12H4m7-7-7 7 7 7',
      down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6', check: 'M4 12l5 5 11-11',
      gateway: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
      manual: 'M4 16 17 3l4 4-13 13H4zM14 6l4 4M13 20h8',
      sidebar: 'M3 4h18v16H3zM10 4v16M6 8h1M6 11h1',
      settings: 'M3 7h5m4 0h9M3 17h9m4 0h5M8 5h4v4H8zM12 15h4v4h-4z',
      composer: 'M3 10h18v10H3zM5 5h7m4 0h3M7 15h6',
    }
    function finderIcon(name, size = 16) {
      return el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        el('path', { d: finderPaths[name] }))
    }

    function finderMark(row) {
      const brand = finderLogos[row.icon]
      return el('span', { className: 'cm-qf-mark', style: { '--brand': row.color }, 'data-brand': row.id, 'aria-hidden': true },
        brand ? el('svg', { viewBox: brand.viewBox, fillRule: brand.fillRule, width: 23, height: 23, fill: 'currentColor' },
          ...brand.paths.map((p, key) => el('path', { ...p, key })))
          : (row.id === 'modelgo' || row.id === 'modelgo-cn') && modelGoLogo ? el('img', { src: modelGoLogo, alt: '', width: 28 })
          : finderPaths[row.icon] ? finderIcon(row.icon, 21) : row.icon)
    }

    function finderSources(text) {
      const list = new Map()
      const add = (id, name, icon, color, zh, en, aliases = '', group = 'plan') =>
        list.set(id, { id, name, icon, color, note: text(zh, en), aliases, group })
      add('qwen', text('千问 Token Plan', 'Qwen Token Plan'), 'qwen', '#7652ed',
        '本地估算、CLI 或阿里云 AK', 'Local estimate, CLI or cloud AK', '千问 通义千问 阿里云 百炼 qwen qianwen bailian aliyun Alibaba Lite Essential Standard Pro')
      add('zai', text('智谱 GLM Coding Plan', 'Z.ai GLM Coding Plan'), 'zai', '#344666',
        '使用套餐专属 API Key', 'Coding Plan API key', '智谱 清言 智谱清言 zhipu bigmodel z.ai glm')
      add('kimi', 'Kimi Code', 'kimi', '#2477ee',
        '订阅查配额，开放平台查余额', 'Plan limits or API balance by key', '月之暗面 moonshot kimi coding plan', 'both')
      add('anthropic', 'Claude Pro / Max', 'claude', '#cc6240',
        '使用 Claude Code 的 OAuth 登录', 'Claude Code OAuth login', 'Anthropic Claude Code 订阅')
      add('minimax', 'MiniMax M Plan', 'minimax', '#eb416f',
        'M Plan 和 Token Plan 共用入口', 'M Plan and Token Plan API keys', 'minimax token plan 海螺 稀宇')
      add('volcengine', text('火山方舟 Coding Plan', 'Volcano Ark Coding Plan'), 'volcengine', '#2274e8',
        '两个套餐共用 AK/SK，分别查额度', 'Shared keys, separate quotas', '火山引擎 火山方舟 豆包 doubao ark volcano huoshan')
      add('volcengine-agent', text('火山方舟 Agent Plan', 'Volcano Ark Agent Plan'), 'volcengine', '#2274e8',
        '共用密钥，单独查 Agent 额度', 'Shared keys, separate Agent quota', '火山引擎 火山方舟 豆包 doubao ark volcano huoshan')
      add('go', 'OpenCode Go', 'opencode', '#5144c6',
        '个人密钥或 OpenCode CLI 登录', 'Personal key or OpenCode CLI', 'zen opencode go')
      add('mimo', text('小米 MiMo Token Plan', 'MiMo Token Plan'), 'xiaomimimo', '#ec6718',
        '使用小米开放平台 Cookie', 'MiMo console cookie', '小米 xiaomi')
      add('scnet', text('超算互联网 Token Plan', 'SCNet Token Plan'), 'SC', '#238199',
        '官网登录，也可本地估算', 'Web sign-in or local estimate', '超算互联网 国家超算 SCNet')
      add('baidu-coding', text('百度千帆 Token Plan', 'Baidu Qianfan Token Plan'), 'baiducloud', '#235ada',
        '使用百度智能云控制台 Cookie', 'Baidu Cloud console cookie', '百度 千帆 baidu qianfan')
      add('commandcode', 'CommandCode', 'commandcode', '#6859e5',
        '用 API Key 查周额度和月积分', 'Key for weekly and monthly usage', '', 'both')
      add('clinepass', 'Cline Pass', 'cline', '#3271cb',
        '用套餐密钥查小时、周、月额度', 'Key for hourly, weekly and monthly limits')
      add('factory', 'Factory · Droid', 'F', '#d85e22',
        '用 Factory Token 选择额度池', 'Select a pool with a Factory token')
      add('opendesign', 'OpenDesign', 'OD', '#7762d5',
        '设备授权、Cookie 或控制密钥', 'Device sign-in, cookie or control key')
      add('ollama-cloud', 'Ollama Cloud', 'OL', '#3c516b', '使用云端 API Key', 'Cloud API key')
      add('openkodo', 'OpenKodo', 'OK', '#118478', '使用 OpenKodo API Key', 'OpenKodo API key')
      add('modelgo', text('ModelGo 国际站', 'ModelGo Global'), 'MG', '#3768f3',
        '国际站个人访问令牌 · 赞助', 'Global access token · Sponsored', 'ModelGo Global 国际站 海外站 modelgo.ai', 'balance')
      add('modelgo-cn', text('ModelGo 中国站', 'ModelGo China'), 'MG', '#3768f3',
        '使用中国站个人访问令牌查余额', 'Use a China-site personal access token', 'ModelGo CN ModelGo China 中国站 国内站 大陆站 modelgo.com', 'balance')
      add('openrouter', 'OpenRouter', 'openrouter', '#57657f', '用 API Key 查预付额度', 'API key for prepaid credits', '', 'balance')
      add('siliconflow', text('硅基流动', 'SiliconFlow'), 'siliconcloud', '#785bea', '使用 API Key 查账户余额', 'API key for account balance', '硅基流动 siliconflow siliconcloud', 'balance')
      add('workbuddy', 'WorkBuddy', 'workbuddy', '#167cdb', '从已连接账号读取积分', 'Credits from a connected account', 'xdpool 腾讯', 'balance')
      add('trae', 'Trae', 'T', '#098361', '通过 dsh-connect-trae 查积分', 'Credits via dsh-connect-trae', '字节', 'balance')
      add('tokenplus', 'TokenPlus', 'T+', '#246ad8', '使用官网 Cookie 估算余额', 'Estimate funds with a site cookie', '', 'balance')
      add('codex', 'ChatGPT · Codex', 'openai', '#13816f', '自动识别登录账号，或指定订阅来源', 'Detect a signed-in account or select a subscription source', 'openai chatgpt plus pro codex 订阅')
      add('deepseek', text('DeepSeek 官方余额', 'DeepSeek balance'), 'deepseek', '#376cff',
        '使用登录账号或平台密钥查余额', 'Check your balance with a signed-in account or platform key', '深度求索 深求 deepseek', 'balance')
      add('aliyun', text('阿里云账户余额', 'Alibaba Cloud balance'), 'qwen', '#ee741e',
        '中国站可用金，需 RAM 密钥', 'China site funds with RAM keys', '千问 百炼 阿里云 阿里云余额 百炼余额 通义 qwen aliyun alibaba', 'balance')
      add('tokenrhythm', 'Token Rhythm', 'tokenrhythm', '#458166', '用 Cookie 或账号查余额', 'Balance by cookie or sign-in', '', 'balance')
      add('openai-credits', text('OpenAI API 赠送额度', 'OpenAI API credits'), 'openai', '#263647',
        '按组织费用估算赠金余额', 'Estimate grants from org costs', '赠金', 'balance')
      add('workbuddy2api', 'WorkBuddy2API', 'workbuddy', '#2456ad', '用管理令牌查账号池积分', 'Admin token for pool credits', '', 'balance')
      add('fireworks', 'Fireworks.ai', 'FW', '#7954ca', '需自备可信余额接口和密钥', 'Requires a balance URL and key', '', 'balance')
      add('cliproxyapi', 'CLIProxyAPI', 'gateway', '#4566d2', '连接管理端查看多账号额度', 'Read accounts via management API', 'cpa', 'gateway')
      add('antigravity-manager', 'Antigravity-Manager', 'AM', '#5162d8', '读取本地管理器的账号配额', 'Local manager accounts', '反重力', 'gateway')
      add('magpie', 'Magpie', 'MP', '#0b8389', '复用已连接的线路或填写网关地址', 'Use a connected line or enter the gateway URL', '喜鹊', 'gateway')
      add('qoder', 'Qoder2API', 'QD', '#6d28d9', '读取 qoder2api-hub 的积分构成', 'Hub credit balance and breakdown', 'qoder 千问', 'gateway')
      add('agy-link', 'Antigravity', 'AG', '#2976e8', '通过 agy-link 读取额度', 'Read quota via agy-link', '反重力 google gemini', 'gateway')
      add('antigravity-acp', 'Antigravity ACP', 'AC', '#385aa2', '使用已连接的 ACP 账号', 'Use the connected ACP account', '反重力 google gemini', 'gateway')
      add('subscriptions', 'dsh-plugin-subscriptions', 'S', '#00957c', '汇总订阅插件中的账号额度', 'Accounts from Subscriptions', '订阅插件 codex claude xai', 'gateway')
      add('supergrok', 'SuperGrok', 'SG', '#344666', '在卡片内登录，取代聚合来源的 xAI 额度', 'Sign in on the card. Replaces aggregated xAI quota', 'xai grok', 'gateway')
      add('manual-quota', text('手动记录', 'Record manually'), 'manual', '#99722a', '没有查询接口也能记录余量', 'Enter remaining quota yourself', '自定义', 'custom')
      add('endpoint', text('自定义接口', 'Custom endpoint'), 'gateway', '#326cec', '用 HTTPS 接口自动查余额', 'Query an HTTPS balance API', '自定义服务商 url', 'custom')
      return list
    }

    function finderRows(items, text) {
      const catalog = finderSources(text)
      const rows = []
      for (const item of items) {
        const cfg = item.config
        const workbuddy = item.kind === 'custom' && cfg.request?.url === workBuddyQuotaUrl
          && cfg.request.headers?.['X-Admin-Token'] === '{{WORKBUDDY2API_ADMIN_TOKEN}}'
        const id = item.planId ?? (item.kind === 'go' ? 'go' : item.kind === 'gateway' ? cfg.type : workbuddy ? 'workbuddy2api' : cfg.adapter)
        const label = item.kind === 'custom' || item.kind === 'gateway'
        const info = catalog.get(id) ?? { ...catalog.get('endpoint'), name: item.name, id: 'custom', group: 'balance',
          note: text('已添加的自定义来源', 'Custom source') }
        const catalogEntry = subscriptionCatalog[id]
        const tiers = [...catalogEntry?.tiers ?? [], ...catalogEntry?.legacyTiers ?? []]
        const brand = id === 'go' ? 'OpenCode' : info.name.split(' ')[0]
        rows.push({ ...info, item, key: item.key, title: label ? item.name : info.name,
          labels: [item.name, cfg?.label, cfg?.labelEn, ...tiers, ...tiers.map(tier => brand + tier)].join(' ') })
      }
      // Keep the custom actions available even when an entry of that kind exists.
      for (const [id, info] of catalog) {
        if (!['codex', 'deepseek'].includes(id) && info.group !== 'gateway' && !['aliyun', 'tokenrhythm', 'openai-credits',
          'workbuddy2api', 'fireworks', 'manual-quota', 'endpoint'].includes(id)) continue
        if (info.group !== 'custom' && rows.some(r => r.id === id)) continue
        rows.push({ ...info, title: info.name, key: id })
      }
      return rows
    }

    // Editorial estimates, not account or installation telemetry. Recognition
    // uses public developer surveys and model usage. Likelihood prioritizes
    // common DSH workflows, supported subscriptions and ease of connection.
    const recognition = [
      'codex', 'anthropic', 'deepseek', 'qwen', 'kimi', 'zai', 'minimax', 'openrouter', 'volcengine',
      'ollama-cloud', 'trae', 'aliyun', 'openai-credits', 'go', 'siliconflow', 'mimo', 'baidu-coding',
      'supergrok', 'agy-link', 'workbuddy', 'clinepass', 'volcengine-agent', 'factory', 'fireworks', 'scnet',
      'cliproxyapi', 'antigravity-manager', 'antigravity-acp', 'subscriptions', 'modelgo', 'commandcode', 'qoder',
      'opendesign', 'workbuddy2api', 'tokenplus', 'openkodo', 'magpie', 'tokenrhythm',
    ]
    const likelihood = [
      'deepseek', 'qwen', 'zai', 'kimi', 'minimax', 'codex', 'anthropic', 'volcengine', 'siliconflow',
      'openrouter', 'go', 'mimo', 'modelgo', 'volcengine-agent', 'workbuddy', 'aliyun', 'baidu-coding', 'trae', 'scnet',
      'cliproxyapi', 'subscriptions', 'ollama-cloud', 'agy-link', 'antigravity-manager', 'clinepass', 'qoder',
      'openai-credits', 'antigravity-acp', 'workbuddy2api', 'factory', 'supergrok', 'tokenplus', 'commandcode',
      'tokenrhythm', 'magpie', 'opendesign', 'openkodo', 'fireworks',
    ]
    // Two separate accounts share one brand rank. Filtering still works per site.
    const finderBrand = id => id === 'modelgo-cn' ? 'modelgo' : id
    function finderRank(id, mode) {
      const brand = finderBrand(id)
      const popularity = recognition.indexOf(brand)
      const adoption = likelihood.indexOf(brand)
      if (popularity < 0 || adoption < 0) return Number.MAX_SAFE_INTEGER
      if (mode === 'popularity') return popularity
      if (mode === 'adoption') return adoption
      return popularity + 2 * adoption
    }

    function finderMatch(rows, query, editingKey) {
      const clean = s => s.normalize('NFKC').toLowerCase().replace(/[\s/._·()（）-]+/g, '')
      const words = query.trim().normalize('NFKC').split(/[\s_/-]+|(?<=[\u3400-\u9fff])(?=[a-z0-9])|(?<=[a-z0-9])(?=[\u3400-\u9fff])/i).map(clean).filter(Boolean)
      return rows.filter(r => {
        // A name can stop matching on the first keystroke. Keep the editor
        // and its rank until focus leaves the card or the query changes.
        if (r.key === editingKey) return true
        const value = clean([r.id, r.title, r.name, r.aliases, r.labels, r.note].join('|'))
        return words.every(word => value.includes(word))
      })
    }

    function FinderPlacement({ item, base, editItem, text, draft, sessionPlan }) {
      const flexible = item.kind === 'go' || item.kind === 'plan'
      const cfg = item.config ?? {}
      const display = cfg.display ?? 'settings'
      const value = flexible && quotaPlacementValue(cfg, base.quotaStrip, item.kind === 'go' ? 'go' : 'plans')
      const selected = {
        sidebar: ['sidebar', 'both'].includes(display) && !(item.kind === 'custom' && base.hideCustomBalance),
        settings: ['settings', 'both'].includes(display),
        composer: flexible && (value === 'all' || value.endsWith('composer')),
      }
      const toggle = key => {
        const next = { ...selected, [key]: !selected[key] }
        const place = next.sidebar ? next.settings ? 'both' : 'sidebar' : next.settings ? 'settings' : 'off'
        if (!flexible) return editItem(item, { display: place })
        const withStrip = { off: 'composer', both: 'all', sidebar: 'sidebar-composer', settings: 'settings-composer' }
        editItem(item, { ...quotaPlacementPatch(next.composer ? withStrip[place] : place),
          ...(item.kind === 'plan' ? { sidebarAfterSuccess: false } : {}) })
      }
      const options = [['sidebar', text('侧栏', 'Sidebar')], ['settings', text('设置页', 'Settings')]]
      if (flexible) options.push(['composer', text('输入框上方', 'Above input')])
      return el('div', { className: 'cm-qf-placement' },
        el('strong', null, text('显示位置', 'Show in')),
        el('div', { className: 'cm-qf-places' }, ...options.map(([key, title]) =>
          el('button', { key, type: 'button', disabled: !draft, 'aria-pressed': selected[key], 'data-qf-place': key,
            onClick: () => toggle(key) }, finderIcon(key), title, selected[key] && finderIcon('check', 14)))),
        flexible && base.quotaStrip?.followSession && sessionPlan !== undefined && sessionPlan !== (item.planId ?? 'go')
          && (selected.sidebar || selected.composer) && el('small', null,
            text('已开启「跟随当前会话」。此套餐与会话不匹配，侧栏和输入区会隐藏它。', 'Follow session is on. This plan does not match the session and is hidden from its sidebar and input area.')),
        item.kind === 'custom' && base.hideCustomBalance && el('small', null,
          text('选侧栏也会打开自定义余额的总显示开关。', 'Selecting Sidebar also enables the custom balance section.')))
    }

    // Focus the existing control. Never open an authorization dialog, enable
    // a query or read a credential as part of navigating the page.
    function jumpToSetup(event, selector) {
      const guide = event.currentTarget.closest('.cm-qf')
      const card = guide.parentElement.querySelectorAll(':scope > .cm-quota-card')[Number(guide.dataset.qfTarget)]
      const expand = card?.querySelector('.cm-collapse-h')
      if (expand?.getAttribute('aria-expanded') === 'false') expand.click()
      const details = card?.querySelector('.cm-qf-advanced')
      if (details) details.open = true
      requestAnimationFrame(() => {
        if (!card?.isConnected) return
        const target = card.querySelector(selector) ?? expand
        target?.scrollIntoView({ block: 'center' })
        target?.focus({ preventScroll: true })
      })
    }

    // Match normalizeMiniMaxBaseUrl. Never display raw URLs with paths or credentials.
    function miniMaxDestination(value = '') {
      if (typeof value !== 'string' || value.length > 2048) return null
      const address = value.trim()
      if (!address) return ''
      if (!/^https:\/\/[^/?#]+\/?$/i.test(address) || /[\s\\@?#]/.test(address)) return null
      try { return new URL(address).origin } catch { return null }
    }

    function FinderGuide(props) {
      const { row, state, text, choose, draft, base, editItem, addFromFinder, saveError } = props
      const { id, item } = row
      const action = (title, run, disabled = false) => el('button', { type: 'button', className: 'cm-qf-primary', disabled, onClick: run }, title, finderIcon('right', 15))
      const paragraph = message => el('p', { className: 'cm-qf-copy' }, message)
      const heading = el('div', { className: 'cm-qf-heading' }, finderMark(row), el('div', null,
        el('strong', null, row.title), paragraph(row.note)))
      if (id === 'deepseek' || id === 'codex') return el(Fragment, null,
        heading, el(FinderOfficial, props),
        saveError && paragraph(text('设置未保存，请检查页面提示。', 'Settings were not saved. Check the page for errors.')))
      if (!item) {
        const gateway = row.group === 'gateway'
        const auto = ['agy-link', 'antigravity-acp', 'subscriptions', 'supergrok'].includes(id)
        const full = gateway ? base.gatewayQuotas?.sources?.length >= 4 : base.customBalances?.length >= 8
        if (full) return el(Fragment, null, heading, paragraph(gateway
          ? text('已用满 4 个网关名额，请先移除不使用的网关。', 'All 4 gateway slots are in use. Remove an unused gateway first.')
          : text('已用满 8 个自定义名额，请先移除不使用的配置。', 'All 8 custom slots are in use. Remove an unused source first.')))
        if (id === 'endpoint') return el(Fragment, null, heading, paragraph(
          text('密钥请单独填写，保存后自动查询。', 'Enter the key separately. Saving starts checks.')))
        if (id === 'magpie') return el(Fragment, null, heading,
          paragraph(text('直接使用 Magpie 连接器的第一条已配置线路及其凭据，也可另填地址。', 'Use the first configured Magpie line and its credentials, or enter a different URL.')),
          el('div', { className: 'cm-qf-groups' },
            action(text('使用已有线路并启用', 'Enable with existing line'), () => addFromFinder(id, true, true), !draft),
            el('button', { type: 'button', className: 'cm-qf-link', onClick: () => addFromFinder(id, true), disabled: !draft },
              text('手动配置', 'Configure manually'))))
        return el(Fragment, null, heading,
          action(auto ? text('添加并启用', 'Add and enable') : id === 'manual-quota' ? text('添加手动记录', 'Add manual entry')
            : text('添加配置卡', 'Add card'), () => addFromFinder(id, gateway), !draft))
      }
      if (item.config?.settingsHidden) return el(Fragment, null, heading, paragraph(
        text('这张卡已从设置页隐藏。恢复后可继续配置，原来的查询开关保持不变。', 'This card is hidden. Restore it to edit it without changing its query switch.')),
        action(text('恢复并查看', 'Restore card'), () => editItem(item, { settingsHidden: false }), !draft))
      const live = item.kind === 'plan' ? state.codingPlans?.[id] : item.kind === 'go' ? state.goQuota
        : item.kind === 'gateway' ? state.gatewayQuotas?.find(s => s.id === item.config.id)
        : state.customBalances?.find(s => s.index === item.index)
      const manual = id === 'manual-quota'
      const querySetup = id === 'qwen' ? ['[data-qf-source]', text('选择额度来源', 'Choose source')]
        : id === 'opendesign' ? item.enabled && ['[data-cm-action=opendesign-login]', text('前往设备授权', 'Device sign-in')]
        : id === 'fireworks' ? ['[data-fireworks-endpoint]', text('填写接口', 'Enter endpoint')]
        : id === 'openai-credits' ? ['.cm-collapse-body input[type=number]', text('填写赠金', 'Enter grant')]
        : manual ? ['.cm-collapse-body input[type=number]', text('填写余量', 'Enter amounts')]
        : (item.kind === 'go' || item.kind === 'plan') && !['volcengine-agent', 'workbuddy', 'trae', 'scnet'].includes(id)
          ? ['[data-cm-credential-edit], input[type=password]', text('管理凭据', 'Manage credentials')] : null
      const saved = item.kind === 'go' ? state.config.goQuota : item.kind === 'plan' ? state.config.codingPlans?.[id]
        : item.kind === 'gateway' ? state.config.gatewayQuotas?.sources?.find(s => s.id === item.config.id) : state.config.customBalances?.[item.index]
      const pending = JSON.stringify(saved) !== JSON.stringify(item.config)
      const destination = id === 'minimax' && miniMaxDestination(item.config?.baseUrl)
      const destinationBlocked = id === 'minimax' && (destination === null || destination !== miniMaxDestination(saved?.baseUrl))
      const autoSidebar = item.kind === 'plan' && item.config?.sidebarAfterSuccess === undefined
        && (item.config?.display ?? 'settings') === 'settings'
      const hidden = item.config?.display === 'off' && item.config?.showInComposer !== true
      const status = saveError ? text('设置未保存，请检查下方提示。', 'Settings were not saved. Check the form below.')
        : hidden ? text('当前不显示额度。请至少选择一个位置。', 'No quota is shown. Choose at least one location.')
        : pending ? text('正在保存…', 'Saving…')
        : manual && !item.config.quotaReading ? text('填好余量，点「记录并启用」。', 'Enter the amount, then record and enable.')
        : !item.enabled ? autoSidebar ? text('首次查询成功后也会显示在侧栏。', 'The first successful check also adds the sidebar.') : ''
        : live?.status === 'error' ? text('查询失败', 'Check failed')
        : manual ? text('按最近一次手动记录显示。', 'Uses your last manual reading.')
        : live?.status === 'ok' ? text('上次查询成功', 'Last check succeeded')
        : live?.status === 'loading' ? text('正在查询…', 'Checking…')
        : ''
      const sharedKeys = id === 'volcengine' || id === 'volcengine-agent'
      const owner = item.kind === 'go' ? 'goQuota' : 'codingPlans.' + (sharedKeys ? 'volcengine' : id)
      const setupKey = JSON.stringify([row.key, id, item.index, base.queryAccounts?.[owner]?.selected ?? 'default',
        item.config?.quotaSource, item.config?.baseURL, item.config?.baseUrl, item.config?.request?.url,
        item.config?.workspaceId, item.config?.tenantId])
      const instructions = id === 'minimax' ? destination === null
        ? text('请填写可信的 HTTPS 域名，或留空使用官方站点。', 'Enter a trusted HTTPS origin or leave it blank for official sites.')
        : text('密钥仅发往 ', 'Key sent only to ') + (destination || text('MiniMax 官方站点', 'official MiniMax sites'))
        : sharedKeys ? text('两份订阅共用 AK/SK，分别启用和计量。', 'Shared AK/SK. Enable and track each plan separately.')
        : id === 'qwen' ? text('本地估算仅限本机。查账号用量请选择 CLI 或 AccessKey。', 'Local estimates cover this device. For account usage, select CLI or AccessKey.')
        : id === 'kimi' ? text('订阅密钥查套餐，开放平台密钥查余额。', 'Use a Kimi Code subscription key for plan limits. A platform key shows the API balance.')
        : id === 'anthropic' ? text('登录 Claude Code，用 OAuth 查订阅额度。', 'Sign in to Claude Code and use OAuth to check Pro or Max usage.')
        : id === 'zai' ? text('使用智谱或 Z.ai 的 Coding Plan 专属密钥。', 'Use a Coding Plan key from BigModel or Z.ai. An existing key can be reused.')
        : row.note
      return el(Fragment, null,
        el('div', { className: 'cm-qf-shared' },
          el('div', { className: 'cm-qf-heading' }, finderMark(row), el('strong', null, finderCaption(row, text))),
          (!item.enabled || sharedKeys || id === 'qwen' || id === 'minimax') && !['modelgo', 'modelgo-cn'].includes(id) && paragraph(instructions),
          id === 'go' && el('small', null, text('开启 Extra Usage 后，超额用量可能扣除 Console 余额。', 'Extra Usage can charge your Console balance beyond your limit.')),
          querySetup && el('button', { type: 'button', onClick: event => jumpToSetup(event, querySetup[0]) },
            querySetup[1], finderIcon('down', 14)),
          sharedKeys && el('button', { type: 'button', onClick: () => choose(id === 'volcengine' ? 'plan-volcengine-agent' : 'plan-volcengine') },
            id === 'volcengine' ? text('查看 Agent Plan', 'View Agent Plan') : text('查看 Coding Plan', 'View Coding Plan'), finderIcon('right', 13))),
        el(FinderConnect, { ...props, key: setupKey, live, saved, hidden, destinationBlocked }),
        item.enabled && saved?.enabled && !hidden && item.kind !== 'gateway' && props.offerModel(
          item.kind === 'go' ? 'goQuota' : item.kind === 'plan' ? 'codingPlans.' + id : 'custom:' + id, live),
        el('div', { className: 'cm-qf-foot' },
          el(FinderPlacement, { item, base, editItem, text, draft, sessionPlan: props.sessionPlan }),
          status && el('div', { className: 'cm-qf-status', role: 'status' }, status)))
    }

    // Only the short caption is visible on the launcher. Keep full names, tier
    // aliases and existing account labels available to search and screen readers.
    function finderCaption(row, text) {
      if (row.item && ['custom', 'gateway'].includes(row.item.kind)) return row.title
      const captions = {
        qwen: text('千问', 'Qwen'), zai: text('智谱 GLM', 'Z.ai GLM'), kimi: 'Kimi', anthropic: 'Claude',
        minimax: 'MiniMax', volcengine: text('火山 Coding', 'Ark Coding'), 'volcengine-agent': text('火山 Agent', 'Ark Agent'),
        go: 'OpenCode Go', mimo: text('小米 MiMo', 'MiMo'), scnet: text('超算互联网', 'SCNet'),
        'baidu-coding': text('百度千帆', 'Qianfan'), clinepass: 'Cline', factory: 'Factory',
        'ollama-cloud': 'Ollama', codex: 'Codex', deepseek: 'DeepSeek', 'openai-credits': text('API 赠金', 'API credits'),
      }
      return captions[row.id] ?? row.title
    }

    // Measure the actual panel, not the browser window. The host sidebar,
    // localization and zoom all change how many shortcuts fit in a row.
    function useFinderCapacity(root) {
      const [slots, setSlots] = useState({ first: 25, second: 0 })
      useLayoutEffect(() => {
        const bar = root.current
        const controls = bar.querySelector('.cm-app-tools')
        const ruler = bar.querySelector('.cm-app-ruler')
        const measure = () => {
          const width = bar.getBoundingClientRect().width
          const { width: size, height: gap } = ruler.getBoundingClientRect()
          if (!width || !size) return
          const first = Math.max(0, Math.floor((width - controls.getBoundingClientRect().width) / (size + gap)))
          const second = width < 600 ? Math.floor((width + gap) / (size + gap)) : 0
          setSlots(prev => prev.first === first && prev.second === second ? prev : { first, second })
        }
        measure()
        const observer = new bar.ownerDocument.defaultView.ResizeObserver(measure)
        for (const node of [bar, controls, ruler]) observer.observe(node)
        return () => observer.disconnect()
      }, [])
      return slots
    }

    // The launcher and the cards consume the same search results. Keep the
    // full catalog for hidden sources, new entries and linked credential cards.
    function useQuotaFinder(items, en) {
      const text = (zh, english) => uiText(en, zh, english)
      const [query, setQuery] = useState('')
      const [editingKey, setEditingKey] = useState(null)
      const [pressedKey, setPressedKey] = useState(null)
      const [category, setCategory] = useState('all')
      const [sort, setSort] = useState('combined')
      const rows = React.useMemo(() => finderRows(items, text), [items, en])
      const searching = !!query.trim()
      const filtered = rows.filter(row => {
        if (category === 'hidden') return row.item?.config?.settingsHidden
        if (category === 'enabled') return row.item?.enabled
        if (!searching && row.item?.config?.settingsHidden) return false
        if (category !== 'all') return row.group === category || row.group === 'both' && category !== 'gateway'
        return searching || row.group !== 'custom' || row.item
      })
      const matches = searching ? finderMatch(filtered, query, pressedKey ?? editingKey) : filtered
      matches.sort((a, b) => finderRank(a.id, sort) - finderRank(b.id, sort)
        || finderRank(a.id, 'adoption') - finderRank(b.id, 'adoption')
        || Number(b.id === 'modelgo-cn') - Number(a.id === 'modelgo-cn'))
      const changeQuery = value => { setPressedKey(null); setEditingKey(null); setQuery(value) }
      // A blur caused by pressing the next card must not shift the button
      // out from under the pointer before it receives the click.
      const release = () => setPressedKey(null)
      const listEvents = {
        onPointerDownCapture: event => {
          if (!editingKey || event.button !== 0) return
          const next = event.target.closest('.cm-quota-card')
          if (next && !next.contains(next.ownerDocument.activeElement)) setPressedKey(editingKey)
        },
        onPointerUpCapture: () => { if (pressedKey) requestAnimationFrame(release) },
        onPointerCancel: release,
        onPointerLeave: release,
      }
      const cardEvents = key => ({
        onFocusCapture: () => setEditingKey(key),
        onBlurCapture: event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setEditingKey(null)
        },
      })
      return { query, changeQuery, category, setCategory, sort, setSort, rows, matches, searching, cardEvents, listEvents }
    }

    function FinderGrid({ finder, en, choose, focusKey, searchInput }) {
      const text = (zh, english) => uiText(en, zh, english)
      const { query, changeQuery, category, setCategory, sort, setSort, matches, searching } = finder
      const [expanded, setExpanded] = useState(false)
      const root = useRef(null)
      const slots = useFinderCapacity(root)
      // Keep matching buttons mounted, but start each new query at the top.
      const scrolled = useRef(null)
      useLayoutEffect(() => {
        if (scrolled.current) scrolled.current.scrollTo(0, 0)
        scrolled.current = null
      }, [query])
      const categories = [
        ['all', text('全部', 'All')], ['plan', text('套餐', 'Plans')], ['balance', text('余额', 'Balance')],
        ['gateway', text('网关', 'Gateway')], ['enabled', text('已启用', 'Enabled')], ['hidden', text('已隐藏', 'Hidden')],
      ]
      const sorts = [
        ['combined', text('综合排序', 'Recommended'), text('综合', 'Rank')],
        ['popularity', text('知名度', 'Recognition'), text('知名度', 'Known')],
        ['adoption', text('接入可能性', 'Likely to connect'), text('接入', 'Likely')],
      ]
      const changeSearch = value => { changeQuery(value); setExpanded(false); if (focusKey) choose(null) }
      const hintPosition = event => {
        const rect = event.currentTarget.getBoundingClientRect()
        const x = rect.left - root.current.getBoundingClientRect().left
        event.currentTarget.style.setProperty('--hint-left', (x - 8) + 'px')
      }
      const custom = { id: 'customize', key: 'customize', title: text('自定义', 'Custom'), icon: 'plus',
        note: text('添加查询接口或手动记录额度', 'Add a balance API or record quota manually') }
      const clear = () => { changeSearch(''); searchInput.current?.focus() }
      const onKeyDown = event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key === 'Escape') {
          if (!query && !focusKey) return
          event.stopPropagation()
          event.preventDefault()
          if (query) clear()
          else choose(null)
        }
        if (event.key !== 'Enter' && event.key !== 'ArrowDown') return
        event.preventDefault()
        if (event.key === 'Enter' && searching && matches.length === 1) choose(matches[0].key)
        else root.current.querySelector('.cm-app')?.focus()
      }
      const tile = row => {
        const hidden = row.item?.config?.settingsHidden
        const label = finderCaption(row, text)
        const caption = label.split(/(?<=[a-z])(?=[A-Z])/).flatMap((part, index) =>
          index ? [el('wbr', { key: index }), part] : [part])
        const hint = [row.title, hidden && text('已隐藏', 'Hidden'), row.note].filter(Boolean).join(' · ')
        return el('button', { key: row.key, type: 'button', className: 'cm-app', onMouseEnter: hintPosition, onFocus: hintPosition,
          'aria-label': label === row.title ? hint : label + ' · ' + hint, 'aria-pressed': focusKey === row.key,
          'data-qf-id': row.key, onClick: () => choose(row.key) },
          finderMark(row), el('span', { className: 'cm-app-label' }, ...caption, hidden && text('（已隐藏）', ' (hidden)'),
            !searching && focusKey === row.key && text(' · 再点收起', ' · Close')))
      }
      const prompt = text('搜索套餐或服务商', 'Search plans or providers')
      const selector = (name, label, options, value, change) => {
        const [, full, short] = options.find(([id]) => id === value)
        return el('div', { className: 'cm-app-select cm-app-' + name, title: full },
          el('span', { 'aria-hidden': true }, short ?? full), finderIcon('down', 12),
          el('select', { 'aria-label': label, value, onChange: e => change(e.target.value) },
            ...options.map(([id, title]) => el('option', { key: id, value: id }, title))))
      }
      const tools = el('div', { className: 'cm-app-tools', key: 'tools' },
        selector('category', text('额度分类', 'Quota category'), categories, category, value => { setCategory(value); changeSearch('') }),
        selector('sort', text('套餐排序', 'Plan order'), sorts, sort, setSort),
        el('div', { className: 'cm-app-search' }, finderIcon('search', 14),
          el('input', { ref: searchInput, type: 'search', value: query, placeholder: text('搜套餐', 'Search'), 'aria-label': prompt,
            autoComplete: 'off', spellCheck: false, maxLength: 120, onChange: e => changeSearch(e.target.value), onKeyDown }),
          query && el('button', { type: 'button', 'aria-label': text('清空搜索', 'Clear search'), onClick: clear }, finderIcon('clear', 14))))
      // Keep the two ModelGo buttons on the same side of both the line
      // break and the overflow menu. Each site still consumes its own slot.
      const pair = matches.findIndex((row, i) => row.id === 'modelgo-cn' && matches[i + 1]?.id === 'modelgo')
      const split = count => pair >= 0 && count === pair + 1
      const firstSlots = slots.second && split(slots.first) ? slots.first - 1 : slots.first
      const capacity = Math.max(2, firstSlots + slots.second)
      const overflow = !searching && matches.length + 1 > capacity
      const cutoff = overflow ? capacity - 2 : matches.length
      const limit = split(cutoff) ? cutoff - 1 : cutoff
      const tiles = (start, end) => matches.slice(start, end).map((row, index) => {
        if (pair < 0) return tile(row)
        if (start + index === pair) return el('span', { className: 'cm-app-pair', key: 'modelgo-sites' },
          tile(row), tile(matches[pair + 1]))
        return start + index === pair + 1 ? null : tile(row)
      })
      const buttons = tiles(0, limit)
      const more = expanded ? text('收起更多来源', 'Collapse sources')
        : text('显示其余 ' + (matches.length - limit) + ' 个来源', 'Show ' + (matches.length - limit) + ' more sources')
      if (!matches.length) buttons.push(el('span', { key: 'empty', role: 'status' }, text('暂无匹配', 'No match')))
      if (overflow) buttons.push(el('button', { key: 'more', className: 'cm-app-more', type: 'button',
        'aria-expanded': expanded, 'aria-label': more, title: more, onClick: () => setExpanded(!expanded) },
        expanded ? finderIcon('up', 14) : '⋯'))
      buttons.push(tile(custom))
      // Share the spare width between both lines when the full catalog fits.
      const twoLines = !searching && buttons.length > firstSlots && slots.second > 0
      const balanced = twoLines && category === 'all'
      const lineEnd = !twoLines ? buttons.length
        : balanced ? Math.round(buttons.length * firstSlots / capacity) : firstSlots
      const first = split(lineEnd) ? lineEnd + 1 : lineEnd
      const line = (children, full, controls) => el('div', { className: 'cm-app-line', 'data-full': !searching && full || undefined },
        controls, searching ? el('div', { className: 'cm-app-results', onScroll: e => { scrolled.current = e.currentTarget } }, ...children) : children)
      return el('section', { ref: root, className: 'cm-apps', 'aria-label': text('查找额度', 'Find quota') },
        el('div', { className: 'cm-app-rail', 'data-searching': searching || undefined },
          el('span', { className: 'cm-app-ruler', 'aria-hidden': true }),
          el('div', { className: 'cm-app-grid' },
            line(buttons.slice(0, first), category === 'all' || buttons.length >= slots.first * .75, tools),
            twoLines && line(buttons.slice(first), balanced || buttons.length - first >= slots.second * .75)),
          overflow && expanded && el('div', { className: 'cm-app-line cm-app-extra' }, ...tiles(limit))))
    }

    function focusFinderGuide(node) {
      node?.focus({ preventScroll: true })
      node?.previousElementSibling?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }

    function FinderDetails(props) {
      const { focusKey, rows, en, choose, backToGrid, targetIndex } = props
      const text = (zh, english) => uiText(en, zh, english)
      const row = rows.find(r => r.key === focusKey)
      const root = useRef(null)
      useLayoutEffect(() => focusFinderGuide(root.current), [focusKey, targetIndex >= 0])
      if (!row && focusKey !== 'customize') return null
      const custom = () => el(Fragment, null, el('strong', null, text('如何获取额度？', 'How do you get your quota?')),
        ...rows.filter(r => !r.item && r.group === 'custom').map(r => el('button', {
          type: 'button', key: r.key, 'data-qf-choice': r.key, className: 'cm-qf-option', onClick: () => choose(r.key) },
          finderMark(r), el('span', null, el('strong', null, r.title), el('small', null, r.note)), finderIcon('right'))))
      return el('section', { ref: root, className: 'cm-qf', tabIndex: -1, 'data-qf-detail': focusKey,
        'data-qf-target': targetIndex, 'data-qf-adjacent': targetIndex >= 0 || undefined,
        'aria-label': text('接入额度', 'Set up quota'),
        onKeyDown: event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          const toggle = event.target === event.currentTarget && ['Enter', ' '].includes(event.key)
          if (event.key !== 'Escape' && !toggle) return
          event.stopPropagation()
          event.preventDefault()
          backToGrid()
        } },
        el('button', { type: 'button', className: 'cm-qf-back', onClick: backToGrid,
          'aria-label': text('返回套餐', 'Back to plans'), title: text('收起', 'Close') }, finderIcon('clear')),
        row ? el(FinderGuide, { ...props, row, text }) : custom())
    }
