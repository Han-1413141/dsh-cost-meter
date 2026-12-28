    const providerPickerCss = `
      .cm-provider-picker{--pick-accent:var(--dsw-alias-state-business-primary,#4d6bfe);--pick-line:var(--dsw-alias-border-l1,#8884);display:grid;gap:8px;min-width:0}
      .cm-provider-bar,.cm-provider-current{display:flex;align-items:center;gap:8px;min-width:0}
      .cm-provider-bar .cm-input,.cm-provider-current .cm-input{flex:1;min-width:0;min-height:34px}
      .cm-provider-current{color:var(--dsw-alias-label-secondary);font-size:12px}
      .cm-provider-bar .cm-btn{flex:none;min-height:32px}
      .cm-provider-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,146px),1fr));gap:6px;min-width:0;max-height:236px;overflow:auto;scrollbar-width:thin}
      .cm-provider-tile,.cm-provider-route{box-sizing:border-box;min-width:0;font:inherit;line-height:1.35;color:inherit;background:transparent;border:1px solid var(--pick-line);border-radius:9px}
      .cm-provider-tile{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:5px;min-height:46px;padding:7px 8px;text-align:left}
      .cm-provider-brand{display:flex;align-items:center;gap:7px;width:100%;min-width:0;font-size:12px;font-weight:600;overflow-wrap:anywhere}
      .cm-provider-icon{flex:none;display:grid;place-items:center;width:24px;height:24px;color:var(--pick-ink,currentColor);background:color-mix(in srgb,currentColor 10%,transparent);border-radius:7px;font-size:11px;font-weight:700}
      .cm-provider-icon svg{width:18px;height:18px}
      .cm-provider-detail{display:block;font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary)}
      .cm-provider-routes{display:flex;flex-wrap:wrap;width:100%;gap:4px}
      .cm-provider-route{flex:auto;min-height:28px;padding:3px 5px;border-radius:6px;font-size:12px}
      .cm-provider-picker button[data-provider-id]{cursor:pointer;white-space:normal;overflow-wrap:anywhere}
      .cm-provider-picker button[data-provider-id]:hover{background:var(--dsw-alias-interactive-bg-hover,#8881);border-color:var(--pick-accent)}
      .cm-provider-picker button[aria-pressed=true]{border-color:var(--pick-accent);background:color-mix(in srgb,var(--pick-accent) 10%,transparent)}
      .cm-provider-picker :is(button,select,input):focus-visible{outline:2px solid var(--pick-accent);outline-offset:-2px}
      .cm-provider-check{color:var(--pick-accent);font-weight:700;margin-inline-start:auto}
      @container cm-model (max-width:390px){
        .cm-provider-grid{grid-template-columns:repeat(auto-fill,minmax(min(100%,128px),1fr));max-height:206px}
        .cm-provider-tile{padding:6px}.cm-provider-brand{gap:5px}
        .cm-provider-current{flex-wrap:wrap}.cm-provider-current .cm-input{flex-basis:190px}
      }
      @media(pointer:coarse){.cm-provider-route{min-height:36px}}
    `

    // Presentation aliases only. The catalog ID, including region and plan, is always selected explicitly.
    const providerPickerBrands = {
      DeepSeek: ['deepseek', 'DeepSeek', '深度求索', '#4785ff'],
      ModelGo: ['modelgo', 'ModelGo', '赞助 sponsor', '#00aa72'],
      'Token Rhythm': ['tokenrhythm', '基元律动', 'TokenRhythm'],
      'OpenAI API': ['openai', 'OpenAI API', 'ChatGPT GPT'],
      'Claude API': ['claude', 'Claude API', 'Anthropic', '#d97757'],
      'OpenCode Go': ['opencode', 'OpenCode Go'],
      'Google Gemini': ['', 'Google Gemini', '谷歌 AI Studio'],
      'GLM Coding Plan': ['zai', '智谱 GLM Coding Plan', 'zhipu'], 'GLM API': ['zai', '智谱 GLM API', 'zhipu'],
      'Z.ai Coding Plan': ['zai', 'Z.ai Coding Plan', '智谱 GLM zhipu'], 'Z.ai API': ['zai', 'Z.ai API', '智谱 GLM zhipu'],
      'MiniMax Plan': ['minimax', 'MiniMax 套餐', '稀宇'],
      'MiniMax API': ['minimax', 'MiniMax API', '稀宇'],
      'Kimi Code': ['kimi', 'Kimi Code', '月之暗面 Moonshot'], 'Moonshot API': ['kimi', 'Moonshot API', '月之暗面 Kimi'],
      'Qwen Token Plan': ['qwen', '千问 Token Plan', '通义千问 Qianwen', '#896bff'],
      'Qianwen API': ['qwen', '千问 API', '通义千问 Qwen', '#896bff'],
      'QwenCloud API': ['qwen', 'QwenCloud API', '通义千问 Qwen', '#896bff'],
      'Bailian Token Plan': ['', '阿里云百炼 Token Plan', 'aliyun Alibaba Qwen 千问'],
      'Bailian API': ['', '阿里云百炼 API', 'aliyun Alibaba Qwen 千问 DashScope'],
      'MiMo Token Plan': ['xiaomimimo', '小米 MiMo Token Plan', 'xiaomi'], 'MiMo API': ['xiaomimimo', '小米 MiMo API', 'xiaomi'],
      'Volcano Ark Coding Plan': ['volcengine', '火山方舟 Coding Plan', '火山引擎 豆包 doubao volcengine'],
      'Volcano Ark Agent Plan': ['volcengine', '火山方舟 Agent Plan', '火山引擎 豆包 doubao volcengine'],
      'Volcano Ark API': ['volcengine', '火山方舟 API', '火山引擎 豆包 doubao volcengine'],
      'Qianfan Token Plan': ['baiducloud', '百度千帆 Token Plan', 'baidu'], 'Qianfan API': ['baiducloud', '百度千帆 API', 'baidu'],
      'Tencent Hunyuan': ['', '腾讯混元', '腾讯云'], 'Tencent TokenHub': ['', '腾讯 TokenHub', '腾讯云'],
      StepFun: ['', '阶跃星辰', '阶跃'], 'Step Plan': ['', '阶跃 Step Plan', '阶跃星辰 StepFun'],
      'SCNet Token Plan': ['', '超算互联网 Token Plan', '国家超算互联网'],
      SiliconFlow: ['siliconcloud', '硅基流动', 'SiliconCloud', '#896bff'],
      OpenRouter: ['openrouter', 'OpenRouter'], ClinePass: ['cline', 'ClinePass'],
    }

    function ProviderPicker({ preset, catalog, enabled, inline, onChange, en }) {
      const [query, setQuery] = useState('')
      const [expanded, setExpanded] = useState(false)
      const routes = useRef(null)
      const current = useRef(null)
      const text = (zh, english) => uiText(en, zh, english)
      const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
      const common = ['deepseek', 'modelgo', 'openai', 'anthropic', 'google', 'openrouter', 'kimi-coding', 'siliconflow']
      const labels = { CN: '国内', SG: '新加坡', EU: '欧洲', Global: '国际', Individual: '个人', Personal: '个人', Team: '团队' }
      const groups = new Map()
      const options = catalog.map(item => {
        const [brand, ...parts] = item.name.split(' · ')
        const [logo, zh = brand, aliases = '', ink] = providerPickerBrands[brand] ?? []
        const name = text(zh, brand)
        const detail = parts.map(part => en ? part : labels[part] ?? part).join(' · ')
        const label = [name, detail].filter(Boolean).join(' · ')
        const sponsor = item.id === 'modelgo' ? text('赞助', 'Sponsor') : ''
        const region = parts.map(part => labels[part] ?? part).join('')
        const haystack = [item.id, item.name, zh + region, aliases, ...item.models,
          parts.includes('CN') ? '中国大陆 China' : '', parts.includes('Global') ? '海外' : '',
          item.name.includes('Plan') ? '套餐' : ''].join(' ').toLowerCase()
        const route = { item, detail, label, sponsor }
        if (terms.every(term => haystack.includes(term) || (term.includes('.') && item.baseURL.includes(term)))) {
          if (!groups.has(brand)) groups.set(brand, { brand, name, logo, ink, sponsor, rows: [], rank: common.length })
          const group = groups.get(brand)
          const rank = common.indexOf(item.id)
          if (rank >= 0) group.rank = Math.min(group.rank, rank)
          if (enabled(item)) group.rank = -1
          group.rows.push(route)
        }
        return route
      })
      const ordered = [...groups.values()].sort((a, b) => a.rank - b.rank)
      const visible = terms.length || expanded ? ordered
        : ordered.filter((group, i) => i < common.length || group.rank < 0 || group.rows.some(row => row.item.id === preset.id))
      useEffect(() => { if (routes.current) routes.current.scrollTop = 0 }, [query, expanded])

      function choose(id) {
        onChange(id)
        setQuery('')
        setExpanded(false)
        current.current?.focus({ preventScroll: true })
      }
      function choice({ item, label, sponsor }) {
        return {
          type: 'button', key: item.id, 'data-provider-id': item.id,
          'aria-label': sponsor ? label + ' · ' + sponsor : label,
          'aria-pressed': preset.id === item.id, title: item.name + ' · ' + item.baseURL,
          onClick: () => choose(item.id),
        }
      }
      function tile({ brand, name, logo, ink, sponsor, rows }) {
        const image = typeof providerPickerLogos !== 'undefined' && providerPickerLogos[logo]
        const capitals = brand.replace(/[^A-Z]/g, '')
        const initials = (capitals.length >= 2 ? capitals : brand).slice(0, 2).toUpperCase()
        const selected = rows.some(row => row.item.id === preset.id)
        const heading = el('span', { className: 'cm-provider-brand' },
          el('span', { className: 'cm-provider-icon', 'aria-hidden': true, style: { '--pick-ink': ink } },
            typeof image === 'string' ? el('img', { src: image, width: 21, height: 15, alt: '' })
            : image ? el('svg', { viewBox: image.viewBox, fill: 'currentColor', fillRule: image.fillRule },
              image.paths.map((path, key) => el('path', { ...path, key }))) : initials),
          el('span', null, name, rows.length === 1 && (sponsor || rows[0].detail)
            ? el('span', { className: 'cm-provider-detail' }, sponsor || rows[0].detail) : null),
          selected && el('span', { className: 'cm-provider-check', 'aria-hidden': true }, '✓'))
        if (rows.length === 1) {
          return el('button', { ...choice(rows[0]), className: 'cm-provider-tile' }, heading)
        }
        return el('div', { key: brand, className: 'cm-provider-tile', role: 'group', 'aria-label': name },
          heading, el('div', { className: 'cm-provider-routes' }, rows.map(row =>
            el('button', { ...choice(row), className: 'cm-provider-route' }, row.detail || row.label))))
      }
      const routeSelect = el('label', { className: 'cm-provider-current' }, text('当前线路', 'Current route'),
        el('select', { className: 'cm-input', ref: current, value: preset.id,
          'aria-label': text('服务商', 'Provider'), onChange: e => choose(e.target.value) },
          options.map(({ item, label, sponsor }) => el('option', { key: item.id, value: item.id },
            sponsor ? label + ' · ' + sponsor : label))))
      if (inline) return routeSelect
      return el('div', { className: 'cm-provider-picker' },
        el('div', { className: 'cm-provider-bar' },
          el('input', { type: 'search', className: 'cm-input', value: query, autoComplete: 'off', spellCheck: false,
            'aria-label': text('搜索服务商', 'Search providers'),
            placeholder: text('搜索服务商、套餐或地区', 'Search providers, plans or regions'),
            onChange: e => setQuery(e.target.value),
            onKeyDown: e => {
              if (e.nativeEvent?.isComposing) return
              if (e.key === 'Enter' && terms.length && ordered.length === 1 && ordered[0].rows.length === 1) {
                e.preventDefault()
                choose(ordered[0].rows[0].item.id)
              }
            } }),
          terms.length ? el('button', { type: 'button', className: 'cm-btn small', onClick: () => setQuery('') }, text('清空', 'Clear'))
            : el('button', { type: 'button', className: 'cm-btn small', 'aria-expanded': expanded, onClick: () => setExpanded(!expanded) },
              expanded ? text('收起', 'Show less') : text('全部线路', 'All routes') + ' (' + catalog.length + ')')),
        visible.length ? el('div', { className: 'cm-provider-grid', ref: routes }, visible.map(tile))
          : el('div', { role: 'status', className: 'cm-note' }, text('没有匹配的线路，请换个关键词。', 'No matching routes. Try another search.')),
        routeSelect)
    }
