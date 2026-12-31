    // Only non-secret metadata enters the settings draft. Wait for the host
    // to acknowledge the disabled card before writing its new credential.
    function QuotaProviderForm({ en, api, config, entries, onAdd, setDraft, onClose, saveError }) {
      const text = (zh, english) => uiText(en, zh, english)
      const [address, setAddress] = useState('')
      const [auth, setAuth] = useState('bearer')
      const [error, setError] = useState('')
      const [pending, setPending] = useState(null)
      const password = useRef(null), writing = useRef(null)
      const looksPrivate = /(?:\b(?:sk[-_]|mgpat_|gsk_|gh[pousr]_|AIza|Bearer\s|eyJ[\w-]{10})|[\w-]{48,})/i
      let endpoint
      try {
        const raw = address.trim()
        const url = new URL(raw)
        if (/^https:\/\/[^/]+\/[^/]/i.test(raw) && !/[\s\\?#@%]/.test(raw)
          && !url.username && !url.password && !looksPrivate.test(raw) && url.pathname !== '/') endpoint = url
      } catch {}
      const submitting = pending !== null
      const retry = pending?.failed === true
      const keyValue = () => {
        const raw = password.current?.value.trim() ?? ''
        return raw.replace(auth === 'bearer' ? /^(?:authorization:\s*)?bearer\s+/i : /^x-api-key:\s*/i, '')
      }
      const submit = e => {
        e.preventDefault()
        if (!retry && (submitting || entries.length >= 8)) return
        if (!endpoint) return setError(text('请填完整的 HTTPS 额度接口地址，不含密钥、参数或片段。', 'Use a full HTTPS quota endpoint without credentials, query or fragment.'))
        const fields = e.currentTarget.elements
        const label = fields.providerName.value.trim() || endpoint.hostname
        const path = fields.balancePath.value.trim()
        const key = auth === 'none' ? '' : keyValue()
        if (auth !== 'none' && !/^[\x21-\x7e]{1,4096}$/.test(key)) return setError(text('请填写单行查询密钥。', 'Enter a single-line quota key.'))
        if (path && !/^[\w-]+(?:\.[\w-]+)*$/.test(path)) return setError(text('请用点分隔字段名，例如 data.balance。', 'Use a field path such as data.balance.'))
        const publicFields = [label, path, endpoint.href, decodeURIComponent(endpoint.href)]
        if (publicFields.some(value => looksPrivate.test(value) || key && value.includes(key))) {
          return setError(text('密钥只能填在查询密钥栏。', 'Only enter a key in the quota key field.'))
        }
        if (retry) {
          writing.current = null
          setError('')
          setPending({ ...pending, failed: false })
          return
        }
        const headers = {}
        let variable
        if (key) {
          if (!globalThis.crypto?.getRandomValues) return setError(text('当前环境无法创建独立凭据。', 'This environment cannot create an isolated credential.'))
          const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
          variable = 'DSH_QUOTA_KEY_' + id
          headers[auth === 'bearer' ? 'Authorization' : 'X-API-Key'] = (auth === 'bearer' ? 'Bearer ' : '') + '{{' + variable + '}}'
        }
        const entry = {
          enabled: !variable, label, labelEn: label, display: 'both', unit: fields.unit.value, refreshMinutes: 15,
          request: { url: endpoint.href, method: 'GET', headers }, allowedHosts: [endpoint.host], allowInsecureHttp: false,
          extract: { remaining: path || { op: 'auto-balance' } },
        }
        setError('')
        setPending({ entry, variable, index: entries.length })
        onAdd(entry)
      }
      useEffect(() => {
        if (!pending || pending.failed) return
        const { entry, variable, index } = pending
        const matches = row => row?.request?.url === entry.request.url && row.request.method === 'GET'
          && row.allowedHosts?.length === 1 && row.allowedHosts[0] === entry.allowedHosts[0]
          && JSON.stringify(row.request.headers) === JSON.stringify(entry.request.headers)
        if (!matches(entries[index])) { onClose(); return }
        const saved = config.customBalances?.[index]
        if (!matches(saved)) return
        if (!variable || writing.current) {
          if (saved.enabled && entries[index].enabled) {
            onClose()
          }
          return
        }
        writing.current = pending
        const failed = () => {
          setError(text('密钥未保存，请重新填写。查询仍处于关闭状态。', 'Enter the key again. Quota checks are still off.'))
          setPending({ ...pending, failed: true })
        }
        api.setCredential('customVar:' + variable, keyValue()).then(result => {
          if (!result?.ok) { failed(); return }
          setDraft(latest => {
            if (!matches(latest?.customBalances?.[index])) return latest
            return { ...latest, customBalances: latest.customBalances.map((row, i) => i === index ? { ...row, enabled: true } : row) }
          })
        }, failed)
        password.current.value = ''
      }, [pending, config, entries])
      if (!pending && entries.length >= 8) return el('p', { role: 'status', className: 'cm-note' },
        text('已有 8 条自定义额度，请先移除不再使用的配置。', 'All 8 custom quota slots are in use. Remove an unused entry first.'))
      const input = props => el('input', { className: 'cm-input', disabled: submitting, ...props })
      const field = (name, control) => el('label', { className: 'cm-field' }, name, control)
      const select = (props, choices) => el('select', { className: 'cm-input', disabled: submitting, ...props },
        choices.map(([id, label]) => el('option', { key: id, value: id }, label)))
      return el('form', { className: 'cm-budget cm-quota-provider', 'data-quota-provider': true, autoComplete: 'off', noValidate: true, onSubmit: submit },
        field(text('额度查询地址', 'Quota endpoint'), input({ name: 'endpoint', type: 'url', value: address, placeholder: 'https://api.example.com/v1/balance',
          onChange: event => { setAddress(event.target.value); setError(''); if (password.current) password.current.value = '' } })),
        el('div', { className: 'cm-provider-fields' },
          field(text('认证方式', 'Authentication'), select({ name: 'auth', value: auth, onChange: event => { setAuth(event.target.value); setError('') } },
            [['bearer', 'API Key · Bearer'], ['apiKey', 'X-API-Key'], ['none', text('无需密钥', 'No key')]]))),
        auth !== 'none' && field(text('查询密钥', 'Quota key'), input({ key: auth, ref: password, type: 'password', autoComplete: 'new-password',
          disabled: submitting && !retry || !endpoint, placeholder: endpoint ? text('仅发送至 ', 'Send only to ') + endpoint.host : text('请先填写查询地址', 'Enter the endpoint first'),
          onPaste: event => { if (/[\r\n]/.test(event.clipboardData.getData('text').trim())) { event.preventDefault(); event.currentTarget.value = ''; setError(text('请仅粘贴密钥。', 'Paste only the key.')) } } })),
        el('details', null,
          el('summary', null, text('服务商名称、额度单位和余额字段（选填）', 'Optional provider name, unit and balance field')),
          el('div', { className: 'cm-provider-fields' },
            field(text('服务商名称', 'Provider name'), input({ name: 'providerName', maxLength: 80, placeholder: endpoint?.hostname || text('默认使用域名', 'Defaults to host name') })),
            field(text('额度单位', 'Unit'), select({ name: 'unit' }, [['USD', 'USD ($)'], ['CNY', 'CNY (¥)'], ['EUR', 'EUR (€)'], ['CREDITS', text('积分', 'Credits')]])),
            field(text('剩余额度字段（可选）', 'Remaining quota field (optional)'), input({ name: 'balancePath', maxLength: 180, placeholder: text('自动识别，也可填写 data.balance 等路径', 'Auto-detect, or enter a path such as data.balance') })))),
        error && el('div', { role: 'alert', className: 'cm-msg err' }, error),
        el('div', { className: 'cm-quota-actions' },
          el('button', { type: 'button', className: 'cm-btn small', onClick: onClose }, text('关闭', 'Close')),
          retry ? el('button', { type: 'submit', className: 'cm-btn primary small' }, text('重试保存密钥', 'Retry saving key'))
          : submitting ? el('span', { role: 'status' }, saveError ? text('配置未保存，请检查页面提示。', 'Settings not saved. Check the page for errors.') : text('正在保存…', 'Saving…'))
            : !submitting && el('button', { type: 'submit', className: 'cm-btn primary small' }, text('添加并启用查询', 'Add and enable quota checks'))))
    }

    function CustomBalanceEntryPanel(props) {
      const { state, api, t, entry, index, canRemove, onPatch, onRemove } = props
      const aliyun = entry.adapter === 'aliyun'
      const tokenrhythm = entry.adapter === 'tokenrhythm'
      const openAi = entry.adapter === 'openai-credits'
      const fireworks = entry.adapter === 'fireworks'
      const manual = entry.adapter === 'manual-quota'
      const en = uiMode(resolveLocale(state.config))
      const [remaining, setRemaining] = useState(String(entry.quotaReading?.remaining ?? ''))
      const [limit, setLimit] = useState(String(entry.quotaReading?.total ?? ''))
      const fixedAdapter = aliyun || tokenrhythm || openAi
      const [open, setOpen] = useState(false)
      const readJsonText = () => ({
        headers: JSON.stringify(entry.request?.headers ?? {}, null, 2),
        extract: JSON.stringify(entry.extract ?? {}, null, 2),
        body: typeof entry.request?.body === 'string' ? entry.request.body : JSON.stringify(entry.request?.body, null, 2) ?? '',
      })
      const [jsonText, setJsonText] = useState(readJsonText)
      const [channelsText, setChannelsText] = useState(() => (entry.channels ?? []).join(', '))
      const [allowedHostsText, setAllowedHostsText] = useState(() => (entry.allowedHosts ?? []).join(', '))
      const [jsonErr, setJsonErr] = useState({})
      // 声明式自动重登(v1.9.100):空对象表示未启用。请求体按 JSON 原文保存,
      // 与余额请求体同口径(不重新编码,保留 {{VAR}} 与原始格式)。
      const relogin = entry.relogin && typeof entry.relogin === 'object' ? entry.relogin : null
      // 内置站点模板:余额接口命中已知站点时,用户只填账号密码、点一下登录;
      // 登录地址、会话来源与写回变量由模板提供,账本里只留空 relogin({}) 当开关。
      const loginSite = balanceLoginSite(typeof entry.request?.url === 'string' ? entry.request.url : '')
      // 模板模式:命中内置站点且账本里没有手填登录地址(空对象)。手填过的仍按手填走,
      // 高级字段不会因为站点后来被收录而消失。
      const templateMode = relogin !== null && loginSite !== null
        && (typeof relogin.url !== 'string' || relogin.url.trim() === '')
      const readReloginBody = () => typeof relogin?.body === 'string' ? relogin.body : relogin?.body ? JSON.stringify(relogin.body, null, 2) : ''
      const [reloginBody, setReloginBody] = useState(readReloginBody)
      const [reloginErr, setReloginErr] = useState('')
      const [loginBusy, setLoginBusy] = useState(false)
      const [loginMsg, setLoginMsg] = useState('')
      const doLogin = async () => {
        if (loginBusy) return
        setLoginBusy(true)
        setLoginMsg('')
        try {
          const result = await api.loginCustomBalance(index)
          setLoginMsg(result?.message ?? '')
        } catch (error) {
          setLoginMsg(error instanceof Error ? error.message : String(error))
        } finally {
          setLoginBusy(false)
        }
      }
      const setRelogin = (field, value) => onPatch({ relogin: { ...(relogin ?? {}), [field]: value } })
      const toggleRelogin = on => {
        if (!on) { onPatch({ relogin: undefined }); setReloginBody(''); setReloginErr(''); setLoginMsg(''); return }
        // 命中模板时只写空对象:字段由代码提供,用户不需要也不应该填登录地址。
        onPatch({ relogin: loginSite === null
          ? { url: '', method: 'POST', body: '', sessionCookie: '', applyVar: '', applyPrefix: '' }
          : {} })
        setReloginBody('')
      }
      const openRef = useRef(false)
      const leftGuide = useRef(false)
      const config = state.config
      const snapshots = Array.isArray(state.customBalances) ? state.customBalances : []
      const custom = snapshots.find(s => s.index === index) ?? null
      const enabled = entry.enabled === true
      const enableOnRecord = manual && !enabled && !entry.quotaReading
      const toggleOpen = () => { setOpen(v => !v) }
      const guided = !!props.onCloseGuide
      const visible = open || guided
      useEffect(() => {
        // Leaving the guide is navigation. The next entry through either
        // the icon or the original card must keep unfinished JSON edits.
        const resume = leftGuide.current && (reloginErr || Object.values(jsonErr).some(Boolean))
        if (visible && !openRef.current && !resume) {
          setChannelsText((entry.channels ?? []).join(', '))
          setJsonText(readJsonText())
          setAllowedHostsText((entry.allowedHosts ?? []).join(', '))
          setReloginBody(readReloginBody())
          setJsonErr({})
          setReloginErr('')
        }
        if (visible) leftGuide.current = guided
        openRef.current = visible
      }, [visible, guided])
      const setField = (field, value) => onPatch({ [field]: value })
      const setRequest = (field, value) => onPatch({ request: { ...(entry.request ?? {}), [field]: value } })
      // 请求头里出现的全部 {{VAR}} 占位符名(去重保序):驱动凭据输入区。
      const placeholderVars = (() => {
        if (aliyun) return ['ALIBABA_CLOUD_ACCESS_KEY_ID', 'ALIBABA_CLOUD_ACCESS_KEY_SECRET', 'ALIBABA_CLOUD_SECURITY_TOKEN']
        // Token Rhythm 的 Cookie 会随官网登录轮换;账号密码用于余额查询返回 401 时自动换回新会话。
        if (tokenrhythm) return ['TOKENRHYTHM_COOKIE', 'TOKENRHYTHM_ACCOUNT', 'TOKENRHYTHM_PASSWORD']
        if (openAi) return ['DSH_OPENAI_COST_ADMIN_KEY']
        const fromHeaders = Object.values(entry.request?.headers ?? {}).flatMap(value =>
          typeof value === 'string' ? [...value.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map(match => match[1]) : [])
        // 自动重登的账号密码占位符同样要能填写:它们在登录请求体里,不在余额请求头里。
        // 模板模式下 relogin 是空对象,占位符来自模板而非账本,否则这两行输入会消失。
        const loginBody = templateMode ? loginSite.login.body : entry.relogin?.body
        const applyVar = templateMode ? '' : entry.relogin?.applyVar
        const fromRelogin = [
          ...[...String(typeof loginBody === 'string' ? loginBody : JSON.stringify(loginBody ?? {})).matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map(match => match[1]),
          ...(typeof applyVar === 'string' && applyVar.trim() !== '' ? [applyVar.trim()] : []),
        ]
        return [...new Set([...fromHeaders, ...fromRelogin])]
      })()
      // Token Rhythm 三行凭据的标题与输入提示(其余适配器沿用占位符名本身)。
      const varLabelKeys = {
        TOKENRHYTHM_COOKIE: 'tokenRhythmCredentialCookie',
        TOKENRHYTHM_ACCOUNT: 'tokenRhythmCredentialAccount',
        TOKENRHYTHM_PASSWORD: 'tokenRhythmCredentialPassword',
      }
      const varPlaceholders = {
        TOKENRHYTHM_COOKIE: 'tr_session=…',
        TOKENRHYTHM_ACCOUNT: 'you@example.com',
        TOKENRHYTHM_PASSWORD: '••••••••',
      }
      // 变量名 → 用途标签:凭据区每行先写「Cookie / 账号 / 密码」再附变量名,
      // 不必再让人从 {{VAR}} 猜该填什么。认不出来的变量名原样显示。
      const varKindKey = name => {
        const upper = String(name ?? '').toUpperCase()
        if (/PASSWORD|PASSWD|(^|_)PWD($|_)/.test(upper)) return 'customVarPassword'
        if (/COOKIE|SESSION/.test(upper)) return 'customVarCookie'
        if (/ACCOUNT|EMAIL|PHONE|MOBILE|USER(NAME)?/.test(upper)) return 'customVarAccount'
        if (/SECRET/.test(upper)) return 'customVarSecret'
        if (/ACCESS_?KEY/.test(upper)) return 'customVarAccessKey'
        if (/TOKEN/.test(upper)) return 'customVarToken'
        if (/API_?KEY|(^|_)KEY($|_)/.test(upper)) return 'customVarApiKey'
        return ''
      }
      const applyJsonText = (field, text) => {
        setJsonText(prev => ({ ...prev, [field]: text }))
        try {
          const body = field === 'body'
          const parsed = body && !text.trim() ? undefined : JSON.parse(text)
          if (!body && (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))) throw new Error('invalid')
          if (field === 'headers' && Object.values(parsed).some(value => typeof value !== 'string')) throw new Error('invalid')
          setJsonErr(err => ({ ...err, [field]: '' }))
          // 请求体保留 JSON 原文，避免大整数、重复键或 JSON 字符串被重新编码。
          if (field === 'extract') setField(field, parsed)
          else setRequest(field, body ? (parsed === undefined ? undefined : text) : parsed)
        } catch {
          setJsonErr(err => ({ ...err, [field]: t('customBalanceInvalidJson') }))
        }
      }
      const jsonField = (field, label, rows, hint) => !fixedAdapter && el('div', { className: 'cm-field', style: { gridColumn: '1 / -1' } },
        el('label', null, t(label)),
        hint && el('span', { className: 'cm-hint' }, t(hint)),
        el('textarea', { className: 'cm-input', rows, value: jsonText[field], onChange: event => applyJsonText(field, event.target.value) }),
        jsonErr[field] ? el('span', { className: 'cm-hint err' }, jsonErr[field]) : null)
      // 白名单文本 → 字符串数组:逗号/空白分隔,逐项 trim,空项丢弃;空数组不落字段
      // (与服务端 sanitizeCustomEntry「hosts.length>0 才带 allowedHosts」口径一致)。
      const applyAllowedHostsText = text => {
        setAllowedHostsText(text)
        const hosts = text.split(/[\s,;]+/).map(h => h.trim()).filter(h => h.length > 0)
        setField('allowedHosts', hosts)
      }
      const [busy, msg, doRefresh] = useQuotaRefresh(t, () => {
        // 门控用服务端已保存配置(而非草稿):避免刚勾选启用未过防抖保存时点刷新被服务端拒绝。
        const saved = (config.customBalances ?? [])[index]
        if (saved?.enabled !== true) return Promise.resolve({ ok: false, message: t('quotaEnableFirst') })
        return api.refreshCustomBalance(index)
      })
      const preview = custom !== null && custom.status === 'ok'
        ? openAi ? el('div', { className: 'cm-bal-line' }, customBalanceDetailText(custom, config, t, state, config.customBalances?.[index] ?? entry))
        : el(Fragment, null,
          config.balance?.showProgressBar === true && !tokenrhythm
            ? el('div', { className: 'cm-budget', style: { marginTop: '8px' } },
              el(BalanceBar, { segments: segmentsForCustomBalance(state, config, custom, entry), direction: barDirectionOf(config, 'balance') }),
              el('div', { className: 'cm-bal-line' }, customBalanceDetailText(custom, config, t, state, entry)))
            : el('div', { className: 'cm-bal-line' }, aliyun ? customBalanceDetailText(custom, config, t, state, entry) : t('customBalanceRemaining', {
              amount: formatCustomBalanceMoney(custom.remaining, config, custom, entry),
            })))
        : custom !== null && custom.status === 'error'
          ? el('div', { className: 'cm-bal-line err' }, custom.message || t('unknownError'))
          : custom?.message && el('div', { className: 'cm-bal-line' }, custom.message)
      const providerList = 'cm-balance-channels-' + index
      const channelsField = el('label', { className: 'cm-field' },
        uiText(en, '当日已用与 API 倍率的归属渠道（可选）', 'DSH providers for spend and API pricing (optional)'),
        el('input', { className: 'cm-input', value: channelsText, list: providerList, placeholder: 'cc-switch-apikey-fun',
          onChange: event => {
            const text = event.target.value
            setChannelsText(text)
            setField('channels', text.split(/[\s,，]+/).filter(Boolean))
          } }),
        el('datalist', { id: providerList }, ...(state.modelDirectory?.providers ?? []).map(id => el('option', { key: id, value: id }))))
      // 凭据输入(v1.7.6,issue #86):请求头里每个 {{VAR}} 占位符一行 write-only 输入,
      // 与 goQuota/codingPlans 的 CredentialField 同款(值走 setCredential,永不回显);
      // 头里还没有占位符时给一行提示,引导改用占位符而非明文。
      const credentials = el('div', { className: 'cm-field', style: { gridColumn: '1 / -1' } },
        el('label', null, openAi ? 'OpenAI Admin API Key' : tokenrhythm ? t('tokenRhythmCredentialsTitle') : t('customBalanceCredentialsTitle')),
        placeholderVars.length > 0
          ? el(Fragment, null,
            tokenrhythm && el('span', { className: 'cm-hint' }, t('tokenRhythmCredentialsHint')),
            !tokenrhythm && !fixedAdapter && el('span', { className: 'cm-hint' }, uiText(en, '每行按用途填写;密钥只写入 DSH 凭据库,不回显,也不存进账本:', 'Fill each row by its purpose; keys go to the DSH credential store only — never echoed back or saved in the ledger:')),
            placeholderVars.map(varName => {
              const labelKey = tokenrhythm ? varLabelKeys[varName] : varKindKey(varName)
              return el('div', { key: 'cb-var-' + varName, className: 'cm-cred-row' },
                el('div', { className: 'cm-cred-head' },
                  el('span', { className: 'cm-cred-name' }, t(labelKey || 'customBalanceCredentialsTitle')),
                  el('code', { className: 'cm-cred-var' }, varName)),
                el(CredentialField, {
                  target: 'customVar:' + varName,
                  configured: (state.customVarStatus?.[varName]?.configured ?? false) === true,
                  source: state.customVarStatus?.[varName]?.source ?? '',
                  t, api, hideHint: true,
                  placeholder: openAi ? 'sk-admin-…' : tokenrhythm ? (varPlaceholders[varName] ?? '{{' + varName + '}}') : '{{' + varName + '}}',
                }))
            }))
          : el('span', { className: 'cm-hint' }, t('customBalanceNoPlaceholders')))
      const endpointField = !fixedAdapter && el('div', { className: 'cm-field', style: { gridColumn: '1 / -1' } },
        el('label', { htmlFor: 'cm-balance-url-' + index }, t('customBalanceUrl')),
        el('input', {
          className: 'cm-input',
          id: 'cm-balance-url-' + index,
          'data-fireworks-endpoint': fireworks || undefined,
          value: entry.request?.url ?? '',
          placeholder: fireworks ? 'https://…' : '/plugins/dsh-workbuddy-connect/status',
          onChange: event => setRequest('url', event.target.value),
        }), !fireworks && el('span', { className: 'cm-hint' }, t('customBalanceUrlHint')))
      // 凭据白名单(v1.7.6,issue #86):携带密钥(占位符或明文)的请求只放行列表内
      // 主机;逗号分隔文本 ↔ 字符串数组,同 headers 的草稿即时解析策略。
      const allowedHostsField = !fixedAdapter && el('div', { className: 'cm-field', style: { gridColumn: '1 / -1' } },
        el('label', { htmlFor: 'cm-balance-hosts-' + index }, t('customBalanceAllowedHosts')),
        el('input', {
          className: 'cm-input',
          id: 'cm-balance-hosts-' + index,
          value: allowedHostsText,
          placeholder: 'api.example.com, relay.example.org',
          onChange: event => applyAllowedHostsText(event.target.value),
        }),
        el('span', { className: 'cm-hint' }, fireworks
          ? uiText(en, '仅填写你信任的余额接口主机名，非默认端口也要填写。留空无法查询。', 'Enter the trusted endpoint host, including any non-default port. Required for queries.')
          : uiText(en, '请求头带密钥时仅放行列表内主机,留空则放行并警告,防导入他人配置外带密钥。', 'When headers carry credentials only listed hosts are allowed; leave empty to allow with a warning. Protects keys when importing someone else\'s config.')))
      const remainingField = !fixedAdapter && (entry.extract?.remaining?.op === 'auto-balance' || typeof entry.extract?.remaining === 'string')
        && el('label', { className: 'cm-field', style: { gridColumn: '1 / -1' } },
          uiText(en, '剩余额度字段', 'Remaining quota field'),
          el('input', { className: 'cm-input', placeholder: uiText(en, '自动识别，也可填写 data.balance 等路径', 'Auto-detect or enter data.balance'),
            value: typeof entry.extract.remaining === 'string' ? entry.extract.remaining : '',
            onChange: e => applyJsonText('extract', JSON.stringify({ ...entry.extract, remaining: e.target.value || { op: 'auto-balance' } }, null, 2)) }))
      const displayFields = el(Fragment, null,
        !tokenrhythm && !openAi && el('label', { className: 'cm-check' },
          el('input', { type: 'checkbox', checked: entry.convertToDisplayCurrency === true,
            disabled: customBalanceUnitOf(config, custom, entry) !== 'USD',
            onChange: event => setField('convertToDisplayCurrency', event.target.checked) }),
          t('customBalanceConvert')),
        !tokenrhythm && !openAi && el('p', { className: 'cm-note' }, t('customBalanceConvertNote')),
        el('div', { className: 'cm-grid' },
          !openAi && [['label', 'customBalanceLabelZh'], ['labelEn', 'customBalanceLabelEn']].map(([field, label]) => el('div', { key: field, className: 'cm-field' },
            el('label', null, t(label)),
            el('input', {
              className: 'cm-input',
              value: entry[field] ?? '',
              onChange: event => setField(field, event.target.value),
            }))),
          channelsField,
          !openAi && el('label', { className: 'cm-field' }, el('span', null, uiText(resolveLocale(config), '跳转链接（可选）', 'Dashboard link (optional)')),
            el('input', { className: 'cm-input', type: 'url', 'aria-label': uiText(resolveLocale(config), '跳转链接', 'Dashboard link'), value: entry.dashboardUrl ?? '', placeholder: 'https://example.com/account', onChange: event => setField('dashboardUrl', event.target.value) })),
          !fixedAdapter && el('div', { className: 'cm-field' },
            el('label', null, t('customBalanceUnitLabel')),
            el('select', {
              className: 'cm-input',
              value: ['CNY', 'EUR', 'CREDITS'].includes(entry.unit) ? entry.unit : 'USD',
              onChange: event => setField('unit', event.target.value),
            },
              el('option', { value: 'USD' }, 'USD ($)'),
              el('option', { value: 'CNY' }, 'CNY (¥)'),
              el('option', { value: 'EUR' }, 'EUR (€)'),
              el('option', { value: 'CREDITS' }, 'CREDITS'))),
          el('div', { className: 'cm-field' },
            el('label', null, t('customBalanceDisplayLabel')),
            el('select', {
              className: 'cm-input',
              value: entry.display ?? 'both',
              onChange: event => setField('display', event.target.value),
            },
              ...displayOptions(t))),
          el('div', { className: 'cm-field' },
            el('label', null, t('customBalanceRefreshInterval')),
            numInput({ value: entry.refreshMinutes ?? 15 }, v => setField('refreshMinutes', Math.min(1440, Math.max(1, Math.floor(v))))))))
      const configFields = el(Fragment, null,
          el('p', { className: 'cm-note' }, openAi ? (uiText(en, '用赠送金额减去本周期的组织 API 费用估算剩余额度。起止日期从官方额度页面填写，到期当日 00:00 UTC 归零。', 'Estimated remaining credits equal the grant amount less organization API costs. Enter the dates from Credit grants. The estimate expires at 00:00 UTC on the expiration date.')) : t(tokenrhythm ? 'tokenRhythmBalanceNote' : aliyun ? 'aliyunBalanceNote' : 'customBalanceConfigNote')),
          fireworks && el('p', { className: 'cm-note' }, uiText(resolveLocale(config), 'Fireworks 公开接口提供账单用量。查询剩余余额请填写可信的 HTTPS 余额接口、对应主机名和余额字段，也可前往账单控制台查看。', 'Fireworks documents usage costs. For remaining credit, enter your trusted HTTPS balance endpoint, its hostname and the JSON field containing the balance. You can also check your account in the billing console.'),
            ' ', el('a', { href: 'https://app.fireworks.ai/account/billing', target: '_blank', rel: 'noopener noreferrer' }, 'Fireworks.ai ↗')),
          (fixedAdapter || fireworks) && el('div', { className: 'cm-grid' },
            openAi && el(Fragment, null,
              el('label', { className: 'cm-field' }, t('openAiCreditAmount'),
                el('input', { className: 'cm-input', type: 'number', min: 0, step: '0.01', value: entry.grantAmount || '', onChange: event => setField('grantAmount', event.target.valueAsNumber || 0) })),
              ...[['grantStart', 'openAiCreditStart'], ['grantExpiry', 'openAiCreditExpiry']].map(([field, label]) => el('label', { className: 'cm-field', key: field }, t(label),
                el('input', { className: 'cm-input', type: 'date', value: entry[field] ?? '', onChange: event => setField(field, event.target.value) }))),
              el('a', { href: entry.dashboardUrl, target: '_blank', rel: 'noopener noreferrer' }, t('openAiCreditBilling'))),
            fireworks && endpointField,
            fireworks && allowedHostsField,
            fireworks && remainingField,
            credentials),
          guided && (fixedAdapter || fireworks)
            ? el('details', null,
              el('summary', null, uiText(en, '显示、渠道与刷新设置', 'Display, providers and refresh settings')),
              displayFields)
            : displayFields,
          !fixedAdapter && el('div', { className: 'cm-grid' },
            el('div', { className: 'cm-field' },
              el('label', null, t('customBalanceMethod')),
              el('select', {
                className: 'cm-input',
                value: entry.request?.method ?? 'GET',
                onChange: event => setRequest('method', event.target.value),
              },
                el('option', { value: 'GET' }, 'GET'),
                el('option', { value: 'POST' }, 'POST'))),
            !fireworks && endpointField,
            jsonField('headers', 'customBalanceHeaders', 5, 'customBalanceHeadersVarNote'),
            !['GET', 'HEAD'].includes((entry.request?.method ?? 'GET').toUpperCase()) && jsonField('body', 'customBalanceBody', 5, 'customBalanceBodyNote'),
            !fireworks && credentials,
            !fireworks && allowedHostsField,
            // 声明式自动重登(v1.9.100):凭据失效(401/403)时按此描述登录一次、换到新会话后
            // 重放余额请求,并写回 applyVar 指向的凭据。地址必须与余额接口同主机且为 HTTPS,
            // 请求体里的 {{VAR}} 是账号密码占位符(值走凭据库,永不回显)。
            !fixedAdapter && !fireworks && el('div', { className: 'cm-field', style: { gridColumn: '1 / -1' } },
              el('label', { className: 'cm-check' },
                el('input', { type: 'checkbox', checked: relogin !== null, onChange: event => toggleRelogin(event.target.checked) }),
                uiText(en, '凭据失效时自动重登', 'Sign in again automatically when the credential expires')),
              el('span', { className: 'cm-hint' }, uiText(en, '余额接口返回 401/403 时,用已保存的账号密码登录一次,再用新会话重放余额请求。登录地址必须与余额接口同主机且为 HTTPS;30 秒内最多尝试一次。', 'When the balance request returns 401/403, sign in once with the saved account and password, then replay the balance request with the new session. The sign-in URL must use the same host as the balance URL over HTTPS; at most one attempt every 30 seconds.')),
              // 模板模式:登录地址与会话来源由代码提供,这里只给一个按钮。
              // 账号密码输入行在下方「凭据」区(占位符来自模板,不是账本)。
              relogin !== null && templateMode && el('div', { className: 'cm-field', style: { gridColumn: '1 / -1' } },
                el('span', { className: 'cm-hint' }, en
                  ? `Signs in to ${loginSite.labelEn} with the account and password saved below, stores the new session and refreshes this card immediately.`
                  : `用下方已保存的账号密码登录${loginSite.label}一次,拿到新会话后立即刷新这张卡。`),
                el('div', { className: 'cm-account-actions' },
                  el('button', { type: 'button', className: 'cm-btn small', disabled: loginBusy === true, onClick: doLogin },
                    loginBusy === true ? (uiText(en, '登录中…', 'Signing in…')) : (uiText(en, '立即登录', 'Sign in now'))),
                  el('a', { href: loginSite.console, target: '_blank', rel: 'noopener noreferrer' }, uiText(en, '打开控制台 ↗', 'Open console ↗'))),
                loginMsg ? el('span', { className: 'cm-hint' }, loginMsg) : null),
              relogin !== null && !templateMode && el('div', { className: 'cm-grid' },
                el('label', { className: 'cm-field', style: { gridColumn: '1 / -1' } }, uiText(en, '登录地址', 'Sign-in URL'),
                  el('input', { className: 'cm-input', type: 'url', value: relogin.url ?? '', placeholder: 'https://api.example.com/api/user/login', onChange: event => setRelogin('url', event.target.value) })),
                el('label', { className: 'cm-field' }, uiText(en, '会话 Cookie 名', 'Session cookie name'),
                  el('input', { className: 'cm-input', value: relogin.sessionCookie ?? '', placeholder: 'session', onChange: event => setRelogin('sessionCookie', event.target.value) })),
                el('label', { className: 'cm-field' }, uiText(en, '响应里的会话字段（可选）', 'Session field in the response (optional)'),
                  el('input', { className: 'cm-input', value: relogin.sessionPath ?? '', placeholder: 'data.token', onChange: event => setRelogin('sessionPath', event.target.value) })),
                el('label', { className: 'cm-field' }, uiText(en, '要更新的凭据变量', 'Credential to update'),
                  el('input', { className: 'cm-input', value: relogin.applyVar ?? '', placeholder: 'EXAMPLE_COOKIE_HEADER', onChange: event => setRelogin('applyVar', event.target.value) })),
                el('label', { className: 'cm-field' }, uiText(en, '写回值前缀', 'Value prefix'),
                  el('input', { className: 'cm-input', value: relogin.applyPrefix ?? '', placeholder: 'session=', onChange: event => setRelogin('applyPrefix', event.target.value) })),
                el('label', { className: 'cm-field', style: { gridColumn: '1 / -1' } }, uiText(en, '登录请求体（JSON）', 'Sign-in request body (JSON)'),
                  el('textarea', { className: 'cm-input', rows: 4, value: reloginBody,
                    placeholder: '{"identifier":"{{EXAMPLE_ACCOUNT}}","password":"{{EXAMPLE_PASSWORD}}"}',
                    onChange: event => {
                      const text = event.target.value
                      setReloginBody(text)
                      // 只接受合法 JSON 对象或空:否则服务端会拒整份配置,不如就地提示。
                      if (text.trim() === '') { setReloginErr(''); setRelogin('body', '') ; return }
                      try {
                        const parsed = JSON.parse(text)
                        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid')
                        setReloginErr('')
                        setRelogin('body', text)
                      } catch { setReloginErr(t('customBalanceInvalidJson')) }
                    } }),
                  reloginErr ? el('span', { className: 'cm-hint err' }, reloginErr) : null,
                  el('span', { className: 'cm-hint' }, uiText(en, '账号密码用 {{NAME}} 占位符,值保存在 DSH 凭据库,保存后不再回显。', 'Use {{NAME}} placeholders for the account and password; their values live in the DSH credential store and are never shown again.'))))),
            !fixedAdapter && !fireworks && el('label', { className: 'cm-check', style: { gridColumn: '1 / -1' } },
              el('input', { type: 'checkbox', checked: entry.allowInsecureHttp === true, onChange: event => setField('allowInsecureHttp', event.target.checked) }),
              t('customBalanceHttp')),
            !fireworks && remainingField,
            jsonField('extract', 'customBalanceExtract', 8)))
      return el(QuotaCard, {
        onCloseGuide: props.onCloseGuide, searchProps: props.searchProps, priceAction: props.priceAction, modelSetup: props.modelSetup,
        toggleLabel: manual ? (uiText(en, '启用额度', 'Enable quota')) : undefined,
        onHide: props.onHide, display: (props.sidebarHidden ? 'settings' : entry.display), onSidebar: display => onPatch({ display }, display === 'both'),
        name: `#${index + 1} · ` + (resolveCustomBalanceLabel(entry, resolveLocale(config)) || t('customBalanceTitle')),
        enabled, saved: JSON.stringify(entry) === JSON.stringify(config.customBalances?.[index]) ? config.customBalances[index] : null, busy, open, statusNode: el(Fragment, null, preview, custom?.status === 'ok' && custom.fetchedAt > 0 && el('span', { className: 'cm-hint' }, t('gatewaySourceFetchedAt', { time: new Date(custom.fetchedAt).toLocaleString() }))), configNode: manual ? el('div', { className: 'cm-field' },
          el('p', { className: 'cm-note' }, uiText(en, '按该账号账单或控制台填写，显示时间取自此次记录。', 'Use the values from this account’s billing page. The displayed time is when you recorded them.')),
          el('label', null, uiText(en, '套餐及账号名称', 'Plan and account name'), el('input', { className: 'cm-input', value: entry.label, onChange: e => onPatch({ label: e.target.value, labelEn: e.target.value }) })),
          el('label', null, uiText(en, '单位', 'Unit'), el('select', { value: entry.unit, onChange: e => setField('unit', e.target.value) }, ...['CREDITS', 'USD', 'CNY', 'EUR'].map(unit => el('option', { key: unit, value: unit }, unit)))),
          ...[[uiText(en, '剩余额度', 'Remaining'), remaining, setRemaining], [uiText(en, '总额度（可选）', 'Total (optional)'), limit, setLimit]].map(([label, v, change]) => el('label', { key: label }, label, el('input', { className: 'cm-input', type: 'number', min: 0, step: 'any', value: v, onChange: e => change(e.target.value) }))),
          el('button', { type: 'button', className: 'cm-btn small', disabled: remaining === '' || Number(remaining) < 0 || limit !== '' && (Number(limit) <= 0 || Number(limit) < Number(remaining)),
            onClick: () => onPatch({
              ...(enableOnRecord ? { enabled: true } : {}),
              quotaReading: { remaining: Number(remaining), total: limit === '' ? null : Number(limit), observedAt: Date.now() },
            }) }, enableOnRecord ? uiText(en, '记录并启用', 'Record and enable') : uiText(en, '记录额度', 'Record quota')),
          channelsField) : configFields, errorMsg: msg,
        onToggle: value => setField('enabled', value),
        onRefresh: doRefresh,
        onRemove: canRemove ? onRemove : null,
        onToggleOpen: toggleOpen,
        t,
      })
    }
