/** Settings-only model search and explicit historical recalculation. */
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.pricing.js',
  factory: (require, defineStyles) => {
    const uiMode = locale => locale?.text ? locale : locale === 'en'
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    function stylesheetText() {
      let text = '.cm-repricing-scope{display:grid;gap:8px;max-width:620px;margin:16px 0}.cm-repricing-scope>label{font-size:13px;color:var(--dsw-alias-label-secondary)}.cm-repricing-scope .cm-hint{margin:0;line-height:1.6}'
      text += '.cm-pricing-page,.cm-pricing-content{display:grid;gap:20px;min-width:0}.cm-pricing-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.cm-pricing-heading .cm-h{font-size:16px;margin-bottom:6px}.cm-pricing-heading .cm-note{line-height:1.6}.cm-pricing-unit{flex-shrink:0;color:var(--dsw-alias-label-tertiary);font-size:11px}.cm-pricing-nav{display:flex;gap:4px;padding:4px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}.cm-pricing-nav-item{flex:1;min-width:0;font:inherit;color:var(--dsw-alias-label-secondary);background:transparent;border:0;border-radius:7px;padding:8px 10px;cursor:pointer}.cm-pricing-nav-item.active{color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-base);box-shadow:0 1px 3px #0000000d;font-weight:600}.cm-pricing-nav-item:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary)}.cm-pricing-tools{display:grid;gap:16px}.cm-pricing-tool{display:flex;flex-direction:column;gap:12px;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;min-width:0}.cm-pricing-tool>.cm-peak-panel{padding:0;border:0;background:none}.cm-pricing-tool p{line-height:1.65}@media(max-width:480px){.cm-pricing-heading{align-items:flex-start;flex-direction:column;gap:4px}.cm-pricing-nav-item{padding:8px 4px;font-size:12px}.cm-pricing-tool{padding:12px}}'
      text += '.cm-price-name{font-weight:600;font-size:13px;overflow-wrap:anywhere;min-width:0;flex:1 1 180px}'
      text += '.cm-price-legacy{font-size:11px;color:var(--dsw-alias-label-tertiary);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:1px 8px}'
      text += '.cm-price-locked{font-size:11px;color:var(--dsw-alias-state-business-primary);border:1px solid var(--dsw-alias-state-business-primary);border-radius:999px;padding:1px 8px;cursor:help}'
      text += '.cm-price-row{display:grid;grid-template-columns:52px repeat(4,minmax(0,1fr));gap:8px;align-items:center}'
      text += '.cm-price-row span{font-size:12px;color:var(--dsw-alias-label-tertiary)}'
      text += '.cm-price-row input{width:100%;min-width:0;box-sizing:border-box;padding:6px 5px}'
      text += `
        .cm-channel-factor{display:grid;gap:8px;padding:12px;margin:4px 0;background:var(--dsw-alias-bg-layer-1);border-radius:10px}
        .cm-channel-rate,.cm-channel-rate label{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
        .cm-channel-rate label{font-size:13px;font-weight:500;margin-right:auto}
        .cm-channel-rate .cm-factor-input{box-sizing:border-box;min-width:0;width:100px;padding:6px 9px;font-variant-numeric:tabular-nums}
        .cm-channel-rate .cm-btn:enabled{background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-inverted)}
        .cm-channel-factor .cm-hint{line-height:1.6;color:var(--dsw-alias-label-secondary)}
      `
      text += '.cm-price-multiplier{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;font-size:12px;color:var(--dsw-alias-label-tertiary)}'
      text += '.cm-price-multiplier label{display:inline-flex;align-items:center;gap:5px;cursor:pointer}.cm-price-multiplier input{margin:0;accent-color:var(--dsw-alias-brand-primary,#4d6bfe)}'
      text += '.cm-price-row input[aria-invalid=true]{border-color:#d64c4c}'
      text += '.cm-price-search{display:grid;gap:6px;min-width:0}.cm-price-search small{color:var(--dsw-alias-label-tertiary)}.cm-price-search select,.cm-price-search input{width:100%;min-width:0}.cm-repricing-warning{padding:12px;border:1px solid var(--dsw-alias-state-warn-primary,#c58a25);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}.cm-repricing-warning p{margin:8px 0 12px;line-height:1.6}.cm-repricing-history{margin-top:12px}.cm-repricing-history table{width:100%;text-align:left;font-variant-numeric:tabular-nums}.cm-repricing-history td,.cm-repricing-history th{padding:8px;border-bottom:1px solid var(--dsw-alias-border-l1)}'
      text += '.cm-repricing-history .cm-stat-scroll{overflow-x:auto;max-width:100%}.cm-repricing-history table{min-width:560px}.cm-repricing-history th{white-space:nowrap}.cm-repricing-history td:nth-child(2){min-width:150px;max-width:260px;overflow-wrap:anywhere}'
      text += '.cm-repricing-skipped{margin-top:12px;overflow-wrap:anywhere}.cm-repricing-skipped summary{cursor:pointer}.cm-repricing-skipped ul{padding-left:18px}.cm-repricing-skipped li+li{margin-top:12px}'
      text += '.cm-pricing-page .cm-free-model{margin:0 0 12px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:transparent}.cm-pricing-page .cm-free-model>.cm-check{display:flex;align-items:center;gap:8px;margin:0;font-size:12px;line-height:20px;color:var(--dsw-alias-label-primary)}.cm-pricing-page .cm-free-model input{flex:none;width:16px;height:16px;margin:0;accent-color:var(--dsw-alias-state-business-primary)}.cm-pricing-page .cm-free-model>.cm-hint{display:block;margin:4px 0 0 24px;font-size:11px;line-height:1.5}'
      text += '.cm-provider-schedules{margin:12px 0}.cm-provider-schedules>.cm-field{max-width:360px;margin:12px 0}.cm-peak-schedule,.cm-custom-more fieldset{min-width:0;margin:12px 0;padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}.cm-peak-schedule{display:grid;gap:12px}.cm-custom-more .cm-check{display:flex;align-items:center;gap:8px;margin:12px 0}.cm-custom-more .cm-check input{width:auto;flex:none;margin:0}.cm-peak-schedule legend{font-size:12px}.cm-peak-schedule .cm-hint{margin:0;line-height:1.6}'
      text += '.cm-custom-price{grid-column:1/-1;display:grid;gap:14px;margin:4px 0 12px;padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1);min-width:0}.cm-custom-price legend{padding:0 6px;font-weight:500;font-size:13px}.cm-custom-price label{display:grid;gap:7px;font-size:12px;min-width:0;color:var(--dsw-alias-label-secondary)}.cm-custom-price .cm-input{width:100%;min-width:0}.cm-custom-head{display:flex;justify-content:space-between;align-items:center;gap:12px;color:var(--dsw-alias-label-secondary);font-size:12px}.cm-custom-head label{display:flex;align-items:center;gap:8px}.cm-custom-head select{width:auto!important}.cm-custom-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.cm-custom-amount{position:relative;display:block}.cm-custom-amount>span{position:absolute;inset-inline-start:11px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--dsw-alias-label-tertiary)}.cm-custom-amount input{padding-inline-start:28px}.cm-custom-more summary{cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary)}.cm-custom-more .cm-custom-grid{grid-template-columns:repeat(2,minmax(0,1fr));margin:12px 0 8px}.cm-custom-price p{margin:0;line-height:1.6}@media(max-width:700px){.cm-custom-grid{grid-template-columns:1fr}.cm-custom-head{flex-wrap:wrap}}'
      text += `
        .cm-model-matching{display:grid;gap:12px;min-width:0;container:cm-models / inline-size;overflow-anchor:none}
        .cm-pricing-intro{display:grid;gap:6px}.cm-pricing-intro p{line-height:1.65}
        .cm-model-toolbar{display:flex;align-items:center;gap:12px}.cm-model-toolbar>.cm-input{flex:1;width:100%;min-width:0;box-sizing:border-box}.cm-model-toolbar>.cm-note{white-space:nowrap}
        .cm-model-group{display:grid;gap:12px;min-width:0}.cm-pricing-group-title{margin:0;display:flex;align-items:center;gap:8px;font-weight:500;font-size:12px;color:var(--dsw-alias-label-secondary)}.cm-pricing-group-title>span{font-size:11px;color:var(--dsw-alias-label-tertiary)}
        .cm-model-list{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;min-width:0}.cm-model-matching .cm-match-row{display:grid;gap:3px;padding:8px 12px;border:0;border-bottom:1px solid var(--dsw-alias-border-l1);border-radius:0;background:transparent;min-width:0}.cm-model-list .cm-match-row:last-child{border-bottom:0}.cm-model-list .cm-match-row[data-open=true]{background:var(--dsw-alias-bg-layer-1)}
        .cm-model-statistics{font-size:11px;min-width:0;color:var(--dsw-alias-label-secondary)}.cm-model-statistics>summary{cursor:pointer;line-height:1.6;width:fit-content}.cm-model-statistics>summary>span{margin-left:8px}.cm-model-statistics-options{display:flex;flex-wrap:wrap;gap:8px 16px;padding:8px 0 3px}.cm-model-statistics-options .cm-check{display:flex;align-items:center;gap:6px;margin:0}.cm-model-statistics-options input{accent-color:var(--dsw-alias-state-business-primary)}
        .cm-model-head,.cm-model-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(240px,1fr) 72px;align-items:center;gap:12px;min-width:0}.cm-model-columns{padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);font-size:11px;color:var(--dsw-alias-label-tertiary)}.cm-model-columns>span:last-child{text-align:right;white-space:nowrap}.cm-model-identity{display:grid;gap:2px;min-width:0}.cm-model-identity strong{font-size:13px;font-weight:500;line-height:1.45;overflow-wrap:anywhere}.cm-model-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}.cm-model-provider{font-size:11px;color:var(--dsw-alias-label-tertiary)}
        .cm-model-badge{font-size:10px;color:var(--dsw-alias-label-secondary);white-space:nowrap}.cm-model-badge.needs-price{color:var(--dsw-alias-state-business-primary)}.cm-model-head>.cm-btn{font-size:12px;padding:4px 8px;justify-self:end}
        .cm-model-source{display:grid;gap:7px;min-width:0}.cm-model-source>span{font-size:12px;color:var(--dsw-alias-label-secondary)}.cm-model-source .cm-price-search{grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:8px}.cm-model-source .cm-price-search>small{grid-column:1/-1}.cm-model-source .cm-input{box-sizing:border-box;padding:8px 10px}
        .cm-pricing-rules{padding:14px 0 0;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:12px}.cm-pricing-rules summary{cursor:pointer}.cm-pricing-rules .cm-field{margin:12px 0;max-width:360px}.cm-pricing-rules .cm-note{line-height:1.65}
        .cm-pricing-empty{margin:0;padding:32px 16px;text-align:center;color:var(--dsw-alias-label-tertiary);border:1px dashed var(--dsw-alias-border-l1);border-radius:12px;font-size:13px}
        .cm-model-matching .cm-custom-price{margin:0;padding:14px;background:var(--dsw-alias-bg-base);gap:12px;scroll-margin-block-start:12px}.cm-custom-head{flex-wrap:wrap}.cm-custom-head>span{flex:1;min-width:160px}.cm-custom-grid{grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))}.cm-custom-price .cm-input{max-width:none;box-sizing:border-box;padding-top:8px;padding-bottom:8px}.cm-custom-price .cm-custom-amount input{padding-inline-start:28px}.cm-custom-price .cm-price-multiplier{align-items:center;gap:8px}.cm-custom-price .cm-price-multiplier label{display:inline-flex;align-items:center;gap:6px}.cm-custom-price .cm-price-multiplier input{width:auto;min-width:0}.cm-custom-price .cm-hint{font-size:11px;color:var(--dsw-alias-label-tertiary)}
        .cm-custom-effective{display:grid;gap:12px;padding:12px;background:var(--dsw-alias-bg-layer-1);border-radius:8px;font-size:12px;font-variant-numeric:tabular-nums}.cm-effective-heading{display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap}.cm-effective-heading>span{font-weight:500}.cm-effective-heading small,.cm-effective-grid span{color:var(--dsw-alias-label-tertiary);font-size:11px}.cm-effective-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.cm-effective-grid>div{display:grid;gap:5px;min-width:0}.cm-effective-grid strong{font-size:14px;font-weight:600;overflow-wrap:anywhere}
        .cm-rate-field{display:grid;gap:7px;min-width:0;font-size:12px;color:var(--dsw-alias-label-secondary)}.cm-rate-input{display:grid;grid-template-columns:minmax(0,1fr) auto 84px;gap:7px;align-items:center;min-width:0}.cm-rate-input .cm-input{width:100%;min-width:0;max-width:none;box-sizing:border-box}.cm-rate-times{color:var(--dsw-alias-label-tertiary)}.cm-rate-input .cm-factor-input{padding-inline:8px}.cm-custom-price .cm-tier-multiplier,.cm-tier-multiplier{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--dsw-alias-label-secondary)}.cm-tier-multiplier .cm-factor-input{width:100px;min-width:0;box-sizing:border-box}.cm-factor-input[aria-invalid=true]{border-color:var(--dsw-alias-state-danger-primary,#cf4e4e)}.cm-rate-input .cm-factor-input:disabled{opacity:.5}.cm-effective-tier{display:grid;gap:8px}.cm-effective-tier>span{font-size:11px;color:var(--dsw-alias-label-secondary)}.cm-custom-price>.cm-custom-grid{grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr))}
        .cm-pricing-page .cm-price-card{min-width:0;container:cm-price-editor / inline-size}.cm-pricing-page .cm-price-row{min-width:0}.cm-pricing-page .cm-price-row input{max-width:none;font-variant-numeric:tabular-nums}.cm-pricing-catalog .cm-catalog-vendor{margin-top:8px}
        @media(max-width:480px){.cm-model-matching .cm-match-row{padding:8px 10px}.cm-model-matching .cm-custom-price{padding:10px}.cm-custom-more .cm-custom-grid{grid-template-columns:1fr}.cm-effective-grid{gap:8px}.cm-model-identity{flex-basis:100%}}
      `
      text += `
        .cm-model-current{min-width:0}
        .cm-rate-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;min-width:0;font-variant-numeric:tabular-nums}.cm-rate-item{display:grid;gap:4px;min-width:0}.cm-rate-item>span{font-size:11px;color:var(--dsw-alias-label-tertiary)}.cm-rate-item>strong{font-size:14px;font-weight:500;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
        .cm-model-list .cm-rate-summary{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.cm-model-list .cm-rate-item{gap:0}.cm-model-list .cm-rate-item>span{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}.cm-model-list .cm-rate-item>strong{font-size:13px}
        @container cm-models (max-width:640px){.cm-model-columns{display:none}.cm-model-head{grid-template-columns:minmax(0,1fr) 72px;gap:7px 12px}.cm-model-head>.cm-btn{grid-column:2;grid-row:1}.cm-model-current{grid-column:1/-1;grid-row:2}.cm-model-list .cm-rate-item{gap:1px}.cm-model-list .cm-rate-item>span{position:static;width:auto;height:auto;clip-path:none;overflow:visible;font-size:10px}.cm-model-list .cm-rate-item>strong{font-size:12px}}
        .cm-model-editor{display:grid;gap:10px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l1);min-width:0}.cm-source-choices{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.cm-source-choice{font:inherit;font-size:12px;padding:9px 4px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);cursor:pointer}.cm-source-choice.active{color:var(--dsw-alias-state-business-primary);border-color:var(--dsw-alias-state-business-primary);font-weight:600}.cm-source-choice:focus-visible,.cm-model-edit:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}.cm-source-explanation{font-size:12px;line-height:1.7;margin:0;color:var(--dsw-alias-label-secondary)}.cm-model-dismiss{justify-self:start;font:inherit;font-size:11px;border:0;padding:0;background:none;color:var(--dsw-alias-label-tertiary);cursor:pointer}.cm-model-dismiss:hover{color:var(--dsw-alias-state-danger-primary,#cf4e4e)}
        .cm-reference-prices{display:grid;gap:16px;min-width:0}.cm-reference-prices>.cm-note{line-height:1.7}.cm-catalog-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:10px}.cm-catalog-toolbar>.cm-input{min-width:0;box-sizing:border-box;padding:8px 10px}.cm-catalog-toolbar>input{flex:1 1 220px}.cm-catalog-toolbar>select{flex:0 1 180px;max-width:100%}.cm-catalog-toolbar>.cm-note{white-space:nowrap;margin-inline-start:auto}
        .cm-catalog-group{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden;min-width:0;container:cm-price-list / inline-size}.cm-reference-prices .cm-catalog-vendor{width:100%;margin:0;border:0;border-radius:0;padding:13px 16px;font:inherit;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);box-sizing:border-box;text-align:start}.cm-catalog-vendor>span:first-child{display:flex;align-items:center;gap:9px;min-width:0}.cm-catalog-vendor small{font-size:11px;color:var(--dsw-alias-label-tertiary);font-weight:400}.cm-pricing-chevron{display:block;flex:none;color:var(--dsw-alias-label-tertiary);transition:transform .15s ease}.cm-pricing-chevron.is-open{transform:rotate(90deg)}@media(prefers-reduced-motion:reduce){.cm-pricing-chevron{transition:none}}.cm-catalog-unit{font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary);white-space:nowrap}.cm-catalog-list{border-top:1px solid var(--dsw-alias-border-l1)}
        .cm-catalog-columns,.cm-catalog-model{display:grid;grid-template-columns:minmax(0,1fr) repeat(3,minmax(74px,.35fr)) 14px;gap:14px;align-items:center;padding:12px 16px;box-sizing:border-box;min-width:0}.cm-catalog-columns{font-size:11px;color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-bg-base)}.cm-catalog-model{position:relative;width:100%;font:inherit;text-align:start;border:0;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer}.cm-catalog-entry{border-top:1px solid var(--dsw-alias-border-l1)}.cm-catalog-model:hover{background:var(--dsw-alias-bg-hover,var(--dsw-alias-bg-layer-1))}.cm-catalog-model:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}.cm-catalog-entry.editing{background:var(--dsw-alias-bg-layer-1)}.cm-catalog-model-name{display:grid;gap:4px;min-width:0}.cm-catalog-model-name>strong{font-size:13px;font-weight:500;line-height:1.6;overflow-wrap:anywhere}.cm-catalog-model-name>small{font-size:11px;color:var(--dsw-alias-label-tertiary)}.cm-catalog-model .cm-rate-summary{display:contents}.cm-catalog-model .cm-rate-item>span{display:none}.cm-catalog-model .cm-rate-item>strong{font-size:13px}.cm-catalog-editor{padding:0 14px 14px}.cm-catalog-more{font:inherit;font-size:12px;color:var(--dsw-alias-state-business-primary);cursor:pointer;width:100%;padding:12px;border:0;border-top:1px solid var(--dsw-alias-border-l1);background:none}
        .cm-catalog-manage{border-top:1px solid var(--dsw-alias-border-l1);padding-top:16px;font-size:12px;color:var(--dsw-alias-label-secondary)}.cm-catalog-manage>summary{cursor:pointer}.cm-catalog-add{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.cm-catalog-add>.cm-input{flex:1;min-width:160px}.cm-price-unit{font-size:11px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}.cm-price-cell{display:grid;gap:6px;min-width:0}.cm-price-cell>.cm-price-cell-label{display:none}.cm-catalog-editor .cm-price-card{background:var(--dsw-alias-bg-base)}.cm-pricing-page .cm-price-row input{padding:8px;line-height:1.5}
        @container cm-price-list (max-width:560px){.cm-catalog-columns{display:none}.cm-catalog-model{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.cm-catalog-model-name{grid-column:1/-1;padding-inline-end:20px}.cm-catalog-model .cm-rate-item>span{display:block}.cm-catalog-edit-caret{position:absolute;inset-inline-end:16px;top:12px}.cm-catalog-unit{font-size:10px}.cm-catalog-editor{padding:0 10px 10px}}
        @container cm-price-editor (max-width:520px){.cm-price-row.cm-price-columns{display:none}.cm-price-row:not(.cm-price-columns){grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px}.cm-price-row>span:first-child{grid-column:1/-1;font-weight:600;color:var(--dsw-alias-label-secondary)}.cm-price-cell>.cm-price-cell-label{display:block;font-size:11px;line-height:1.5}}
        @media(max-width:480px){.cm-source-choices{grid-template-columns:repeat(2,minmax(0,1fr))}.cm-catalog-toolbar>select{flex:1 1 140px}}
      `
      text += [
        '.cm-price-search{display:block;min-width:0}',
        '.cm-combo-control{position:relative;display:flex;align-items:center;min-width:0}',
        '.cm-combo .cm-input{width:100%;min-width:0;padding-right:46px;text-overflow:ellipsis}',
        // 自带清空按钮,隐藏 WebKit 的原生 ×,避免同一位置出现两个清除入口。
        '.cm-combo .cm-combo-input::-webkit-search-cancel-button{display:none}',
        // 清空与箭头是同一颗小图标按钮,只差位置与字号。
        '.cm-combo-clear,.cm-combo-caret{position:absolute;display:flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);line-height:1;cursor:pointer}',
        '.cm-combo-clear{right:26px;border-radius:50%;font-size:14px}',
        '.cm-combo-clear:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14));color:var(--dsw-alias-label-primary)}',
        '.cm-combo-caret{right:6px;font-size:10px}',
        // 浮层固定定位挂到 body:设置面板是宿主 overlay 里 role=dialog 的 div,它带 overflow
        // 与自己的层叠上下文;底色沿用宿主浮层令牌(bg-layer-2),靠 elevation 的描边+阴影分层。
        '.cm-combo-panel{position:fixed;z-index:10000;display:flex;flex-direction:column;gap:2px;box-sizing:border-box;padding:4px;border-radius:12px;background:var(--cm-opaque-base,#fff);background:rgb(from var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base,#fff)) r g b / 1);box-shadow:var(--dsw-elevation-panel,0 3px 8px rgba(0,0,0,.06),0 0 16px rgba(0,0,0,.04))}',
        '.cm-combo-list{display:flex;flex-direction:column;gap:2px;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}',
        // flex:none 不可省:面板限高后,列内子项默认可收缩,会把每行压扁成一条、文字被裁掉。
        '.cm-combo-option{flex:none;font:inherit;font-size:12px;line-height:1.5;text-align:left;padding:6px 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
        '.cm-combo-option.active{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.14))}',
        '.cm-combo-option[aria-selected="true"]{color:var(--dsw-alias-state-business-primary);font-weight:600}',
        '.cm-combo-note{margin:0;padding:4px 8px;font-size:10px;color:var(--dsw-alias-label-tertiary)}',
        '.cm-match-row .cm-combo{flex:1;min-width:160px}',
        '.cm-repricing-warning{padding:12px;border:1px solid var(--dsw-alias-state-warn-primary,#c58a25);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}.cm-repricing-warning p{margin:8px 0 12px;line-height:1.6}.cm-repricing-history{margin-top:12px}.cm-repricing-history table{width:100%;text-align:left;font-variant-numeric:tabular-nums}.cm-repricing-history td,.cm-repricing-history th{padding:8px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
        // dsh-pocket 手机端适配(task-10):触发单列/换行/表格横向滚动;桌面端规则不变。
        '@media (max-width:1023px){.cm-custom-grid,.cm-effective-grid,.cm-rate-summary{grid-template-columns:1fr}.cm-model-toolbar,.cm-custom-head,.cm-catalog-toolbar{flex-wrap:wrap}.cm-repricing-history table{min-width:480px}.cm-model-matching .cm-match-row{padding:8px 10px}}body[data-dsh-pocket-layout="mobile"] .cm-custom-grid{grid-template-columns:1fr}body[data-dsh-pocket-layout="mobile"] .cm-rate-summary{grid-template-columns:1fr}',
      ].join('')
      text += `
        .cm-scope{position:relative;width:max-content;max-width:min(172px,100%);margin:0 0 8px auto;font-size:12px}
        .cm-scope button{font:inherit;color:inherit;cursor:pointer;border:0;background:transparent;display:flex;align-items:center;gap:6px;padding:6px 9px;border-radius:7px}
        .cm-scope button:hover,.cm-scope button:focus-visible{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1))}
        .cm-scope .cm-scope-trigger{padding:5px 8px;max-width:100%;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);line-height:17px}
        .cm-scope-trigger span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .cm-scope-trigger:after{content:'';width:5px;height:5px;border-right:1.4px solid;border-bottom:1.4px solid;flex:none;transform:translateY(-1px) rotate(45deg);margin-inline:2px}
        .cm-scope .cm-scope-trigger[aria-expanded=true]{color:var(--dsw-alias-state-business-primary);border-color:currentColor}
        .cm-scope-list{box-sizing:border-box;position:absolute;right:0;top:calc(100% + 5px);z-index:20;width:min(190px,78vw,96cqi);max-height:min(340px,50vh);overflow:auto;overscroll-behavior:contain;padding:5px;box-shadow:0 5px 20px #0002;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1,Canvas);color:var(--dsw-alias-label-primary);line-height:1.45}
        .cm-scope .cm-scope-option{width:100%;text-align:start;overflow-wrap:anywhere;padding:7px 9px}
        .cm-scope .cm-scope-option[aria-checked=true]{color:var(--dsw-alias-state-business-primary);font-weight:500}
        .cm-scope-option:before{content:'';flex:none;width:13px}
        .cm-scope-option[aria-checked=true]:before{content:'✓'}
        .cm-scope-option[data-local]{border-top:1px solid var(--dsw-alias-border-l1);margin-top:3px}
        .cm-scope-info{border-top:1px solid var(--dsw-alias-border-l1);margin-top:4px;padding:7px 9px 3px;color:var(--dsw-alias-label-secondary);font-size:12px}
        .cm-overview-tools{display:flex;align-items:flex-start}
        .cm-overview-tools>.cm-scope{flex:none}
        .cm-cheso-space{flex:1 1 0;min-width:0;container:cm-cheso / inline-size}
        /* Only borrow the gap below the tabs when there is no notice above the sponsor. */
        .cm-cheso{display:none;position:relative;align-items:center;width:min(448px,100% - 16px);height:54px;margin-block-start:-26px;inset-block-start:3px;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
        .cm-community-notice+.cm-overview-grid .cm-overview-tools{align-items:center}
        @container cm-cheso (min-width:430px){
          .cm-tabs-row+.cm-overview-grid .cm-cheso{display:flex}
          .cm-community-notice+.cm-overview-grid .cm-cheso{display:flex;margin-block:0 10px;inset-block-start:0}
        }
        .cm-cheso-copy{position:relative;padding-inline-start:38px;padding-block-end:14px}
        .cm-cheso-title{display:flex;align-items:center;gap:8px;height:18px;font-size:13px;font-weight:500;line-height:20px;color:color-mix(in srgb,var(--dsw-alias-label-primary) 82%,var(--dsw-alias-label-secondary))}
        .cm-cheso-link{display:inline-flex;align-items:center;color:inherit;text-decoration:none;border-radius:4px}
        .cm-cheso-link img{position:absolute;inset-inline-start:-4px;top:50%;transform:translateY(-50%);width:38px;height:38px;border-radius:8px;filter:contrast(1.05)}
        .cm-cheso-tag{color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-label-secondary) 8%,transparent);font-size:10.5px;font-weight:400;line-height:16px;padding-inline:5px;border-radius:4px}
        .cm-cheso-offer{width:max-content;font-size:12px;line-height:22px;color:var(--dsw-alias-label-primary);font-weight:600}
        .cm-cheso-offer strong{color:#315ee8;font-weight:700;-webkit-text-stroke:.25px currentColor}
        .cm-cheso-caption{position:absolute;bottom:0;width:max-content;font-size:10px;line-height:14px;color:color-mix(in srgb,var(--dsw-alias-label-secondary) 67%,var(--dsw-alias-label-tertiary))}
        .cm-cheso-action{display:inline-flex;align-items:center;gap:2px;position:absolute;inset-inline-start:calc(100% + 4px);bottom:14px;color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 80%,var(--dsw-alias-label-primary));font-size:12px;font-weight:500;line-height:22px;padding-inline:9px 7px;border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 8%,transparent)}
        .cm-cheso-close{display:flex;align-items:center;justify-content:center;position:absolute;top:calc(50% - 12px);transform:translateY(-50%);inset-inline-end:2px;box-sizing:border-box;width:32px;height:32px;padding:0;margin:0;border:3px solid transparent;background:transparent;background-clip:padding-box;border-radius:9px;color:color-mix(in srgb,var(--dsw-alias-label-secondary) 80%,var(--dsw-alias-label-tertiary));cursor:pointer}
        .cm-cheso-close:hover{background-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 9%,transparent);color:var(--dsw-alias-label-primary)}
        .cm-cheso-link:is(:hover,:focus-visible) .cm-cheso-action{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 16%,transparent)}
        .cm-cheso-link:focus-visible,.cm-cheso-link:focus-visible .cm-cheso-action,.cm-cheso-close:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
        html[data-theme=dark] .cm-cheso-offer strong{color:var(--dsw-alias-state-business-primary)}
        html[data-theme=dark] .cm-cheso-link img{inset-inline-start:0;width:31px;height:31px;border-radius:7px}
      `
      return text
    }
    const sheet = defineStyles?.(stylesheetText)
    const { createElement: el, Fragment, useState, useEffect, useLayoutEffect, useMemo, useRef, useId } = require('react')
    // 候选面板 portal 到 body:设置面板是宿主 overlay 里 role=dialog 的 div(不是 <dialog>
    // 元素),它带 overflow 与自己的层叠上下文;挂到 body 才既不被裁、也不被压在下层。
    // 宿主未提供 react-dom 时退回就地渲染(测试桩与老宿主)。
    let createPortal = null
    try { createPortal = require('react-dom')?.createPortal ?? null } catch {}
    const runFields = ['at', 'before', 'after', 'days', 'sessions', 'skipped']
    const validDetail = row => typeof row?.sessionId === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && typeof row.model === 'string'
      && ['usage', 'auxiliaryUsage', 'dynamicQuote', 'ledgerModelMissing', 'logModelMissing', 'dayModelMissing', 'logMissing'].includes(row.reason)
      && Array.isArray(row.fields) && row.fields.every(item => ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls'].includes(item?.field)
        && Number.isFinite(item.ledger) && item.ledger >= 0 && Number.isFinite(item.log) && item.log >= 0)
    const webRequests = new Map([
      ['deepseek-official:deepseek-web-search', ['网页搜索', 'Web search']],
      ['deepseek-official:deepseek-web-fetch', ['网页抓取', 'Web fetch']],
      ['deepseek-official:deepseek-search-api', ['搜索 API', 'Search API']],
      ['deepseek-official:deepseek-fetch-api', ['抓取 API', 'Fetch API']],
      ['deepseek-official:deepseek-search-server', ['服务端搜索', 'Server search']],
    ])
    const historySchema = { parse: value => {
      if (!Array.isArray(value) || !value.every(row => runFields.every(key => Number.isFinite(row?.[key]) && row[key] >= 0) && (row.model === undefined || typeof row.model === 'string')
        && (row.skippedDetails === undefined || Array.isArray(row.skippedDetails) && row.skippedDetails.every(validDetail)))) throw new Error('Invalid recalculation history')
      return value
    } }
    const resultSchema = { parse: value => {
      if (typeof value?.ok !== 'boolean' || typeof value?.message !== 'string') throw new Error('Invalid recalculation result')
      return value
    } }
    const boolSchema = { parse: value => { if (typeof value !== 'boolean') throw new Error('Expected confirmation'); return value } }
    const balancePricingSchema = { parse: value => {
      if (!['USD', 'CNY'].includes(value?.currency) || !['USD', 'CNY'].includes(value.preference)
        || typeof value.pricesRev !== 'string' || !value.pricesRev.length || value.pricesRev.length > 128
        || typeof value.sync !== 'boolean' || Object.keys(value).length !== 4) throw new Error('Invalid balance pricing choice')
      return value
    } }
    const modelSchema = { parse: value => { if (typeof value !== 'string' || value.length > 2048 || value.indexOf(':') <= 0 || value.endsWith(':') || /[\r\n]/.test(value)) throw new Error('Expected channel/model'); return value } }
    const catalogSchema = { parse: value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid price catalog')
      return value
    } }
    const codec = (name, schema) => ({ mode: 'strict', typeSymbol: 'dsh-cost-meter#' + name, schema, create: () => schema })
    const CONTRIBUTION = { package: 'dsh-cost-meter-pricing', face: 'host', descriptors: [
      { id: 'dsh-cost-meter#costMeter/resolveBalancePricing', service: 'costMeter', namespace: 'costMeter', method: 'resolveBalancePricing', invocation: { kind: 'direct' },
        parameters: [{ name: 'choice', wire: 'choice', source: 'json', codec: codec('BalancePricingChoice', balancePricingSchema) }], result: codec('FetchPricesResult', resultSchema) },
      { id: 'dsh-cost-meter#costMeter/getPriceCatalog', service: 'costMeter', namespace: 'costMeter', method: 'getPriceCatalog', invocation: { kind: 'direct' }, parameters: [], result: codec('PriceCatalog', catalogSchema) },
      { id: 'dsh-cost-meter#costMeter/getRepricingHistory', service: 'costMeter', namespace: 'costMeter', method: 'getRepricingHistory', invocation: { kind: 'direct' }, parameters: [], result: codec('RepricingHistory', historySchema) },
      { id: 'dsh-cost-meter#costMeter/repriceHistory', service: 'costMeter', namespace: 'costMeter', method: 'repriceHistory', invocation: { kind: 'direct' }, parameters: [{ name: 'confirmed', wire: 'confirmed', source: 'json', codec: codec('RepricingConfirmation', boolSchema) }], result: codec('FetchPricesResult', resultSchema) },
      { id: 'dsh-cost-meter#costMeter/repriceModelHistory', service: 'costMeter', namespace: 'costMeter', method: 'repriceModelHistory', invocation: { kind: 'direct' }, parameters: [{ name: 'confirmed', wire: 'confirmed', source: 'json', codec: codec('RepricingConfirmation', boolSchema) }, { name: 'model', wire: 'model', source: 'json', codec: codec('RepricingModel', modelSchema) }], result: codec('FetchPricesResult', resultSchema) },
    ] }

    const comboText = option => (option.label + ' ' + option.value).toLowerCase()
    function SearchPriceSelect({ options, value, placeholder, label, ariaLabel, locale, onChange }) {
      const en = uiMode(locale)
      // 稳定且互不相同的 id:aria-controls / aria-activedescendant 要按 id 引用被 portal
      // 出输入框子树的候选表。用 React 的 useId(与 statistics 用 useSyncExternalStore
      // 一样,仓库已按 React 18 宿主写),不在渲染期改模块级变量。
      const uid = useId()
      const listId = uid + '-list'
      const [query, setQuery] = useState(''), [open, setOpen] = useState(false), [active, setActive] = useState(0)
      const [box, setBox] = useState(null)
      const rootRef = useRef(null), inputRef = useRef(null), panelRef = useRef(null)
      const selected = options.find(option => option.value === value)
      const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
      // 候选文本只在 options 变化时小写化一次:打字时状态在子组件里,父组件不重渲染,
      // options 引用稳定,memo 命中(实测连打 5 个字符 0 次重算);父组件真重渲染时
      // options 是新数组,那时确实该重算。
      const indexed = useMemo(() => options.map(option => ({ option, search: comboText(option) })), [options])
      const matchesFor = text => { const terms = text.toLowerCase().trim().split(/\s+/).filter(Boolean); return terms.length ? indexed.filter(row => terms.every(word => row.search.includes(word))).map(row => row.option) : options }
      const matched = matchesFor(query)
      // 已选项始终留在列表里(旧版原生下拉一直显示当前值):筛选词不匹配时也不能让用户
      // 看不出自己选了什么、点不回它。
      const shown = selected && !matched.includes(selected) ? [selected, ...matched] : matched
      const index = Math.max(0, Math.min(active, shown.length - 1))
      // 关闭一律丢弃未提交的筛选词:输入框回到「显示已选值」,不会把半截关键词当成值。
      const closeList = () => { setOpen(false); setQuery('') }
      const openList = () => {
        if (open) return
        // 清掉上次的坐标:否则重新打开时面板会先按旧位置画一帧再跳到新位置。
        setBox(null); setQuery('')
        // 关闭态下 query 必为空,故 shown 就是即将渲染的全量列表:直接复用它定位已选项。
        setActive(Math.max(0, shown.findIndex(option => option.value === value)))
        setOpen(true)
      }
      const choose = option => {
        if (!option) return
        // 同值不重复提交:旧原生 select 只在值真的改变时才触发 change。
        if (option.value !== value) onChange(option.value)
        closeList()
      }
      // 有筛选词时先清词(列表回到全部候选);否则清掉已选值,交回「未手动指定」。
      const clear = () => { if (open && query) { setQuery(''); setActive(0); return } if (value) onChange(''); closeList() }
      useLayoutEffect(() => {
        if (!open || typeof document === 'undefined') return
        const node = inputRef.current, browser = node?.ownerDocument?.defaultView ?? (typeof window === 'undefined' ? null : window)
        // 面板恒挂到 body:设置面板是宿主 overlay 里 role=dialog 的 div(不是 <dialog> 元素),
        // 它带 overflow 与自己的层叠上下文;portal 到 body 才既不被裁、也不被压在下层。
        // 贴着输入框展开;下方空间不足时翻到上方,并按可用空间限高,避免超出窗口。
        // 上下都不足时(窗口很矮)取较大的一侧,再把顶边夹回视口内——否则 top 会是负数,
        // 面板被画到屏幕外。120 只是「宁可矮也不画出去」的下限,不能反过来撑出视口。
        const place = () => {
          const rect = node?.getBoundingClientRect?.()
          if (!rect || !browser) return
          const viewport = browser.innerHeight, margin = 12
          const below = viewport - rect.bottom - margin, above = rect.top - margin
          const flip = below < 180 && above > below
          const available = Math.max(60, flip ? above : below)
          // Resizing/scrolling may briefly leave the anchor outside the viewport.
          // The panel must still fit the viewport itself, not just that anchor.
          const maxHeight = Math.max(0, Math.min(280, available, viewport - margin * 2))
          const top = Math.max(margin, Math.min(flip ? rect.top - maxHeight - 6 : rect.bottom + 6, viewport - maxHeight - margin))
          // 坐标没变就保留原对象:监听挂在 window 的 capture 上,滚动设置页里任意容器
          // 都会命中,否则每帧都要把整个候选面板重渲染一遍。
          setBox(prev => prev && prev.left === rect.left && prev.top === top && prev.width === rect.width && prev.maxHeight === maxHeight
            ? prev : { left: rect.left, top, width: rect.width, maxHeight })
        }
        place()
        if (typeof browser?.addEventListener !== 'function') return
        browser.addEventListener('scroll', place, true); browser.addEventListener('resize', place)
        return () => { browser.removeEventListener('scroll', place, true); browser.removeEventListener('resize', place) }
      }, [open])
      useEffect(() => {
        const document = rootRef.current?.ownerDocument
        if (!open || !document) return
        const dismiss = event => {
          if (rootRef.current?.contains?.(event.target) || panelRef.current?.contains?.(event.target)) return
          // 点空白关闭即丢弃未提交的筛选词,避免输入框里留着一段不是所选值的文字。
          closeList()
        }
        document.addEventListener('pointerdown', dismiss, true)
        return () => document.removeEventListener('pointerdown', dismiss, true)
      }, [open])
      // 定位和限高生效后再滚动；首次隐藏渲染时列表尚无限高，不能提前定位。
      // 搜索词改变时，即使高亮索引相同，也要让新的匹配项回到可视区。
      useLayoutEffect(() => {
        if (!open || !box) return
        panelRef.current?.querySelector?.('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' })
      }, [open, index, box, query])
      const optionId = i => uid + '-opt-' + i
      // 结果数按真实匹配数给:被补进列表的已选项并不匹配筛选词,不能算进「结果」。
      // 已选项被补进列表时列表非空,就不能再报「没有匹配的模型」——否则列表里明明有
      // 一行、提示却说没有,自相矛盾。此时改为说明「无匹配,下面是当前选择」。
      const note = !words.length ? null
        : matched.length ? (matched.length + uiText(en, ' 个结果', ' matches'))
          : shown.length ? (uiText(en, '没有匹配的模型 · 下面是当前选择', 'No matches · showing the current choice'))
            : (uiText(en, '没有匹配的模型', 'No matches'))
      // 面板直接建在 portal 目标里,不做「先就地渲染再搬家」:否则首帧会白建一整份候选。
      const panel = open ? el('div', { ref: panelRef, className: 'cm-combo-panel', 'data-plugin': 'dsh-cost-meter', style: box ?? { visibility: 'hidden' } },
        shown.length ? el('div', { className: 'cm-combo-list', id: listId, role: 'listbox', 'aria-label': label },
          shown.map((option, i) => el('button', {
            key: option.value, id: optionId(i), type: 'button', role: 'option',
            className: 'cm-combo-option' + (i === index ? ' active' : ''),
            'data-active': String(i === index), 'aria-selected': String(option.value === value),
            onMouseEnter: () => setActive(i), onMouseDown: event => event.preventDefault(), onClick: () => choose(option),
          }, option.label))) : null,
        note ? el('p', { className: 'cm-combo-note', role: 'status' }, note) : null) : null
      return el('div', { ref: rootRef, className: 'cm-price-search cm-combo' },
        el('div', { className: 'cm-combo-control' },
          el('input', {
            ref: inputRef, type: 'search', className: 'cm-input cm-combo-input', autoComplete: 'off',
            value: open ? query : selected?.label ?? '', role: 'combobox', 'aria-expanded': String(open), 'aria-autocomplete': 'list',
            'aria-controls': open && shown.length ? listId : undefined,
            // 候选表被 portal 出输入框子树,读屏靠 activedescendant 才知道高亮项。
            'aria-activedescendant': open && shown.length ? optionId(index) : undefined,
            'aria-label': ariaLabel ?? label + (uiText(en, ' · 价格模型', ' · Price model')),
            placeholder: open && selected ? selected.label : placeholder,
            onFocus: openList, onClick: () => { if (!open) openList() },
            onChange: event => {
              // 关闭态输入框显示的是已选标签(不是查询词):用户点选后直接打字时,浏览器会把
              // 字符插在标签后面,若整串当查询词就会得到「标签+字」这种永不匹配的关键词。
              // 这里剥掉标签前缀,只把新输入的部分当查询词。
              const raw = event.target.value
              const next = !open && selected && raw.startsWith(selected.label) ? raw.slice(selected.label.length) : raw
              const candidates = matchesFor(next)
              setQuery(next); setOpen(true)
              // 当前值仍可见，但默认高亮真实匹配项；Enter 应选择搜索结果。
              setActive(selected && candidates.length > 0 && !candidates.includes(selected) ? 1 : 0)
            },
            onKeyDown: event => {
              // 输入法正在选词(中文/日文):Enter 是确认候选词,不能当成选中模型。
              // React 的合成事件不带 isComposing,必须读 nativeEvent。
              if (event.nativeEvent?.isComposing) return
              // Escape:type=search 的原生输入框会自己清空并派发 input 事件。必须一律
              // preventDefault,否则关闭态下(输入框显示已选标签)也会被 onChange 当成查询词、
              // 把面板重新打开。只在真的关掉候选列表时才阻断冒泡,以免拦住宿主设置面板
              // 自己的 document 级 Esc 关闭逻辑。
              if (event.key === 'Escape') {
                event.preventDefault()
                if (!open) return
                closeList(); event.stopPropagation(); return
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                if (!open) { openList(); return }
                setActive(Math.max(0, Math.min(shown.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1))))
                return
              }
              if (event.key === 'Enter' && open && shown[index]) { event.preventDefault(); choose(shown[index]); return }
              if (event.key === 'Tab') closeList()
            },
          }),
          // 有筛选词时也能清(隐藏了原生 ×,这是唯一的鼠标入口);有选中值时可清回未指定。
          value || query ? el('button', { type: 'button', className: 'cm-combo-clear', 'aria-label': (uiText(en, '清空 ', 'Clear ')) + label, onMouseDown: event => event.preventDefault(), onClick: clear }, '×') : null,
          el('button', {
            type: 'button', className: 'cm-combo-caret', tabIndex: -1, 'aria-hidden': 'true',
            onMouseDown: event => event.preventDefault(),
            onClick: () => { if (open) closeList(); else { inputRef.current?.focus?.(); openList() } },
          }, '▾')),
        panel && createPortal ? createPortal(panel, (rootRef.current?.ownerDocument ?? document).body) : panel)
    }

    function RestorePrices({ state, draft, setDraft, locale, rpc }) {
      const [open, setOpen] = useState(false), [catalog, setCatalog] = useState(null), [selected, setSelected] = useState(''), [error, setError] = useState(''), [retry, setRetry] = useState(0)
      const currency = state.config.prices.currency ?? 'USD', en = uiMode(locale)
      useEffect(() => {
        if (!open) return
        let active = true
        setCatalog(null); setError(''); setSelected('')
        rpc('getPriceCatalog').then(value => { if (active) setCatalog(value) }, e => { if (active) setError(String(e.message ?? e)) })
        return () => { active = false }
      }, [open, currency, retry, rpc])
      const options = []
      for (const [provider, families] of Object.entries(catalog ?? {})) for (const models of Object.values(families)) for (const [id, entry] of Object.entries(models)) {
        const mounted = provider === 'deepseek' ? draft?.prices.models[id] : draft?.prices.providers?.[provider]?.models?.[id]
        if (!mounted && !entry.unpriced) options.push({ value: provider + ':' + id, label: provider + ' · ' + id, provider, id, entry })
      }
      const choice = options.find(option => option.value === selected)
      const restore = () => {
        if (!choice || !draft) return
        const { provider, id, entry } = choice, copy = JSON.parse(JSON.stringify(entry)), prices = draft.prices
        setDraft({ ...draft, prices: provider === 'deepseek'
          ? { ...prices, models: { ...prices.models, [id]: copy } }
          : { ...prices, providers: { ...prices.providers, [provider]: { ...prices.providers?.[provider], models: { ...prices.providers?.[provider]?.models, [id]: copy } } } } })
        setSelected('')
      }
      return el('div', { className: 'cm-restore-prices' },
        el('button', { type: 'button', className: 'cm-btn small', 'aria-expanded': open, onClick: () => setOpen(value => !value) }, open ? (uiText(en, '收起恢复入口', 'Close restore')) : (uiText(en, '恢复内置模型', 'Restore bundled model'))),
        open ? el('div', { className: 'cm-collapse-body' },
          error ? el('div', { role: 'alert', className: 'cm-err' }, error, el('button', { type: 'button', className: 'cm-btn small', onClick: () => setRetry(n => n + 1) }, uiText(en, '重试', 'Retry')))
            : catalog === null ? el('p', { role: 'status', className: 'cm-hint' }, uiText(en, '读取价格…', 'Loading prices…'))
            : options.length ? el(Fragment, null,
              el(SearchPriceSelect, { options, value: choice ? selected : '', placeholder: uiText(en, '选择模型', 'Select a model'), label: uiText(en, '恢复模型', 'Restore model'), locale, onChange: setSelected }),
              el('button', { type: 'button', className: 'cm-btn small', disabled: !choice, onClick: restore }, uiText(en, '恢复', 'Restore')))
            : el('p', { className: 'cm-hint' }, uiText(en, '内置模型均已挂载。', 'All bundled models are mounted.'))) : null)
    }

    /* PEAK_PANEL_SOURCE */

    function PeakScheduleEditor({ value, onChange, locale, defaults = [] }) {
      const en = uiMode(locale), windows = value.peakWindows
      const text = rows => rows.map(w => w.start + '-' + w.end).join(', ')
      const [input, setInput] = useState(() => text(windows ?? defaults))
      const [hoursError, setHoursError] = useState('')
      const [datesError, setDatesError] = useState('')
      useEffect(() => {
        setInput(text(windows ?? defaults))
        setHoursError('')
      }, [JSON.stringify(windows), JSON.stringify(defaults)])
      useEffect(() => setDatesError(''), [JSON.stringify(value.peakHolidays)])
      const write = (key, next) => { const row = { ...value }; if (next === undefined) delete row[key]; else row[key] = next; onChange(row) }
      const saveWindows = () => {
        const parts = input.trim() ? input.split(/[,，]/).map(s => s.trim()) : []
        const rows = parts.map(part => { const hit = part.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/); return hit ? { start: Number(hit[1]), end: Number(hit[2]) } : null })
        if (rows.length > 24 || rows.some(w => !w || w.start >= 24 || w.end > 24 || w.start === w.end)) { setHoursError(uiText(en, '填写 UTC 小时，例如 1-4, 6-10，跨午夜可填 22-2。', 'Use UTC hours, e.g. 1-4, 6-10 or 22-2.')); return }
        setHoursError(''); write('peakWindows', rows)
      }
      return el('fieldset', { className: 'cm-peak-schedule' }, el('legend', null, uiText(en, '峰谷时段', 'Peak schedule')),
        el('label', { className: 'cm-check' }, el('input', { type: 'checkbox', checked: windows !== undefined, onChange: e => { setHoursError(''); write('peakWindows', e.target.checked ? structuredClone(defaults) : undefined) } }), uiText(en, '自定义峰时段', 'Override peak hours')),
        windows !== undefined ? el('label', { className: 'cm-field' }, uiText(en, '峰时段（UTC）', 'Peak hours (UTC)'), el('input', { className: 'cm-input', value: input, 'aria-invalid': !!hoursError, onChange: e => setInput(e.target.value), onBlur: saveWindows, onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault(); saveWindows() } } })) : null,
        el('label', { className: 'cm-field' }, uiText(en, '日历规则', 'Calendar'), el('select', { className: 'cm-input', 'aria-label': uiText(en, '日历规则', 'Calendar'), value: value.peakSchedule ?? '', onChange: e => write('peakSchedule', e.target.value || undefined) },
          ...[['', '沿用上级／渠道默认', 'Inherit channel/default'], ['daily', '每天', 'Every day'], ['deepseek', '北京时间工作日', 'Beijing weekdays'], ['utc-weekdays', 'UTC 工作日', 'UTC weekdays'], ['ollama', 'Ollama Cloud', 'Ollama Cloud'], ['volcengine', '火山方舟', 'Volcano Ark']].map(([id, zh, english]) => el('option', { key: id, value: id }, uiText(en, zh, english))))),
        el('label', { className: 'cm-field' }, uiText(en, '节假日', 'Holidays'), el('select', { className: 'cm-input', 'aria-label': uiText(en, '节假日', 'Holidays'), value: value.peakHolidays === null ? 'none' : Array.isArray(value.peakHolidays) ? 'custom' : 'inherit', onChange: e => write('peakHolidays', e.target.value === 'none' ? null : e.target.value === 'custom' ? [] : undefined) },
          el('option', { value: 'inherit' }, uiText(en, '沿用上级／渠道默认', 'Inherit')), el('option', { value: 'none' }, uiText(en, '不使用节假日表', 'No holiday table')), el('option', { value: 'custom' }, uiText(en, '自定义日期', 'Custom dates')))),
        Array.isArray(value.peakHolidays) ? el('label', { className: 'cm-field' }, uiText(en, '全天谷价日期（北京时间）', 'Off-peak Beijing dates'), el('input', { className: 'cm-input', key: JSON.stringify(value.peakHolidays), 'aria-invalid': !!datesError, defaultValue: value.peakHolidays.join(', '), placeholder: '2026-11-01, 2026-11-02', onBlur: e => {
          const dates = e.target.value.split(/[,，\s]+/).filter(Boolean)
          if (dates.length > 366 || dates.some(day => !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day + 'T00:00:00Z')) || new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) !== day)) { setDatesError(uiText(en, '请填写有效的 YYYY-MM-DD 日期。', 'Use valid YYYY-MM-DD dates.')); return }
          setDatesError(''); write('peakHolidays', [...new Set(dates)].sort())
        } })) : null,
        hoursError ? el('p', { className: 'cm-err', role: 'alert' }, hoursError) : null,
        datesError ? el('p', { className: 'cm-err', role: 'alert' }, datesError) : null,
        el('p', { className: 'cm-hint' }, uiText(en, '小时采用 UTC，北京时间减 8 小时后填写。包含起点、不含终点，时段留空表示全天谷价。模型设置优先于渠道设置。', 'Hours use UTC; Beijing time is UTC + 8. Windows include the start and exclude the end. Empty hours mean all off-peak. Model settings override channel settings.')))
    }

    const rateFields = ['cacheMiss', 'cacheHit', 'output', 'cacheWrite', 'reasoning']
    const rawRate = (row, field) => row?.[field] ?? (field === 'cacheMiss' ? row?.input : field === 'cacheHit' ? row?.cachedInput ?? row?.cacheRead ?? row?.cacheMiss ?? row?.input : undefined) ?? null
    const withRateFactors = (entry, tier, fields, factor) => ({ ...entry, separateMultipliers: true,
      multipliers: { ...(entry.separateMultipliers ? entry.multipliers : {}), ...Object.fromEntries(fields.map(field => [tier + '.' + field, factor])) } })

    function MultiplierInput({ value, label, locale, rates, disabled = false, onCommit }) {
      const formatted = value == null ? '' : String(value)
      const [text, setText] = useState(formatted), [invalid, setInvalid] = useState(false), dirty = useRef(false)
      useEffect(() => { if (!dirty.current) setText(formatted) }, [formatted])
      const reset = () => { dirty.current = false; setInvalid(false); setText(formatted) }
      const commit = () => {
        if (!dirty.current) return
        if (!text.trim()) { reset(); return }
        const factor = Number(text)
        if (!Number.isFinite(factor) || factor < 0 || rates.some(rate => rate != null && !Number.isFinite(rate * factor))) { setInvalid(true); return }
        dirty.current = false; setInvalid(false); setText(String(factor)); onCommit(factor)
      }
      return el('input', { className: 'cm-input cm-factor-input', type: 'number', min: 0, step: 'any', value: text, disabled,
        'aria-label': label, 'aria-invalid': invalid, placeholder: uiText(locale, '各项不同', 'Mixed'),
        title: invalid ? (uiText(locale, '请输入有效的非负倍率。', 'Enter a finite, non-negative multiplier.')) : label,
        onChange: event => { dirty.current = true; setInvalid(false); setText(event.target.value) }, onBlur: commit,
        onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); commit() } if (event.key === 'Escape') { event.stopPropagation(); reset() } } })
    }

    function TierMultiplier({ value, tier, title, locale, priceEditor, onChange }) {
      const factors = rateFields.map(field => priceEditor.priceFactor(value, tier + '.' + field))
      const factor = factors.every(number => number === factors[0]) ? factors[0] : null
      const label = title + (uiText(locale, ' · 统一设置倍率', ' · Set all multipliers'))
      const rates = [value, ...(value.rateHistory ?? [])].flatMap(row => rateFields.map(field => rawRate(tier === 'base' ? row : row[tier], field)))
      return el('label', { className: 'cm-tier-multiplier' }, uiText(locale, '统一设置倍率', 'Set all multipliers'),
        el(MultiplierInput, { value: factor, label, locale, rates, onCommit: number => onChange(withRateFactors(value, tier, rateFields, number)) }))
    }

    function RateField({ value, tier = 'base', field, title, label, locale, currency, priceEditor, t, onChange }) {
      const row = tier === 'base' ? value : value[tier], number = rawRate(row, field), path = tier + '.' + field
      const optional = field === 'cacheWrite' || field === 'reasoning', factor = priceEditor.priceFactor(value, path)
      const commit = (number, factor) => {
        if (number === rawRate(row, field)) {
          if (factor !== undefined) onChange(withRateFactors(value, tier, [field], factor))
          return
        }
        const nextRow = { ...row }
        if (number === null) delete nextRow[field]; else nextRow[field] = number
        if (field === 'cacheMiss') delete nextRow.input
        if (field === 'cacheHit') { delete nextRow.cachedInput; delete nextRow.cacheRead }
        const next = tier === 'base' ? nextRow : { ...value, [tier]: nextRow }
        onChange(factor === undefined ? next : withRateFactors(next, tier, [field], factor))
      }
      return el('div', { className: 'cm-rate-field' }, el('span', null, title),
        el('div', { className: 'cm-rate-input' }, el('span', { className: 'cm-custom-amount' },
          el('span', { 'aria-hidden': true }, currency === 'CNY' ? '¥' : '$'),
          el(PriceInput, { value: number, entry: value, factor, plain: true, t, label,
            emptyMode: optional ? 'clear' : 'ignore',
            placeholder: field === 'cacheWrite' ? (uiText(locale, '跟随缓存读取', 'Cached input rate')) : field === 'reasoning' ? (uiText(locale, '含在输出中', 'Included in output')) : '0', onCommit: commit })),
          el('span', { className: 'cm-rate-times', 'aria-hidden': true }, '×'),
          el(MultiplierInput, { value: factor, label: label + (uiText(locale, ' · 倍率', ' · Multiplier')), locale, rates: [number], disabled: number == null,
            onCommit: number => onChange(withRateFactors(value, tier, [field], number)) })))
    }

    function PeakPriceEditor({ value, onChange, locale, defaults, t, priceEditor, label = '', currency = value.currency, billingMode = value.billingMode }) {
      const en = uiMode(locale), enabled = ['deepseek-peak', 'utc-peak'].includes(billingMode)
      const base = Object.fromEntries(rateFields.map((field, index) => [field, rawRate(value, field) ?? (index < 3 ? 0 : null)]).filter(([, number]) => number !== null))
      return el('details', { className: 'cm-custom-more' }, el('summary', null, uiText(en, '峰谷价格与时段', 'Peak / off-peak pricing')),
        el('label', { className: 'cm-check' }, el('input', { type: 'checkbox', checked: enabled, onChange: e => {
          const next = { ...value, billingMode: e.target.checked ? 'deepseek-peak' : 'flat' }
          if (e.target.checked) {
            next.multipliers = { ...(value.separateMultipliers ? value.multipliers : {}) }; next.separateMultipliers = true
            for (const tier of ['peak', 'offPeak']) if (!value[tier]) {
              next[tier] = { ...base }
              for (const field of rateFields) next.multipliers[tier + '.' + field] = priceEditor.priceFactor(value, 'base.' + field)
            }
          }
          else {
            delete next.peak
            delete next.offPeak
            if (value.cny) {
              next.cny = { ...value.cny }
              delete next.cny.peak
              delete next.cny.offPeak
            }
          }
          onChange(next)
        } }), uiText(en, '启用峰谷价格', 'Enable peak / off-peak prices')),
        !enabled && (value.peak || value.offPeak) ? el('p', { className: 'cm-hint' }, uiText(en, '当前按基础价计费。勾选后使用已保存的峰谷单价。', 'Saved peak rates are inactive. Enable them to use the existing values.')) : null,
        enabled ? el(Fragment, null, ...['peak', 'offPeak'].map(tier => {
          const title = tier === 'peak' ? (uiText(en, '峰价', 'Peak')) : (uiText(en, '谷价', 'Off-peak'))
          return el('fieldset', { key: tier, 'data-price-tier': tier }, el('legend', null, title),
            el(TierMultiplier, { value, tier, title: label + ' · ' + title, locale, priceEditor, onChange }),
            el('div', { className: 'cm-custom-grid' }, ...[['cacheMiss', '输入', 'Input'], ['cacheHit', '缓存读取', 'Cached input'], ['output', '输出', 'Output'], ['cacheWrite', '缓存写入', 'Cache write'], ['reasoning', '单独推理', 'Reasoning']].map(([field, zh, english]) =>
              el(RateField, { key: field, value, tier, field, title: uiText(en, zh, english), label: label + ' · ' + title + ' · ' + (uiText(en, zh, english)), locale, currency, priceEditor, t, onChange }))))
        }), el(PeakScheduleEditor, { value, onChange, locale, defaults })) : null)
    }

    function ProviderScheduleSettings({ state, draft, setDraft, locale }) {
      const en = uiMode(locale), config = draft ?? state.config
      const [provider, setProvider] = useState('deepseek')
      const id = provider.trim().toLowerCase().replace(/^llm-/, '')
      const table = config.prices?.providers?.[id] ?? { models: {} }
      const names = [...new Set(['deepseek', ...Object.keys(config.prices?.providers ?? {}), ...Object.keys(state.today?.byProviderModel ?? {}).map(key => key.split(':')[0])])].sort()
      return el('details', { className: 'cm-provider-schedules' }, el('summary', null, uiText(en, '按渠道设置峰谷时段', 'Channel peak schedules')),
        el('label', { className: 'cm-field' }, uiText(en, '渠道 ID', 'Provider ID'), el('input', { className: 'cm-input', list: 'cm-peak-providers', value: provider, onChange: e => setProvider(e.target.value) })),
        el('datalist', { id: 'cm-peak-providers' }, ...names.map(name => el('option', { key: name, value: name }))),
        /^[a-z0-9][a-z0-9_.-]{0,99}$/.test(id) && !['constructor', 'prototype', '__proto__'].includes(id) ? el(PeakScheduleEditor, { key: id, value: table, locale, defaults: id === 'ollama-cloud' ? [{ start: 12, end: 18 }] : config.peakWindows, onChange: value => setDraft({ ...config, prices: { ...config.prices, providers: { ...config.prices.providers, [id]: value } } }) }) : null,
        el('p', { className: 'cm-hint' }, uiText(en, '填写模型定价中显示的渠道 ID。规则用于已启用峰谷价格的模型，同步官方价格时会保留。', 'Use the channel ID from model pricing. Applies to peak-enabled models and is retained when official prices sync.')))
    }

    function ContextThreshold({ value, locale, onChange }) {
      const [text, setText] = useState(String(value)), [invalid, setInvalid] = useState(false)
      useEffect(() => { setText(String(value)); setInvalid(false) }, [value])
      const save = () => {
        const next = Number(text)
        if (!text.trim() || !Number.isSafeInteger(next) || next <= 0) { setInvalid(true); return }
        setInvalid(false)
        if (next !== value) onChange(next)
      }
      const label = uiText(locale, '输入 Token 阈值', 'Input Token threshold')
      return el('label', { className: 'cm-field' }, label, el('input', { className: 'cm-input', type: 'number', min: 1, step: 1,
        value: text, 'aria-label': label, 'aria-invalid': invalid,
        title: invalid ? (uiText(locale, '请输入正整数。', 'Enter a positive integer.')) : label,
        onChange: event => { setText(event.target.value); setInvalid(false) }, onBlur: save,
        onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); save() } if (event.key === 'Escape') { event.stopPropagation(); setText(String(value)); setInvalid(false) } } }))
    }

    function LongContextEditor({ value, label, locale, onChange, t, priceEditor, fields }) {
      const en = uiMode(locale), tier = value.longContext, title = uiText(en, '长上下文', 'Long context')
      return el('fieldset', { className: 'cm-long-context' }, el('legend', null, title),
        el('label', { className: 'cm-check' }, el('input', { type: 'checkbox', checked: !!tier, onChange: event => {
          const next = { ...value }
          if (event.target.checked) {
            next.longContext = { aboveInputTokens: 272000, ...Object.fromEntries(rateFields.map(field => [field, rawRate(value, field)]).filter(([, rate]) => rate != null)) }
            if (value.separateMultipliers) for (const field of rateFields) Object.assign(next, withRateFactors(next, 'longContext', [field], priceEditor.priceFactor(value, 'base.' + field)))
          } else delete next.longContext
          onChange(next)
        } }), uiText(en, '启用长上下文价格', 'Enable long-context prices')),
        tier ? el(Fragment, null,
          el(ContextThreshold, { value: tier.aboveInputTokens, locale, onChange: aboveInputTokens => onChange({ ...value, longContext: { ...tier, aboveInputTokens } }) }),
          el('p', { className: 'cm-hint' }, uiText(en, '输入与缓存读写 Token 合计超过阈值时使用。', 'Applies when input plus cache read/write exceeds this threshold.')),
          el(TierMultiplier, { value, tier: 'longContext', title: label + ' · ' + title, locale, priceEditor, onChange }),
          el('div', { className: 'cm-custom-grid' }, ...fields.map(([field, name]) => el(RateField, { key: field, value, tier: 'longContext', field, title: name,
            label: label + ' · ' + title + ' · ' + name, locale, currency: value.currency, priceEditor, t, onChange })))) : null)
    }

    function zeroCustomPrice(entry) {
      if (!entry || entry.unpriced || !['cacheMiss', 'cacheHit', 'output'].every(key => entry[key] === 0)) return false
      const zeroTier = tier => !tier || ['cacheMiss', 'cacheHit', 'input', 'cachedInput', 'output', 'cacheWrite', 'reasoning']
        .every(key => tier[key] == null || tier[key] === 0)
      return [entry, entry.peak, entry.offPeak, entry.longContext, entry.cny, entry.cny?.longContext, entry.cny?.peak, entry.cny?.offPeak].every(zeroTier)
    }

    // Keep the two formatters, never the rates: multipliers and peak tiers can change on any render.
    const rateFormats = {}
    function formatRate(rate, currency, en) {
      const id = en ? 'en-US' : 'zh-CN'
      const formatter = rateFormats[id] ??= new Intl.NumberFormat(id, { maximumFractionDigits: 8 })
      return (currency === 'CNY' ? '¥' : '$') + formatter.format(Number(rate.toPrecision(8)))
    }

    function CustomPriceEditor({ value: saved, label, locale, onChange: save, t, priceEditor, templates }) {
      const en = uiMode(locale)
      const [template, setTemplate] = useState(null)
      // A copied quote has its own draft. Reset input text and validation when
      // switching quotes, keeping the picker and More billing fields open state.
      const quoteKey = template?.key ?? ''
      const saveTemplate = event => {
        // An invalid edit has not reached template.price. Never save the
        // preceding valid quote behind the user's visible input.
        const editor = event.currentTarget.closest('.cm-custom-price')
        const invalid = editor.querySelector('input:enabled[aria-invalid="true"]')
        if (invalid) {
          for (let node = invalid.parentElement; node && node !== editor; node = node.parentElement) {
            if (node.tagName === 'DETAILS') node.open = true
          }
          invalid.focus()
          return
        }
        save(template.price)
        setTemplate(null)
      }
      const raw = template?.price ?? saved
      const value = raw.rateHistory?.length ? editablePrice(raw, priceEditor.priceAt) : raw
      const onChange = next => {
        // Only a manual price edit replaces scheduled rates. Keep the original
        // timeline when adjusting a multiplier or the peak calendar alone.
        let price = next
        if (value !== raw && [...rateFields, 'currency', 'peak', 'offPeak', 'longContext'].every(key =>
          next[key] === value[key] || JSON.stringify(next[key]) === JSON.stringify(value[key]))) {
          price = { ...raw, ...priceEditor.priceMultiplierSettings(next) }
          for (const key of ['billingMode', 'peakWindows', 'peakSchedule', 'peakHolidays']) {
            if (next[key] === undefined) delete price[key]
            else price[key] = next[key]
          }
        }
        if (template) setTemplate({ ...template, price })
        else save(price)
      }
      const { priceFactor } = priceEditor
      const fields = [['cacheMiss', uiText(en, '输入 · 未命中缓存', 'Input · cache miss')], ['cacheHit', uiText(en, '缓存读取', 'Cached input')], ['output', uiText(en, '输出', 'Output')], ['cacheWrite', uiText(en, '缓存写入', 'Cache write')], ['reasoning', uiText(en, '单独推理费用', 'Separate reasoning')]]
      const field = ([key, title]) => el(RateField, { key, value, field: key, title, label: label + ' · ' + title, locale, currency: value.currency, priceEditor, t, onChange })
      const tiers = [['base', uiText(en, '基础价', 'Base')], ...(['peak', 'offPeak'].filter(tier => ['deepseek-peak', 'utc-peak'].includes(value.billingMode) && value[tier]).map(tier => [tier, tier === 'peak' ? (uiText(en, '峰价', 'Peak')) : (uiText(en, '谷价', 'Off-peak'))])), ...(value.longContext ? [['longContext', uiText(en, '长上下文', 'Long context')]] : [])]
      return el('fieldset', { className: 'cm-custom-price', 'aria-label': label + (uiText(en, ' · 自定义价格', ' · Custom price')) },
        el('legend', null, uiText(en, '自定义价格 · 每百万 Token', 'Custom price · per 1M tokens')),
        templates.length ? el('div', { className: 'cm-field' },
          el('span', null, uiText(en, '以现有模型为模板', 'Use an existing model as a template')),
          el(SearchPriceSelect, {
            value: template?.key ?? '', options: templates, label: uiText(en, '价格模板', 'Price template'),
            placeholder: uiText(en, '选择已配置自定义价格的模型', 'Select a custom price'), locale,
            onChange: key => {
              const source = templates.find(option => option.value === key)
              const price = source && structuredClone(source.price)
              if (price && (price.peak || price.offPeak) && (!price.billingMode || price.billingMode === 'flat')) price.billingMode = 'deepseek-peak'
              setTemplate(price ? { key, price } : null)
            },
          }),
          template ? el('div', { className: 'cm-buttons' },
            el('button', { type: 'button', className: 'cm-btn small', onClick: saveTemplate }, uiText(en, '保存复制的价格', 'Save copied price')),
            el('button', { type: 'button', className: 'cm-btn small', onClick: () => setTemplate(null) }, uiText(en, '取消', 'Cancel'))) : null) : null,
        el('div', { className: 'cm-custom-head' }, el('span', null, uiText(en, '仅用于此渠道的这个模型', 'Only this channel and model')),
          el('label', null, uiText(en, '币种', 'Currency'), el('select', { className: 'cm-input', value: value.currency, onChange: event => onChange({ ...value, currency: event.target.value }) },
            el('option', { value: 'USD' }, uiText(en, 'USD · 美元', 'USD · US dollar')), el('option', { value: 'CNY' }, uiText(en, 'CNY · 人民币', 'CNY · Yuan'))))),
        el(Fragment, { key: quoteKey },
          el(TierMultiplier, { value, tier: 'base', title: label + (uiText(en, ' · 基础价', ' · Base')), locale, priceEditor, onChange }),
          el('div', { className: 'cm-custom-grid' }, ...fields.slice(0, 3).map(field)),
          el(PeakPriceEditor, { value, onChange, locale, t, priceEditor, label, defaults: [{ start: 1, end: 4 }, { start: 6, end: 10 }] })),
        el('div', { className: 'cm-custom-effective', role: 'status' },
          el('div', { className: 'cm-effective-heading' }, el('span', null, uiText(en, '实际单价', 'Effective prices')), el('small', null, uiText(en, '单价 × 倍率 / 百万 Token', 'Price × multiplier / 1M tokens'))),
          ...tiers.map(([tier, title]) => el('div', { key: tier, className: 'cm-effective-tier', 'data-effective-tier': tier }, tiers.length > 1 ? el('span', null, title) : null,
            el('div', { className: 'cm-effective-grid' }, ...fields.slice(0, 3).map(([key, title]) => {
              const rate = rawRate(tier === 'base' ? value : value[tier], key) * priceFactor(value, tier + '.' + key)
              return el('div', { key }, el('span', null, title), el('strong', null, formatRate(rate, value.currency, en)))
            }))))),
        el('details', { className: 'cm-custom-more' }, el('summary', null, uiText(en, '更多计费项', 'More billing fields')),
          el(Fragment, { key: quoteKey },
            el('div', { className: 'cm-custom-grid' }, ...fields.slice(3).map(field)),
            el(LongContextEditor, { value, label, locale, onChange, t, priceEditor, fields })),
          el('p', { className: 'cm-hint' }, uiText(en, '推理已包含在输出中时无需另填。缓存写入留空则使用缓存读取价格。', 'Leave reasoning blank when it is included in output. Leave cache write blank to use the cached input rate.'))),
        el('p', { className: 'cm-hint' }, template
          ? (uiText(en, '可继续调整复制的数值，保存后应用到当前模型。', 'Edit the copied values, then save to apply them to this model.'))
          : (uiText(en, '回车或离开输入框后保存；切换价格来源会保留已填的自定义价格。', 'Enter or leave a field to save. Switching the price source keeps your custom values.'))))
    }

    function RateSummary({ entry, currency, priceEditor, locale, local = false }) {
      const en = uiMode(locale), current = entry ? (priceEditor?.priceAt?.(entry) ?? entry) : null
      const fields = [['cacheMiss', 'input', uiText(en, '输入', 'Input')], ['cacheHit', 'cachedInput', uiText(en, '缓存读取', 'Cached input')], ['output', 'output', uiText(en, '输出', 'Output')]]
      return el('span', { className: 'cm-rate-summary' }, ...fields.map(([key, alias, label]) => {
        const raw = local ? 0 : current?.unpriced ? null : current?.[key] ?? current?.[alias]
        const rate = raw == null ? null : raw * (priceEditor?.priceFactor?.(current ?? {}, 'base.' + key) ?? 1)
        return el('span', { key, className: 'cm-rate-item' }, el('span', null, label), el('strong', null, rate === null ? '—' : formatRate(rate, currency, en)))
      }))
    }

    function OurFreeModelSettings({ state, draft, setDraft, locale }) {
      if (state.ourFreeModel?.enabled !== true) return null
      const en = uiMode(locale), overrides = draft?.priceOverrides ?? state.config.priceOverrides ?? {}
      const keys = ['our-free-model:*', 'our-free-model-region:*']
      const free = keys.every(key => overrides[key] === '__free__')
      return el('section', { className: 'cm-free-model', 'aria-label': 'dsh-our-free-model' },
        el('label', { className: 'cm-check' }, el('input', { type: 'checkbox', role: 'switch', checked: free, onChange: event => {
          if (!draft) return
          const next = { ...overrides }
          for (const key of keys) { if (event.target.checked) next[key] = '__free__'; else if (next[key] === '__free__') delete next[key] }
          setDraft({ ...draft, priceOverrides: next })
        } }), el('span', null, uiText(en, 'dsh-our-free-model 调用按免费计算', 'Count dsh-our-free-model calls as free'))),
        el('p', { className: 'cm-hint' }, uiText(en, '仅此插件后续调用记为免费，Token 照常统计；历史费用和其他渠道不变。', 'Future calls through this plugin cost 0; tokens are still counted. Historical costs and other providers stay unchanged.')))
    }

    function ChannelMultiplier({ label, entry, en, apply }) {
      const input = useRef(null)
      const [edit, setEdit] = useState(null)
      const [saved, setSaved] = useState(false)
      const current = entry?.multiplier ?? 1
      const mixed = entry?.separateMultipliers && Object.values(entry.multipliers ?? {}).some(value => value !== current)
      const value = edit ?? (mixed ? '' : String(current))
      const factor = Number(value)
      const invalid = value.trim() !== '' && (!Number.isFinite(factor) || factor < 0 ||
        [entry, ...(entry?.rateHistory ?? [])].some(row => [row, row?.peak, row?.offPeak, row?.legacyBase, row?.longContext]
          .some(tier => rateFields.some(field => !Number.isFinite((rawRate(tier, field) ?? 0) * factor)))))
      const ready = value.trim() !== '' && !invalid && (mixed || factor !== current)
      const confirm = () => {
        if (!ready) return
        apply(factor)
        setEdit(null)
        setSaved(true)
      }
      useLayoutEffect(() => {
        input.current?.scrollIntoView?.({ block: 'center', inline: 'nearest' })
        input.current?.focus({ preventScroll: true })
        input.current?.select()
      }, [label])
      return el('div', { className: 'cm-channel-factor' },
        el('div', { className: 'cm-channel-rate' },
          el('label', null, uiText(en, 'API 倍率', 'API multiplier'), el('span', { 'aria-hidden': true }, '×'),
            el('input', { ref: input, type: 'number', min: 0, step: 'any', className: 'cm-input cm-factor-input', value,
              placeholder: uiText(en, '各项不同', 'Mixed'), 'aria-label': label + (uiText(en, ' · API 倍率', ' · API multiplier')), 'aria-invalid': invalid,
              onChange: event => { setEdit(event.target.value); setSaved(false) },
              onKeyDown: event => {
                if (event.key === 'Enter') { event.preventDefault(); confirm() }
                if (event.key === 'Escape') { event.stopPropagation(); setEdit(null) }
              } })),
          el('button', { type: 'button', className: 'cm-btn small', disabled: !ready, onClick: confirm },
            saved && !ready ? (uiText(en, '已应用', 'Applied')) : (uiText(en, '应用倍率', 'Apply')))),
        el('span', { className: 'cm-hint', role: 'status' }, invalid ? (uiText(en, '请输入有效的非负倍率。', 'Enter a valid non-negative multiplier.'))
          : mixed ? (uiText(en, '应用后会替换此模型各项单价和时段的独立倍率。', 'Applying one multiplier replaces separate rate and tier multipliers for this model.'))
          : (uiText(en, '仅调整此渠道下该模型的全部单价，包含峰谷时段。5 折填 0.5。', 'Applies to all rates for this model on this channel only. Use 0.5 for half price.'))))
    }

    // Only the expanded price-table editor needs the full reference catalog.
    function ReferencePriceSelect({ models, providers, defaultLabel, ...props }) {
      const options = useMemo(() => [
        { value: 'deepseek:__default__', label: defaultLabel },
        // DeepSeek 目标必须带 'deepseek:' 前缀存储(issue #56):裸名会被按
        // 「同渠道换名」解析,跨渠道映射(如 cephalon:x → deepseek-v4-flash)查无此价。
        ...Object.keys(models ?? {}).map(id => ({ value: 'deepseek:' + id, label: 'DeepSeek · ' + id })),
        ...Object.entries(providers ?? {}).flatMap(([p, table]) =>
          Object.keys(table?.models ?? {}).map(id => ({ value: p + ':' + id, label: p + ' · ' + id }))),
      ], [models, providers, defaultLabel])
      return el(SearchPriceSelect, { ...props, options })
    }

    function Matching({ state, draft, setDraft, t, locale, resolveClientPrice, prettyProviderKey, setField, priceEditor, priceTarget, setPriceTarget }) {
      const [query, setQuery] = useState(''), [limit, setLimit] = useState(24)
      const [expanded, setExpanded] = useState(null), [sourceModes, setSourceModes] = useState({})
      const rowNodes = useRef(new Map()), customTarget = useRef(null)
      const en = uiMode(locale)
      const config = state.config
          const overrides = draft?.priceOverrides ?? config.priceOverrides ?? {}
          const dismissed = draft?.priceMatchDismissed ?? config.priceMatchDismissed ?? []
          const pricesNow = draft?.prices ?? config.prices
          const templates = useMemo(() => Object.entries(pricesNow.custom ?? {})
            .filter(([, price]) => price && !price.unpriced)
            .map(([value, price]) => ({ value, label: prettyProviderKey(value), price }))
            .sort((a, b) => a.label.localeCompare(b.label)), [pricesNow.custom, prettyProviderKey])
          const statistics = draft?.modelStatistics ?? config.modelStatistics ?? {}
          const statisticScopes = [['today', '今日费用', 'Today'], ['summary', '月度与累计', 'Monthly / all-time'], ['budget', '预算', 'Budget']]
          const byProvider = useMemo(() => ({ ...state.total?.byProviderModel, ...state.month?.byProviderModel, ...state.today?.byProviderModel,
            ...Object.fromEntries(Object.keys(statistics).map(key => [key, null])) }), [state.total?.byProviderModel, state.month?.byProviderModel, state.today?.byProviderModel, statistics])
          // Price-source changes never move a model between parent sections or remount its editor.
          const availability = state.modelDirectory
          const rows = useMemo(() => {
            const keys = new Set([...Object.keys(byProvider), ...Object.keys(overrides)])
            const providers = Array.isArray(availability?.providers) ? new Set(availability.providers) : null
            const missing = new Set(availability?.missingModels)
            const hidden = new Set(dismissed)
            const result = []
            for (const key of [...keys].sort()) {
              if (key === 'our-free-model:*' || key === 'our-free-model-region:*') continue
              const provider = key.slice(0, key.indexOf(':'))
              const listed = !providers || (providers.has(provider) && !missing.has(key))
              const statisticsOnly = webRequests.has(key) || !listed || hidden.has(key)
              // Native search records the response model under deepseek-official,
              // independently of the host's chat model and provider directory.
              if (statisticsOnly && (provider !== 'deepseek-official' || !Object.hasOwn(byProvider, key))) continue
              result.push({ key, statisticsOnly })
            }
            return result
          }, [byProvider, overrides, dismissed, availability])
          useLayoutEffect(() => {
            const target = rowNodes.current.get(priceTarget)
            if (!target || target.querySelector('.cm-channel-factor')) return
            target.scrollIntoView?.({ block: 'center', inline: 'nearest' })
            target.querySelector('.cm-model-edit')?.focus({ preventScroll: true })
          }, [priceTarget])
          useLayoutEffect(() => {
            const editor = rowNodes.current.get(customTarget.current)?.querySelector('.cm-custom-price')
            if (!editor) return
            customTarget.current = null
            editor.scrollIntoView({ block: 'start', inline: 'nearest' })
            editor.querySelector('input')?.focus({ preventScroll: true })
          }, [pricesNow, sourceModes])
          const setOverride = (key, value, multiplier) => {
            if (draft === null) return
            const next = { ...(draft.priceOverrides ?? {}) }
            if (value === '') delete next[key]
            else next[key] = value
            if (value === '__custom__' && (!pricesNow.custom?.[key] || multiplier !== undefined)) {
              const split = key.indexOf(':'), resolved = resolveClientPrice(key.slice(0, split), key.slice(split + 1), { ...config, ...draft })
              const entry = resolved.entry ?? {}, custom = { ...entry, currency: resolved.currency ?? 'USD', billingMode: entry.billingMode === 'utc-peak' ? 'utc-peak' : resolved.billingMode ?? 'flat', ...priceEditor?.priceMultiplierSettings(entry),
                cacheMiss: entry.cacheMiss ?? entry.input ?? 0, cacheHit: entry.cacheHit ?? entry.cachedInput ?? entry.cacheMiss ?? entry.input ?? 0, output: entry.output ?? 0,
                ...(entry.cacheWrite !== undefined ? { cacheWrite: entry.cacheWrite } : {}), ...(entry.reasoning !== undefined ? { reasoning: entry.reasoning } : {}) }
              delete custom.unpriced
              if (multiplier !== undefined) {
                // Overlay the original unit prices once. Never mutate a shared catalog entry.
                custom.multiplier = multiplier
                delete custom.separateMultipliers
                delete custom.multipliers
              }
              setDraft({ ...draft, priceOverrides: next, prices: { ...pricesNow, custom: { ...pricesNow.custom, [key]: custom } } })
            } else setDraft({ ...draft, priceOverrides: next })
          }
          const dismissMatch = key => {
            if (draft === null) return
            const next = { ...(draft.priceOverrides ?? {}) }
            delete next[key]
            setDraft({ ...draft, priceOverrides: next, priceMatchDismissed: [...new Set([...dismissed, key])] })
          }
          const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
          const matched = rows.filter(({ key }) => words.every(word =>
            [key, prettyProviderKey(key), ...(webRequests.get(key) ?? [])].join(' ').toLowerCase().includes(word)))
          const total = matched.length
          const visible = matched.slice(0, limit)
          const countLabel = matched.some(({ key }) => webRequests.has(key))
            ? (total + uiText(en, ' 项', ' entries'))
            : (total + uiText(en, ' 个模型', ' models'))
          const statisticsControls = (key, label) => {
            const included = statisticScopes.filter(([scope]) => statistics[key]?.[scope] !== false)
            const setStatistics = (scope, checked) => {
              if (!draft) return
              const next = { ...statistics, [key]: { today: true, summary: true, budget: true, ...statistics[key], [scope]: checked } }
              if (Object.values(next[key]).every(Boolean)) delete next[key]
              setDraft({ ...draft, modelStatistics: next })
            }
            return el('details', { className: 'cm-model-statistics', 'data-model-statistics': key },
              el('summary', null, uiText(en, '计入统计', 'Include in statistics'), included.length === 3 ? null : el('span', { className: 'cm-note' }, included.map(([, zh, english]) => uiText(en, zh, english)).join(' · ') || (uiText(en, '均不计入', 'None')))),
              el('div', { className: 'cm-model-statistics-options' }, ...statisticScopes.map(([scope, zh, english]) => el('label', { key: scope, className: 'cm-check' },
                el('input', { type: 'checkbox', checked: statistics[key]?.[scope] !== false, 'aria-label': label + ' · ' + (uiText(en, zh, english)), onChange: event => setStatistics(scope, event.target.checked) }), uiText(en, zh, english)))))
          }
          const row = ({ key, statisticsOnly }) => {
            if (statisticsOnly) {
              const request = webRequests.get(key)
              const badge = request ? request[en ? 1 : 0] + (uiText(en, ' · 按次记录', ' · Per request')) : (uiText(en, '仅设置统计范围', 'Statistics only'))
              return el('div', { key, className: 'cm-match-row', 'data-model-key': key },
                el('div', { className: 'cm-model-identity' },
                  el('strong', null, key.slice(key.indexOf(':') + 1)),
                  el('span', { className: 'cm-model-meta' },
                    el('span', { className: 'cm-model-provider' }, 'deepseek-official'),
                    el('span', { className: 'cm-model-badge' }, badge))),
                statisticsControls(key, key))
            }
            const label = prettyProviderKey(key), split = label.indexOf(':'), source = overrides[key]
            const open = expanded === key, mode = sourceModes[key] ?? (source === '__custom__' ? 'custom' : source === '__local__' ? 'local' : source ? 'catalog' : 'auto')
            const sep = key.indexOf(':'), resolved = resolveClientPrice(sep > 0 ? key.slice(0, sep) : 'deepseek', sep > 0 ? key.slice(sep + 1) : key, { ...config, ...draft })
            const automatic = !source && resolved.matched === true
            const choose = next => {
              if (next === 'custom') customTarget.current = key
              setSourceModes({ ...sourceModes, [key]: next })
              if (next !== 'catalog') setOverride(key, next === 'custom' ? '__custom__' : next === 'local' ? '__local__' : '')
            }
            const badge = automatic ? (uiText(en, '自动匹配', 'Automatic')) : source === '__custom__' ? (uiText(en, '自定义价格', 'Custom price')) : source === '__local__' ? (uiText(en, '本地 · 零费用', 'Local · free')) : source ? (uiText(en, '指定价格表', 'Price table')) : (uiText(en, '待设置价格', 'Needs a price'))
            return el('div', { key, className: 'cm-match-row', 'data-model-key': key, 'data-open': open,
              ref: node => { if (node) rowNodes.current.set(key, node); else rowNodes.current.delete(key) } },
              el('div', { className: 'cm-model-head' },
                el('div', { className: 'cm-model-identity', title: label }, el('strong', null, split > 0 ? label.slice(split + 1) : label),
                  el('span', { className: 'cm-model-meta' }, el('span', { className: 'cm-model-provider' }, split > 0 ? label.slice(0, split) : 'DeepSeek'),
                    el('span', { className: 'cm-model-badge' + (!automatic && !source ? ' needs-price' : '') }, badge))),
                el('div', { className: 'cm-model-current', title: uiText(en, '每百万 Token 实际单价，已含倍率', 'Effective rates per 1M tokens, including multipliers') },
                  el(RateSummary, { entry: resolved.entry, currency: resolved.currency, priceEditor, locale, local: source === '__local__' })),
                el('button', { type: 'button', className: 'cm-btn small cm-model-edit', 'aria-expanded': open, 'aria-label': label + (uiText(en, ' · 设置价格', ' · Set price')), onClick: () => setExpanded(open ? null : key) }, open ? (uiText(en, '收起', 'Collapse')) : (uiText(en, '设置价格', 'Set price')))),
              priceTarget === key && (resolved.priced && resolved.entry && !resolved.local && !zeroCustomPrice(resolved.entry)
                ? el(ChannelMultiplier, { key, label: key, entry: resolved.entry, en, apply: multiplier => {
                    setSourceModes({ ...sourceModes, [key]: 'custom' })
                    setOverride(key, '__custom__', multiplier)
                  } })
                : el('p', { className: 'cm-note' }, uiText(en, '请先为该模型设置非零单价，再应用倍率。', 'Set a non-zero price for this model before applying a multiplier.'))),
              statisticsControls(key, label),
              open ? el('div', { className: 'cm-model-editor' },
                el('div', { className: 'cm-source-choices', role: 'group', 'aria-label': uiText(en, '价格来源', 'Price source') },
                  ...[['auto', '自动匹配', 'Automatic'], ['catalog', '价格表', 'Price table'], ['custom', '自定义', 'Custom'], ['local', '本地', 'Local']].map(([id, zh, english]) => el('button', { key: id, type: 'button', className: 'cm-source-choice' + (mode === id ? ' active' : ''), 'aria-pressed': mode === id, onClick: () => choose(id) }, uiText(en, zh, english)))),
                mode === 'catalog' ? el('div', { className: 'cm-model-source' },
                  el('span', null, uiText(en, '选择参考模型', 'Select a reference model')),
                  el(ReferencePriceSelect, { models: pricesNow.models, providers: pricesNow.providers, defaultLabel: t('overrideTargetDefault'),
                    value: source && !source.startsWith('__') ? source : '', placeholder: uiText(en, '选择价格表条目', 'Choose a price table entry'), label, locale, onChange: value => { if (value) setOverride(key, value); else choose('auto') } }),
                  !source || source.startsWith('__') ? el('p', { className: 'cm-note' }, uiText(en, '选定条目后生效，选择前仍使用原价格。', 'Current pricing stays in effect until you choose an entry.')) : null) : null,
                mode === 'custom' && source === '__custom__' && pricesNow.custom?.[key] ? el(CustomPriceEditor, { value: pricesNow.custom[key], label, locale, t, priceEditor, templates: templates.filter(template => template.value !== key),
                  onChange: entry => setDraft({ ...draft, prices: { ...pricesNow, custom: { ...pricesNow.custom, [key]: entry } } }) }) : null,
                mode === 'custom' && source === '__custom__' && zeroCustomPrice(pricesNow.custom?.[key])
                  ? el('p', { className: 'cm-source-explanation' }, uiText(en, '自定义单价均为 0。调用只统计用量，费用为 0。如需计费，请填写单价。', 'Custom rates are all zero. Calls count toward usage at no charge. Edit the rates if this is unintended.')) : null,
                mode === 'auto' ? el('p', { className: 'cm-source-explanation' }, resolved.matched ? (uiText(en, '已自动匹配参考价格，后续调用按该价格计费。', 'The model uses its automatically matched reference price.')) : (uiText(en, '尚未命中参考价格，可选择价格表条目或填写自定义价格。', 'No exact price found. Choose a table entry or enter a custom quote.'))) : null,
                mode === 'local' ? el('p', { className: 'cm-source-explanation' }, uiText(en, '保留 Token 统计，后续调用的 API 费用记为 0。', 'Tokens are tracked; new calls have zero API cost.')) : null,
                automatic ? null : el('button', { type: 'button', className: 'cm-model-dismiss', title: t('removePriceMatchHint'), onClick: () => dismissMatch(key) }, t('overrideRemove'))) : null)
          }
          if (priceTarget) return el('div', { className: 'cm-model-matching' },
            el('div', { className: 'cm-model-toolbar' },
              el('strong', null, uiText(en, '渠道模型定价', 'Channel pricing')),
              el('button', { type: 'button', className: 'cm-btn small', onClick: () => { setExpanded(null); setPriceTarget(null) } }, uiText(en, '查看全部模型', 'All models'))),
            el('div', { className: 'cm-model-list' }, row({ key: priceTarget })))
          return el('div', { className: 'cm-model-matching' },
            el(OurFreeModelSettings, { state, draft, setDraft, locale }),
            el('div', { className: 'cm-model-toolbar' },
              el('input', { type: 'search', className: 'cm-input', value: query, placeholder: uiText(en, '查找模型或渠道…', 'Find a model or channel…'), 'aria-label': uiText(en, '查找已用模型', 'Find configured models'), onChange: event => { setQuery(event.target.value); setLimit(24) }, onKeyDown: event => { if (event.key === 'Escape') { setQuery(''); setLimit(24); event.stopPropagation() } } }),
              el('span', { className: 'cm-note', role: 'status' }, countLabel)),
            visible.length ? el('div', { className: 'cm-model-list' },
              visible.some(item => !item.statisticsOnly) && el('div', { className: 'cm-model-columns', 'aria-hidden': true }, el('span', null, uiText(en, '模型 / 渠道', 'Model / channel')),
                el('span', { className: 'cm-rate-summary' }, ...[uiText(en, '输入', 'Input'), uiText(en, '缓存读取', 'Cached input'), uiText(en, '输出', 'Output')].map(label => el('span', { key: label }, label))),
                el('span', { title: uiText(en, '每百万 Token', 'Per 1M tokens') }, '/ 1M tok')),
              ...visible.map(row)) : null,
            total === 0 ? el('p', { className: 'cm-pricing-empty' }, query ? (uiText(en, '没有找到模型，试试其他关键词。', 'No models found. Try another keyword.')) : (uiText(en, '调用过的模型会显示在这里，之后可按渠道设置价格。', 'Models appear here after their first call.'))) : null,
            total > limit ? el('button', { type: 'button', className: 'cm-btn', onClick: () => setLimit(n => n + 24) }, uiText(en, '显示更多 · 还有 ', 'Show more · ') + (total - limit) + uiText(en, ' 个', ' remaining')) : null,
            dismissed.length > 0 ? el('button', { type: 'button', className: 'cm-btn small', onClick: () => setField('priceMatchDismissed', []) }, t('restorePriceMatches', { count: dismissed.length })) : null,
            el('details', { className: 'cm-pricing-rules' }, el('summary', null, uiText(en, '自动匹配规则', 'Automatic matching rules')),
              el('label', { className: 'cm-field' }, el('span', null, t('priceMatchLabel')), el('select', { className: 'cm-input', value: draft?.priceMatch === 'exact' ? 'exact' : 'auto', onChange: event => setField('priceMatch', event.target.value) }, el('option', { value: 'auto' }, t('priceMatchAuto')), el('option', { value: 'exact' }, t('priceMatchExact')))),
              el('p', { className: 'cm-note' }, t('priceMatchNote'))))
    }

    function Chevron({ open, className }) {
      return el('svg', { className: 'cm-pricing-chevron ' + className + (open ? ' is-open' : ''), width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, el('path', { d: 'm9 5 7 7-7 7' }))
    }

    function PriceInput({ value, entry, factor, emptyMode, placeholder, label, title, t, onCommit, plain = false }) {
      const formatted = value == null ? '' : String(value) + (!plain && (entry.multiplier !== undefined || entry.separateMultipliers) ? ' × ' + factor : '')
      const [text, setText] = useState(formatted), [invalid, setInvalid] = useState(false)
      const dirty = useRef(false)
      useEffect(() => { if (!dirty.current) setText(formatted) }, [formatted])
      const commit = () => {
        if (!dirty.current) return
        const parts = text.trim().split(/\s*[×*xX]\s*/)
        const number = /^[+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
        if (text.trim() === '') {
          dirty.current = false; setInvalid(false)
          if (emptyMode === 'clear') onCommit(null)
          else setText(formatted)
          return
        }
        if (parts.length > 2 || !parts.every(part => number.test(part) && Number.isFinite(Number(part)))
          || !Number.isFinite(Number(parts[0]) * (parts.length === 2 ? Number(parts[1]) : factor))) { setInvalid(true); return }
        dirty.current = false; setInvalid(false)
        setText(String(Number(parts[0])) + (!plain && (entry.multiplier !== undefined || entry.separateMultipliers || parts.length === 2) ? ' × ' + (parts.length === 2 ? Number(parts[1]) : factor) : ''))
        onCommit(Number(parts[0]), parts.length === 2 ? Number(parts[1]) : undefined)
      }
      return el('input', { className: 'cm-input narrow', type: 'text', value: text,
        placeholder, 'aria-label': label, 'aria-invalid': invalid,
        title: invalid ? t('priceMultiplyInvalid') : [title, plain ? '' : t(entry.separateMultipliers ? 'priceMultiplySingle' : 'priceMultiplyAll'), value == null ? '' : '= ' + Number((value * factor).toPrecision(12))].filter(Boolean).join(' · '),
        onChange: event => { dirty.current = true; setText(event.target.value); setInvalid(false) }, onBlur: commit,
        onKeyDown: event => {
          if (event.key === 'Enter') { event.preventDefault(); commit() }
          if (event.key === 'Escape') { event.stopPropagation(); dirty.current = false; setInvalid(false); setText(formatted) }
        } })
    }
    function setPriceFactor(entry, path, factor) {
      if (factor !== undefined) {
        if (entry.separateMultipliers) entry.multipliers = { ...entry.multipliers, [path]: factor }
        else entry.multiplier = factor
      }
    }
    function priceInput(priceEditor, entry, tier, path, field, label, t, commit, fallback = 0) {
      const write = field === 'cacheWrite'
      const value = tier?.[field] ?? (field === 'cacheMiss' ? tier?.input : field === 'cacheHit' ? tier?.cachedInput : undefined) ?? null
      const fieldLabel = t({ cacheHit: 'flatCached', cacheMiss: 'flatInput', cacheWrite: 'flatCacheWrite', output: 'flatOutput' }[field])
      return el('label', { className: 'cm-price-cell' }, el('span', { className: 'cm-price-cell-label' }, fieldLabel), el(PriceInput, { entry, value, path: path + '.' + field, factor: priceEditor.priceFactor(entry, path + '.' + field), t,
        emptyMode: write || (path !== 'base' && !path.startsWith('cny')) ? 'clear' : 'ignore',
        placeholder: write ? String(tier?.cacheHit ?? tier?.cachedInput ?? tier?.cacheMiss ?? tier?.input ?? fallback) : undefined,
        label: label + ' · ' + fieldLabel,
        title: write ? t('cacheWriteFallback') : undefined, onCommit: commit }))
    }
    function multiplierOptions(entry, t, onChange) {
      return el('div', { className: 'cm-price-multiplier' },
        el('label', null, el('input', { type: 'checkbox', checked: entry.separateMultipliers === true, onChange: event => onChange(event.target.checked) }), t('priceMultiplySeparate')),
        el('span', { title: t(entry.separateMultipliers ? 'priceMultiplySingle' : 'priceMultiplyAll') }, t('priceMultiplyHint')))
    }

    function editablePrice(raw, priceAt, now = Date.now()) {
      const next = { ...priceAt(raw, now) }
      if (Array.isArray(raw.rateHistory)) {
        const past = raw.rateHistory.filter(period => Date.parse(period.before) <= now)
        if (past.length > 0) next.rateHistory = past
        else delete next.rateHistory
      }
      return next
    }

    function PriceCard(props) {
      const { modelId, entry: rawEntry, isDefault, draft, setDraft, t, priceEditor } = props
      const { priceAt, normalizeClientTier } = priceEditor
      const entry = priceAt(rawEntry)
      const write = next => {
        const prices = isDefault ? { ...draft.prices, default: next }
          : { ...draft.prices, models: { ...draft.prices.models, [modelId]: next } }
        setDraft({ ...draft, prices })
      }
      const setTier = (tierKey, field, value, factor) => {
        const raw = isDefault ? draft.prices.default : draft.prices.models[modelId]
        const next = editablePrice(raw ?? { cacheHit: 0, cacheMiss: 0, output: 0 }, priceAt)
        const tier = tierKey === 'base' ? next : { ...(next[tierKey] ?? (value === null ? {} : normalizeClientTier(next))) }
        // 可选写入价清空后恢复读取价；显式 0 保留。基础价其余三项忽略清空。
        if (value === null) delete tier[field]
        else tier[field] = Math.max(0, value)
        if (tierKey !== 'base') {
          if (Object.keys(tier).length) next[tierKey] = tier
          else delete next[tierKey]
        }
        setPriceFactor(next, tierKey + '.' + field, factor)
        write(next)
      }
      const remove = () => {
        const models = { ...draft.prices.models }
        delete models[modelId]
        setDraft({ ...draft, prices: { ...draft.prices, models } })
      }
      const tierRow = (label, tierKey) => {
        const tier = tierKey === 'base' ? entry : entry[tierKey] ?? null
        return el('div', { className: 'cm-price-row', key: tierKey },
          el('span', null, label),
          ...['cacheMiss', 'cacheHit', 'cacheWrite', 'output'].map(field => el(Fragment, { key: field },
            priceInput(priceEditor, entry, tier, tierKey, field, label, t, (v, factor) => setTier(tierKey, field, v, factor), entry.cacheHit))))
      }
      return el('div', { className: 'cm-price-card' },
        el('div', { className: 'cm-price-head' },
          el('span', { className: 'cm-price-name' }, modelId),
          el('span', { className: 'cm-price-unit' }, draft.prices.currency ?? 'USD'),
          el(Fragment, null,
            entry?.legacy === true ? el('span', { className: 'cm-price-legacy' }, t('legacyModel')) : null,
            isDefault ? el('span', { className: 'cm-price-legacy' }, t('defaultFallback')) : null,
            isDefault ? null : el('button', { className: 'cm-btn small danger', onClick: remove }, t('remove')))),
        // 与第三方价格卡一样，分别编辑输入、缓存读写与输出。
        el('div', { className: 'cm-price-row cm-price-columns' },
          el('span', null, ''),
          el('span', null, t('flatInput')), el('span', null, t('flatCached')), el('span', null, t('flatCacheWrite')), el('span', null, t('flatOutput'))),
        tierRow(t('tierBase'), 'base'),
        tierRow(t('tierOffPeak'), 'offPeak'),
        tierRow(t('tierPeak'), 'peak'),
        multiplierOptions(entry, t, separate => write({ ...rawEntry, separateMultipliers: separate, multipliers: {} })),
        Array.isArray(rawEntry?.rateHistory) && rawEntry.rateHistory.length > 0
          ? el('p', { className: 'cm-note' }, t('datedPriceNote')) : null)
    }

    // ── 厂商展示名(价格表分组标题用) ────────────────────────────────────

    const CATALOG_VENDOR_LABELS = {
      deepseek: 'DeepSeek', stepfun: 'StepFun', openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google Gemini',
      moonshot: 'Moonshot (Kimi)', 'z-ai': 'Z.ai / 智谱', xai: 'xAI', alibaba: '阿里云百炼',
      minimax: 'MiniMax', tencent: '腾讯混元', xiaomi: '小米', upstage: 'Upstage', nvidia: 'NVIDIA', mistral: 'Mistral',
      meta: 'Meta', meituan: '美团 LongCat', 'opencode-go': 'OpenCode Go', tokenriver: 'TokenRiver · 词元之河',
    }

    /** 已挂载的第三方模型价格卡(与 DeepSeek 卡片同区展示,可编辑/取消挂载)。
     *  OpenRouter 条目若价格已偏离同步基线,标注「已自定义」并提供交回自动同步的入口。
     *  锁定判定由宿主下发(state.priceLockIds,与刷新跳过覆盖同源),前端不自行推断。 */
    function ProviderPriceCard(props) {
      const { provider, modelId, entry: rawEntry, draft, setDraft, t, api, lockedIds, releaseDisabled, priceEditor, locale } = props
      const entry = priceEditor.priceAt(rawEntry)
      const baseCurrency = rawEntry.currency ?? 'USD'
      const locked = Array.isArray(lockedIds) && lockedIds.includes(modelId)
      const [releasing, setReleasing] = useState(false), [lockError, setLockError] = useState('')
      const releaseLock = async () => {
        if (releasing || releaseDisabled) return
        setReleasing(true); setLockError('')
        try { await api.releasePriceLock(modelId) }
        catch (error) { setLockError(String(error.message ?? error)) }
        finally { setReleasing(false) }
      }
      const writeModels = models => {
        const providers = { ...(draft.prices.providers ?? {}) }
        const table = providers[provider] ?? {}
        providers[provider] = { ...table, models }
        setDraft({ ...draft, prices: { ...draft.prices, providers } })
      }
      const setNum = (field, value, factor) => {
        if (draft === null) return
        const models = { ...((draft.prices.providers ?? {})[provider]?.models ?? {}) }
        models[modelId] = { ...editablePrice(models[modelId], priceEditor.priceAt), [field]: Math.max(0, value) }
        if (value === null) delete models[modelId][field]
        // Canonical aliases may be present in imported price tables.
        if (field === 'input') delete models[modelId].cacheMiss
        if (field === 'cachedInput') { delete models[modelId].cacheHit; delete models[modelId].cacheRead }
        setPriceFactor(models[modelId], 'base.' + ({ input: 'cacheMiss', cachedInput: 'cacheHit' }[field] ?? field), factor)
        writeModels(models)
      }
      const setCny = (tier, field, value, factor) => {
        if (draft === null) return
        const models = { ...((draft.prices.providers ?? {})[provider]?.models ?? {}) }
        const current = models[modelId] ?? {}
        const cny = editablePrice(current.cny, priceEditor.priceAt)
        const row = tier ? { ...cny[tier] } : cny
        if (value === null) delete row[field]
        else row[field] = Math.max(0, value)
        if (tier) cny[tier] = row
        models[modelId] = { ...current, cny }
        setPriceFactor(models[modelId], (tier ? 'cny.' + tier : 'cny') + '.' + field, factor)
        writeModels(models)
      }
      const remove = () => {
        if (draft === null) return
        const models = { ...((draft.prices.providers ?? {})[provider]?.models ?? {}) }
        delete models[modelId]
        writeModels(models)
      }
      return el('div', { className: 'cm-price-card' },
        el('div', { className: 'cm-price-head' },
          el('span', { className: 'cm-price-name' }, modelId),
          el('span', { className: 'cm-price-unit' }, entry.cny ? 'USD / CNY' : baseCurrency),
          el(Fragment, null,
            entry?.unpriced === true ? el('span', { className: 'cm-price-legacy' }, t('catalogUnpriced')) : null,
            locked ? el('span', { className: 'cm-price-locked', title: t('priceLockHint') }, t('priceLockBadge')) : null,
            locked && typeof api?.releasePriceLock === 'function'
              ? el('button', { className: 'cm-btn small', disabled: releasing || releaseDisabled, onClick: releaseLock }, t('priceLockRelease'))
              : null,
            el('button', { className: 'cm-btn small danger', onClick: remove }, t('unmountBtn')))),
        lockError ? el('p', { className: 'cm-err', role: 'alert' }, lockError) : null,
        entry?.notes ? el('p', { className: 'cm-note', style: { overflowWrap: 'anywhere' } }, entry.notes) : null,
        provider === 'tokenriver' && modelId === 'deepseek-v4.1-flash-1214' && entry.providerOnly
          && entry.sourceUrl === 'https://github.com/Han-1413141/dsh-cost-meter/issues/746' && !entry.unpriced && !entry.separateMultipliers
          ? el('div', { className: 'cm-source-choices', role: 'group', style: { gridTemplateColumns: 'repeat(2,minmax(0,1fr))' },
            'aria-label': uiText(locale, 'TokenRiver 折扣', 'TokenRiver rate') },
            ...[[0.35, '零售 3.5 折', 'Retail · 35%'], [0.32, '协议 3.2 折', 'Negotiated · 32%']].map(([multiplier, zh, en]) =>
              el('button', { key: multiplier, type: 'button', className: 'cm-source-choice' + (entry.multiplier === multiplier ? ' active' : ''),
                'aria-pressed': entry.multiplier === multiplier,
                onClick: () => writeModels({ ...draft.prices.providers[provider].models, [modelId]: { ...rawEntry, multiplier } }),
              }, uiText(locale, zh, en)))) : null,
        entry?.unpriced === true
          ? null
          : el(Fragment, null,
            el('div', { className: 'cm-price-row cm-price-columns' },
              el('span', null, ''),
              el('span', null, t('flatInput')), el('span', null, t('flatCached')), el('span', null, t('flatCacheWrite')), el('span', null, t('flatOutput'))),
            el('div', { className: 'cm-price-row' },
              el('span', null, baseCurrency),
              // 第三方三桶为必填计价结构:清空不提交(保留原值),避免误清成 0 价免费。
              ...['cacheMiss', 'cacheHit', 'cacheWrite', 'output'].map(field => el(Fragment, { key: field },
                priceInput(priceEditor, entry, entry, 'base', field, baseCurrency, t, (v, factor) => setNum({ cacheMiss: 'input', cacheHit: 'cachedInput' }[field] ?? field, v, factor))))),
            entry.cny ? ['', 'peak', 'offPeak'].map(tier => {
              const regional = priceEditor.priceAt(entry.cny)
              if (tier && (!regional[tier] || entry.billingMode === 'flat')) return null
              const label = !tier ? 'CNY' : tier === 'peak'
                ? (uiText(locale, '人民币峰价', 'CNY peak'))
                : (uiText(locale, '人民币谷价', 'CNY off-peak'))
              return el('div', { className: 'cm-price-row', key: tier || 'cny' },
                el('span', null, label),
                ...['cacheMiss', 'cacheHit', 'cacheWrite', 'output'].map(field => el(Fragment, { key: field },
                  priceInput(priceEditor, entry, tier ? regional[tier] : regional, tier ? 'cny.' + tier : 'cny',
                    field, label, t, (v, factor) => setCny(tier, field, v, factor)))))
            }) : null,
            multiplierOptions(entry, t, separate => writeModels({ ...draft.prices.providers[provider].models, [modelId]: { ...rawEntry, separateMultipliers: separate, multipliers: {} } }))))
    }

    function Catalog({ state, draft, setDraft, t, locale, rpc, api, hasUnsavedChanges, priceEditor }) {
      const en = uiMode(locale)
      const [query, setQuery] = useState(''), [vendor, setVendor] = useState(''), [open, setOpen] = useState({}), [limits, setLimits] = useState({}), [editing, setEditing] = useState(null), [newModel, setNewModel] = useState('')
      const prices = draft?.prices ?? state.config.prices
      const tables = useMemo(() => ({ ...prices.providers, deepseek: { models: { ...prices.models, __default__: prices.default } } }), [prices.models, prices.default, prices.providers])
      const vendors = Object.keys(tables).filter(id => Object.keys(tables[id]?.models ?? {}).length).sort((a, b) => a === b ? 0 : a === 'deepseek' ? -1 : b === 'deepseek' ? 1 : a.localeCompare(b))
      // Allow labels such as "Kimi K3.2Flash" to find the hyphenated API ID.
      const searchKey = value => value.toLowerCase().replace(/[-_]/g, '')
      const words = query.trim().split(/\s+/).map(searchKey).filter(Boolean)
      const groups = vendors.filter(id => !vendor || vendor === id).map(id => {
        const label = id + ' ' + (CATALOG_VENDOR_LABELS[id] ?? '') + ' '
        const ids = Object.keys(tables[id].models).filter(model => {
          if (!words.length) return true
          const text = searchKey(label + (model === '__default__' ? t('defaultModelId') : model))
          return words.every(word => text.includes(word))
        })
        return { id, ids: ids.sort((a, b) => a === b ? 0 : a === '__default__' ? 1 : b === '__default__' ? -1 : a.localeCompare(b)) }
      }).filter(group => group.ids.length)
      const total = groups.reduce((sum, group) => sum + group.ids.length, 0)
      const changeQuery = value => { setQuery(value); setLimits({}); setOpen({}) }
      const addModel = () => {
        const id = newModel.trim().toLowerCase()
        if (!draft || !/^[a-z0-9_.-]+$/.test(id) || Object.hasOwn(prices.models, id)) return
        setDraft({ ...draft, prices: { ...prices, models: { ...prices.models, [id]: { cacheHit: 0, cacheMiss: 0, output: 0 } } } })
        setNewModel(''); setVendor('deepseek'); setQuery(id); setOpen(value => ({ ...value, deepseek: true })); setEditing('deepseek:' + id)
      }
      return el('div', { className: 'cm-reference-prices' },
        el('p', { className: 'cm-note' }, uiText(en, '列表展示含倍率的基础单价。点开模型可编辑币种、单价和峰谷档位。', 'Base rates include multipliers. Open a model to edit rates, currencies and peak/off-peak tiers.')),
        el('div', { className: 'cm-catalog-toolbar' },
          el('input', { type: 'search', className: 'cm-input', value: query, 'aria-label': uiText(en, '搜索已挂载价格', 'Search mounted prices'), placeholder: uiText(en, '搜索模型或厂商…', 'Search models or providers…'), onChange: event => changeQuery(event.target.value), onKeyDown: event => { if (event.key === 'Escape') { changeQuery(''); event.stopPropagation() } } }),
          el('select', { className: 'cm-input', value: vendor, 'aria-label': uiText(en, '筛选价格厂商', 'Filter price provider'), onChange: event => { setVendor(event.target.value); setLimits({}); setOpen({}) } }, el('option', { value: '' }, uiText(en, '全部厂商', 'All providers')), ...vendors.map(id => el('option', { key: id, value: id }, CATALOG_VENDOR_LABELS[id] ?? id))),
          el('span', { className: 'cm-note', role: 'status' }, total + uiText(en, ' 个模型', ' models'))),
        ...groups.map(({ id, ids }) => {
          const expanded = open[id] ?? (id === 'deepseek' || words.length > 0 || vendor === id)
          const tableCurrency = id === 'deepseek' ? prices.currency ?? 'USD' : 'USD', limit = limits[id] ?? 16
          const units = [...new Set(ids.map(model => tables[id].models[model]?.currency ?? tableCurrency))].join(' / ')
          return el('section', { key: id, className: 'cm-catalog-group' },
            el('button', { type: 'button', className: 'cm-catalog-vendor cm-vendor-toggle', 'aria-expanded': expanded, onClick: () => setOpen(value => ({ ...value, [id]: !expanded })) },
              el('span', null, el(Chevron, { className: 'cm-catalog-caret', open: expanded }), CATALOG_VENDOR_LABELS[id] ?? id, el('small', null, ids.length)),
              el('span', { className: 'cm-catalog-unit' }, units + (uiText(en, ' / 百万 Token', ' / 1M tokens')))),
            expanded ? el('div', { className: 'cm-catalog-list' },
              el('div', { className: 'cm-catalog-columns', 'aria-hidden': true }, ...[uiText(en, '模型', 'Model'), uiText(en, '输入', 'Input'), uiText(en, '缓存读取', 'Cached input'), uiText(en, '输出', 'Output'), ''].map((text, i) => el('span', { key: i }, text))),
              ...ids.slice(0, limit).map(model => {
                const key = id + ':' + model, entry = tables[id].models[model], active = editing === key
                const name = model === '__default__' ? t('defaultModelId') : model
                const currency = entry?.currency ?? tableCurrency
                const variants = entry?.peak || entry?.offPeak ? (uiText(en, '含峰谷价格', 'Peak / off-peak')) : entry?.longContext ? (uiText(en, '含长上下文档位', 'Long context')) : entry?.cny ? (uiText(en, '美元 / 人民币', 'USD + CNY')) : null
                return el('div', { key, className: 'cm-catalog-entry' + (active ? ' editing' : '') },
                  el('button', { type: 'button', className: 'cm-catalog-model', 'aria-label': name + (uiText(en, ' · 编辑价格', ' · Edit price')), 'aria-expanded': active, onClick: () => setEditing(active ? null : key) },
                    el('span', { className: 'cm-catalog-model-name' }, el('strong', null, name), variants ? el('small', null, variants) : null),
                    el(RateSummary, { entry, currency, priceEditor, locale }), el(Chevron, { className: 'cm-catalog-edit-caret', open: active })),
                  active ? el('div', { className: 'cm-catalog-editor' }, id === 'deepseek'
                    ? el(PriceCard, { modelId: name, entry, isDefault: model === '__default__', draft, setDraft, t, priceEditor })
                    : el(ProviderPriceCard, { provider: id, modelId: model, entry, draft, setDraft, t, api, priceEditor, locale,
                      lockedIds: id === 'openrouter' ? state.priceLockIds ?? [] : [], releaseDisabled: id === 'openrouter' && hasUnsavedChanges() }),
                    entry.unpriced ? null : el(PeakPriceEditor, { value: entry, billingMode: entry.billingMode ?? ((entry.peak || entry.offPeak) && (id === 'deepseek' || ['peakSchedule', 'peakWindows', 'peakHolidays'].some(key => entry[key] !== undefined || tables[id][key] !== undefined)) ? 'deepseek-peak' : 'flat'), locale, t, priceEditor, label: name, currency, defaults: prices.providers?.[id]?.peakWindows ?? draft.peakWindows, onChange: value => {
                      const next = id === 'deepseek' ? { ...prices, ...(model === '__default__' ? { default: value } : { models: { ...prices.models, [model]: value } }) }
                        : { ...prices, providers: { ...prices.providers, [id]: { ...prices.providers[id], models: { ...prices.providers[id].models, [model]: value } } } }
                      setDraft({ ...draft, prices: next })
                    } })) : null)
              }),
              ids.length > limit ? el('button', { type: 'button', className: 'cm-catalog-more', onClick: () => setLimits(value => ({ ...value, [id]: limit + 16 })) }, uiText(en, '显示更多 · 还有 ', 'Show more · ') + (ids.length - limit) + uiText(en, ' 个', ' remaining')) : null) : null)
        }),
        total === 0 ? el('p', { className: 'cm-pricing-empty' }, uiText(en, '没有找到匹配的模型。', 'No matching models.')) : null,
        el('details', { className: 'cm-pricing-rules' }, el('summary', null, uiText(en, '计价说明', 'Pricing notes')), el('p', { className: 'cm-note' }, t('priceTableNote'))),
        el('details', { className: 'cm-catalog-manage' }, el('summary', null, uiText(en, '添加与恢复模型', 'Add or restore models')),
          el('div', { className: 'cm-catalog-add' }, el('input', { className: 'cm-input', value: newModel, 'aria-label': t('newModelPlaceholder'), placeholder: t('newModelPlaceholder'), onChange: event => setNewModel(event.target.value), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); addModel() } } }),
            el('button', { type: 'button', className: 'cm-btn small', disabled: !/^[a-z0-9_.-]+$/.test(newModel.trim().toLowerCase()) || Object.hasOwn(prices.models, newModel.trim().toLowerCase()), onClick: addModel }, t('addModel'))),
          el(RestorePrices, { state, draft, setDraft, locale, rpc })))
    }

    function History({ state, locale, formatMoneyUsd, api, rpc, disabled }) {
      const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [runs, setRuns] = useState([]), [error, setError] = useState('')
      const [model, setModel] = useState('')
      const en = uiMode(locale)
      const money = (row, field) => {
        const suffix = state.config.currency === 'CNY' ? 'Cny' : state.config.currency === 'EUR' ? 'Eur' : ''
        const native = suffix && row[field + suffix], rate = Number(state.config.exchangeRate)
        return formatMoneyUsd(typeof native === 'number' && rate > 0 ? native / rate : row[field], state.config, true)
      }
      const allLabel = uiText(en, '全部模型', 'All models')
      const reasons = { dynamicQuote: uiText(en, '保留已入账的动态报价', 'Recorded dynamic quote'), auxiliaryUsage: uiText(en, '标题或重试请求缺少逐次用量，无法确定费用', 'Missing per-call usage for title or retry requests'), usage: uiText(en, '用量不一致', 'Usage differs'), ledgerModelMissing: uiText(en, '账本缺少此模型', 'Model missing from ledger'), logModelMissing: uiText(en, '日志缺少此模型', 'Model missing from logs'), dayModelMissing: uiText(en, '当日汇总缺少此模型', 'Model missing from daily totals'), logMissing: uiText(en, '无可回放日志', 'No replayable logs') }
      const skipped = row => row.skippedDetails?.length ? el('details', { key: row.at, className: 'cm-repricing-skipped' },
        el('summary', null, new Date(row.at).toLocaleString(locale) + ' · ' + row.skipped + (uiText(en, ' 条未重算', ' unchanged'))),
        el('ul', null, ...row.skippedDetails.map((item, i) => el('li', { key: i },
          el('div', null, [item.sessionId, item.date, item.model].filter(Boolean).join(' · ')),
          el('div', null, reasons[item.reason]),
          ...item.fields.map(field => el('div', { key: field.field }, `${field.field}: ${uiText(en, '账本', 'ledger')} ${field.ledger} − ${uiText(en, '日志', 'log')} ${field.log} = ${field.ledger - field.log}`)))))) : null
      const models = useMemo(() => [...new Set([
        ...[state.today, state.month, state.total, ...(state.history ?? [])].flatMap(day => Object.keys(day?.byProviderModel ?? {})),
        ...runs.flatMap(run => (run.skippedDetails ?? []).map(detail => detail.model)),
      ])].filter(key => typeof key === 'string' && key.indexOf(':') > 0).sort(), [state.today, state.month, state.total, state.history, runs])
      // 侧栏显示名用于查找，原始键仍是提交值；同一显示名下不同渠道也各有独立选项、不会混淆。
      const options = useMemo(() => [{ value: '', label: allLabel }, ...models.map(key => {
        const sidebar = typeof state.modelLabels?.[key] === 'string' ? state.modelLabels[key].trim() : ''
        return { value: key, label: sidebar && sidebar !== key ? sidebar + ' · ' + key : key }
      })], [models, allLabel, state.modelLabels])
      const refresh = () => rpc('getRepricingHistory').then(value => { setRuns(historySchema.parse(value)); setError('') }).catch(e => setError(String(e.message ?? e)))
      useEffect(() => { let active = true; rpc('getRepricingHistory').then(value => { if (active) setRuns(historySchema.parse(value)) }, e => { if (active) setError(String(e.message ?? e)) }); return () => { active = false } }, [rpc])
      const run = async () => {
        if (!confirm || busy || disabled) return
        setBusy(true); setError(''); setMessage('')
        try {
          const result = model ? await rpc('repriceModelHistory', true, model) : await rpc('repriceHistory', true)
          if (!result.ok) throw new Error(result.message)
          setMessage(result.message); setConfirm(false)
          await refresh(); await api.reload()
        } catch (error) { setError(String(error.message ?? error)) }
        finally { setBusy(false) }
      }
      return el('section', { className: 'cm-repricing' },
        el('h3', { className: 'cm-h' }, uiText(en, '历史费用', 'Historical pricing')),
        el('p', { className: 'cm-note' }, uiText(en, '修改价格只影响后续调用，历史费用沿用原价格。', 'Rate changes apply to new calls. Recorded historical rates remain fixed.')),
        el('div', { className: 'cm-repricing-scope' },
          el('label', null, uiText(en, '重算范围', 'Recalculation scope')),
          el(SearchPriceSelect, { options, value: model, locale, label: uiText(en, '选择渠道与模型', 'Choose channel and model'), ariaLabel: uiText(en, '选择渠道与模型', 'Choose channel and model'), placeholder: uiText(en, '搜索历史渠道或模型', 'Search historical models'), onChange: value => { if (busy) return; setModel(value); setConfirm(false); setMessage('') } }),
          el('p', { className: 'cm-hint' }, model ? (uiText(en, '仅重算此渠道下的这个模型，其他模型及原调用汇率保持不变。', 'Only this channel/model changes. Other models and original exchange rates remain unchanged.')) : (uiText(en, '可选择单个渠道模型，缩小重算范围。', 'Choose a single channel/model to limit the recalculation.')))),
        confirm ? el('div', { className: 'cm-repricing-warning', role: 'alert', onKeyDown: event => { if (event.key === 'Escape' && !busy) { setConfirm(false); event.stopPropagation() } } },
          el('strong', null, (model || allLabel) + (uiText(en, ' · 将修改历史费用', ' · Historical amounts will change'))),
          el('p', null, uiText(en, '确认后，将按当前价格重新计算保留的历史调用，并更新统计金额。原金额、原价格版本和完整账本备份都会保留；日志不完整的记录不改。', 'Recalculate retained calls using current rates and replace their amounts in statistics. Original amounts, price versions and a full ledger backup are kept. Records with incomplete logs are unchanged.')),
          el('div', { className: 'cm-buttons' }, el('button', { type: 'button', className: 'cm-btn', disabled: busy, onClick: () => setConfirm(false) }, uiText(en, '取消', 'Cancel')),
            el('button', { type: 'button', className: 'cm-btn danger', disabled: busy || disabled, onClick: run }, busy ? (uiText(en, '正在重算…', 'Recalculating…')) : (uiText(en, '确认重算', 'Confirm recalculation')))))
          : el('button', { type: 'button', className: 'cm-btn', disabled: disabled || busy, onClick: () => setConfirm(true) }, model ? (uiText(en, '重算此模型的历史费用', 'Recalculate this model')) : (uiText(en, '按当前价格重算历史', 'Recalculate history at current rates'))),
        message ? el('p', { role: 'status', className: 'cm-note' }, message) : null,
        error ? el('p', { role: 'alert', className: 'cm-err' }, error) : null,
        runs.length ? el('details', { className: 'cm-repricing-history' }, el('summary', null, uiText(en, '重算记录 · 原金额已保留', 'Recalculation records · original amounts retained')),
          el('div', { className: 'cm-stat-scroll' }, el('table', { className: 'cm-stat-table' },
            el('thead', null, el('tr', null, ...([uiText(en, '重算时间', 'Time'), uiText(en, '范围', 'Scope'), uiText(en, '原金额', 'Before'), uiText(en, '重算后', 'After'), uiText(en, '会话日期记录', 'Session/day records')]).map(s => el('th', { key: s, scope: 'col' }, s)))),
            el('tbody', null, ...runs.map(row => el('tr', { key: row.at }, el('td', null, new Date(row.at).toLocaleString(locale)), el('td', null, row.model || allLabel), el('td', null, money(row, 'before')), el('td', null, money(row, 'after')), el('td', null, row.sessions)))))), ...runs.map(skipped)) : null)
    }

    function ProviderBillingSettings({ state, draft, setDraft, locale }) {
      const config = draft ?? state.config, text = (zh, en) => uiText(locale, zh, en)
      const observed = Object.keys(state.total?.byProviderModel ?? {}).filter(key => key.indexOf(':') > 0).map(key => key.slice(0, key.indexOf(':')))
      const providers = [...new Set([...observed, ...Object.keys(config.planBilling?.providers ?? {})])]
      const [chosen, setChosen] = useState(observed[0] ?? 'go')
      const provider = providers.includes(chosen) ? chosen : providers[0] ?? 'go'
      return el('section', { className: 'cm-pricing-tool', 'data-provider-billing': true },
        el('h3', { className: 'cm-h' }, text('渠道计费方式', 'Channel billing')),
        el('div', { className: 'cm-grid' },
          el('label', { className: 'cm-field' }, el('span', null, text('渠道', 'Channel')),
            el('select', { className: 'cm-input', 'aria-label': text('计费渠道', 'Billing channel'), value: provider, onChange: e => setChosen(e.target.value) },
              providers.map(id => el('option', { value: id, key: id }, id === 'go' ? 'OpenCode Go (go)' : id)))),
          el('label', { className: 'cm-field' }, el('span', null, text('计费方式', 'Billing type')),
            el('select', { className: 'cm-input', 'aria-label': text('渠道计费方式', 'Channel billing type'), value: config.planBilling?.providers?.[provider] ?? 'auto', disabled: draft == null,
              onChange: e => setDraft({ ...config, planBilling: { ...config.planBilling, providers: { ...config.planBilling?.providers, [provider]: e.target.value } } }) },
              [['auto', text('自动', 'Automatic')], ['plan', text('Plan 订阅', 'Plan subscription')], ['api', text('API 按量', 'Metered API')]].map(([value, label]) => el('option', { value, key: value }, label))))))
    }

    const chesoOverviewUrl = 'https://cheso.ai/login/i/R5QBHV'
    const chesoLogo = /* CHESO_OVERVIEW_LOGO */ null
    // One seven-day campaign in Beijing time, irrespective of the viewer's time zone.
    const chesoStart = Date.parse('2027-01-04T00:00:00+08:00')
    const chesoEnd = Date.parse('2027-01-11T00:00:00+08:00')
    const inCampaign = now => now >= chesoStart && now < chesoEnd
    // Preserve the pre-schedule key. Neither the campaign nor a plugin upgrade resets it.
    const dismissedKey = 'dsh-cost-meter:cheso-overview-dismissed'
    const dismissListeners = new Set()
    let dismissedInMemory = false
    function hasDismissal(storage) {
      try { return window[storage].getItem(dismissedKey) === '1' } catch { return false }
    }
    const locallyDismissed = () => dismissedInMemory || hasDismissal('localStorage') || hasDismissal('sessionStorage')
    function rememberDismissal() {
      dismissedInMemory = true
      try { localStorage.setItem(dismissedKey, '1') } catch {
        // Preserve a reload in the same tab even if persistent web storage is blocked.
        try { sessionStorage.setItem(dismissedKey, '1') } catch { /* The host also saves this preference. */ }
      }
      for (const notify of dismissListeners) notify(true)
    }
    function OverviewSponsor({ label, trigger, saved, api }) {
      const [hidden, setHidden] = useState(() => saved === true || locallyDismissed())
      const [active, setActive] = useState(() => inCampaign(Date.now()))
      // Only the closing window writes. Migrate pre-upgrade markers on mount,
      // without treating a storage event from a different window as a new click.
      const [pending, setPending] = useState(hidden && saved !== true)
      useEffect(() => {
        if (!pending || saved !== false) return
        // Retry a temporary host disconnect without blocking the UI or polling forever.
        const delays = [500, 2000, 8000]
        let disposed = false, timer, attempts = 0
        const write = async () => {
          try {
            await api.updateConfig({ chesoDismissed: true })
            if (!disposed) setPending(false)
          } catch {
            if (disposed) return
            if (attempts < delays.length) timer = setTimeout(write, delays[attempts++])
            else window.addEventListener('online', write, { once: true })
          }
        }
        void write()
        return () => {
          disposed = true
          clearTimeout(timer)
          window.removeEventListener('online', write)
        }
      }, [pending, api, saved])
      useLayoutEffect(() => {
        if (hidden || saved === true) {
          rememberDismissal()
          setHidden(true)
          return
        }
        let timer
        const refresh = () => {
          clearTimeout(timer)
          if (locallyDismissed()) return setHidden(true)
          const now = Date.now()
          setActive(inCampaign(now))
          if (now >= chesoEnd) return
          const next = now < chesoStart ? chesoStart : chesoEnd
          timer = setTimeout(refresh, Math.min(next - now, 0x7fffffff))
        }
        const sync = event => {
          if (event.key === dismissedKey && event.newValue === '1') setHidden(true)
        }
        dismissListeners.add(setHidden)
        window.addEventListener('storage', sync)
        window.addEventListener('pageshow', refresh)
        window.addEventListener('focus', refresh)
        document.addEventListener('visibilitychange', refresh)
        refresh()
        return () => {
          clearTimeout(timer)
          dismissListeners.delete(setHidden)
          window.removeEventListener('storage', sync)
          window.removeEventListener('pageshow', refresh)
          window.removeEventListener('focus', refresh)
          document.removeEventListener('visibilitychange', refresh)
        }
      }, [hidden, saved])
      if (hidden || saved !== false || !active || !inCampaign(Date.now()) || !chesoLogo) return null
      const hide = () => {
        rememberDismissal()
        setPending(true)
        trigger.current?.focus({ preventScroll: true })
      }
      const close = label('关闭这条赞助', 'Dismiss this sponsor')
      const icon = (size, d) => el('svg', {
        width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true,
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none',
      }, el('path', { d }))
      return el('div', { className: 'cm-cheso-space' },
        el('aside', { className: 'cm-cheso', 'aria-label': label('赞助', 'Sponsored') },
          el('div', { className: 'cm-cheso-copy' },
            el('div', { className: 'cm-cheso-title' },
              el('a', { className: 'cm-cheso-link', href: chesoOverviewUrl, target: '_blank', rel: 'sponsored noopener noreferrer' },
                el('img', { alt: '', src: chesoLogo }), 'Cheso AI',
                el('span', { className: 'cm-cheso-action' }, label('去试试', 'Try it'), icon(13, 'M4 12L12 4M4.7 4H12V11.3'))),
              el('span', { className: 'cm-cheso-tag' }, label('赞助', 'Sponsored'))),
            el('div', { className: 'cm-cheso-offer' }, label('腾讯Cheso创意平台，注册即享 ', 'Tencent Cheso · Sign up for '),
              el('strong', null, label('2000 AI积分', '2,000 AI credits')), label('！', '!')),
            el('div', { className: 'cm-cheso-caption' },
              label('一句话生成 PPT、海报、图片、视频与动效，轻松实现创意', 'Create slides, posters, images, videos and animations with a prompt.'))),
          el('button', { className: 'cm-cheso-close', type: 'button', title: close, 'aria-label': close, onClick: hide },
            icon(16, 'M3.5 3.5l9 9m0-9-9 9'))))
    }

    // Older hosts assign p1, p2, ... in list order. Only persist stable,
    // account-bound host ids, 'local' or '' (all projects).
    const projectScopeKey = 'dsh-cost-meter:overview-project-scope'
    function persistentScope(value) {
      return value === 'local' || /^s[0-9a-f]{32}$/.test(value) ? value : ''
    }
    function readProjectScope() {
      try { return persistentScope(window.localStorage?.getItem(projectScopeKey)) } catch { return '' }
    }
    function rememberProjectScope(value) {
      try { window.localStorage?.setItem(projectScopeKey, persistentScope(value)) } catch { /* Storage is optional. */ }
    }

    // The scope belongs only to the three overview cards. Never substitute a
    // Platform total into the local ledger, sessions, budget or sidebar.
    function ProjectScope({ state, api, resolveLocale, project, setProject }) {
      const en = uiMode(resolveLocale(state.config))
      const label = (zh, english) => uiText(en, zh, english)
      const root = useRef(null), trigger = useRef(null), menu = useRef(null)
      const id = useId()
      const [open, setOpen] = useState(false)
      const [status, setStatus] = useState('pending')
      const rows = project?.validUntil > Date.now() ? project.rows : null
      const selected = rows ? project.selected : ''
      const all = label('全部项目', 'All projects')
      const local = label('本机 DSH', 'Local DSH')
      const unnamed = label('未标明项目', 'Unassigned')
      const names = new Map([['', all], ['local', local]])
      if (rows) {
        const reserved = new Set([all, local])
        const duplicates = new Set()
        for (const { id, name } of rows) {
          if (!id) continue
          if (reserved.has(name || unnamed)) duplicates.add(name || unnamed)
          reserved.add(name || unnamed)
        }
        for (const [index, { id, name }] of rows.entries()) {
          if (!id) continue
          let title = name || unnamed
          if (duplicates.has(title)) {
            // Put the local ordinal first so it survives truncation in the trigger.
            do { title = '#' + index + ' ' + title } while (reserved.has(title))
            reserved.add(title)
          }
          names.set(id, title)
        }
      }
      const rowName = row => names.get(row.id)
      const title = !rows ? local : selected === 'local' ? local : rowName(rows.find(row => row.id === selected) || rows[0])
      useEffect(() => {
        let mounted = true, loading = false, interrupted = false, timer
        const parent = root.current.ownerDocument
        const discard = prev => persistentScope(prev?.selected) ? { selected: prev.selected } : null
        async function refresh() {
          if (!mounted || loading || parent.visibilityState === 'hidden') return
          loading = true
          interrupted = false
          try {
            const data = await api.deepseekProjects()
            if (!mounted || interrupted) return
            setStatus(data.status)
            setProject(prev => {
              if (!(data.status === 'ready' && data.validUntil > Date.now())) return discard(prev)
              // A remount has no previous selection; restore the last choice only
              // while the platform still offers that project (or it is local).
              const wanted = prev?.selected ?? readProjectScope()
              return { ...data, selected: wanted === 'local' || data.rows.some(row => row.id === wanted) ? wanted : '' }
            })
          } catch {
            if (mounted && !interrupted) { setProject(discard); setStatus('unavailable') }
          } finally {
            loading = false
            // Coalesce resumes during an outstanding read. Never run two reads at once.
            if (interrupted) void refresh()
          }
        }
        const visibility = () => {
          clearInterval(timer)
          if (parent.visibilityState === 'hidden') {
            setOpen(false)
            setStatus('pending')
            interrupted = loading
            return
          }
          // Keep valid cards in place during revalidation, but never carry yesterday's totals forward.
          const now = Date.now()
          setProject(prev => prev?.validUntil <= now ? discard(prev) : prev)
          timer = setInterval(refresh, 30000)
          void refresh()
        }
        visibility()
        parent.addEventListener('visibilitychange', visibility)
        return () => {
          mounted = false
          clearInterval(timer)
          parent.removeEventListener('visibilitychange', visibility)
          setProject(discard)
        }
      }, [api, setProject])
      const close = () => { setOpen(false); trigger.current?.focus() }
      useLayoutEffect(() => {
        if (!open || !menu.current) return
        const doc = root.current.ownerDocument
        const checked = menu.current.querySelector('[aria-checked=true]')
        checked?.focus({ preventScroll: true })
        // Reveal a selection near the end of a long list without scrolling Settings.
        if (checked && checked.offsetTop + checked.offsetHeight > menu.current.clientHeight) {
          menu.current.scrollTop = checked.offsetTop - (menu.current.clientHeight - checked.offsetHeight) / 2
        }
        const outside = event => { if (!root.current?.contains(event.target)) setOpen(false) }
        const escape = event => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          event.preventDefault()
          close()
        }
        doc.addEventListener('pointerdown', outside, true)
        doc.addEventListener('focusin', outside, true)
        doc.addEventListener('keydown', escape, true)
        return () => {
          doc.removeEventListener('pointerdown', outside, true)
          doc.removeEventListener('focusin', outside, true)
          doc.removeEventListener('keydown', escape, true)
        }
      }, [open])
      const option = (value, name) => el('button', {
        type: 'button', role: 'menuitemradio', key: value, className: 'cm-scope-option',
        'aria-checked': value === selected, 'data-local': value === 'local' ? '' : undefined,
        onClick: () => {
          if (rows) {
            setProject(prev => prev && ({ ...prev, selected: value }))
            rememberProjectScope(value)
          }
          close()
        },
      }, name)
      const navigate = event => {
        const buttons = [...menu.current.querySelectorAll('button')]
        const i = buttons.indexOf(event.target)
        const index = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: buttons.length - 1 }[event.key]
        if (!Number.isInteger(index)) return
        event.preventDefault()
        buttons[(index + buttons.length) % buttons.length].focus()
      }
      const info = status === 'pending' ? label('正在读取项目…', 'Loading projects…')
        : rows ? 'DeepSeek · ' + new Date(project.fetchedAt).toLocaleTimeString() + label(' 更新', ' updated')
          : status === 'local' ? label('当前汇总本机 DSH 用量。登录 DSH 后可按项目查看。', 'Local DSH only. Sign in to DSH to filter by project.')
            : label('项目用量暂不可用，当前显示本机 DSH。', 'Platform usage unavailable. Showing local DSH.')
      const scope = label('项目范围', 'Project scope')
      const picker = el('div', { className: 'cm-scope', ref: root },
        el('button', { ref: trigger, className: 'cm-scope-trigger', type: 'button', title: title + ' · ' + info,
          'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': open ? id : undefined, 'aria-label': scope + ' · ' + title,
          'aria-disabled': status === 'pending', onClick: () => { if (status !== 'pending') setOpen(v => !v) } }, el('span', null, title)),
        open && el('div', { className: 'cm-scope-list', id, ref: menu, role: 'menu', onKeyDown: navigate, 'aria-label': scope },
          ...(rows ? rows.map(row => option(row.id, rowName(row))) : [option('', local)]),
          rows && option('local', local),
          el('div', { className: 'cm-scope-info', role: 'status' }, info)))
      return el('div', { className: 'cm-overview-tools' },
        el(OverviewSponsor, { label, trigger, saved: state.config.chesoDismissed, api }), picker)
    }

    function ProjectCards({ project, t, formatTokens, resolveLocale, state, helpers: { Card, summaryAmount } }) {
      const en = uiMode(resolveLocale(state.config))
      const row = project.rows.find(item => item.id === project.selected) || project.rows[0]
      const display = period => {
        const currencies = project.currencies.filter(code => period[code] > 0)
        if (!currencies.length && project.currencies.length) currencies.push(project.currencies[0])
        return currencies.map(code => {
          const amount = period[code]
          const symbol = code === 'CNY' ? '¥' : '$'
          return summaryAmount(amount, { symbol })
        }).join(' · ') || '0.00'
      }
      return [['today', 'cardToday'], ['month', 'cardMonth'], ['total', 'cardTotal']].map(([key, label]) => {
        if (key === 'today' && state.config.hideTodayCost === true) return null
        const period = row[key]
        if (key === 'total' && !project.complete) return el(Card, { key, title: t(label), value: '—',
          sub: uiText(en, '历史数据不完整', 'History incomplete') })
        return el(Card, { key, title: t(label), value: display(period),
          sub: key === 'total'
            ? el('span', null, uiText(en, '自 ', 'Since ') + project.since + uiText(en, ' 起', ''),
              el('br'), uiText(en, '调用 ', 'Calls ') + period.calls + uiText(en, ' 次', ''))
            : t('callsTokens', { calls: period.calls, input: formatTokens(period.input),
              cache: formatTokens(period.cache), output: formatTokens(period.output) }) })
      })
    }

    function ExternalUsagePanel({ state, t, formatMoneyUsd, formatTokens, helpers }) {
      const { Card, displayCostOf } = helpers
      const ext = state.externalUsage
      if (!ext) return null
      const config = state.config
      const amount = day => formatMoneyUsd(displayCostOf(day, config), config)
      const usage = day => t('callsTokens', { calls: day.calls, input: formatTokens(day.input), cache: formatTokens(day.cacheRead + day.cacheWrite), output: formatTokens(day.output) })
      const sum = (a, b) => ({ calls: a.calls + b.calls, input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, cost: displayCostOf(a, config) + b.cost, apiCost: displayCostOf(a, config) + b.cost })
      const row = (label, day) => el('tr', { key: label }, el('td', null, label), el('td', { className: 'num' }, String(day.calls)), el('td', { className: 'num' }, formatTokens(day.input)), el('td', { className: 'num' }, formatTokens(day.cacheRead + day.cacheWrite)), el('td', { className: 'num' }, formatTokens(day.output)), el('td', { className: 'num' }, amount(day)))
      const table = rows => el('div', { className: 'cm-scroll' }, el('table', { className: 'cm-table' }, el('thead', null, el('tr', null, el('th', null, t('colDate')), ...['colCalls', 'colInTok', 'colCacheTok', 'colOutTok', 'colCost'].map(k => el('th', { className: 'num' }, t(k))))), el('tbody', null, rows)))
      return el('section', { className: 'cm-budget' },
        el('h3', { className: 'cm-h' }, t('externalUsage')),
        ext.stale ? el('p', { className: 'cm-note' }, t('externalStale')) : null,
        el('div', { className: 'cm-cards' }, ['today', 'month', 'total'].map((key, i) => {
          const combined = sum(state[key], ext.combined[key])
          return el(Card, { key, title: t('combinedUsage') + ' · ' + t(['cardToday', 'cardMonth', 'cardTotal'][i]), value: amount(combined), sub: usage(combined) })
        })),
        ...ext.sources.map(source => el('details', { key: source.source },
          el('summary', null, source.source + ' · ' + t('cardToday') + ' ' + amount(source.today) + ' · ' + t('cardMonth') + ' ' + amount(source.month) + ' · ' + usage(source.today)),
          table(['today', 'month', 'total'].map((key, i) => row(t(['cardToday', 'cardMonth', 'cardTotal'][i]), source[key]))),
          el('p', { className: 'cm-note' }, t('externalHistory')),
          table(source.history.map(day => row(day.date, day))))))
    }

    function BalancePricingNotice({ state, api, rpc, text, active }) {
      const [busy, setBusy] = useState(false), [error, setError] = useState('')
      const [done, setDone] = useState('')
      const currency = state.balancePricing
      async function respond(sync) {
        if (busy) return
        setBusy(true)
        setError('')
        try {
          const result = await rpc('resolveBalancePricing', { currency, preference: state.config.pricingCurrency, pricesRev: state.pricesRev, sync })
          if (result.ok) setDone(sync ? result.message : text('已保留当前价表。', 'Current rates kept.'))
          else setError(result.message)
          await api.reload()
        } catch (failure) {
          setError(String(failure.message ?? failure))
        } finally { setBusy(false) }
      }
      if (done) return el('p', { role: 'status' }, done)
      return el('div', { 'data-balance-pricing': currency, className: 'cm-msg', role: 'status',
        style: { marginTop: '8px', color: 'var(--dsw-alias-label-primary)', borderInlineStart: '3px solid var(--dsw-alias-state-business-primary)', overflowWrap: 'anywhere' } },
        el('strong', null, text('DeepSeek 余额币种为 ', 'DeepSeek balance currency is ') + currency + text('，当前价表为 ', '. Active rates use ') + active),
        el('p', null, text('同步会替换 DeepSeek 主表中的同名模型和默认单价，包括手动编辑的单价。只影响后续调用，保留历史费用和显示币种。', 'Sync replaces matching DeepSeek rates and the default rate, including manual edits. It affects future calls only and keeps historical costs and your display currency.')),
        el('div', { className: 'cm-buttons' },
          el('button', { type: 'button', className: 'cm-btn primary small', disabled: busy, onClick: () => respond(true) },
            busy ? text('处理中…', 'Working…') : text('确认切换并同步 ', 'Switch and sync ') + currency),
          el('button', { type: 'button', className: 'cm-btn small', disabled: busy, onClick: () => respond(false) },
            text('保留当前价表，不再提示', 'Keep current rates and dismiss'))),
        error ? el('p', { role: 'alert', className: 'cm-err' }, error) : null)
    }

    function BillingCheck({ state, api, rpc, onPrices, locale, resolveLocale }) {
      const config = state.config, en = uiMode(locale ?? resolveLocale?.(config) ?? (config.locale === 'auto' ? config.activeLocale : config.locale))
      const text = (zh, english) => uiText(en, zh, english)
      const currency = config.prices?.currency === 'CNY' ? 'CNY' : 'USD'
      const mismatch = config.currency === 'CNY' && currency === 'USD'
      const proposal = ['CNY', 'USD'].includes(state.balancePricing) && state.balancePricing !== currency && !!state.pricesRev
      return el('details', { className: 'cm-note', 'data-billing-check': true, open: proposal || mismatch || undefined },
        el('summary', null, text('计费核对', 'Check billing')),
        proposal ? el(BalancePricingNotice, { key: state.balancePricing, state, api, rpc, text, active: currency }) : null,
        el('p', null, text('当前 DeepSeek 价表：', 'Active DeepSeek price table: ') + currency + text('；显示币种：', '; display currency: ') + config.currency),
        mismatch ? el('p', { 'data-billing-currency-mismatch': true }, text('当前金额由美元单价换算，美元价 × 汇率不等于官网人民币报价。按人民币账单核对时，请选择人民币官方价并同步；只切换显示币种不会更换价表。', 'Amounts currently convert USD rates. USD rates × exchange rate differ from official CNY prices. To compare with a CNY bill, select CNY official prices and sync them; changing the display currency does not change the price table.')) : null,
        config.pricingCurrency !== currency ? el('p', null, text('所选同步币种尚未生效，当前仍使用 ', 'The selected sync currency is not active yet; billing still uses ') + currency) : null,
        el('p', null, text('金额口径：', 'Cost basis: ') + text(config.showTotalWithPlan ? '含套餐 API 等值，不等于账户扣款。' : 'API 费用；套餐等值已排除。', config.showTotalWithPlan ? 'Includes subscription API-equivalent costs, not account deductions.' : 'API costs; subscription equivalents are excluded.')),
        el('p', null, text('核对时使用同一账户、渠道和时段；费用明细可查看每次调用的缓存、输出、费率和搜索请求费。自定义价格、倍率与历史价表也会影响金额。', 'Compare the same account, provider and time range. Cost details show each call’s cache, output, rates and search request fees. Custom prices, multipliers and historical rates also affect totals.')),
        onPrices ? el('button', { type: 'button', className: 'cm-btn small', onClick: onPrices }, text('查看并同步官方价表', 'Review and sync official prices')) : null)
    }

    async function mount(ctx, _store, _locale, { mountRemote } = {}) {
      const unmount = await (mountRemote ? mountRemote(CONTRIBUTION) : ctx.get('remote').$mount(CONTRIBUTION))
      ctx.effect(() => () => unmount(), 'cost-meter: pricing settings contribution')
      const service = ctx.get('remote:costMeter') ?? ctx.get('remote.costMeter')
      const rpc = async (method, ...args) => {
        if (method === 'repriceHistory' || method === 'repriceModelHistory') boolSchema.parse(args[0])
        if (method === 'repriceModelHistory') modelSchema.parse(args[1])
        if (method === 'resolveBalancePricing') balancePricingSchema.parse(args[0])
        const result = await service[method](...args)
        if (result?.ok !== true) throw new Error(result?.error?.message ?? 'Pricing request failed')
        return (method === 'getPriceCatalog' ? catalogSchema : method === 'getRepricingHistory' ? historySchema : resultSchema).parse(result.value)
      }
      const style = document.createElement('style')
      if (!sheet?.managed) {
        style.textContent = stylesheetText()
        document.head.appendChild(style)
        sheet?.track(style)
      }
      ctx.effect(() => () => style.remove(), 'cost-meter: pricing settings styles')
      return props => props.mode === 'project-scope' ? el(ProjectScope, props)
        : props.mode === 'project-cards' ? el(ProjectCards, props)
          : props.mode === 'external' ? el(ExternalUsagePanel, props) : props.mode === 'check' ? el(BillingCheck, { ...props, rpc }) : props.mode === 'peak-settings' ? el(PeakPanel, props) : props.mode === 'schedule' ? el(ProviderScheduleSettings, props) : props.mode === 'billing' ? el(ProviderBillingSettings, props) : props.mode === 'matching' ? el(Matching, props) : el(props.mode === 'catalog' ? Catalog : props.mode === 'restore' ? RestorePrices : History, { ...props, rpc })
    }
    return { mount, CONTRIBUTION }
  },
})
