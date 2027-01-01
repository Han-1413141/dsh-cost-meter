/** On-demand subscription settings, including WorkBuddy account statistics. */
window.__ModuleLoader__.load({ id: 'dsh-cost-meter', chunk: 'client.plan-accounts.js', factory: (require, defineStyles) => {
    const uiMode = locale => locale?.text ? locale : locale === 'en'
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    const sheet = defineStyles?.(() => accountEditorCss)
  const React = require('react')
  const { createElement: el, useState, useEffect, useLayoutEffect = useEffect, useRef, Fragment } = React
  const subscriptionCatalog = /* SUBSCRIPTION_CATALOG_SOURCE */ {}
  const modelGoLogo = /* MODELGO_LOGO_SOURCE */ null
  const modelGoUrl = 'https://modelgo.ai/zh?utm_source=dsh-cost-meter&utm_medium=sponsorship&utm_campaign=app&utm_adgroup=quota'
  // 内置余额站点登录模板(与宿主 lib/balance-login-sites.js 同源,构建期注入):
  // 设置页据此判断这条余额卡能不能「填账号密码点一下就登录」,避免前后端各写一份站点表。
  /* BALANCE_LOGIN_SITES_SOURCE */
    const accountEditorCss = `
      /* FINDER_STYLE */
      .cm-cred-row{display:grid;grid-template-columns:minmax(120px,190px) minmax(0,1fr);align-items:baseline;gap:2px 16px;padding:8px 0;border-top:1px solid var(--dsw-alias-border-l1);min-width:0}
      .cm-cred-row:first-of-type{border-top:0;padding-top:2px}
      .cm-cred-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
      .cm-cred-name{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
      .cm-cred-var{font-size:11px;font-family:ui-monospace,Consolas,monospace;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
      .cm-cred-row>.cm-field{flex-direction:row;flex-wrap:wrap;align-items:center;gap:8px;padding:0}
      @media (max-width:560px){.cm-cred-row{grid-template-columns:minmax(0,1fr)}.cm-cred-row>.cm-field{margin-top:2px}}
      .cm-account-editor,.cm-account-fields,.cm-account-select{display:grid;min-width:0;gap:10px}
      .cm-quota-intro>.cm-quota-recovery{margin:0 auto 0 0;max-width:100%;overflow-wrap:anywhere}
      .cm-quota-intro>.cm-quota-recovery[open]{flex-basis:100%}
      .cm-quota-recovery input{max-width:100%}
      .cm-budget-head.cm-quota-intro{justify-content:flex-end;margin-bottom:4px;flex-wrap:wrap;gap:3px}
      .cm-quota-intro>.cm-quota-actions{gap:2px}
      .cm-quota-intro .cm-quota-actions .cm-btn{padding:1px 5px;min-height:22px;line-height:18px;font-size:12px;border:0;background:transparent;color:var(--dsw-alias-state-business-primary)}
      .cm-quota-intro .cm-quota-actions .cm-btn:is(:hover,:focus-visible,[aria-expanded=true]){background:var(--dsw-alias-interactive-bg-hover)}
      .cm-quota-intro .cm-quota-recovery summary{font-size:12px;line-height:22px}
      .cm-quota-provider{margin:10px 0;min-width:0}
      .cm-quota-provider .cm-input{min-width:0;width:100%;max-width:100%;box-sizing:border-box}
      .cm-quota-provider .cm-field{min-width:0}
      .cm-provider-fields{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))}
      .cm-quota-list{display:flex;flex-direction:column;gap:8px;container:cm-quotas / inline-size}
      .cm-quota-list>.cm-quota-card[hidden]{display:none!important}
      /* 无框箭头保留与查询开关等高的点击区域，和渠道名共用一个按钮。 */
      .cm-quota-card>.cm-budget-head{
        --quota-accent:var(--dsw-alias-state-business-primary,#4275ed);
        flex-wrap:wrap;justify-content:flex-start;gap:8px
      }
      .cm-check.cm-quota-toggle,.cm-quota-name .cm-collapse-h{
        display:inline-flex;align-items:center;min-height:32px;box-sizing:border-box;max-width:100%;
        margin:0;padding:0;border:1px solid transparent;border-radius:7px;line-height:1.45;text-align:start
      }
      .cm-check.cm-quota-toggle{gap:7px;margin-inline-end:3px;font-weight:500;user-select:none;overflow-wrap:anywhere}
      .cm-quota-toggle::after{content:"";width:1px;height:18px;margin-inline-start:4px;background:var(--dsw-alias-border-l2)}
      .cm-quota-toggle input[role=switch],.cm-quota-arrow{box-sizing:border-box;flex:none;width:32px;height:20px}
      .cm-quota-toggle input[role=switch]{
        appearance:none;display:flex;align-items:center;cursor:pointer;margin:0;border:0;border-radius:6px;padding:3px;
        background:color-mix(in srgb,var(--dsw-alias-label-primary) 42%,var(--dsw-alias-bg-layer-1))
      }
      .cm-quota-toggle input[role=switch]::before{content:"";width:14px;height:14px;border-radius:3px;background:white;box-shadow:0 1px 2px #0002}
      .cm-quota-toggle input[role=switch]:checked{background:var(--quota-accent)}
      .cm-quota-toggle input[role=switch]:checked::before{transform:translateX(12px)}
      .cm-quota-toggle input[role=switch]:dir(rtl):checked::before{transform:translateX(-12px)}
      .cm-quota-card .cm-quota-name{min-width:min(156px,100%);max-width:100%;line-height:1.45;overflow-wrap:anywhere}
      .cm-quota-label{min-width:0;text-wrap:balance}
      .cm-quota-arrow{display:grid;place-items:center;color:var(--quota-accent)}
      .cm-quota-arrow::before,.cm-model-toggle::after{
        content:"";box-sizing:content-box;width:6px;height:6px;border:solid currentColor;border-width:0 2px 2px 0;
        transform:translateX(-1px) rotate(-45deg);transition:transform .16s ease
      }
      .cm-quota-arrow:dir(rtl)::before,.cm-model-toggle:dir(rtl)::after{transform:translateX(1px) rotate(135deg)}
      .cm-quota-name [aria-expanded=true] .cm-quota-arrow::before,.cm-model-toggle[aria-expanded=true]::after{transform:translateY(-1.5px) rotate(45deg)}
      .cm-quota-name .cm-collapse-h:focus-visible,.cm-quota-toggle input:focus-visible{outline:2px solid var(--quota-accent);outline-offset:2px}
      @media(prefers-reduced-motion:reduce){.cm-quota-arrow::before,.cm-model-toggle::after{transition:none}}
      @media(forced-colors:active){
        .cm-quota-toggle input[role=switch]{appearance:auto}
        .cm-quota-toggle input[role=switch]::before{display:none}
        .cm-quota-arrow{color:ButtonText}
      }
      .cm-check.cm-quota-sidebar{gap:4px;font-size:12px;white-space:nowrap}
      .cm-quota-sidebar input{margin:0}
      .cm-quota-tools,.cm-quota-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-inline-start:auto;max-width:100%}
      .cm-quota-tools{gap:5px;max-width:54%}
      .cm-quota-tools .cm-quota-actions{gap:6px;margin-inline-start:0}
      .cm-quota-actions .cm-btn{white-space:nowrap}
      .cm-quota-tools .cm-btn.small{min-height:27px;padding-inline:8px;color:color-mix(in srgb,var(--dsw-alias-label-primary) 76%,var(--dsw-alias-label-secondary))}
      .cm-model-toggle{display:inline-flex;align-items:center;gap:6px;font-weight:400}
      .cm-model-toggle::after{flex:none;border-width:0 1.5px 1.5px 0}
      .cm-model-toggle:focus-visible{outline:2px solid currentColor;outline-offset:2px}
      @container cm-quotas (max-width:620px){
        .cm-quota-card{padding-inline:12px}
        .cm-quota-tools .cm-quota-actions{gap:5px}
        .cm-quota-tools .cm-btn.small{padding-inline:6px}
      }
      @container cm-quotas (width < 550px){
        .cm-quota-tools{flex-basis:100%;max-width:100%}
        .cm-quota-tools .cm-btn.small{min-height:32px}
        .cm-check.cm-quota-toggle,.cm-quota-name .cm-collapse-h{font-size:12px}
      }
      @container cm-quotas (max-width:375px){
        .cm-quota-card{padding-inline:10px}
        .cm-quota-toggle::after{display:none}
        .cm-quota-name .cm-collapse-h,.cm-quota-tools,.cm-quota-tools .cm-quota-actions{gap:4px}
        .cm-quota-arrow{width:26px}
        .cm-quota-name .cm-mg-name{gap:3px}
      }
      .cm-model-inline{min-width:0;border-top:1px solid var(--dsw-alias-border-l1);padding-top:12px}
      .cm-model-inline .cm-model-panel{display:grid;gap:10px;border:0;border-radius:0;padding:0;background:transparent}
      .cm-quota-recovery{margin:4px 0 8px}
      .cm-quota-hidden{margin-top:16px}.cm-quota-hidden>summary{cursor:pointer}.cm-quota-hidden>.cm-budget-head{padding:6px 0;justify-content:space-between}
      .cm-account-editor{gap:14px}
      .cm-account-select{gap:4px}
      .cm-account-select select.cm-input{box-sizing:border-box;width:100%;max-width:100%}
      .cm-account-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
      .cm-account-actions input.cm-input{box-sizing:border-box;flex:1 1 13rem;min-width:0;max-width:100%}
      .cm-account-actions button{flex:none}
      .cm-account-visible{display:flex;flex-wrap:wrap;gap:6px 14px;min-width:0;margin:0;padding:7px 10px 10px}
      .cm-account-visible label{display:inline-flex;align-items:center;gap:5px;min-width:0;overflow-wrap:anywhere}
      .cm-quota-card[data-quota-plan=modelgo]{
        --cm-mg-green:color-mix(in srgb,#06ba82 58%,var(--dsw-alias-label-primary));
        --cm-mg-link:color-mix(in srgb,var(--dsw-alias-link,#4176e6) 83%,var(--dsw-alias-label-primary));
        border-color:color-mix(in srgb,#12b59a 24%,var(--dsw-alias-border-l1));
        background-image:linear-gradient(105deg,rgba(39,123,242,.035),rgba(19,193,140,.055));
        container:cm-modelgo / inline-size
      }
      .cm-mg-name,.cm-mg-offer,.cm-mg-deal,.cm-mg-brand{display:flex;align-items:center;gap:6px}
      .cm-mg-name{flex-wrap:wrap;gap:5px}
      .cm-mg-brand{white-space:nowrap;gap:4px}
      .cm-mg-sponsor{font-size:11px;line-height:16px;font-weight:400;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l3);border-radius:5px;padding:0 5px}
      .cm-mg-offer{flex-wrap:wrap;gap:5px 10px;line-height:20px;font-size:12px;color:var(--dsw-alias-label-secondary)}
      .cm-mg-deal{color:var(--dsw-alias-label-primary);flex-wrap:wrap;gap:4px 7px;font-weight:500}
      .cm-mg-deal::before{content:"";height:11px;width:1px;background:var(--dsw-alias-border-l3);margin-right:3px}
      .cm-mg-deal strong{white-space:nowrap;color:var(--cm-mg-green);background:rgba(12,195,130,.12);padding:0 6px;border-radius:5px;font-weight:650}
      .cm-mg-offer a{margin-left:auto;white-space:nowrap;text-decoration:none;color:var(--cm-mg-link);font-weight:500}
      .cm-mg-offer a:hover,.cm-mg-offer a:focus-visible{text-decoration:underline;text-underline-offset:3px}
      .cm-quota-rate{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap;min-width:0;font-size:12px;color:var(--dsw-alias-label-secondary)}
      .cm-quota-rate>.cm-rate-model{flex:1 1 148px;min-width:0;max-width:100%;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
      .cm-quota-rate select.cm-rate-model{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:5px 6px}
      .cm-quota-rate .cm-btn.cm-rate-open{--accent:var(--cm-mg-green,var(--dsw-alias-state-business-primary));margin-left:auto;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-weight:500;line-height:20px;padding:3px 9px;border-radius:8px;color:color-mix(in srgb,var(--accent) 80%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--accent) 7%,transparent);border:1px solid color-mix(in srgb,var(--accent) 22%,transparent)}
      .cm-quota-rate .cm-btn.cm-rate-open:hover:enabled{background:color-mix(in srgb,var(--accent) 14%,transparent);border-color:color-mix(in srgb,var(--accent) 40%,transparent)}
      .cm-quota-rate .cm-rate-open:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
      .cm-quota-rate .cm-rate-open:disabled{opacity:.58}
      /* 尚无可调模型时，灰色倍率按钮只在额度设置展开后显示。 */
      .cm-quota-card:has(.cm-model-toggle)>.cm-quota-rate:has(.cm-rate-open:disabled):not(:has(~.cm-collapse-body)){display:none}
      [data-quota-plan|=modelgo] .cm-collapse-body{margin-top:2px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l2)}
      .cm-mg-credentials{display:flex;flex-direction:column;gap:6px}
      .cm-mg-credentials .cm-hint{line-height:1.6;overflow-wrap:anywhere}
      .cm-mg-credentials>.cm-field{flex-flow:row wrap;align-items:center;gap:8px}
      .cm-mg-credentials form{flex:1 0 100%}
      [data-quota-plan|=modelgo] .cm-input{min-width:0;max-width:100%;box-sizing:border-box}
      @container cm-modelgo (max-width:455px){
        .cm-mg-deal{order:1;width:100%}
        .cm-mg-deal::before{display:none}
      }
    `
  return { mount(helpers) {
    const { formatTokens, planProviderLabelOf, Tooltip, GoQuotaCard, sortQuotaCards, CODING_PLAN_ROWS, GATEWAY_PROVIDERS, miniMaxRow, miniMaxResetText, GATEWAY_PROVIDER_LABELS, useQuotaRefresh, miniMaxWindowsOf, MiniMaxPlanCard, barDirectionOf, quotaWindowRow, codingPlanWindowLabel, quotaLabel, codingPlanWindowEntries, numInput, CredentialField, QuotaCard, gatewayWindowReading, gatewayWindowLabel, gatewayCredits, resolveLocale, formatMoneyUsd, formatBalanceMoney, quotaPlacementValue, quotaPlacementPatch, quotaPlacementOptions, displayOptions, BalanceBar, segmentsForCustomBalance, customBalanceUnitOf, customBalanceDetailText, formatCustomBalanceMoney, resolveCustomBalanceLabel } = helpers
    const gatewayVarOf = (source, status) => {
      if (typeof source?.keyVar === 'string' && source.keyVar.length > 0) return source.keyVar
      if (['magpie', 'antigravity-manager', 'qoder'].includes(source?.type)) return null
      const stem = String(source?.id ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'GATEWAY'
      const prefix = 'CLIPROXYAPI_MANAGEMENT_KEY_' + stem
      return Object.keys(status ?? {}).find(name => name === prefix || name.startsWith(prefix + '_')) ?? prefix
    }
    /** 单张网关来源卡片(可多实例:标题行有开关与删除,其余配置收在展开区)。 */
    /* SECRET_HEADER_FILTER */

    function randomSourceId() {
      return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
        byte => byte.toString(16).padStart(2, '0')).join('')
    }

    function QuotaSourceRecovery({ sources, entries, api, removed, restore, locale }) {
      const en = uiMode(locale)
      const [saved, setSaved] = useState(null), [file, setFile] = useState(null), [error, setError] = useState('')
      const readId = useRef(0)
      const readSaved = async event => {
        const revision = ++readId.current
        if (!event.currentTarget.open) return
        setError(''); setSaved(null)
        try {
          const value = await api.getQuotaSourceRecovery()
          if (revision === readId.current) setSaved(value)
        } catch { if (revision === readId.current) { setSaved({}); setError(uiText(en, '未能读取最近删除的来源。', 'Recent sources could not be read.')) } }
      }
      const openFile = async event => {
        const input = event.currentTarget, selected = input.files?.[0]
        if (!selected) return
        input.value = ''; setError(''); setFile(null)
        try {
          const backup = JSON.parse(await selected.text())
          const importedGateways = new Map(), customBalances = []
          const pick = (row, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]))
          for (const config of [backup.quotaRecovery, backup.config ?? backup].filter(Boolean)) {
            const gateways = config.gatewayQuotas?.sources ?? (Array.isArray(config.gatewayQuotas) ? config.gatewayQuotas : [])
            for (const row of gateways) if (typeof row?.id === 'string' && !importedGateways.has(row.id)) {
              importedGateways.set(row.id, { ...pick(row, ['type', 'label', 'baseURL', 'display', 'refreshMinutes', 'includeProviders', 'antigravityOnlyGemini', 'hiddenAccountIds', 'mergeWorkBuddyAccounts', 'mergeProviderAccounts', 'windowOrder', 'hiddenWindows', 'accountOrder', 'countDisplay']),
                id: randomSourceId(), enabled: false, allowedHosts: [], allowInsecureHttp: false })
            }
            const custom = config.customBalances ?? (config.customBalance?.request?.url ? [config.customBalance] : [])
            for (const row of custom) if (typeof row?.request?.url === 'string') {
              const source = pick(row, ['adapter', 'label', 'labelEn', 'display', 'unit', 'convertToDisplayCurrency', 'refreshMinutes', 'channels', 'dashboardUrl', 'extract', 'grantAmount', 'grantStart', 'grantExpiry'])
              const headers = Object.entries(row.request.headers ?? {}).filter(([name, value]) => typeof value === 'string' && !value.includes('{{') && !looksLikeSecretHeaderValue(name, value))
              source.request = { ...pick(row.request, ['url', 'method', 'body']), headers: Object.fromEntries(headers) }
              customBalances.push({ ...source, enabled: false, allowedHosts: [], allowInsecureHttp: false })
            }
          }
          if (!importedGateways.size && !customBalances.length) throw Error()
          setFile({ importedGateways, customBalances })
        } catch { setError(uiText(en, '这个文件中没有可读取的额度来源。', 'This file contains no readable quota sources.')) }
      }
      const identity = row => JSON.stringify([row.adapter ?? '', row.label ?? '', row.request?.url ?? '', row.request?.method ?? 'GET'])
      const candidates = new Map()
      // The backup ID only identifies already configured sources. Credentials use the new local ID.
      for (const [backupId, row] of file?.importedGateways ?? []) {
        if (!sources.some(source => source.id === backupId || source.id === row.id))
          candidates.set('import:' + row.id, { kind: 'gateway', source: row })
      }
      for (const config of [file, saved]) {
        for (const row of config?.gatewayQuotas?.sources ?? []) if (typeof row?.id === 'string' && !sources.some(source => source.id === row.id))
          candidates.set('gateway:' + row.id, { kind: 'gateway', source: row })
        for (const row of config?.customBalances ?? []) if (typeof row?.request?.url === 'string' && !entries.some(source => identity(source) === identity(row)))
          candidates.set('custom:' + identity(row), { kind: 'custom', source: row })
      }
      const full = kind => kind === 'gateway' ? sources.length >= 4 : entries.length >= 8
      const name = row => (en && row.labelEn) || row.label || row.type || row.adapter || (uiText(en, '自定义余额', 'Custom balance'))
      return el(Fragment, null,
        removed ? el('div', { role: 'status', className: 'cm-buttons' }, el('span', null, (uiText(en, '已删除 ', 'Removed ')) + name(removed.source)),
          el('button', { type: 'button', className: 'cm-btn small', disabled: full(removed.kind), onClick: () => restore(removed.kind, removed.source, removed.index) }, uiText(en, '撤销删除', 'Undo'))) : null,
        el('details', { className: 'cm-quota-recovery', onToggle: readSaved },
          el('summary', { className: 'cm-note', 'aria-label': uiText(en, '恢复额度来源', 'Restore quota sources') }, uiText(en, '恢复来源', 'Restore')),
          saved && !candidates.size ? el('p', { className: 'cm-note' }, uiText(en, '没有可恢复的记录。可以选择删除前的配置备份，也可以用页面底部的按钮重新添加来源。', 'No removed sources found. Choose a backup from before deletion or add the source again below.')) : null,
          [...candidates].map(([key, { kind, source }]) => el('div', { key, className: 'cm-buttons' }, el('span', null, name(source) + ' · ' + (source.baseURL || source.request?.url || source.id)),
            el('button', { type: 'button', className: 'cm-btn small', disabled: full(kind), onClick: () => restore(kind, source) }, uiText(en, '恢复', 'Restore')))),
          el('label', { className: 'cm-note' }, uiText(en, '导入账本或配置备份。请核对地址、配置凭据后启用导入的来源。', 'Import a backup. Check the address and configure credentials before enabling imported sources.'),
            el('input', { type: 'file', accept: '.json,.config-bak,.bak', onChange: openFile })),
          error ? el('p', { role: 'status' }, error) : null))
    }

    // Quota cards show host reason codes in the UI language; the dictionary lives in the lazy chunk.
    let lazySuperGrokReason = null
    function useSuperGrokReason(code, locale) {
      const [reason, setReason] = useState(null)
      useEffect(() => {
        if (!code) return
        let live = true
        lazySuperGrokReason ??= require.async('./client.supergrok-auth.js').then(module => module.reasonText)
        lazySuperGrokReason.then(fn => { if (live) setReason(() => fn) }).catch(() => { lazySuperGrokReason = null })
        return () => { live = false }
      }, [code])
      return code && reason ? reason(code, uiMode(locale)) : ''
    }
    let lazySuperGrokPanel = null
    function NativeSuperGrokAuth(props) {
      const [panel, setPanel] = useState(null)
      useEffect(() => {
        let live = true
        // api.superGrokAuth mounts the chunk's RPC contribution; only the component is needed here.
        lazySuperGrokPanel ??= require.async('./client.supergrok-auth.js').then(module => module.Panel)
        lazySuperGrokPanel.then(component => { if (live) setPanel(() => component) }).catch(() => { lazySuperGrokPanel = null })
        return () => { live = false }
      }, [])
      return panel ? el(panel, props) : el('p', { className: 'cm-note' }, uiText(props.locale, '正在加载 SuperGrok 登录…', 'Loading SuperGrok sign-in…'))
    }

    // Build fields only for open cards and retained drafts.
    function QuotaEditor({ render, children, compact, en }) {
      // Keep the account editor mounted across finder navigation. A native
      // disclosure preserves keyboard interaction and unsaved form values.
      const [expanded, setExpanded] = useState(false)
      if (compact === undefined) return render()
      return el('details', { className: 'cm-qf-advanced', open: !compact || expanded,
        onToggle: event => { if (compact) setExpanded(event.currentTarget.open) } },
        el('summary', { hidden: !compact }, uiText(en, '账号与更多设置', 'Accounts and more settings')),
        el('div', { className: 'cm-qf-extra' }, render ? render() : children))
    }

    function GatewayQuotaCard(props) {
      const { state, api, t, draft, setDraft, index } = props
      const config = state.config
      const base = draft ?? config
      const labelOf = value => quotaLabel(value, t, base.translateGatewayQuotaLabels, config.activeLocale)
      const sources = base.gatewayQuotas?.sources ?? []
      const s = sources[index] ?? {}
      const snapshots = Array.isArray(state.gatewayQuotas) ? state.gatewayQuotas : []
      const live = snapshots.find(q => q.id === s.id) ?? { id: s.id, status: 'off', accounts: [], unsupportedProviders: [] }
      const reasonText = useSuperGrokReason(s.type === 'supergrok' ? live.code : '', resolveLocale(config))
      const showStatus = s.enabled === true || live.status !== 'off' || live.serverVersion || live.fetchedAt > 0 || reasonText || live.message
      const agyLink = s.type === 'agy-link', agyAcp = s.type === 'antigravity-acp', clientOnly = agyLink || agyAcp || ['subscriptions', 'supergrok'].includes(s.type)
      const saved = config.gatewayQuotas?.sources?.find(source => source.id === s.id)
      // New gateways must first receive the host's per-source credential name.
      const varName = clientOnly || !saved ? null : gatewayVarOf(saved, state.customVarStatus)
      const [open, setOpen] = useState(false)
      const [busy, msg, doRefresh] = useQuotaRefresh(t, () => api.refreshGatewayQuota(s.id))
      const write = next => {
        if (draft === null) return
        setDraft({ ...draft, gatewayQuotas: { ...(draft.gatewayQuotas ?? config.gatewayQuotas ?? {}), sources: next } })
      }
      const patch = value => write(sources.map((x, i) => i === index ? { ...x, ...value } : x))
      const field = (label, value, onChange) => el('div', { className: 'cm-field' }, el('label', null, label), el('input', { className: 'cm-input', 'aria-label': label, value: value ?? '', onChange }))
      const words = (zh, en) => uiText(resolveLocale(config), zh, en)
      const choices = (rows, orderKey, hiddenKey) => {
        const ranks = new Map((s[orderKey] ?? []).map((id, i) => [id, i]))
        const sorted = rows.slice().sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity))
        return sorted.map((row, index) => {
          const label = row.provider ? row.provider + ' · ' + row.label : labelOf(row.label)
          const move = offset => {
            const ids = sorted.map(item => item.id)
            ids.splice(index + offset, 0, ...ids.splice(index, 1))
            patch({ [orderKey]: ids })
          }
          return el('div', { key: orderKey + row.id }, el('label', null,
            el('input', { type: 'checkbox', checked: !s[hiddenKey]?.includes(row.id), onChange: event => {
              const hidden = new Set(s[hiddenKey] ?? [])
              if (event.target.checked) hidden.delete(row.id)
              else hidden.add(row.id)
              patch({ [hiddenKey]: [...hidden] })
            } }), label),
            ...[-1, 1].map(offset => el('button', { key: offset, type: 'button', className: 'cm-btn small',
              'aria-label': (offset < 0 ? words('上移 ', 'Move up ') : words('下移 ', 'Move down ')) + label,
              disabled: !sorted[index + offset], onClick: () => move(offset) }, offset < 0 ? '↑' : '↓')))
        })
      }
      const windowRow = (window, i) => {
        const label = labelOf(gatewayWindowLabel(window, t)) || codingPlanWindowLabel(window?.id || '', t) || t('gatewaySourceUnknown')
        const reading = gatewayWindowReading(window, barDirectionOf(config, 'plan'), t, s.countDisplay, config)
        if (reading) return el('div', { key: i, className: 'cm-mm-row wide' }, label + ' · ' + labelOf(reading))
        const view = miniMaxRow(label, window, agyLink ? 'remaining' : barDirectionOf(config, 'plan'), t)
        return el(Fragment, { key: window?.id || i }, view.row, window?.resetsAt ? el('div', { className: 'cm-note' }, miniMaxResetText(window, t)) : null)
      }
      const rem = v => t('customBalanceRemaining', { amount: v ?? '—' })
      const pkgRow = (pkg, i) => el('div', { key: pkg.id || i, className: 'cm-mm-row wide' }, el('span', { className: 'cm-bbox-label' }, labelOf(pkg.label) || t('package')), el('span', { className: 'cm-bbox-pct cm-num' }, (pkg.used ?? '—') + ' / ' + (pkg.limit ?? '—')), el('span', { className: 'cm-bbox-pct cm-num' }, rem(pkg.remaining)))
      const credits = value => value == null ? null : el(Fragment, null, el('div', { className: 'cm-mm-row wide' }, el('span', { className: 'cm-bbox-label' }, labelOf(value.unit) || t('credits')), value.used == null && value.limit == null ? el('span', { className: 'cm-bbox-pct cm-num' }, value.remaining == null ? '—' : (value.money ? value.remaining : rem(value.remaining))) : el(Fragment, null, el('span', { className: 'cm-bbox-pct cm-num' }, (value.used ?? '—') + ' / ' + (value.limit ?? '—')), el('span', { className: 'cm-bbox-pct cm-num' }, rem(value.remaining)))), (value.packages ?? []).map(pkgRow))
      const account = (a, i) => {
        const view = s.type === 'qoder' && helpers.qoder
        const label = view ? view.info(a) : (GATEWAY_PROVIDER_LABELS[a.provider] ?? a.provider ?? t('gatewaySourceUnknown')) + ' · ' + (a.label || t('gatewaySourceUnknown'))
        return el('div', { key: a.id || i, className: 'cm-budget', style: { marginTop: '8px', padding: '10px 12px' } },
          el('div', { className: 'cm-budget-head' }, el('strong', { style: { overflowWrap: 'anywhere' } }, label), el('span', { className: 'cm-hint' }, a.status)),
          a.plan ? el('div', { className: 'cm-note' }, a.plan) : null,
          view ? view.table(a, words) : el(Fragment, null,
            a.windows.length > 0 ? el('div', { className: 'cm-go-list' }, a.windows.map(windowRow)) : null,
            credits(gatewayCredits(a, s, config, t)),
            a.message ? el('div', { className: 'cm-note' }, a.message) : null))
      }
      return el(QuotaCard, {
        onCloseGuide: props.onCloseGuide, searchProps: props.searchProps, onHide: props.onHide, display: s.display, onSidebar: display => patch({ display }), priceAction: props.priceAction,
        name: s.label || s.id || t('gatewayQuotaTitle'),
        enabled: s.enabled === true, saved, busy, open, errorMsg: msg,
        statusNode: showStatus ? el('div', { className: 'cm-note' }, t('gatewaySourceStatus') + ': ' + (live.status ?? t('gatewaySourceUnknown')) + (live.serverVersion ? ' · ' + live.serverVersion : '') + (live.fetchedAt > 0 ? ' · ' + t('gatewaySourceFetchedAt', { time: new Date(live.fetchedAt).toLocaleTimeString() }) : '') + (reasonText || live.message ? ' · ' + (reasonText || (s.type === 'qoder' && helpers.qoder ? helpers.qoder.message(live.message, words) : live.message)) : '')) : null,
        configNode: el(QuotaEditor, { render: () => el(Fragment, null,
          s.type === 'supergrok' ? el(NativeSuperGrokAuth, { api, sourceId: s.id, locale: resolveLocale(config), onQuotaRefresh: doRefresh }) : null,
          el('div', { className: 'cm-grid' },
            field(t('gatewaySourceLabel'), s.label, e => patch({ label: e.target.value })),
            !clientOnly && field(t('gatewaySourceBaseURL'), s.baseURL, e => patch({ baseURL: e.target.value })),
            el('div', { className: 'cm-field' }, el('label', null, t('gatewaySourceDisplay')), el('select', { className: 'cm-input', value: s.display ?? 'both', onChange: e => patch({ display: e.target.value }) }, ...displayOptions(t))),
            el('div', { className: 'cm-field' }, el('label', null, t('gatewaySourceRefreshInterval')), numInput({ value: s.refreshMinutes ?? 15 }, v => patch({ refreshMinutes: Math.min(1440, Math.max(1, Math.floor(v))) }))),
            !clientOnly && field(t('gatewaySourceAllowlist'), (s.allowedHosts ?? []).join(', '), e => patch({ allowedHosts: e.target.value.split(/[\s,;]+/).filter(Boolean) })),
            !clientOnly && el('label', { className: 'cm-check' },
              el('input', { type: 'checkbox', checked: s.allowInsecureHttp === true, onChange: e => patch({ allowInsecureHttp: e.target.checked }) }),
              el('span', null, t('customBalanceHttp'))),
          ((!clientOnly && s.type !== 'magpie' && s.type !== 'qoder') || agyAcp) && el('label', { className: 'cm-check' },
            el('input', { type: 'checkbox', checked: s.antigravityOnlyGemini === true, onChange: e => patch({ antigravityOnlyGemini: e.target.checked }) }),
            el('span', null, t('gatewayOnlyGemini')))),
          s.type === 'qoder' && el('p', { className: 'cm-note' }, words(
            '请核对网关地址。面板密码用于登录该地址，账号详情会显示完整昵称。共享池单独列出，不计入个人合计。',
            'Check the gateway URL before signing in with your panel password. Full nicknames are visible. Shared pools are separate from personal totals.')),
          s.type === 'magpie' && !s.baseURL ? el('p', { className: 'cm-note' }, uiText(resolveLocale(config), '地址留空时使用 Magpie 连接器的第一条已配置线路及其凭据。', 'Using the first configured Magpie connector line and its credentials.')) : varName ? el('div', { className: 'cm-field' }, el('label', null, s.type === 'qoder' ? words('面板密码（只写）', 'Panel password (write-only)') : t(s.type === 'antigravity-manager' ? 'managerCredential' : 'gatewaySourceCredential')), el(CredentialField, { target: 'customVar:' + varName, configured: state.customVarStatus?.[varName]?.configured === true, source: state.customVarStatus?.[varName]?.source ?? '', t, api, placeholder: varName })) : !clientOnly && el('p', { className: 'cm-note' }, t('managerSaveFirst')),
          s.type === 'magpie' && el('fieldset', { className: 'cm-account-visible' },
            el('legend', null, uiText(resolveLocale(config), '显示的额度账号', 'Visible quota accounts')),
            el('label', null, words('额度显示', 'Quota display'), el('select', { className: 'cm-input', value: s.countDisplay ?? 'auto', onChange: e => patch({ countDisplay: e.target.value }) },
              ...[['auto', words('跟随套餐设置', 'Plan setting')], ['remaining', words('剩余 / 总额', 'Remaining / total')], ['totalRemaining', words('只显示剩余总积分', 'Total remaining credits only')], ['used', words('已用 / 总额', 'Used / total')], ['percent', words('百分比', 'Percentage')]].map(([value, title]) => el('option', { key: value, value }, title)))),
            el('label', null, el('input', { type: 'checkbox', checked: s.mergeProviderAccounts === true,
              onChange: event => patch({ mergeProviderAccounts: event.target.checked }) }),
              words('合并同一供应商的账号积分', 'Combine account credits by provider')),
            !s.mergeProviderAccounts && el('label', null, el('input', { type: 'checkbox', checked: s.mergeWorkBuddyAccounts === true,
              onChange: event => patch({ mergeWorkBuddyAccounts: event.target.checked }) }),
              words('合并 WorkBuddy 账号积分', 'Combine WorkBuddy account credits')),
            choices(live.magpieAccounts ?? live.accounts, 'accountOrder', 'hiddenAccountIds'),
            choices(live.magpieWindows ?? [], 'windowOrder', 'hiddenWindows'),
            s.hiddenAccountIds?.length > 0 && el('button', { type: 'button', className: 'cm-btn small', onClick: () => patch({ hiddenAccountIds: [] }) }, uiText(resolveLocale(config), '全部显示', 'Show all'))),
          live.unsupportedProviders.length > 0 ? el('div', { className: 'cm-note' }, t('gatewaySourceUnsupported') + ': ' + live.unsupportedProviders.join(', ')) : null,
          live.accounts.length > 0 ? live.accounts.map(account) : ['ok', 'partial'].includes(live.status) ? el('div', { className: 'cm-bal-line' }, t('gatewaySourceNoAccounts')) : null) }),
        onToggle: value => patch({ enabled: value }),
        onRefresh: doRefresh,
        onRemove: props.onRemove,
        onToggleOpen: () => setOpen(v => !v),
        t,
      })
    }

    /* CUSTOM_BALANCE_EDITOR_SOURCE */

    /* QUOTA_SECTION_SOURCE */
    function AccountCredentialField(props) {
      const { state, draft, setDraft, target, api } = props
      const text = (zh, en) => uiText(resolveLocale(state.config), zh, en)
      const source = target.replace(/\.(ak|sk)$/, '')
      const multiple = source !== 'balance'
      const selectionLabel = source === 'balance' ? text('当前账号', 'Current account') : text('查询并显示的账号', 'Account to query and display')
      const groups = (draft ?? state.config).queryAccounts ?? {}
      const group = groups[source] ?? { selected: 'default', accounts: [] }
      const saved = state.config.queryAccounts?.[source]?.selected ?? 'default'
      const [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
      const current = group.accounts.find(row => row.id === group.selected)
      const [rename, setRename] = useState(current?.label ?? '')
      useEffect(() => setRename(current?.label ?? ''), [current?.id, current?.label])
      const pending = saved !== group.selected || draft === null || busy
      // The mainland route belongs to DSH. Keep its status separate from
      // edits and deletions, which always target the generic default slot.
      const generic = source === 'codingPlans.minimax' && saved === 'default' && group.selected === 'default'
        ? state.codingPlans?.minimax?.miniMaxGenericKey : null
      const editor = el(CredentialField, {
        ...props, key: target + '@' + group.selected, target: target + '@' + group.selected,
        disabled: props.disabled || pending, configured: !pending && (generic?.keyConfigured ?? props.configured),
        source: generic?.keySource ?? props.source,
      })
      const change = value => setDraft({ ...draft, queryAccounts: { ...groups, [source]: value } })
      const shown = group.displayed ?? group.accounts.map(row => row.id)
      const add = () => {
        const label = name.trim()
        if (!label || group.accounts.length >= 10 || pending) return
        if (group.accounts.some(row => row.label.toLowerCase() === label.toLowerCase())) { setError(text('账号名称已存在', 'Account name already exists')); return }
        const id = randomSourceId()
        const next = { ...group, selected: id, accounts: [...group.accounts, { id, label }] }
        // If the existing default key is still being detected, let the host
        // resolve it before persisting a list that would exclude that account.
        if (multiple && (group.displayed || group.selected !== 'default' || props.configured))
          next.displayed = [...new Set([...shown, group.selected, id])]
        change(next)
        setName(''); setError('')
      }
      const saveName = () => {
        const label = rename.trim()
        if (!label || pending || !current) return
        if (group.accounts.some(row => row.id !== current.id && row.label.toLowerCase() === label.toLowerCase())) { setError(text('账号名称已存在', 'Account name already exists')); return }
        change({ ...group, accounts: group.accounts.map(row => row.id === current.id ? { ...row, label } : row) }); setError('')
      }
      const remove = async () => {
        if (pending || group.selected === 'default') return
        setBusy(true); setError('')
        try {
          const targets = source === 'codingPlans.volcengine' ? [source + '.ak', source + '.sk'] : [source]
          for (const key of targets) {
            const result = await api.clearCredential(key + '@' + group.selected)
            if (result?.ok === false) throw Error(result.message || text('清除凭据失败', 'Could not clear credential'))
          }
          const accounts = group.accounts.filter(row => row.id !== group.selected)
          change({ ...group, selected: source === 'balance' ? accounts[0]?.id ?? 'default' : 'default', accounts, ...(group.displayed ? { displayed: group.displayed.filter(id => id !== group.selected) } : {}) })
        } catch (e) { setError(String(e?.message ?? e)) }
        finally { setBusy(false) }
      }
      return el('div', { className: 'cm-account-editor', 'data-query-account': target },
        !sheet?.managed && el('style', null, accountEditorCss),
        !target.endsWith('.sk') ? el('div', { className: 'cm-account-fields' },
          el('label', { className: 'cm-account-select' }, selectionLabel,
            el('select', { className: 'cm-input', 'aria-label': selectionLabel, value: group.selected, disabled: busy || draft === null, onChange: e => change({ ...group, selected: e.target.value }) },
              el('option', { value: 'default' }, text('默认账号（现有配置）', 'Default account (existing configuration)')),
              ...group.accounts.map(row => el('option', { key: row.id, value: row.id }, row.label)))),
          el('div', { className: 'cm-account-actions' },
            el('input', { className: 'cm-input', type: 'text', value: name, maxLength: 64, autoComplete: 'off', 'aria-label': text('新账号名称', 'New account name'), placeholder: text('如：工作账号', 'e.g. Work account'), disabled: pending, onChange: e => setName(e.target.value) }),
            el('button', { className: 'cm-btn small', type: 'button', disabled: pending || !name.trim() || group.accounts.length >= 10, onClick: add }, text('添加账号', 'Add account')),
            group.selected !== 'default' ? el('button', { className: 'cm-btn small', type: 'button', disabled: pending, onClick: remove }, text('移除账号', 'Remove account')) : null),
          current ? el('div', { className: 'cm-account-actions' },
            el('input', { className: 'cm-input', value: rename, maxLength: 64, 'aria-label': text('账号名称', 'Account name'), disabled: pending, onChange: e => setRename(e.target.value) }),
            el('button', { className: 'cm-btn small', type: 'button', disabled: pending || !rename.trim() || rename.trim() === current.label, onClick: saveName }, text('保存名称', 'Save name'))) : null,
          multiple && group.accounts.length > 0 ? el('fieldset', { className: 'cm-account-visible' },
            el('legend', null, text('同时显示额度的账号', 'Accounts shown together')),
            ...[{ id: 'default', label: text('默认账号', 'Default account') }, ...group.accounts].map(row =>
              el('label', { key: row.id }, el('input', { type: 'checkbox',
                disabled: pending || row.id === group.selected, checked: row.id === group.selected || shown.includes(row.id),
                onChange: event => {
                  const displayed = new Set(shown)
                  if (event.target.checked) displayed.add(row.id); else displayed.delete(row.id)
                  change({ ...group, displayed: [...displayed] })
                } }), ' ', row.label))) : null,
          source === 'balance' && state.balanceAccounts?.length ? el('div', { className: 'cm-scroll', 'data-balance-accounts': true },
            ...state.balanceAccounts.map(row => el('div', { key: row.id, style: { display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px' } },
              el('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }, row.label),
              el('span', { className: 'cm-num', title: row.message || undefined }, row.status === 'ok' ? formatBalanceMoney(row.totalBalance, state.config, row.currency) : text('查询失败', 'Query failed')),
              el('button', { className: 'cm-btn small', type: 'button', disabled: pending || row.id === group.selected, onClick: () => change({ ...group, selected: row.id }) }, row.id === group.selected ? text('当前', 'Current') : text('切换', 'Use'))))) : null,
          error ? el('p', { role: 'alert', className: 'cm-msg err' }, error) : null) : null,
        generic ? el('div', { style: { minWidth: 0, overflowWrap: 'anywhere' } },
          el('p', { className: 'cm-note' }, text('当前使用 DSH 国内路由凭据 MINIMAX_CN_API_KEY（只读）。', 'Using the DSH mainland route key MINIMAX_CN_API_KEY (read-only).')),
          el('details', null,
            el('summary', { style: { cursor: 'pointer' } }, text('管理通用凭据 MINIMAX_API_KEY', 'Manage the generic key MINIMAX_API_KEY')),
            editor)) : editor)
    }
    function WorkBuddyAccounts({ live, config, setPlan, state }) {
      const text = (zh, en) => uiText(resolveLocale(state.config), zh, en)
      const data = live.workbuddy, rows = data?.accounts ?? [], scope = config.accountScope ?? 'current'
      const ids = new Set(config.accountIds ?? [])
      const selected = rows.filter(row => scope === 'all' || (scope === 'current' ? row.current : ids.has(row.id)))
      const number = value => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'
      const sum = key => selected.length && selected.every(row => typeof row[key] === 'number') ? selected.reduce((sum, row) => sum + row[key], 0) : null
      const equiv = bucket => Object.entries(bucket?.byProviderModel ?? {}).reduce((sum, [key, row]) => /^(workbuddy|workbuddy-ai|workbuddy-global|workbuddy-subscription|xdpool|xdpool-global):/.test(key) ? sum + (row.cost ?? 0) : sum, 0)
      return el('section', { className: 'cm-workbuddy-accounts', style: { minWidth: 0 } },
        el('div', { className: 'cm-field' }, el('label', null, text('积分来源', 'Credit source')),
          el('select', { className: 'cm-input', 'aria-label': text('积分来源', 'Credit source'), value: config.accountSource ?? 'auto', onChange: e => setPlan('accountSource', e.target.value) },
            ...[['auto', text('自动识别', 'Automatic')], ['connect', text('WorkBuddy 连接插件', 'WorkBuddy connectors')], ['xdpool', 'dsh-xdpool']].map(([value, label]) => el('option', { value, key: value }, label))),
          el('p', { className: 'cm-note' }, text('自动识别优先读取连接插件的账号列表，其次读取 XD Pool。两者同时使用时可指定来源。', 'Automatic uses connector accounts first, then XD Pool. Select a source when using both.'))),
        el('div', { className: 'cm-field' }, el('label', null, text('统计账号', 'Accounts to include')),
          el('select', { className: 'cm-input', 'aria-label': text('统计账号', 'Accounts to include'), value: scope, onChange: e => setPlan('accountScope', e.target.value) },
            ...[['current', text('当前账号（各区域）', 'Current account per region')], ['all', text('全部账号', 'All accounts')], ['selected', text('勾选账号', 'Select accounts')]].map(([value, label]) => el('option', { value, key: value }, label)))),
        data?.incomplete ? el('p', { className: 'cm-note', role: 'status' }, text('部分区域查询失败，当前汇总不完整。', 'Some regions could not be queried; totals are incomplete.')) : null,
        data?.historyUnavailable ? el('p', { className: 'cm-note', role: 'status' }, text('历史统计暂时无法读取，原记录已保留；余额仍可查看。', 'History is unavailable and has been preserved; balances are still available.')) : null,
        rows.length ? el('div', { style: { maxHeight: 260, overflow: 'auto', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8 } },
          ...rows.map((row, index) => el('label', { key: row.id, style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', minWidth: 0 } },
            el('input', { type: 'checkbox', checked: scope === 'all' || (scope === 'current' ? row.current : ids.has(row.id)), disabled: scope !== 'selected',
              'aria-label': row.name || text('账号 ', 'Account ') + (index + 1), onChange: e => { const next = new Set(ids); e.target.checked ? next.add(row.id) : next.delete(row.id); setPlan('accountIds', [...next]) } }),
            el('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }, row.name || text('账号 ', 'Account ') + (index + 1),
              el('small', { style: { display: 'block', opacity: .65 } }, row.region === 'cn' ? text('国内', 'CN') : text('国际', 'Global'))),
            el('span', { style: { textAlign: 'right', flexShrink: 0 } }, number(row.remaining), el('small', { style: { display: 'block', opacity: .65 } }, text('今日减少 ', 'Decrease today ') + number(row.observedToday))))))
          : el('p', { className: 'cm-note' }, text('刷新后显示账号。旧连接插件未提供账号列表时，仍可查看当前账号积分。', 'Refresh to load accounts. Older connectors can still show current credits without an account list.')),
        el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8, marginTop: 10 } },
          ...[['remaining', text('剩余积分', 'Credits remaining')], ['observedToday', text('今日观测减少', 'Observed decrease today')], ['observedWeek', text('近 7 天观测减少', 'Observed decrease, 7 days')], ['observedTotal', text('启用以来观测减少', 'Observed decrease since enabled')]].map(([key, label]) =>
            el('div', { key, style: { padding: 8, borderRadius: 6, background: 'var(--dsw-alias-bg-layer-1)', minWidth: 0, overflowWrap: 'anywhere' } }, el('small', null, label), el('strong', { style: { display: 'block' } }, number(data?.incomplete ? null : sum(key)))))),
        el('p', { className: 'cm-note' }, text('从首次成功查询开始记录；充值或赠送不计为减少，积分过期可能计入减少。不是官方扣费账单，积分不折算成人民币。', 'Recorded from the first successful query. Grants are not decreases; expiry may be. This is not an official charge statement and credits are not converted to currency.')),
        el('p', { className: 'cm-note' }, text('全部 WorkBuddy 调用 API 等值：今日 ', 'API-equivalent value of all WorkBuddy calls: today ') + formatMoneyUsd(equiv(state.today), state.config) + text('；累计 ', '; total ') + formatMoneyUsd(equiv(state.total), state.config) + text('。调用记录没有账号标识，此项不随账号筛选。', '. Call records have no account identifiers; this value is not filtered by account.')))
    }
    function TraeAccounts({ live, config, setPlan, state }) {
      const text = (zh, en) => uiText(resolveLocale(state.config), zh, en)
      const data = live.trae
      const editions = Array.isArray(data?.editions) ? data.editions : []
      const scope = config.editionScope ?? 'auto'
      const numText = value => typeof value === 'number' && Number.isFinite(value)
        ? value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '—'
      const equiv = bucket => Object.entries(bucket?.byProviderModel ?? {}).reduce((sum, [key, row]) => /^(trae|trae-cn|trae-global|trae-enterprise|dsh-connect-trae):/.test(key) ? sum + (row.cost ?? 0) : sum, 0)
      const panelLabel = panel => panel === 'cn' ? text('国内版 (CN)', 'CN') : panel === 'enterprise' ? text('企业版 (Enterprise)', 'Enterprise') : text('国际版 (AI)', 'International (AI)')
      const checkinLabel = checkin => {
        if (!checkin) return '—'
        if (checkin.checkedIn) return text('今日已签到', 'Checked in today')
        if (checkin.didCheckedIn) return text('本设备已签到（其他账号已用）', 'Device already checked in (other account)')
        return checkin.enabled ? text('今日未签到', 'Not checked in') : text('未开启', 'Disabled')
      }
      const expiryNotice = credits => {
        const exp = credits?.expiry
        if (exp) {
          for (const [key, zh, en] of [['within24h', '24 小时内到期', 'expiring within 24h'], ['within3d', '3 天内到期', 'expiring within 3 days'], ['within7d', '7 天内到期', 'expiring within 7 days'], ['expired', '已过期包余额', 'expired pack credits']]) {
            if ((exp[key]?.total ?? 0) > 0) {
              const date = exp[key].earliestExpiresAtMs ? ' · ' + new Date(exp[key].earliestExpiresAtMs).toLocaleDateString() : ''
              return text(`${numText(exp[key].total)} 积分${zh}${date}`, `${numText(exp[key].total)} credits ${en}${date}`)
            }
          }
        }
        return credits?.nearestExpiryMs ? text('最近包到期：', 'Nearest pack expiry: ') + new Date(credits.nearestExpiryMs).toLocaleDateString() : ''
      }
      return el('section', { className: 'cm-trae-accounts', style: { minWidth: 0 } },
        el('div', { className: 'cm-field' }, el('label', null, text('查询版本', 'Trae edition')),
          el('select', { className: 'cm-input', 'aria-label': text('查询版本', 'Trae edition'), value: scope, onChange: e => setPlan('editionScope', e.target.value) },
            ...[['auto', text('全部已登录版本（自动）', 'All signed-in editions (Auto)')], ['cn', text('国内版 (CN)', 'CN')], ['enterprise', text('企业版 (Enterprise)', 'Enterprise')], ['ai', text('国际版 (AI)', 'International (AI)')]].map(([value, label]) => el('option', { value, key: value }, label)))),
        data?.incomplete ? el('p', { className: 'cm-note', role: 'status' }, text('部分版本查询失败，当前结果不完整。', 'Some Trae editions failed to query.')) : null,
        data?.unsupportedRegion ? el('p', { className: 'cm-note', role: 'status' }, text(`检测到 ${String(data.unsupportedRegion.region).toUpperCase()} 区域账号（${data.unsupportedRegion.count} 个），dsh-connect-trae 暂不支持该区域。`, `Detected ${data.unsupportedRegion.count} ${String(data.unsupportedRegion.region).toUpperCase()} account(s); not supported yet by dsh-connect-trae.`)) : null,
        editions.length ? editions.map(ed => el('div', { key: ed.panel, style: { marginTop: 8, padding: 8, border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8 } },
          el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 } },
            el('strong', null, panelLabel(ed.panel)),
            el('small', { style: { opacity: .7 } }, ed.accountName || text(`${ed.accountCount} 个账号`, `${ed.accountCount} account(s)`))),
          ed.panel === 'cn' && ed.credits ? el(Fragment, null,
            el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 6 } },
              ...[
                [text('通用可用积分', 'General credits'), numText(ed.credits.generalAvailable)],
                [text('Work 积分', 'Work credits'), numText(ed.credits.workAvailable)],
                [text('已消耗 / 总额', 'Consumed / Total'), numText(ed.credits.consumed) + ' / ' + numText(ed.credits.total)],
                [text('今日签到', 'Daily check-in'), checkinLabel(ed.checkin)],
              ].map(([label, val]) => el('div', { key: label, style: { padding: 6, borderRadius: 6, background: 'var(--dsw-alias-bg-layer-1)' } }, el('small', null, label), el('strong', { style: { display: 'block' } }, val)))),
            expiryNotice(ed.credits) ? el('p', { className: 'cm-note', style: { marginTop: 6 } }, expiryNotice(ed.credits)) : null) : null,
          ed.panel === 'cn' && ed.creditsFailed ? el('p', { className: 'cm-note' }, text('国内版积分查询失败，请在 dsh-connect-trae 插件卡片查看。', 'CN credits failed; check dsh-connect-trae plugin card.')) : null,
          ed.panel === 'cn' && ed.accounts?.length ? el('div', { style: { marginTop: 6, maxHeight: 180, overflow: 'auto', borderTop: '1px solid var(--dsw-alias-border-l1)', paddingTop: 4 } },
            ...ed.accounts.map((row, idx) => el('div', { key: row.id, style: { display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0', fontSize: 12 } },
              el('span', null, (row.name || text('账号 ', 'Account ') + (idx + 1)) + (row.selected ? text('（当前）', ' (current)') : '')),
              el('strong', { className: 'cm-num' }, numText(row.generalAvailable))))) : null,
          ed.panel === 'enterprise' ? el('p', { className: 'cm-note' }, text('Trae 企业版无上游余额查询接口，请前往 console.enterprise.trae.cn 查看租户额度（不以个人 CN 积分替代）。', 'Trae Enterprise has no balance API; view tenant balance in console.enterprise.trae.cn (personal CN credits are never substituted).')) : null,
          ed.panel === 'ai' && ed.payStatus ? el('p', { className: 'cm-note' },
            text('套餐：', 'Plan: ') + (ed.payStatus.payIdentityStr || (ed.payStatus.paid ? text('已订阅', 'Paid') : 'Free'))
            + (ed.payStatus.inTrial ? text('（试用中', ' (Trial') + (ed.payStatus.trialEndTimeMs ? text('，至 ', ', until ') + new Date(ed.payStatus.trialEndTimeMs).toLocaleDateString() : '') + ')' : '')
            + (ed.payStatus.isDollarUsageBilling ? text(' · 按美元计费', ' · Dollar usage billing') : '')) : null,
          ed.panel === 'ai' && ed.payStatusFailed ? el('p', { className: 'cm-note' }, text('国际版订阅状态查询失败，请在 dsh-connect-trae 插件卡片查看。', 'International plan status query failed; check dsh-connect-trae card.')) : null))
          : el('p', { className: 'cm-note' }, text('启用并刷新后自动读取 dsh-connect-trae 中已登录的国内版、企业版和国际版状态。', 'Enable and refresh to read signed-in CN, Enterprise and International editions from dsh-connect-trae.')),
        el('p', { className: 'cm-note', style: { marginTop: 8 } }, text('全部 Trae 调用 API 等值：今日 ', 'API-equivalent value of all Trae calls: today ') + formatMoneyUsd(equiv(state.today), state.config) + text('；累计 ', '; total ') + formatMoneyUsd(equiv(state.total), state.config) + text('。', '.')))
    }
    function ScnetConsole({ api, live, en, ready, busy }) {
      const phase = live.scnetWeb ?? 'idle'
      const pending = phase === 'pending'
      const connected = phase === 'connected' || phase === 'refreshing'
      const [confirm, setConfirm] = useState(false)
      const [action, setAction] = useState('')
      const [error, setError] = useState('')
      const mounted = useRef(false), acting = useRef(false), polling = useRef(null)
      const client = useRef(api)
      const text = (zh, english) => uiText(en, zh, english)
      const failure = text('无法连接 SCNet 控制台，请重试。', 'Could not reach the SCNet console. Try again.')
      useEffect(() => { client.current = api }, [api])
      useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
      }, [])
      useEffect(() => {
        setConfirm(false)
        setError('')
        if (phase !== 'pending' && phase !== 'refreshing') return
        // Only check the operation already started by the host. Never start a refresh from this timer.
        let active = true
        const timer = setInterval(async () => {
          if (acting.current || polling.current) return
          try {
            polling.current = client.current.scnetConsole('status')
            const result = await polling.current
            if (!active || acting.current) return
            if (result.state) clearInterval(timer)
            setError(result.ok || result.state ? '' : result.message || failure)
          } catch {
            if (active && !acting.current) setError(failure)
          } finally {
            polling.current = null
          }
        }, 2000)
        return () => { active = false; clearInterval(timer) }
      }, [phase, failure])

      const run = async command => {
        if (acting.current) return
        acting.current = true
        setAction(command)
        setError('')
        setConfirm(false)
        try {
          // A cancel click can arrive while the last status check is in flight.
          const finished = polling.current && await polling.current.catch(() => null)
          if (!mounted.current || finished?.state) return
          const result = await api.scnetConsole(command)
          if (mounted.current && !result.ok) setError(result.message || failure)
        } catch {
          if (mounted.current) setError(failure)
        } finally {
          acting.current = false
          if (mounted.current) setAction('')
        }
      }
      const button = (label, onClick, disabled = false) => el('button', {
        type: 'button', className: 'cm-btn small', onClick, disabled: !!action || disabled,
      }, label)
      const canDisconnect = connected || phase === 'expired' || phase === 'failed'
      return el('div', { className: 'cm-field', 'data-scnet-web': phase },
        !connected && !pending && el('p', { className: 'cm-note' }, text(
          '将在运行 DSH 的电脑上打开专用 Edge 或 Chrome 窗口。请仅在 SCNet 官网登录，打开「模型服务 → Token Plan」。插件会自动读取用量并关闭窗口。登录状态保存在该电脑的独立浏览器配置中，断开连接即可清除。',
          'A dedicated Edge or Chrome window will open on the computer running DSH. Sign in only on the SCNet website and open Model Services → Token Plan. The plugin reads usage and closes the window automatically. Disconnect to clear the sign-in saved in a separate browser profile on that computer.')),
        el('div', { className: 'cm-account-actions' },
          pending ? el(Fragment, null,
            el('span', { className: 'cm-note', role: 'status' }, text('请在官网完成登录并打开「模型服务 → Token Plan」。', 'Finish signing in on SCNet and open Model Services → Token Plan.')),
            button(text('取消登录', 'Cancel sign-in'), () => run('cancel')))
          : connected ? el('span', { className: 'cm-note', role: 'status' }, phase === 'refreshing'
            ? text('正在读取 SCNet 账号用量…', 'Reading SCNet account usage…')
            : text('已连接 SCNet', 'Connected to SCNet'))
          : button(text('登录 SCNet 查用量', 'Sign in to SCNet to check usage'), () => run('login'), !ready || busy),
          canDisconnect && (confirm ? el(Fragment, null,
            el('span', { className: 'cm-note' }, text('断开后会清除此电脑上专用浏览器的 SCNet 登录状态。', 'Disconnecting clears the SCNet sign-in from the dedicated browser profile on the DSH computer.')),
            button(text('确认断开', 'Confirm disconnect'), () => run('disconnect'), busy),
            button(text('取消', 'Cancel'), () => setConfirm(false)))
          : button(text('断开连接', 'Disconnect'), () => setConfirm(true), busy || phase === 'refreshing'))),
        error && error !== live.message && el('p', { className: 'cm-msg err', role: 'alert' }, error))
    }

    function ScnetProviderField({ config, setPlan, state }) {
      const en = uiMode(resolveLocale(state.config))
      const label = uiText(en, 'SCNet 主账号的自定义渠道', 'Custom provider for the primary SCNet account')
      const providers = new Set(config.localProvider ? [config.localProvider] : [])
      const routes = state.codingPlans?.scnet?.scnetRoutes ?? {}
      const reserved = new Set([...(config.localAccounts ?? []), ...(state.config.codingPlans?.qwen?.localAccounts ?? [])].map(row => row.provider))
      const detected = (routes.plans ?? []).filter(id => !reserved.has(id))
      const conflicts = (routes.unknown ?? []).filter(id => {
        const owner = helpers.planProviderIdOfLocal?.(id, state.config)
        return !reserved.has(id) && owner && owner !== 'scnet'
      })
      const candidates = (routes.unknown ?? []).filter(id => !reserved.has(id) && !conflicts.includes(id))
      for (const id of candidates) providers.add(id)
      for (const key of Object.keys(state.total?.byProviderModel ?? {})) {
        const sep = key.indexOf(':')
        if (sep < 1 || sep > 128) continue
        const provider = key.slice(0, sep)
        const billing = state.config.planBilling
        if (reserved.has(provider) || routes.payg?.includes(provider) || detected.includes(provider)
          || helpers.planProviderIdOfLocal?.(provider, state.config, key.slice(sep + 1))
          || (billing?.models?.[key] ?? billing?.providers?.[provider]) === 'api') continue
        providers.add(provider)
      }
      return el('div', { className: 'cm-field' },
        el('label', null, label),
        detected.length > 0 && el('p', { className: 'cm-note' },
          (uiText(en, '已识别套餐渠道 · ', 'Detected Token Plan routes · ')) + detected.join(', ')),
        conflicts.length > 0 && el('p', { className: 'cm-note' }, conflicts.join(', ') + (uiText(en, ' 与其他套餐同名，请在「用量 → 按模型统计」中指定 SCNet。', ' matches another plan. Assign SCNet by model under Usage.'))),
        el('select', { className: 'cm-input', 'aria-label': label, value: config.localProvider ?? '',
          onChange: e => setPlan('localProvider', e.target.value) },
          el('option', { value: '' }, uiText(en, '仅使用已识别的渠道', 'Use recognized providers only')),
          ...[...providers].sort().map(id => el('option', { key: id, value: id },
            candidates.includes(id) ? id + (uiText(en, ' · 请确认 SCNet 账号', ' · Check SCNet account')) : id))),
        el('p', { className: 'cm-note' }, uiText(en, '只选此订阅专用的渠道。选择后会计入本地额度估算，账本计费方式保持不变。混用渠道请在「用量 → 按模型统计」中分别指定套餐。明确标为 API 的调用不计入。', 'Select a provider used only for this subscription. This adds it to the local estimate without changing billing. For shared providers, assign each model under Usage. Explicit API calls are excluded.')))
    }

    function LocalPlanAccounts({ config, setPlan, state }) {
      const rows = config.localAccounts ?? []
      const en = uiMode(resolveLocale(state.config))
      const [name, setName] = useState(''), [provider, setProvider] = useState(''), [limit, setLimit] = useState(''), [start, setStart] = useState('')
      const patch = (id, fields) => setPlan('localAccounts', rows.map(row => row.id === id ? { ...row, ...fields } : row))
      return el('fieldset', { className: 'cm-field' }, el('legend', null, uiText(en, '其他账号的本地额度', 'Additional local plan accounts')),
        el('p', { className: 'cm-note' }, uiText(en, '每个账号绑定在 DSH 中实际使用的渠道 ID。该渠道的用量单独估算，并从原账号的本地估算中移出。', 'Bind each account to the provider ID used in DSH. Its usage is counted separately from the primary local estimate.')),
        ...rows.map(row => el('div', { key: row.id, className: 'cm-buttons' }, el('label', null,
          el('input', { type: 'checkbox', checked: row.enabled, onChange: e => patch(row.id, { enabled: e.target.checked }) }), ' ', row.label + ' · ' + row.provider),
          el('button', { type: 'button', className: 'cm-btn small', onClick: () => setPlan('localAccounts', rows.filter(item => item.id !== row.id)) }, uiText(en, '移除', 'Remove')))),
        ...[[uiText(en, '账号名称', 'Account name'), name, setName, 'text'], [uiText(en, 'DSH 渠道 ID', 'DSH provider ID'), provider, setProvider, 'text'],
          [uiText(en, '套餐总 Credits', 'Plan credits'), limit, setLimit, 'number'], [uiText(en, '周期开始日期（可选）', 'Cycle start (optional)'), start, setStart, 'date']].map(([label, value, set, type]) =>
            el('label', { key: label }, label, el('input', { className: 'cm-input', type, maxLength: 128, value, onChange: e => set(e.target.value) }))),
        el('button', { className: 'cm-btn small', type: 'button', disabled: !name.trim() || !provider.trim() || provider.includes(':') || !(Number(limit) > 0) || rows.length >= 10 || provider.trim() === config.localProvider || rows.some(row => row.provider === provider.trim()),
          onClick: () => {
            setPlan('localAccounts', [...rows, { id: crypto.randomUUID(), enabled: true, label: name.trim(), provider: provider.trim(), planCredits: Number(limit), planStart: start }])
            setName(''); setProvider(''); setLimit(''); setStart('')
          } }, uiText(en, '添加套餐账号', 'Add plan account')))
    }

    function AccountQuotaRow({ row, planId, api, t, config }) {
      const [busy, msg, refresh] = useQuotaRefresh(t, () => api.refreshCodingPlan(planId + '@' + row.accountId))
      return el('div', { className: 'cm-go-list', 'data-plan-account': row.accountId },
        el('strong', null, row.accountLabel), ' ',
        el('button', { type: 'button', className: 'cm-btn small', disabled: busy, onClick: refresh }, t('refreshCodingPlan')),
        row.status === 'ok' ? codingPlanWindowEntries(row.windows, planId, config).map(([name, win]) =>
          quotaWindowRow(t, codingPlanWindowLabel(name, t), win, barDirectionOf(config, planId === 'go' ? 'go' : 'plan'), false, name))
          : row.message && el('p', { className: 'cm-note' }, row.message),
        planId === 'scnet' && row.status === 'ok' && row.message && el('p', { className: 'cm-note' }, row.message),
        msg?.text && el('p', { className: 'cm-note' }, msg.text))
    }

    function ModelGoOffer({ en }) {
      return el('div', { className: 'cm-mg-offer' },
        el('span', null, uiText(en, '大模型 API 聚合平台', 'Multi-model API gateway')),
        el('span', { className: 'cm-mg-deal' },
          el('span', null, 'DeepSeek V4.1 Flash 1214'),
          el('strong', null, uiText(en, '享 5 折', '50% off'))),
        el('a', { href: modelGoUrl, target: '_blank', rel: 'sponsored noopener noreferrer',
          'aria-label': uiText(en, '立即体验 ModelGo（赞助）', 'Try ModelGo (sponsor)') },
          uiText(en, '立即体验', 'Try ModelGo'), el('span', { 'aria-hidden': true }, ' ↗')))
    }

    function ModelGoConnection({ planId, en, live, t, api, tenantId, setPlan }) {
      const consoleHost = planId === 'modelgo-cn' ? 'console.modelgo.com' : 'console.modelgo.ai'
      // Keep partial IDs out of autosave and avoid querying a tenant per keystroke.
      const [editing, setEditing] = useState(null)
      const tenant = editing ?? tenantId ?? ''
      const id = tenant.trim()
      const invalid = !/^[A-Za-z0-9._:-]{0,128}$/.test(id) || /^(?:mgpat_|mgk_|sk-)/i.test(id)
      const commit = () => {
        if (invalid || editing === null) return
        setEditing(null)
        if (id !== (tenantId ?? '')) setPlan('tenantId', id)
      }
      return el(Fragment, null,
        el('div', { className: 'cm-mg-credentials' },
          el('strong', null, uiText(en, '个人访问令牌', 'Personal access token')),
          el('span', { className: 'cm-hint' }, uiText(en, '在 ModelGo 控制台的「个人设置 → 安全与登录」中创建 Access Token。令牌具有账号管理权限，插件仅用它查询余额。', 'Create an Access Token in ModelGo Console → Personal settings → Security & sign-in. It has account management permissions. The plugin only queries balances.')),
          el('a', { href: 'https://' + consoleHost + '/', target: '_blank', rel: 'noopener noreferrer' }, consoleHost + ' ↗'),
          el(CredentialField, { target: 'codingPlans.' + planId, configured: live.keyConfigured === true,
            source: live.keySource, t, api, hideHint: true, placeholder: 'mgpat_…' })),
        el('label', { className: 'cm-field' },
          uiText(en, '租户 ID（选填）', 'Tenant ID (optional)'),
          el('input', { className: 'cm-input', type: 'text', value: tenant, autoComplete: 'off', 'aria-invalid': invalid,
            placeholder: uiText(en, '默认查询个人租户或唯一可用的租户', 'Defaults to your personal or only tenant'),
            onChange: e => setEditing(e.target.value), onBlur: commit,
            onKeyDown: e => {
              if (e.nativeEvent?.isComposing) return
              if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
              if (e.key === 'Escape') { e.stopPropagation(); setEditing(null) }
            } }),
          invalid && el('span', { className: 'cm-hint', role: 'alert' }, uiText(en, '租户 ID 格式无效，仍使用原设置。', 'Invalid tenant ID. The previous setting is still in use.'))))
    }

    // Both the card switch and the finder respect a previously chosen placement.
    function planEnablePatch(entry) {
      return entry?.sidebarAfterSuccess === undefined && (entry?.display ?? 'settings') === 'settings'
        ? { enabled: true, display: 'both', sidebarAfterSuccess: true } : { enabled: true }
    }

    function PlanQuotaCard(props) {
      const { state, api, t, draft, setDraft, planId, labelKey } = props
      const config = state.config
      const plansState = state.codingPlans ?? {}
      const cfgEntry = draft?.codingPlans?.[planId] ?? config.codingPlans?.[planId] ?? {}
      const live = plansState[planId] ?? { status: 'off', message: '', fetchedAt: 0, windows: {} }
      const name = props.name ?? t(labelKey)
      const sponsor = planId === 'modelgo'
      const modelGo = sponsor || planId === 'modelgo-cn'
      const siteLogo = modelGo && modelGoLogo && el('img', { src: modelGoLogo, width: 23, height: 16, alt: '' })
      const en = uiMode(resolveLocale(config))
      const enabled = cfgEntry.enabled === true
      const [open, setOpen] = useState(props.targeted === true)
      const loginRequired = planId === 'qwen' && config.codingPlans?.qwen?.quotaSource === 'bailian'
        && cfgEntry.quotaSource === 'bailian' && live.quotaSource === 'bailian' && live.loginRequired === true
      const [busy, msg, doRefresh] = useQuotaRefresh(t, () => loginRequired ? api.loginCodingPlan(planId) : api.refreshCodingPlan(planId))
      // OpenDesign 一键获取:独立的 busy/文案,避免与卡片头的「刷新」状态互相覆盖。
      const [loginBusy, loginMsg, doLogin] = useQuotaRefresh(t, () => api.loginOpenDesign())
      const setPlan = (field, value) => {
        if (draft === null) return
        const base = draft.codingPlans ?? config.codingPlans ?? {}
        const entry = { ...(base[planId] ?? {}), [field]: value }
        if (field === 'display') entry.sidebarAfterSuccess = false
        if (field === 'enabled' && value) Object.assign(entry, planEnablePatch(entry))
        setDraft({ ...draft, codingPlans: { ...base, [planId]: entry } })
      }
      // 千问抵扣率编辑(#103):三项未填齐时保留本地草稿,完整后才自动保存。
      // 空行属于编辑状态,不能放进自动保存的 rates:服务端会清除空费率。
      const qwenPlans = [[20000, 'Lite'], [45000, 'Essential'], [80000, 'Standard'], [200000, 'Pro']]
      const [qwenNewRateModel, setQwenNewRateModel] = useState('')
      const [qwenRateDrafts, setQwenRateDrafts] = useState({})
      const ratesDraftOf = entry => (entry?.rates !== null && typeof entry?.rates === 'object' && !Array.isArray(entry.rates) ? entry.rates : {})
      const rateFields = ['input', 'cachedInput', 'output']
      const qwenRateEntry = model => qwenRateDrafts[model] ?? ratesDraftOf(cfgEntry)[model] ?? {}
      const rateReady = entry => rateFields.every(field => Number.isFinite(Number(entry[field])) && Number(entry[field]) > 0)
      const setPlanRates = (model, field, raw) => {
        if (draft === null) return
        const entry = { ...qwenRateEntry(model), [field]: String(raw) }
        setQwenRateDrafts(rows => ({ ...rows, [model]: entry }))
        const empty = rateFields.every(key => String(entry[key] ?? '').trim() === '')
        if (!empty && !rateReady(entry)) return
        const base = draft.codingPlans ?? config.codingPlans ?? {}
        const current = { ...((base.qwen ?? {}).rates ?? {}) }
        if (empty) delete current[model]
        else current[model] = Object.fromEntries(rateFields.map(key => [key, Number(entry[key])]))
        setDraft({ ...draft, codingPlans: { ...base, qwen: { ...(base.qwen ?? {}), rates: current } } })
      }
      const setPlanRatesAdd = model => {
        if (draft === null) return
        setQwenRateDrafts(rows => ({ ...rows, [model]: rows[model] ?? ratesDraftOf(cfgEntry)[model] ?? {} }))
      }
      const setPlanRatesRemove = model => {
        if (draft === null) return
        setQwenRateDrafts(rows => { const next = { ...rows }; delete next[model]; return next })
        const base = draft.codingPlans ?? config.codingPlans ?? {}
        const current = { ...((base.qwen ?? {}).rates ?? {}) }
        delete current[model]
        setDraft({ ...draft, codingPlans: { ...base, qwen: { ...(base.qwen ?? {}), rates: current } } })
      }
      const windows = live.windows !== null && typeof live.windows === 'object' ? live.windows : {}
      // 月费回本(issue #662):倍数由服务端按窗口估算得出(planStats.feePayback),
      // 没有估算数据时只显示月费;金额沿用余额格式化函数,三项同一币种。
      const feeEntry = config.codingPlans?.[planId]
      const payback = state.planStats?.providers?.[planId]?.feePayback
      const feeNode = feeEntry?.monthlyFee > 0 ? el('p', { className: 'cm-note', 'data-cm-plan-fee': planId }, (() => {
        const en = uiMode(resolveLocale(config))
        const money = (value, currency) => formatBalanceMoney(value, config, currency)
        const times = value => value > 0 && value < 0.005 ? '<0.01' : String(Number(value.toFixed(2)))
        // 非 monthly 窗口(5 小时/本周)的金额与月费不是同一周期,文案点明所用窗口。
        const scope = payback && payback.window !== 'monthly' ? planWindowLabelOf(payback.window, en ? 'en' : 'zh') + (en ? ' ' : '') : ''
        const used = !payback ? null : en
          ? `${scope}used ≈ ${money(payback.usedCost, payback.currency)} (${times(payback.usedMultiplier)}×)`
          : `${scope}已用等值 ${money(payback.usedCost, payback.currency)}（已回本 ${times(payback.usedMultiplier)} 倍）`
        const full = !payback ? null : en
          ? `${scope}full quota ≈ ${money(payback.fullCost, payback.currency)} (${times(payback.fullMultiplier)}×)`
          : `${scope}满额约 ${money(payback.fullCost, payback.currency)}（${times(payback.fullMultiplier)} 倍）`
        return [(uiText(en, '月费 ', 'Monthly fee ')) + money(payback?.fee ?? feeEntry.monthlyFee, payback?.currency ?? feeEntry.feeCurrency), used, full].filter(Boolean).join(' · ')
      })()) : null
      const statusNode = enabled === false
        ? null
        : live.status === 'ok'
          ? el('div', { className: 'cm-go-list' },
            live.message ? el('p', { className: 'cm-note' }, live.message) : null,
            Object.keys(windows).length > 0
              ? (planId === 'minimax' && (miniMaxWindowsOf(windows).five != null || miniMaxWindowsOf(windows).seven != null)
                ? el(MiniMaxPlanCard, {
                  five: miniMaxWindowsOf(windows).five,
                  seven: miniMaxWindowsOf(windows).seven,
                  fetchedAt: live.fetchedAt,
                  t,
                  wide: true,
                  direction: barDirectionOf(config, 'plan'),
                })
                : codingPlanWindowEntries(windows, planId, config).map(([name, win]) => quotaWindowRow(t, codingPlanWindowLabel(name, t), win, barDirectionOf(config, 'plan'), false, name)))
              : null,
            live.fetchedAt > 0 && el('div', { className: 'cm-go-time' }, t('goQuotaFetchedAt', {
              time: new Date(live.fetchedAt).toLocaleTimeString(),
            })))
          : live.status === 'error'
            ? el('div', { className: 'cm-bal-line err' }, live.message || t('unknownError'))
            : live.status === 'loading' ? el('div', { className: 'cm-bal-line' }, t('refreshing'))
            : live.status === 'off' && live.message
              ? el('p', { className: 'cm-note' }, live.message)
              : null
      const renderConfig = () => el(Fragment, null,
        modelGo && el(ModelGoConnection, { planId, en, live, t, api, tenantId: cfgEntry.tenantId, setPlan }),
        planId === 'scnet' && el(Fragment, null,
          el('div', { className: 'cm-field' },
            cfgEntry.useScnetPlan === true && el('label', { className: 'cm-check' },
              el('input', { type: 'checkbox', checked: true, onChange: () => setPlan('useScnetPlan', false) }),
              uiText(en, '使用旧版 dsh-scnet-plan 来源', 'Use legacy dsh-scnet-plan source')),
            el('p', { className: 'cm-note' },
              el('a', { href: 'https://www.scnet.cn/ui/console/index.html#/llm/token-plan', target: '_blank', rel: 'noopener noreferrer' },
                uiText(en, '查看 SCNet 套餐 ↗', 'View SCNet subscription ↗')))),
          el(ScnetProviderField, { config: cfgEntry, setPlan, state })),
        ['workbuddy', 'trae'].includes(planId) ? el('label', { className: 'cm-field' }, el('input', { type: 'checkbox', checked: cfgEntry.showAccountQuotas === true,
          onChange: e => setPlan('showAccountQuotas', e.target.checked) }), uiText(resolveLocale(config), '分别显示连接插件提供的各账号额度', 'Show each account reported by the connector')) : null,
        planId === 'ollama-cloud' && el('p', { className: 'cm-note' },
          uiText(resolveLocale(state.config), '在下方填写 Ollama Cloud API Key，也可在宿主设置 OLLAMA_API_KEY 环境变量。', 'Enter an Ollama Cloud API key below or set OLLAMA_API_KEY in the host. '),
          el('a', { href: 'https://ollama.com/settings/keys', target: '_blank', rel: 'noopener noreferrer' }, uiText(resolveLocale(state.config), '管理 Ollama 密钥', 'Manage Ollama keys'))),
        subscriptionCatalog[planId] ? el('details', { className: 'cm-note', 'data-cm-plan-catalog': planId },
          el('summary', null, uiText(en, '套餐详情', 'Plan details')),
          subscriptionCatalog[planId][resolveLocale(state.config) !== 'zh' ? 'en' : 'zh'], ' ',
          el('a', { href: subscriptionCatalog[planId].sourceUrl, target: '_blank', rel: 'noopener noreferrer' },
            uiText(en, '查看官网 ↗', 'Provider site ↗'))) : null,
        planId === 'opendesign' ? el('div', { className: 'cm-field' },
          el('label', null, t('opendesignWorkspace')),
          el('input', { className: 'cm-input', 'aria-label': t('opendesignWorkspace'), value: cfgEntry.workspaceId ?? '', onChange: e => setPlan('workspaceId', e.target.value) }),
          el('p', { className: 'cm-note' }, t('opendesignNote'))) : null,
        // OpenDesign 一键获取(设备码授权):不依赖桌面端、不需要 F12 复制 Cookie。
        // 授权页与验证码只写入宿主日志,这里只负责触发与展示结果。
        planId === 'opendesign' ? el('div', { className: 'cm-field' },
          el('button', { type: 'button', className: 'cm-btn small', 'data-cm-action': 'opendesign-login', disabled: loginBusy, onClick: doLogin },
            loginBusy ? t('loggingIn') : t('opendesignLogin')),
          loginMsg ? el('p', { className: 'cm-note' }, loginMsg.text) : null) : null,
        planId === 'factory' ? el(Fragment, null,
          el('div', { className: 'cm-field' },
            el('label', null, t('factoryPool')),
            el('select', { className: 'cm-input', 'aria-label': t('factoryPool'), value: cfgEntry.factoryPool ?? 'standard', onChange: e => setPlan('factoryPool', e.target.value) },
              el('option', { value: 'standard' }, 'Standard'),
              el('option', { value: 'core' }, 'Droid Core'),
              el('option', { value: 'both' }, t('factoryPoolBoth')))),
          el('div', { className: 'cm-field' },
            el('label', null, t('factoryOrg')),
            el('input', { className: 'cm-input', 'aria-label': t('factoryOrg'), value: cfgEntry.orgId ?? '', onChange: e => setPlan('orgId', e.target.value) }))) : null,
        planId === 'minimax' ? el('div', { className: 'cm-field' },
          el('label', null, t('minimaxOrigin')),
          el('input', { className: 'cm-input', type: 'url', value: cfgEntry.baseUrl ?? '', placeholder: 'https://api.minimaxi.com',
            'aria-label': t('minimaxOrigin'), onChange: e => setPlan('baseUrl', e.target.value) }),
          el('p', { className: 'cm-note' }, t('minimaxOriginNote'))) : null,
        planId === 'qwen' ? el('div', { className: 'cm-field' },
          el('label', null, t('qwenSource')),
          el('select', { className: 'cm-input', 'aria-label': t('qwenSource'), 'data-qf-source': true, value: cfgEntry.quotaSource ?? 'local', onChange: e => setPlan('quotaSource', e.target.value) },
            el('option', { value: 'local' }, t('qwenSourceLocal')),
            el('option', { value: 'cli' }, t('qwenSourceCli')),
            el('option', { value: 'bailian' }, t('qwenSourceBailian')),
            el('option', { value: 'aliyun-ak' }, uiText(resolveLocale(config), '阿里云 AccessKey', 'Alibaba Cloud AccessKey'))),
          cfgEntry.quotaSource === 'aliyun-ak'
            ? el(Fragment, null,
              el('p', { className: 'cm-note' }, uiText(resolveLocale(config), '适用于中国站个人版。这里与阿里云余额共用 RAM 密钥，修改会同时影响两处。宿主向 modelstudio.cn-beijing.aliyuncs.com 发送签名请求，再用临时令牌向 bailian-cs.console.aliyun.com 查询额度。仅 STS 凭据需要填写 Security Token。', 'China personal plans only. This card shares RAM credentials with Alibaba Cloud balance. Changes affect both. The host signs a request to modelstudio.cn-beijing.aliyuncs.com and sends a temporary token to bailian-cs.console.aliyun.com. Security Token is only needed for STS.')),
              ...['ACCESS_KEY_ID', 'ACCESS_KEY_SECRET', 'SECURITY_TOKEN'].map((part, index) => {
                const name = 'ALIBABA_CLOUD_' + part
                const label = ['AccessKey ID', 'AccessKey Secret', 'Security Token'][index]
                const status = state.customVarStatus?.[name]
                return el('div', { key: name, className: 'cm-cred-row' },
                  el('div', { className: 'cm-cred-head' }, el('span', null, label), el('code', { className: 'cm-cred-var' }, name)),
                  el(CredentialField, { target: 'customVar:' + name, configured: status?.configured === true,
                    source: status?.source ?? '', t, api, hideHint: true, placeholder: label }))
              }))
            : ['cli', 'bailian'].includes(cfgEntry.quotaSource) && el('p', { className: 'cm-note' }, t(cfgEntry.quotaSource === 'bailian' ? 'qwenBailianNote' : 'qwenCliNote'))) : null,
        planId === 'scnet' || (planId === 'qwen' && (cfgEntry.quotaSource ?? 'local') === 'local')
          ? el(Fragment, null,
            el('div', { className: 'cm-field' },
              el('label', null, t(planId === 'qwen' ? 'qwenPlanCreditsLabel' : 'scnetPlanCreditsLabel')),
              planId === 'qwen' ? el('select', {
                className: 'cm-input', 'aria-label': uiText(en, '千问个人版套餐', 'Qwen personal plan'),
                value: qwenPlans.some(([credits]) => credits === cfgEntry.planCredits) ? cfgEntry.planCredits : '',
                onChange: event => setPlan('planCredits', Number(event.target.value)),
              }, el('option', { value: '' }, uiText(en, '选择套餐或填写实际额度', 'Choose a plan or enter a custom quota')),
              ...qwenPlans.map(([credits, name]) => el('option', { key: credits, value: credits }, name + ' · ' + credits.toLocaleString('en-US')))) : null,
              el('input', {
                className: 'cm-input', type: 'number', min: '1', step: '1',
                value: typeof cfgEntry.planCredits === 'number' && Number.isFinite(cfgEntry.planCredits) && cfgEntry.planCredits > 0 ? cfgEntry.planCredits : (planId === 'qwen' ? '' : 240000),
                onChange: event => {
                  const n = Number(event.target.value)
                  if (Number.isFinite(n) && n > 0) setPlan('planCredits', Math.floor(n))
                },
              })),
            el('div', { className: 'cm-field' },
              el('label', null, t(planId === 'qwen' ? 'qwenPlanStartLabel' : 'scnetPlanStartLabel')),
              el('input', {
                className: 'cm-input', type: 'date',
                value: typeof cfgEntry.planStart === 'string' ? cfgEntry.planStart : '',
                onChange: event => setPlan('planStart', event.target.value),
              })),
            planId === 'qwen' && (!cfgEntry.planStart || !cfgEntry.planCredits) ? el('p', { className: 'cm-note' },
              uiText(en, '未填起始日时仅统计本月用量。', 'Without a start date, only this month’s usage is shown.')) : null,
            // 千问抵扣率覆盖(issue #78):模型名 + 输入/缓存读/输出三费率(每百万
            // token 抵扣的 Credits);留空用内置表,改指模型按新表折算。
            planId === 'qwen' ? el('details', { open: Object.keys(ratesDraftOf(cfgEntry)).length > 0 },
              el('summary', null, uiText(en, '自定义抵扣率', 'Custom credit rates')),
              el('p', { className: 'cm-note' }, t('qwenRatesLabel')),
              [...new Set([...Object.keys(ratesDraftOf(cfgEntry)), ...Object.keys(qwenRateDrafts)])].sort().map(model => el('div', { key: model, className: 'cm-match-row' },
                el('span', { style: { minWidth: '120px' } }, model),
                rateFields.map(field => el('input', {
                  key: field, className: 'cm-input narrow', type: 'number', min: '0', step: '0.1',
                  value: qwenRateEntry(model)[field] ?? '',
                  placeholder: t('qwenRate_' + field), 'aria-label': model + ' · ' + t('qwenRate_' + field),
                  onChange: event => {
                    const raw = event.target.value
                    setPlanRates(model, field, raw)
                  },
                })),
                el('button', { className: 'cm-btn small', onClick: () => setPlanRatesRemove(model) }, t('overrideRemove')),
                model in qwenRateDrafts && !rateReady(qwenRateEntry(model)) ? el('span', { className: 'cm-note' }, t('qwenRateDraftNote')) : null)),
              el('div', { className: 'cm-buttons' },
                el('input', {
                  className: 'cm-input narrow', type: 'text', placeholder: t('qwenRatesModelPlaceholder'),
                  value: qwenNewRateModel,
                  onChange: event => setQwenNewRateModel(event.target.value),
                }),
                el('button', { className: 'cm-btn small', onClick: () => {
                  const name = qwenNewRateModel.trim()
                  if (name.length === 0) return
                  setPlanRatesAdd(name)
                  setQwenNewRateModel('')
                }, disabled: qwenNewRateModel.trim().length === 0 }, t('qwenRatesAdd'))))
              : null,
            el('p', { className: 'cm-note' }, planId === 'qwen' ? t('qwenLocalNote') : uiText(en, '未获取到账号用量时，依次使用 24 小时内的有效快照、本地账本估算。上方额度和起始日用于本地估算。', 'Without an account reading, the card uses a valid snapshot from the last 24 hours, then this ledger. The limit and start date above apply to local estimates.')))
          // 火山 Agent Plan(issue #660):与 Coding Plan 同账号、共用同一组 AK/SK,这里没有独立凭据输入框。
          : planId === 'qwen' || modelGo ? null : planId === 'volcengine-agent'
            ? el('p', { className: 'cm-note', 'data-cm-plan-shared-key': planId }, (uiText(resolveLocale(state.config), '与火山方舟 Coding Plan 共用账号和 AK/SK，可在接入时填写，之后在 Coding Plan 卡管理。Agent Plan 单独查询额度。', 'Shares the account and AK/SK with Ark Coding Plan. Enter them during setup or manage them on the Coding Plan card. Agent usage is counted separately.')))
          : planId === 'volcengine'
            ? el(Fragment, null,
              el('div', { className: 'cm-field' },
                el('label', null, t('volcengineAccessKeyIdLabel'))),
              // 密钥改由 DSH 凭据库托管(v1.6.8):不再读/写 config 里的明文,
              // 经 setCredential / clearCredential 单向操作凭据库,输入框永不回显。
              el(AccountCredentialField, { state, draft, setDraft,
                target: 'codingPlans.volcengine.ak',
                configured: live.keyConfigured === true,
                source: live.keySource,
                t, api,
                placeholder: t('volcengineAccessKeyPlaceholder'),
              }),
              el('div', { className: 'cm-field' },
                el('label', null, t('volcengineSecretAccessKeyLabel'))),
              el(AccountCredentialField, { state, draft, setDraft,
                target: 'codingPlans.volcengine.sk',
                configured: live.keyConfigured === true,
                source: live.keySource,
                t, api,
                placeholder: t('volcengineSecretPlaceholder'),
              }),
              el('p', { className: 'cm-note' }, (uiText(resolveLocale(state.config), '火山方舟需 AK/SK、ArkReadOnlyAccess 和 BillingCenterReadOnlyAccess；可填凭据或导出 VOLC_ACCESSKEY/VOLC_SECRETKEY。只连接 open.volcengineapi.com。', 'Volcano Ark needs AK/SK, ArkReadOnlyAccess and BillingCenterReadOnlyAccess. Enter credentials or export VOLC_ACCESSKEY/VOLC_SECRETKEY. Only open.volcengineapi.com is contacted.'))))
            : planId === 'workbuddy' ? el(Fragment, null, el('p', { className: 'cm-note' }, t('wbH')), el(WorkBuddyAccounts, { live, config: cfgEntry, setPlan, state }))
            : planId === 'trae' ? el(Fragment, null, el('p', { className: 'cm-note' }, t('traeH')), el(TraeAccounts, { live, config: cfgEntry, setPlan, state }))
            : el(Fragment, null,
              planId === 'commandcode' && el('p', { className: 'cm-note' }, uiText(resolveLocale(state.config), '启用此计划或为任一账号保存密钥后，「设置 → 费用」会显示 CommandCode 标签。', 'Enable this plan or save an account key to show the CommandCode tab in Cost settings.')),
              el('div', { className: 'cm-field' },
                el('label', null, planId === 'tokenplus' ? 'Cookie (www.tokenplus.cn)' : planId === 'baidu-coding' ? 'Cookie (console.bce.baidu.com)' : planId === 'mimo' ? 'Cookie (mimo.mi.com/platform)' : planId === 'factory' ? 'Factory Token' : planId === 'opendesign' ? 'OpenDesign Cookie / Control Key' : t(planId === 'zai' ? 'zaiPlanKeyLabel' : 'codingPlanKeyLabel'))),
              el(AccountCredentialField, { state, draft, setDraft,
                target: 'codingPlans.' + planId,
                configured: live.keyConfigured === true,
                source: live.keySource,
                t, api,
                placeholder: planId === 'tokenplus' ? 'TOKENPLUS_COOKIE' : planId === 'ollama-cloud' ? 'OLLAMA_API_KEY' : planId === 'baidu-coding' ? 'BAIDU_QIANFAN_COOKIE' : planId === 'mimo' ? 'mimo-mi-st_serviceToken=…; userId=…' : planId === 'openkodo' ? 'OPENKODO_API_KEY' : planId === 'factory' ? 'FACTORY_API_KEY' : planId === 'opendesign' ? 'Cookie: name=value; … / vela_ctrl_…' : 'sk-…',
              }),
              planId === 'tokenplus' && el('p', { className: 'cm-note' },
                el('a', { href: 'https://www.tokenplus.cn/account/recharge', target: '_blank', rel: 'noopener noreferrer' },
                  uiText(resolveLocale(state.config), '打开控制台 ↗', 'Open console ↗')),
                uiText(resolveLocale(state.config), ' 登录后按 F12 打开网络面板，从 portal/api/v1/ 请求头复制完整 Cookie。插件根据余额、现金和可用券估算有效额度，加上已用金额得到总额度。', ' Sign in, open F12 → Network and copy the full Cookie request header from a portal/api/v1/ request. Estimated funds combine cash and vouchers without counting vouchers twice. The total adds estimated spending.')),
              planId === 'baidu-coding' ? el('p', { className: 'cm-note' }, uiText(resolveLocale(state.config), '登录 console.bce.baidu.com，打开 Token Plan 页面，在浏览器网络面板找到 tokenPlanPersonal/resource，复制完整 Cookie 请求头。支持个人版积分制与 Token 制套餐，不含加油包；API Key 不用于额度查询。', 'Sign in at console.bce.baidu.com, open Token Plan → browser Network → tokenPlanPersonal/resource, and copy the full Cookie request header. Supports Personal credits and Tokens; excludes add-on packs. API keys cannot query quotas.')) : null),
        ['qwen', 'scnet'].includes(planId) && el('details', { open: !!cfgEntry.localAccounts?.length },
          el('summary', null, uiText(en, '其他账号的本地额度', 'Additional local plan accounts')),
          el(LocalPlanAccounts, { config: cfgEntry, setPlan, state })),
        el('div', { className: 'cm-field' },
          el('label', null, t('codingPlanDisplayLabel')),
          el('select', {
            className: 'cm-input',
            'aria-label': t('codingPlanDisplayLabel'),
            value: quotaPlacementValue(cfgEntry, (draft ?? config).quotaStrip, 'plans'),
            onChange: event => {
              if (draft === null) return
              const base = draft.codingPlans ?? config.codingPlans ?? {}
              setDraft({ ...draft, codingPlans: { ...base, [planId]: { ...cfgEntry, sidebarAfterSuccess: false, ...quotaPlacementPatch(event.target.value) } } })
            },
          },
            ...quotaPlacementOptions(t)),
          el('span', { className: 'cm-hint' }, uiText(en, '此设置优先于横条默认位置。', 'Overrides the strip’s default placement.'))),
        // 月费与币种(issue #662):选填,清空即删除;填写后卡片显示已用/满额回本倍数。
        // SCNet / Factory 没有百分比额度估算,不提供月费输入。
        !modelGo && planId !== 'scnet' && planId !== 'factory' ? el(Fragment, null,
          el('div', { className: 'cm-field' },
            el('label', null, uiText(resolveLocale(config), '月费', 'Monthly fee')),
            el('div', { className: 'cm-buttons' },
              numInput({ value: typeof cfgEntry.monthlyFee === 'number' ? cfgEntry.monthlyFee : '', emptyMode: 'clear', placeholder: '199',
                label: uiText(resolveLocale(config), '月费', 'Monthly fee') }, v => setPlan('monthlyFee', v)),
              el('select', { className: 'cm-input', 'aria-label': uiText(resolveLocale(config), '月费币种', 'Fee currency'), value: cfgEntry.feeCurrency ?? 'CNY', onChange: event => setPlan('feeCurrency', event.target.value) },
                el('option', { value: 'CNY' }, 'CNY'),
                el('option', { value: 'USD' }, 'USD'))),
            el('span', { className: 'cm-hint' }, uiText(en, '选填，用于估算回本倍数。', 'Optional. Used to estimate payback.')))) : null,
        // 刷新间隔(issue #33):进程内缓存过期分钟数,1-1440,保存后生效;
        // 本地估算无缓存间隔；千问 CLI 使用可配置的查询间隔。
        planId !== 'scnet' && (planId !== 'qwen' || (cfgEntry.quotaSource ?? 'local') !== 'local') ? el('div', { className: 'cm-field' },
          el('label', null, t('codingPlanRefreshIntervalLabel')),
          numInput({ value: typeof cfgEntry.refreshMinutes === 'number' && Number.isFinite(cfgEntry.refreshMinutes) && cfgEntry.refreshMinutes > 0 ? cfgEntry.refreshMinutes : 15 }, v => {
            setPlan('refreshMinutes', Math.min(1440, Math.max(1, Math.floor(v))))
          })) : null)
      return el(QuotaCard, {
        onHide: props.onHide, display: cfgEntry.display, onSidebar: value => setPlan('display', value),
        planId, targeted: props.targeted, onCloseGuide: props.onCloseGuide, searchProps: props.searchProps,
        priceAction: props.priceAction, modelSetup: props.modelSetup,
        heading: modelGo ? el('span', { className: 'cm-mg-name', lang: en ? 'en' : 'zh' },
          el('span', { className: 'cm-mg-brand' }, sponsor ? siteLogo
            : siteLogo && el('span', { className: 'cm-mg-cn', 'aria-hidden': true }, siteLogo), name),
          sponsor && el('span', { className: 'cm-mg-sponsor' }, uiText(en, '赞助', 'Sponsored'))) : undefined,
        name, enabled, saved: config.codingPlans?.[planId], open, errorMsg: msg?.text === live.message ? null : msg,
        busy: busy || planId === 'scnet' && ['pending', 'refreshing'].includes(live.scnetWeb),
        statusNode: sponsor ? el(Fragment, null, el(ModelGoOffer, { en }), enabled && statusNode)
          : el(Fragment, null, feeNode,
            planId === 'scnet' && enabled && el(ScnetConsole, { api, live, en, busy, ready: config.codingPlans?.scnet?.enabled === true }),
            live.accountQuotas?.length ? el(Fragment, null, el('strong', null, live.accountLabel), statusNode,
            ...live.accountQuotas.map(row => el(AccountQuotaRow, { key: row.accountId, row, planId, api, t, config }))) : statusNode),
        configNode: el(QuotaEditor, { render: renderConfig, en,
          compact: !!props.onCloseGuide && !['scnet', 'qwen'].includes(planId) }),
        onToggle: value => setPlan('enabled', value),
        onRefresh: doRefresh,
        onLogin: doRefresh,
        loginRequired,
        onToggleOpen: () => setOpen(v => !v),
        t,
      })
    }


    /** 窗口短标签(本地化;未知窗口名原样展示)。 */
    function planWindowLabelOf(wk, locale) {
      if (wk === 'fiveHour') return uiText(locale, '5 小时', '5-hour')
      if (wk === 'weekly') return uiText(locale, '本周', 'This week')
      if (wk === 'monthly') return uiText(locale, '本月', 'This month')
      if (wk === 'daily') return uiText(locale, '当日', 'Today')
      return wk
    }
    const PLAN_WINDOW_ORDER = ['fiveHour', 'weekly', 'monthly', 'daily']
    /** 采样区间按时间桶聚合(daily/weekly/monthly);返回升序数组。 */
    function aggregatePlanIntervals(intervalsByWindow, granularity) {
      const buckets = new Map()
      const bucketKeyOf = ts => {
        const d = new Date(ts)
        const pad = n => String(n).padStart(2, '0')
        if (granularity === 'monthly') return d.getFullYear() + '-' + pad(d.getMonth() + 1)
        if (granularity === 'weekly') {
          const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
          return monday.getFullYear() + '-' + pad(monday.getMonth() + 1) + '-' + pad(monday.getDate())
        }
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      }
      for (const list of Object.values(intervalsByWindow ?? {})) {
        for (const it of list ?? []) {
          if (it === null || typeof it !== 'object') continue
          if (!(it.tokens > 0) && !(it.cost > 0)) continue
          const key = bucketKeyOf(Number(it.t1) || Number(it.t0))
          const cur = buckets.get(key) ?? { key, tokens: 0, cost: 0, pct: 0, intervals: 0 }
          cur.tokens += Number(it.tokens) || 0
          cur.cost += Number(it.cost) || 0
          cur.pct += Number(it.pct) || 0
          cur.intervals += 1
          buckets.set(key, cur)
        }
      }
      return [...buckets.values()]
        .map(b => ({ ...b, per1Tokens: b.pct > 0 ? b.tokens / b.pct : null, fullTokens: b.pct > 0 ? b.tokens / b.pct * 100 : null }))
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    }

    function PlanStatsPanel(props) {
      const { state, config, t } = props
      const [open, setOpen] = useState(false)
      const [granularity, setGranularity] = useState('daily')
      const locale = resolveLocale(config)
      const planStats = state?.planStats
      const providers = planStats !== null && planStats !== undefined && typeof planStats.providers === 'object' ? planStats.providers : {}
      const providerIds = Object.keys(providers).sort()
      const windowsOf = providerId => {
        const wins = providers[providerId]?.windows ?? {}
        return [...PLAN_WINDOW_ORDER.filter(key => wins[key]), ...Object.keys(wins).filter(key => !PLAN_WINDOW_ORDER.includes(key))]
          .map(key => [key, providerId, wins[key]])
      }
      const preview = open ? [] : providerIds.flatMap(windowsOf)
        .filter(([, , win]) => Number.isFinite(win?.percent))
        .sort((a, b) => b[2].percent - a[2].percent).slice(0, 3)
      const used = win => win.percent.toFixed(2) + '%'
      const fmtMoney = usd => formatMoneyUsd(Number(usd) || 0, config ?? state?.config)
      const estTextOf = win => {
        if (win.method === 'none' || win.per1Tokens === null) return '—'
        return formatTokens(win.per1Tokens) + ' tok · ' + fmtMoney(win.per1Cost)
      }
      const fullTextOf = win => {
        if (win.method === 'none' || win.fullTokens === null) return '—'
        return formatTokens(win.fullTokens) + ' tok · ' + fmtMoney(win.fullCost)
      }
      const methodRawOf = win => {
        if (win.method === 'sample') return t('planStatsMethodSample')
        if (win.method === 'live') return t('planStatsMethodLive')
        return t('planStatsMethodNone')
      }
      const methodTagOf = win => {
        // 方法标注附估算基准时刻(采样差分 = 最近有效区间终点;live/无样本不标)。
        let tag = methodRawOf(win)
        if (win.method === 'sample' && Number(win.sampleAt) > 0) {
          tag = t('planStatsMethodSampleAt', { method: tag, time: new Date(Number(win.sampleAt)).toLocaleString(locale.id ?? (locale === 'en' ? 'en-US' : 'zh-CN')) })
        }
        // 低置信(差分跨度 Δp < 5 或 live 回退):百分比读数个位量化下波动大,附标注。
        if ((win.method === 'sample' || win.method === 'live') && win.confidence === 'low') {
          tag += ' · ' + t('planStatsConfidenceLow')
        }
        return tag
      }
      const windowRow = ([id, providerId, win]) => el('tr', { key: providerId + ':' + id },
        el('td', null, planWindowLabelOf(id, locale)),
        el('td', { className: 'num' }, used(win)),
        el('td', { className: 'num' }, formatTokens(win.localTokens) + ' tok · ' + fmtMoney(win.localCost)),
        el('td', { className: 'num' }, estTextOf(win)),
        el('td', { className: 'num' }, fullTextOf(win)),
        el('td', { className: 'num cm-plan-reset' },
          win.resetsAt.length > 0 ? t('planStatsResets', { time: new Date(win.resetsAt).toLocaleString(locale.id ?? (locale === 'en' ? 'en-US' : 'zh-CN')) }) : '—'),
        el('td', { className: 'cm-plan-method' }, methodTagOf(win)))
      // 曲线数据:全部已启用厂商的采样区间按粒度聚合。
      const curveBuckets = open
        ? providerIds.flatMap(id => Object.entries(providers[id]?.intervals ?? {})).map(([winKey, list]) => ({ winKey, list }))
        : []
      const aggregated = aggregatePlanIntervals(Object.fromEntries(curveBuckets.map(x => [x.winKey, x.list])), granularity)
      const maxFull = aggregated.reduce((m, b) => Math.max(m, b.fullTokens ?? 0), 0)
      const granBtn = (key, label) => el('button', {
        key, type: 'button', 'aria-pressed': granularity === key,
        className: 'cm-mstats-tab' + (granularity === key ? ' active' : ''),
        onClick: () => setGranularity(key),
      }, label)
      return el('section', { className: 'cm-budget cm-use-plans' },
        el(props.UsageHeader, { kind: 'plan', title: t('planStatsTitle'), label: open ? t('planStatsTitle') : 'Token Plan',
          open, onClick: () => setOpen(!open), t }),
        preview.length ? el('div', { className: 'cm-use-list' }, preview.map(([id, provider, win]) => {
          const name = planProviderLabelOf(provider, t) + ' · ' + planWindowLabelOf(id, locale)
          return el('div', { className: 'cm-use-row', key: provider + ':' + id },
            el('span', { className: 'cm-use-label', title: name }, name),
            el('span', { className: 'cm-use-track', 'aria-hidden': true }, el('i', { style: { width: used(win) } })),
            el('strong', null, uiText(locale, '已用', 'Used'), ' ', used(win)))
        })) : null,
        open ? el('div', { className: 'cm-collapse-body' },
          providerIds.length === 0
            ? el('p', { className: 'cm-empty' }, t('planStatsEmpty'))
            : el(Fragment, null,
              providerIds.map(providerId => {
                const ordered = windowsOf(providerId)
                return el('div', { key: providerId, className: 'cm-plan-provider' },
                  el('div', { className: 'cm-plan-provider-name' }, planProviderLabelOf(providerId, t),
                    el('span', { className: 'cm-plan-updated' },
                      // 时间戳只取真实数据(优先厂商自身,回落全局),取不到就不显示,
                      // 绝不能用 Date.now() 伪造「刚刚更新」。
                      (() => {
                        const ts = Number(providers[providerId]?.generatedAt) || Number(planStats?.generatedAt) || 0
                        return ts > 0 ? new Date(ts).toLocaleTimeString(locale.id ?? (locale === 'en' ? 'en-US' : 'zh-CN')) : ''
                      })())),
                  el('div', { className: 'cm-plan-scroll', tabIndex: 0, role: 'region', 'aria-label': t('planStatsTitle') },
                    el('table', { className: 'cm-table' },
                      el('thead', null, el('tr', null,
                        el('th', null, t('planStatsWindow')),
                        el('th', { className: 'num' }, t('planStatsPercent')),
                        el('th', null, t('planStatsLocal')),
                        el('th', null, t('planStatsPer1')),
                        el('th', null, t('planStatsFull')),
                        el('th', null, ''),
                        el('th', null, ''))),
                      el('tbody', null, ordered.map(windowRow)))))
              }),
              // 曲线:日/周/月三档粒度切换;条形为满窗估计 token,悬停见每 1% 值与区间明细。
              el('div', { className: 'cm-mstats-h', style: { marginTop: '10px' } }, t('planStatsCurveTitle')),
              el('div', { className: 'cm-mstats-tabs' },
                granBtn('daily', t('planStatsDaily')),
                granBtn('weekly', t('planStatsWeekly')),
                granBtn('monthly', t('planStatsMonthly'))),
              aggregated.length === 0
                ? el('p', { className: 'cm-note' }, t('planStatsCurveEmpty'))
                : el('div', { className: 'cm-use-curve', role: 'region', tabIndex: 0, 'aria-label': t('planStatsCurveTitle') },
                  [...aggregated].reverse().map(b => el('div', { className: 'cm-mstats-row', key: b.key },
                    el('span', { className: 'cm-mstats-name' }, b.key),
                    el('div', { className: 'cm-mstats-barbg' },
                      el('div', { className: 'cm-mstats-bar value', style: { width: (maxFull > 0 ? (b.fullTokens ?? 0) / maxFull * 100 : 0).toFixed(1) + '%' } })),
                    el(Tooltip, {
                      label: t('planStatsBarTip', {
                        date: b.key,
                        full: b.fullTokens === null ? '—' : formatTokens(b.fullTokens),
                        per1: b.per1Tokens === null ? '—' : formatTokens(b.per1Tokens),
                        tokens: formatTokens(b.tokens),
                        cost: fmtMoney(b.cost),
                        intervals: b.intervals,
                      }),
                      side: 'top', delayMs: 200,
                    },
                    el('span', { className: 'cm-mstats-val' }, b.fullTokens === null ? '—' : formatTokens(b.fullTokens)))))),
              el('p', { className: 'cm-note' }, t('planStatsNote'))))
          : null)
    }

    function QuotaSettingsCard(props) {
      if (props.mode === 'plan-stats') return el(PlanStatsPanel, props)
      if (props.mode === 'quotas') return el(Fragment, null,
        !sheet?.managed && el('style', { ref: sheet?.ref() }, accountEditorCss), el(QuotasSection, props))
      if (props.mode === 'recovery') return el(QuotaSourceRecovery, props)
      if (props.mode === 'gateway') return el(GatewayQuotaCard, props)
      if (props.mode === 'credential') return el(AccountCredentialField, props)
      if (props.mode === 'custom-balance') return el(CustomBalanceEntryPanel, props)
      return el(PlanQuotaCard, props)
    }
    return QuotaSettingsCard
  } }
} })
