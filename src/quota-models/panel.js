    const modelPanelCss = `
      .cm-model-panel{min-width:0;overflow-wrap:anywhere;container:cm-model / inline-size}
      .cm-model-panel .cm-input{box-sizing:border-box;min-width:0;width:100%;max-width:100%}
      .cm-model-panel .cm-btn{white-space:normal;max-width:100%}
      .cm-model-panel .cm-btn.primary{color:var(--dsw-alias-label-primary-inverted,#fff)}
      .cm-model-panel .cm-model-key{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0}
      .cm-model-panel .cm-model-key>.cm-input{flex:1 1 15rem}
      .cm-model-panel .cm-btn:disabled{opacity:.55;cursor:default}
      .cm-model-panel .cm-buttons{gap:6px 10px}
      .cm-model-panel .cm-budget-head{flex-wrap:wrap}
      .cm-model-panel .cm-note{color:var(--dsw-alias-label-secondary);line-height:1.55}
      .cm-model-panel .cm-buttons>.cm-input{flex:1 1 12rem}
      .cm-model-panel a,.cm-model-panel input[type=checkbox]{color:var(--dsw-alias-state-business-primary);accent-color:var(--dsw-alias-state-business-primary)}
      .cm-model-panel .cm-model-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:2px 8px;max-height:205px;overflow:auto}
      .cm-model-panel .cm-model-list label{padding:6px;min-width:0;border-radius:6px;line-height:1.4}
      .cm-model-panel .cm-model-list label:hover{background:var(--dsw-alias-interactive-bg-hover)}
      .cm-model-panel .cm-model-list input{flex:none;margin:0}
      .cm-model-panel .cm-model-list small{margin-left:auto;color:var(--dsw-alias-state-success-primary)}
      .cm-model-panel .cm-model-section{padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1)}
      @container cm-model (max-width:390px){
        .cm-model-panel .cm-buttons>.cm-input{flex-basis:100%}
        .cm-model-panel .cm-btn.primary{width:100%}
      }
    `

    function modelAccountSource(source) {
      return source === 'codingPlans.volcengine-agent' ? 'codingPlans.volcengine' : source
    }

    function ModelPanel({ state, draft, initialId, savedAccount, inline, quick, en, api, onClose, request }) {
      const text = (zh, english) => uiText(en, zh, english)
      const config = draft ?? state.config
      const enabled = ({ source }) => {
        if (source.startsWith('custom:')) return config.customBalances?.some(row => row.adapter === source.slice(7) && row.enabled)
        if (source.startsWith('codingPlans.')) return config.codingPlans?.[source.slice('codingPlans.'.length)]?.enabled
        return config[source]?.enabled
      }
      const origin = inline && QUOTA_MODEL_CATALOG.find(row => row.id === initialId)
      const catalog = origin ? QUOTA_MODEL_CATALOG.filter(row => row.source === origin.source) : QUOTA_MODEL_CATALOG
      const [choice, setChoice] = useState(() => initialId || catalog.find(enabled)?.id)
      const [picked, setPicked] = useState(false)
      useEffect(() => { if (initialId) setChoice(initialId) }, [initialId])
      const preset = catalog.find(row => row.id === choice) ?? catalog[0]
      const source = modelAccountSource(preset.source)
      const standalone = !onClose
      const account = state.config.queryAccounts?.[source]
      const accountId = account?.selected ?? 'default'
      const pending = (config.queryAccounts?.[source]?.selected ?? 'default') !== accountId
      const label = account?.accounts?.find(row => row.id === accountId)?.label
        ?? (accountId === 'default' ? text('默认账号', 'Default account') : accountId)
      // Only the local profile, credential metadata and built-in catalog
      // are needed here. No remote discovery or settings writes on navigation.
      if (quick && initialId === 'openai-codex') return el(ModelAccountForm, {
        key: initialId, preset: { id: initialId, name: 'Codex', models: [] }, accountId: 'default',
        en, text, api, request, quick: true, nativeCodex: true,
      })
      if (quick) return !pending && origin && (origin.shared || catalog.length === 1) && el(ModelAccountForm, {
        key: origin.id + '/' + accountId, preset: origin, accountId, en, text, api, request, quick: true, label,
      })
      const protocol = { openai: 'OpenAI Chat Completions', anthropic: 'Anthropic Messages', responses: 'OpenAI Responses', gemini: 'Gemini API' }
      const format = preset.id === 'opencode-go' ? text('OpenCode Go · 自动', 'OpenCode Go · Auto') : protocol[preset.protocol]
      return el('section', { className: 'cm-budget cm-model-panel', 'data-quota-model-panel': preset.id },
        !inline && el('div', { className: 'cm-budget-head' },
          el('strong', null, text('接入 DSH 模型', 'Add models to DSH')),
          onClose && el('button', { type: 'button', className: 'cm-btn small', onClick: onClose }, text('关闭', 'Close'))),
        (!inline || catalog.length > 1) && el(ProviderPicker, { preset, catalog, enabled, inline, onChange: id => { setPicked(true); setChoice(id) }, en }),
        el('div', { className: 'cm-note' }, label, ' · ', !inline && text('已自动配置 ', 'Auto-configured · '), format,
          inline ? ' · ' : el('br'), el('code', null, preset.baseURL)),
        pending ? el('p', { role: 'status', className: 'cm-note' }, text('正在保存额度账号，请稍候。', 'Waiting for the quota account to be saved.'))
          : el(ModelAccountForm, { key: preset.id + '/' + accountId, preset, accountId, en, text, api, request, standalone, inline,
            loadStored: picked || !!initialId && (savedAccount == null || savedAccount === accountId) }))
    }

    function ModelAccountForm({ preset, accountId, en, text, api, request, standalone, inline, loadStored, quick, label, nativeCodex }) {
      const password = useRef(null)
      const active = useRef(null)
      const [busy, setBusy] = useState('status')
      const [info, setInfo] = useState(null)
      const [notice, setNotice] = useState(null)
      const [confirmClear, setConfirmClear] = useState(false)
      const [found, setFound] = useState([])
      const [showFound, setShowFound] = useState(false)
      const [listing, setListing] = useState('')
      const lookup = useRef({ timer: null, pending: null, attempted: false })
      const edited = useRef(false)
      const [selected, setSelected] = useState(() => preset.models.slice(0, 1))
      const [search, setSearch] = useState('')
      const [manual, setManual] = useState('')
      const modelGo = preset.source === 'codingPlans.modelgo'
      const installed = new Set(info?.installed ?? [])
      const options = [...new Set([...(showFound ? found : preset.models), ...installed, ...selected])]
      const visible = options.filter(id => id.toLowerCase().includes(search.trim().toLowerCase()))
      const extra = manual.split(/[\s,，;；]+/).filter(Boolean)
      const models = [...new Set([...selected, ...extra])].filter(id => !installed.has(id))
      const available = visible.filter(id => !installed.has(id) && !selected.includes(id))
      const capacity = Math.max(0, 100 - models.length)
      const batch = available.slice(0, capacity)
      const invalid = extra.some(id => !validModelId(id))
      const missingPrefix = preset.id === 'clinepass' && extra.some(id => !id.startsWith('cline-pass/'))
      const tooMany = models.length > 100
      const configured = info?.configured
      const button = (label, onClick, disabled, kind = 'small', action) => el('button', {
        type: 'button', className: 'cm-btn ' + kind, disabled: !!busy || !!disabled, onClick, 'data-model-action': action,
      }, label)
      const note = (...children) => el('p', { className: 'cm-note' }, ...children)
      const connectButton = button((configured ? text('接入模型', 'Add models') : text('保存并接入', 'Save and add')) + ' (' + models.length + ')',
        () => run('connect'), !models.length || invalid || missingPrefix || tooMany, 'primary', 'connect')
      const errors = {
        invalid: text('请检查账号和模型 ID。', 'Check the account and model IDs.'),
        'invalid-key': text('请填写有效的模型 API 密钥。', 'Enter a valid model API key.'),
        missing: text('缺少模型 API 密钥。', 'A model API key is required.'),
        exists: text('凭据已存在，请重新检查后使用已有密钥。', 'A key already exists. Check again to use it.'),
        stale: text('账号或配置已更新，请重新检查。', 'Account or settings changed. Check again.'),
        unavailable: text('当前 DSH 服务不可用，请检查版本和连接。', 'DSH service unavailable. Check your version and connection.'),
        unsupported: nativeCodex ? text('DSH 的 Codex 模型目录已更新，请重新检查。', 'The DSH Codex catalog changed. Check again.')
          : text('当前版本的 DSH 不支持所选 Go 模型。请点击「获取可用模型」或更新 DSH。', 'This Go model is unavailable in your version of DSH. Fetch models or update DSH.'),
        conflict: text('DSH 中已有同名线路，请在模型设置中检查地址和协议。', 'A DSH provider conflicts with this one. Check its endpoint and protocol in Models.'),
        'store-error': text('凭据库操作失败，请重试。', 'Could not access the credential store. Try again.'),
        'settings-error': text('模型设置未保存，请重试接入。', 'Model settings were not saved. Retry the connection.'),
        auth: text('服务商未通过认证，请检查密钥和访问权限。', 'Authentication failed. Check the API key and permissions.'),
        network: text('无法获取列表，请检查网络或手动填写模型 ID。', 'Could not fetch models. Check the network or enter model IDs manually.'),
        empty: text('没有获取到可用模型，请使用预设或手动填写模型 ID。', 'No models returned. Use a preset or enter model IDs manually.'),
        transport: text('未收到 DSH 的确认，请重新检查。', 'No confirmation from DSH. Check again.'),
      }
      const clearDiscovery = () => {
        cancelLookup()
        setListing('')
        setFound([])
        setShowFound(false)
        setSearch('')
        setSelected(preset.models.filter(id => !installed.has(id)).slice(0, 1))
        edited.current = false
      }

      // Never keep the input in React state, capture it in a timer or let a
      // listing response change the credentials or the chosen account.
      function cancelLookup() {
        clearTimeout(lookup.current.timer)
        lookup.current = { timer: null, pending: null, attempted: false }
      }
      function inputChanged() {
        setNotice(null)
        if (found.length) clearDiscovery()
        else { cancelLookup(); setListing('') }
        if (password.current?.value.trim()) {
          lookup.current.timer = setTimeout(() => { void fetchList(false, true) }, 800)
        }
      }
      async function fetchList(useStored, automatic = false) {
        const state = lookup.current
        if (state.pending) return
        clearTimeout(state.timer)
        const body = { action: 'discover', preset: preset.id, accountId }
        if (!useStored) {
          const key = keyFromInput(password.current?.value, preset)
          if (!acceptsKey(preset, key) || automatic && key.length < 8) {
            if (!automatic) {
              setListing('invalid-key')
              password.current?.focus()
            }
            return
          }
          body.apiKey = key
        }
        state.attempted = true
        state.pending = true
        setListing('loading')
        let result
        try { result = await request(body) } catch { result = { status: 'transport' } }
        if (lookup.current !== state) return
        state.pending = false
        setListing(result.status)
        if (result.status !== 'found') return
        const discovered = result.models ?? []
        setFound(discovered)
        setShowFound(true)
        setSearch('')
        if (edited.current) return
        const pick = preset.models.find(id => discovered.includes(id) && !installed.has(id))
          ?? discovered.find(id => !installed.has(id) && !/embed|rerank|moderation|whisper|tts-|image-|audio-/i.test(id))
        setSelected(pick ? [pick] : [])
      }

      async function run(action) {
        if (active.current) return
        const body = { action, preset: preset.id, accountId }
        if (action === 'connect') {
          if (!models.length || invalid || missingPrefix || tooMany) return
          body.models = models
        }
        if (!configured && !['status', 'clear'].includes(action)) {
          // Only the uncontrolled input and this one RPC may hold the key.
          const key = keyFromInput(password.current?.value, preset)
          if (!acceptsKey(preset, key)) {
            setNotice({ status: 'invalid-key', action: 'save' })
            password.current?.focus()
            return
          }
          body.apiKey = key
        }
        clearTimeout(lookup.current.timer)
        if (action === 'clear' || action === 'status') {
          cancelLookup()
          setListing('')
        }
        const token = active.current = {}
        setBusy(action)
        setConfirmClear(false)
        setNotice(null)
        let result
        try { result = await request(body) } catch { result = { status: 'transport' } }
        if (active.current !== token) return
        active.current = null
        setBusy('')
        const { status, stored, credential, configured: ready, installed: ids, added } = result
        const saved = stored || status === 'saved' || status === 'connected'
        const cleared = status === 'cleared'
        if (nativeCodex && action === 'status') {
          setSelected((result.models ?? []).filter(id => !ids?.includes(id)).slice(0, 1))
        }
        if (saved && password.current) password.current.value = ''
        if (cleared) clearDiscovery()
        if (info || status === 'ready' || (ready && credential === 'model')) {
          setInfo({
            blocked: action === 'status' ? status !== 'ready' : info?.blocked || status === 'conflict',
            provider: result.provider ?? info?.provider,
            catalog: result.models ?? info?.catalog,
            configured: saved || (ready ?? (!cleared && configured)),
            credential: credential ?? (cleared ? 'none' : info?.credential),
            installed: ids ?? (status === 'connected' ? [...new Set([...installed, ...models])] : [...installed]),
          })
        }
        if (status === 'connected') {
          setManual('')
          setSelected([])
          edited.current = true
        }
        // An immediate Enter may beat the debounce. Continue with the newly
        // stored reference instead of sending the plaintext a second time.
        if (stored && !lookup.current.attempted) void fetchList(true, true)
        if (status !== 'ready') setNotice({ status, stored, added: added ?? (action === 'connect' ? models.length : 0), action })
        if (saved || cleared) void api.reload?.()
      }

      useEffect(() => {
        void run('status')
        return () => { active.current = null; cancelLookup() }
      }, [])
      useEffect(() => {
        if (loadStored && configured && !info.blocked && !lookup.current.attempted) void fetchList(true, true)
      }, [loadStored, configured, info?.blocked])

      const message = () => {
        if (busy) return note(busy === 'status' ? text('正在检查 DSH 凭据…', 'Checking DSH credentials…') : text('正在更新 DSH…', 'Updating DSH…'))
        if (!notice) return null
        const { status, stored, added } = notice
        const success = {
          saved: text('密钥已保存到 DSH 凭据库。', 'Key saved to the DSH credential store.'),
          cleared: configured ? text('已删除保存的密钥，当前使用宿主环境变量。', 'Saved key removed. A host environment key is still available.')
            : text('模型密钥已删除，已接入的模型仍保留。', 'Key removed. Added models were kept.'),
          connected: text('已接入 DSH，新增 ' + (added ?? 0) + ' 个模型。可在对话中选择。', 'Added ' + (added ?? 0) + ' models to DSH. Choose them in chat.'),
        }[status]
        if (success) return el('div', { className: 'cm-msg ok', role: 'status' }, success)
        return el('div', { className: 'cm-msg err', role: 'alert' },
          stored && text('密钥已保存，无需重填。', 'Key saved. No need to enter it again. '),
          errors[status] ?? errors.transport,
          (!info || info.blocked || ['transport', 'stale', 'exists', 'missing', 'store-error', 'unsupported'].includes(status)) &&
            button(text('重新检查', 'Check again'), () => run('status'), false, 'small', 'status'))
      }

      const separateRoute = info?.provider?.endsWith('-quick') && note(text('同名线路已保留，本次使用独立线路 ', 'Keeping the original provider. Using a separate route · '), info.provider)
      if (quick) {
        const allowed = preset.shared ? ['quota', 'env'] : ['model', 'official', 'env']
        if (!info?.configured || info.blocked || !nativeCodex && !allowed.includes(info.credential))
          return (nativeCodex || notice?.action === 'connect') && message()
        const remaining = (info.catalog ?? preset.models).filter(id => !installed.has(id))
        if (!remaining.length) return message() || el('small', null, nativeCodex
          ? text('DSH 内置的 Codex 模型已全部接入。', 'All built-in Codex models are connected.')
          : text('本线路的预设模型均已接入。', 'All presets on this route have been added.'))
        return el('div', { className: 'cm-qf-connect', 'data-qf-model': preset.id },
          separateRoute,
          el('div', { className: 'cm-qf-fields' },
            el('label', null, nativeCodex ? text('可选 · 使用当前 Codex 订阅登录', 'Optional · Use your current Codex subscription')
              : el('span', null, preset.shared ? text('复用额度密钥', 'Quota key') : text('使用已存模型密钥', 'Saved model key'),
                ' · ', preset.name, ' · ', label),
              el('select', { className: 'cm-input', disabled: !!busy, value: models[0] ?? '',
                onChange: event => { setSelected([event.target.value]); setNotice(null) } },
                !models.length && el('option', { value: '', disabled: true }, text('选择未接入的模型', 'Choose another model')),
                ...remaining.map(id => el('option', { key: id, value: id }, id)))),
            button(text('接入所选模型', 'Add selected model'), () => run('connect'), !models.length, 'cm-qf-primary', 'connect')),
          preset.id === 'anthropic' && note(en ? preset.noteEn : preset.note),
          message())
      }
      if (!info) return message()
      const removal = configured && info.credential === 'model' && el('div', { className: 'cm-buttons' },
        confirmClear ? el(Fragment, null,
          note(text('删除后可能需要重新填写密钥。模型配置和独立的额度凭据会保留。', 'You may need to re-enter the key. Model settings and separate quota credentials will stay.')),
          button(text('确认删除密钥', 'Confirm removal'), () => run('clear'), false, 'small danger', 'clear'),
          button(text('取消', 'Cancel'), () => setConfirmClear(false)))
          : button(text('删除模型密钥', 'Remove model key'), () => setConfirmClear(true)))
      // Even if the route conflicts, the user can still remove our dedicated key.
      if (info.blocked) return el(Fragment, null, message(), removal,
        notice?.status === 'cleared' && button(text('重新检查', 'Check again'), () => run('status'), false, 'small', 'status'))
      const accountHint = info.credential === 'env'
        ? text('使用宿主环境变量，请在环境变量中更换。', 'Using a host environment variable. Change it in the host environment.')
        : info.credential === 'official'
          ? text('复用 DSH 模型页中已有的密钥。请在该页更换。', 'Reusing your DSH Models key. Change it in Models.')
        : info.credential === 'quota'
          ? standalone
            ? text('与费用插件的默认账号共用同一密钥。请在 DSH 模型设置或费用插件对应额度卡修改。', 'This key is shared with the default Cost Meter account. Change it in DSH model settings or on the corresponding Cost Meter quota card.')
            : text('复用额度账号的密钥。如需更换，请在额度卡中修改。', 'Using the quota account key. Change it on the quota card.')
          : text('使用 DSH 凭据库中的模型密钥。', 'Using the model key in the DSH credential store.')
      const selectedCount = selected.filter(id => !installed.has(id)).length
      const presetNote = en ? preset.noteEn : preset.note
      const feedback = busy || notice?.action
      return el(Fragment, null,
        el('div', { className: 'cm-stack cm-model-section' },
          el('div', { className: 'cm-budget-head' },
            el('strong', null, text('模型 API 密钥', 'Model API key'),
              inline && preset.shared && !configured && text(' · 与额度共用', ' · Shared with quota')),
            !configured && preset.keyUrl && el('a', { href: preset.keyUrl, target: '_blank', rel: 'noopener noreferrer' }, text('获取密钥 ↗', 'Get a key ↗'))),
          presetNote && note(presetNote),
          separateRoute,
          configured ? note(accountHint) : el(Fragment, null,
            modelGo && !presetNote?.includes('mgpat_') && note(el('strong', null, text('请使用 ModelGo 调用密钥。不能填写查询余额的 mgpat_ 个人令牌。', 'Use a ModelGo inference key. Never enter a personal mgpat_ token.'))),
            note(!inline && preset.shared && text('与额度共用，查询需另行开启。', 'Shared with quota. Enable checks separately. '),
              preset.id === 'opencode-go' ? text('输入后自动获取 Go 模型列表，确认后保存。', 'Entering a key loads the Go model list. Confirm to save.')
                : text('输入后向 ' + preset.name + ' 查询模型，确认后保存密钥。', 'Typing a key fetches models from ' + preset.name + '. Confirm to save the key.')),
            el('form', { className: 'cm-model-key', autoComplete: 'off', onSubmit: e => { e.preventDefault(); void run('connect') } },
              el('input', { ref: password, type: 'password', name: 'cm-model-key-' + preset.id, className: 'cm-input', autoComplete: 'new-password', spellCheck: false,
                'data-lpignore': 'true', 'data-1p-ignore': 'true', 'data-bwignore': 'true',
                disabled: !!busy, 'aria-label': text('模型 API 密钥', 'Model API key'),
                placeholder: inline ? text('粘贴 API Key 自动获取模型', 'Paste API key to fetch models') : text('粘贴 API Key 或 Bearer 令牌', 'Paste API key or Bearer token'),
                onPaste: e => {
                  if (/[\r\n]/.test(e.clipboardData.getData('text').trim())) {
                    e.preventDefault()
                    e.currentTarget.value = ''
                    inputChanged()
                    setNotice({ status: 'invalid-key', action: 'save' })
                  }
                },
                onInput: inputChanged }),
              connectButton),
            el('div', { className: 'cm-budget-head' },
              note(models.length === 1 ? text('已选 ', 'Selected · ') + models[0] : text('已选 ' + models.length + ' 个模型', models.length + ' models selected')),
              (!(standalone && preset.shared) || installed.size > 0) && button(text('仅保存密钥', 'Save key only'), () => run('save'), false, 'small', 'save'))),
          removal,
          (['save', 'clear', 'status'].includes(feedback) || feedback === 'connect' && (!configured || notice?.stored)) && message()),
        el('div', { className: 'cm-stack cm-model-section' },
          el('div', { className: 'cm-budget-head' },
            el('strong', null, text('选择模型', 'Choose models')),
            button(listing === 'loading' ? text('正在获取…', 'Fetching…') : listing ? text('重新获取', 'Refresh list') : text('获取可用模型', 'Fetch models'),
              () => fetchList(!!configured), listing === 'loading', 'small', 'discover')),
          listing && el('div', { className: 'cm-note', role: 'status' }, listing === 'loading'
            ? text('正在获取模型，可先选择内置模型。', 'Fetching models. You can use presets now.')
            : listing === 'found' ? text('获取到 ' + found.length + ' 个模型。', 'Found ' + found.length + ' models.')
            : errors[listing] ?? errors.transport),
          found.length > 0 && el('div', { className: 'cm-budget-head' },
            note(showFound ? text('服务商列表', 'Provider list') : text('内置模型', 'Presets')),
            button(showFound ? text('改用内置模型', 'Show presets') : text('显示获取的列表', 'Show fetched list'),
              () => { setShowFound(!showFound); setSearch('') })),
          (options.length > 1 || found.length > 0) && el('div', { className: 'cm-buttons' },
            (found.length > 0 || options.length > 8) && el('input', { type: 'search', className: 'cm-input', value: search, disabled: !!busy,
              'aria-label': text('搜索模型', 'Search models'), placeholder: text('搜索模型', 'Search models'), onChange: e => setSearch(e.target.value) }),
            button(batch.length && batch.length < available.length ? text('选择前 ' + batch.length + ' 项', 'Select first ' + batch.length)
              : search ? text('全选匹配项', 'Select matches') : text('全选', 'Select all'),
              () => { edited.current = true; setSelected([...selected, ...batch]) }, !batch.length),
            button(text('取消勾选', 'Deselect all'), () => { edited.current = true; setSelected([]) }, !selectedCount)),
          !!options.length && el('div', { className: 'cm-model-list' },
            !visible.length && note(text('没有匹配项', 'No matches')),
            visible.map(id => el('label', { className: 'cm-check', key: id, 'data-model-id': id },
              el('input', { type: 'checkbox', checked: installed.has(id) || selected.includes(id), disabled: !!busy || installed.has(id),
                onChange: e => { edited.current = true; setSelected(e.target.checked ? [...selected, id] : selected.filter(item => item !== id)) } }),
              el('span', null, id), installed.has(id) && el('small', null, text('已接入', 'Added'))))),
          el('label', { className: 'cm-field' }, text('追加模型 ID（多个用逗号或空格分隔）', 'Additional model IDs (comma or space separated)'),
            el('input', { type: 'text', className: 'cm-input', disabled: !!busy, value: manual, autoComplete: 'off', spellCheck: false,
              'aria-invalid': invalid || missingPrefix || tooMany, onChange: e => { edited.current = true; setManual(e.target.value) } })),
          invalid && note(text('请检查追加的模型 ID。', 'Check the additional model IDs.')),
          missingPrefix && note(text('ClinePass 模型 ID 需要以 cline-pass/ 开头。', 'ClinePass model IDs must start with cline-pass/.')),
          tooMany && note(text('每次最多接入 100 个模型。请缩小搜索范围后分批选择。', 'Add up to 100 at a time. Search and select smaller groups.'))),
        (!inline || configured) && el('div', { className: 'cm-budget-head cm-model-section' },
          !inline && note(text('保持当前默认模型不变。', 'Your default model stays the same.')),
          configured && connectButton),
        feedback === 'connect' && configured && !notice?.stored && message())
    }
