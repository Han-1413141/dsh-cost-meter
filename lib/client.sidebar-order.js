;(q=>(function(x){const f=window.__ModuleLoader__,y=f[Symbol.for("@dsh-plugin/dsh-loader:load-wrap")];return(x.id==="dsh-cost-meter"&&f.load===y?.ours&&typeof y.original=="function"?y.original:f.load).call(f,x)})((function(x){const f={},y=w=>{const u=new Map,s={managed:!1,track(o){for(const[i,r]of u)r==="manual"&&i.isConnected===!1&&u.delete(i);o&&u.set(o,"manual")},ref(){let o;return i=>{o&&u.delete(o),i&&u.set(i,"react"),o=i}}},g=(x.chunk??"client.js").replace(/\.js$/,".css");return f[g]={text(){s.managed=!0;for(const[o,i]of u)i==="react"?o.media="not all":o.remove();return u.clear(),w()}},s};return{...x,meta:()=>({stylesheets:f}),factory:w=>x.factory(w,y)}})(q)))({id:"dsh-cost-meter",chunk:"client.sidebar-order.js",factory:(q,L)=>{function x(){let s=`
        .cm-model-costs{font-size:12px}.cm-model-costs .cm-bal-label,.cm-today-values>span{white-space:nowrap}.cm-model-top{gap:4px;max-width:180px;overflow:hidden;text-overflow:ellipsis}.cm-model-costs .cm-collapse-h{min-width:0;width:100%;white-space:nowrap}.cm-model-costs .cm-bbox-bar{margin-top:3px}
        .cm-footer-stack .cm-foot{width:100%;box-sizing:border-box}.cm-footer-stack .cm-foot:not(.cm-foot-rail){justify-content:space-between}.cm-model-costs .cm-collapse-h{width:100%}.cm-model-costs .cm-collapse-h>.cm-bal-amt{margin-left:auto}
        .cm-footer-stack.simple{gap:0;max-height:38vh;max-height:min(38dvh,320px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;border:1px solid var(--dsw-alias-border-l1);border-radius:10px}
        .cm-simple-summary{position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;font-size:12px;font-weight:600;border-bottom:1px solid var(--dsw-alias-border-l1)}
        .cm-plan-gauges{grid-column:1/-1;display:grid;grid-template-columns:repeat(auto-fit,minmax(52px,1fr));gap:6px}.cm-plan-gauges .cm-mm-row{display:grid;grid-template-columns:1fr;gap:0;justify-items:center;margin:0;padding:0;color:var(--dsw-alias-state-business-primary,#4b7ff5)}.cm-plan-gauges svg{grid-area:1/1;width:100%;max-width:64px}.cm-plan-gauges .cm-bbox-pct{grid-area:1/1;align-self:center;text-align:center;transform:translateY(-3px);font-size:12px}.cm-plan-gauges .cm-bbox-label{grid-area:1/1;align-self:end;padding-bottom:8%;max-width:100%;text-align:center;overflow:hidden;text-overflow:ellipsis}.cm-plan-gauges .cm-mm-row:not(:has(svg)){grid-column:1/-1;display:flex}.cm-plan-gauges .warn{color:var(--dsw-alias-state-warn-primary,#d97706)}.cm-plan-gauges .over{color:var(--dsw-alias-state-error-primary,#dc2626)}
        .cm-footer-stack.compact .cm-bbox{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:12px;row-gap:2px;align-items:center}
        .cm-footer-stack.compact .cm-bbox>*{grid-column:1/-1}
        /* Chromium wraps open <details> content in ::details-content, which > * cannot match. Keep this a separate rule so engines without the pseudo-element only drop this one. */
        .compact .cm-bbox::details-content{grid-column:1/-1}
        .cm-footer-stack.compact .cm-bbox>.cm-mm-row:not(.cm-mm-title){grid-column:auto}
        .cm-footer-stack.compact .cm-mm-row{min-width:0;gap:4px;flex-wrap:nowrap}
        .cm-footer-stack.compact .cm-mm-row .cm-bbox-label{flex:0 1 auto;min-width:0;max-width:45%;width:auto}
        .cm-footer-stack.compact .cm-mm-row .cm-bbox-bar{min-width:0;flex:1 1 0}
        .cm-footer-stack.simple>*{flex-shrink:0}
        .cm-footer-stack.simple:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
        .cm-footer-stack.simple .cm-bbox{border:0;border-radius:0;padding:4px 8px;gap:2px;background:transparent;box-shadow:inset 0 -1px var(--dsw-alias-border-l1)}
        .cm-footer-stack.simple .cm-mm-title{font-size:11px;line-height:16px;margin:0}
        .cm-footer-stack.simple .cm-mm-row{gap:6px;min-height:16px;line-height:16px;margin:0;padding:0}
        .cm-footer-stack.simple .cm-mm-text{font-size:11px}
        .cm-footer-stack.simple>.cm-peak-strip,.cm-footer-stack.simple>.cm-peak-classic{margin:0;padding:4px 8px}
        .cm-simple-summary>span{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .cm-footer-stack.simple .cm-bbox-pct{font-size:12px;line-height:18px}
        .cm-footer-stack.simple .cm-bbox-bar{height:4px}
        .cm-footer-stack.simple .cm-bbox-line{display:none}
        .cm-footer-stack.simple .cm-foot{height:26px;padding:0 8px}
        .cm-footer-stack.simple .cm-peak-classic{margin-top:2px;gap:2px}
        .cm-footer-stack.simple .cm-peak-classic-chip{padding:0 4px;border:0;background:transparent}
        .cm-footer-stack.simple.rail{border:0;background:transparent}
        .cm-footer-stack.simple.rail .cm-bbox{padding:4px 2px}
        .cm-footer-stack.simple .cm-peak-rail-track,.cm-footer-stack.simple .cm-peak-rail-classic-track{height:28px}
        /* One reversible display preference; values, status colors and actions stay in their original nodes. */
        .cm-footer-stack.text-only .cm-bbox-bar{display:none}
        .cm-footer-stack.text-only:not(.rail) .cm-bbox{padding:4px 8px;gap:2px}
        /* Go 的 details/summary 卡不是 .cm-mm；纯文字模式同样让三个窗口横向排布，标题独占一行。 */
        .cm-footer-stack.text-only:not(.rail) .cm-mm,.cm-footer-stack.text-only:not(.rail,.simple) .cm-go-card>summary{display:flex;flex-direction:row;flex-wrap:wrap;gap:2px min(3%,12px);align-items:center}
        .cm-footer-stack.text-only:not(.rail) .cm-mm>.cm-mm-title,.cm-footer-stack.text-only:not(.rail,.simple) .cm-go-card .cm-bbox-head,.cm-footer-stack.text-only:not(.rail) .cm-codex-head,.cm-footer-stack.text-only:not(.rail) .cm-mm-reset{flex:1 0 100%;min-width:0}
        .cm-footer-stack.text-only:not(.rail) .cm-mm-row:not(.cm-mm-title){gap:4px;padding:0;min-width:0;max-width:100%}
        .cm-footer-stack.text-only:not(.rail,.simple) .cm-go-vertical .cm-mm-row{flex-basis:100%}
        .cm-footer-stack.text-only .cm-mm-row .cm-bbox-label{min-width:0;max-width:115px;flex:0 1 auto}.cm-footer-stack.text-only .cm-mm-row .cm-bbox-pct{min-width:0}
        /* 三个横排窗口共用的是卡片内宽。为窄栏的两位小数和较宽的系统字体预留空间。 */
        .cm-footer-stack.text-only:not(.rail,.simple) .cm-go-card:not(.cm-go-vertical)>summary{container:cm-go-windows / inline-size}
        @container cm-go-windows (max-width:216px){
          .cm-footer-stack.text-only:not(.rail) .cm-go-card .cm-mm-row:not(.cm-mm-title){gap:2px}
          .cm-go-card .cm-mm-row :is(.cm-bbox-label,.cm-bbox-pct){font-size:11px}
        }
        /* 只在标准独立行中缩小余额，避免改变今日费用和余额并排时的字号与基线。 */
        .cm-footer-stack:not(.same-line,.simple,.text-only):has(.cm-go-card:not(.rail)) .cm-foot[data-cm-display="balance"]{height:26px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
        .cm-today-values{display:inline-flex;flex-wrap:wrap;justify-content:flex-end;gap:2px 8px;min-width:0;max-width:100%}.cm-today-values[data-both=true]>[data-cm-today=tokens]{font-size:11px;color:var(--dsw-alias-label-secondary)}
        .cm-footer-stack{--cm-sidebar-inset:11px}.cm-footer-stack.simple{--cm-sidebar-inset:8px}.cm-footer-stack.summary{--cm-sidebar-inset:0px}
        body .cm-footer-stack:not(.rail)>.cm-foot,body .cm-footer-stack:not(.rail)>.cm-peak-progress{padding-left:var(--cm-sidebar-inset);padding-right:var(--cm-sidebar-inset)}
        body .cm-footer-stack:not(.rail)>:is(.cm-peak-strip,.cm-peak-classic){margin-left:var(--cm-sidebar-inset);margin-right:var(--cm-sidebar-inset);padding-left:0;padding-right:0}
        .cm-model-costs .cm-collapse-h>.cm-bal-label{order:-1}.cm-model-costs .cm-collapse-h{gap:6px}
        .cm-footer-stack:not(.rail) :is(.cm-bbox-head,.cm-mm-title){min-width:0}.cm-footer-stack:not(.rail) .cm-mm-title{overflow-wrap:anywhere}
        .cm-footer-stack:not(.rail) .cm-bbox-head>:is(.cm-bbox-label,.cm-mm-title){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .cm-footer-stack:not(.rail) :is(.cm-bbox-pct,.cm-gw-switcher){flex-shrink:0}
        body .cm-footer-stack.summary:not(.rail){display:flex;flex-direction:column;gap:4px;box-sizing:border-box;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1,#ddd);border-radius:12px;background:var(--dsw-alias-bg-layer-1,#fff);height:auto;max-height:none;overflow:visible}
        body .cm-footer-stack:is(.simple,.summary)>[data-cm-display]{background:transparent;box-shadow:none}
        body .cm-footer-stack.simple{max-height:max(180px,min(38dvh,320px));scrollbar-width:none}
        .cm-footer-stack.simple::-webkit-scrollbar{display:none;width:0;height:0}
        body .cm-footer-stack.simple>.cm-simple-summary{background:inherit}
        body .cm-footer-stack.summary>[data-cm-display]{border:0;margin:0;min-width:0;flex-shrink:0}
        body .cm-footer-stack.summary>.cm-foot{padding:0;height:auto;min-height:24px;font-size:12px;line-height:20px;border-radius:0}
        .cm-footer-stack.summary>[data-cm-display=today]>.cm-num{flex:1;display:flex;min-width:0}
        .cm-footer-stack.summary .cm-today-values{display:flex;flex:1;min-width:0;align-items:center;justify-content:space-between;max-width:none}
        .cm-footer-stack.summary [data-cm-today=cost]{order:2;margin-left:auto;color:var(--dsw-alias-state-business-primary,#4d6bfe);font-weight:600}
        .cm-footer-stack.summary [data-cm-today=tokens]{order:1;font-size:11px;color:var(--dsw-alias-label-tertiary,#888)}
        .cm-footer-stack.summary .cm-today-values:not(:has([data-cm-today=cost])){justify-content:flex-end}
        body .cm-footer-stack.summary>.cm-bbox{padding:8px 0 2px;border-top:1px solid var(--dsw-alias-border-l1,#ddd)}
        /* Keep content aligned and keyboard focus visible when hiding borders and dividers. */
        body .cm-footer-stack.borderless:is(.summary,.simple):not(.rail),
        body .cm-footer-stack.borderless .cm-icons-panel,
        body .cm-footer-stack.borderless .cm-icons-panel>.cm-footer-stack>.cm-bbox,
        body .cm-footer-stack.borderless>:is(.cm-bbox,.cm-simple-summary){border-color:transparent}
        .cm-footer-stack.text-only:not(.rail,.summary,.simple)>.cm-bbox{padding-inline:10px}
        .cm-footer-stack.text-only.summary:not(.rail)>.cm-bbox{padding-inline:0}
        .cm-footer-stack .cm-mm-title.cm-mm-row>.cm-mm-text{flex:0 1 auto;margin-inline-start:auto;max-width:65%;white-space:normal;overflow-wrap:anywhere;text-align:end}
        .cm-footer-stack [data-cm-display=today]>.cm-num{min-width:0;flex-shrink:1}
        .cm-footer-stack:not(.cm-inline-ready) [data-cm-display=today]>.cm-num .cm-today-values{line-height:17px;align-items:baseline}
        /* The label follows the first line even when a long value has to wrap. */
        .cm-footer-stack:not(.rail,.cm-inline-ready)>[data-cm-display=today]:is(.cm-foot,.cm-simple-summary){display:grid;grid-template-columns:auto minmax(0,1fr);align-content:center;align-items:baseline;line-height:17px}
        .cm-footer-stack:not(.rail,.cm-inline-ready)>[data-cm-display=today]>.cm-num{margin-inline:0;text-align:end}
        .cm-footer-stack .cm-today-values>[data-cm-unit-price]{color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:400;order:1;overflow-wrap:anywhere;white-space:normal;text-align:end}
        body .cm-footer-stack:not(.rail,.cm-inline-ready)>[data-cm-display=today].cm-foot{height:auto;min-height:26px;padding-block:2px}
        .cm-today-plan{order:3;white-space:nowrap;font-variant-numeric:tabular-nums}
        .cm-icons-amount .cm-today-values>[data-cm-unit-price]{order:4;white-space:nowrap}
        [data-cm-order-drop=before]{box-shadow:0 -2px var(--dsw-alias-state-business-primary,#4d6bfe)!important}
        [data-cm-order-drop=after]{box-shadow:0 2px var(--dsw-alias-state-business-primary,#4d6bfe)!important}
      `;s+=`        body .cm-footer-stack.cm-inline-ready:not(.rail){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:10px;align-items:start}.cm-inline-ready>[data-cm-display]{grid-column:1/-1;min-width:0}.cm-inline-ready>.cm-inline-today{grid-column:1;grid-row:var(--cm-inline-row)}.cm-inline-ready>.cm-inline-balance{grid-column:2;grid-row:var(--cm-inline-row)}
        body .cm-footer-stack.cm-inline-ready>:is(.cm-inline-today,.cm-inline-balance){padding:4px 0;min-height:22px;font-size:12px;border:0;background:transparent;box-shadow:none;gap:4px;align-self:start}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) :is(.cm-num,.cm-bbox-pct,.cm-bbox-label){font-size:12px}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) .cm-bbox-head{gap:4px;margin:0 0 4px;min-height:19px}.cm-inline-ready .cm-inline-balance .cm-balance-name a{display:none}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) :is(.cm-bal-label,.cm-balance-name){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) .cm-num{min-width:0;overflow:hidden;text-overflow:ellipsis}.cm-inline-ready .cm-today-values{gap:4px;flex-wrap:wrap}.cm-inline-ready .cm-inline-today>.cm-num{flex:1;text-align:right}
        body .cm-footer-stack.cm-inline-ready>.cm-inline-today{padding-left:var(--cm-sidebar-inset)}body .cm-footer-stack.cm-inline-ready>.cm-inline-balance{padding-right:var(--cm-sidebar-inset)}
        body .cm-footer-stack.cm-inline-ready>:is(.cm-inline-today,.cm-inline-balance){height:auto;align-items:flex-start;line-height:19px}.cm-inline-ready .cm-inline-balance .cm-bbox-head{line-height:19px}.cm-inline-ready .cm-inline-today .cm-today-values{display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:0;line-height:19px}.cm-inline-ready .cm-today-values>[data-cm-today]{max-width:100%;overflow:hidden;text-overflow:ellipsis}.cm-inline-ready .cm-today-values>[data-cm-today=cost]{order:0}.cm-inline-ready .cm-today-values>[data-cm-today=tokens]{order:1}
`;const g=".cm-footer-stack:not(.rail,.cm-inline-ready)>[data-cm-display=today]:is(.cm-foot,.cm-simple-summary)",o=g+":not(:has([data-daily-rows])):has(.cm-today-values[data-long], [data-cm-today] ~ [data-cm-unit-price])",i=g+":has([data-daily-rows])",r=".cm-footer-stack.cm-inline-ready>.cm-inline-today",m=`:is(${o},${i},${r})`;return s+=`
        .cm-footer-stack [data-cm-amount]{min-width:0;max-width:100%;overflow-wrap:anywhere}
        .cm-footer-stack .cm-today-plan{color:var(--dsw-alias-label-secondary);font-weight:400}
        .cm-footer-stack.summary .cm-today-values{align-items:baseline;justify-content:flex-end}
        ${o}{grid-template-columns:auto minmax(0,1fr) fit-content(48%);gap:1px 6px}
        body ${r}{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 4px;align-items:baseline}
        /* Give Plan room, but let a precise balance keep its digits together.
           Wrap the label first. Bound the intrinsic width of very large amounts
           so they cannot push today's column out of a narrow sidebar. */
        body .cm-footer-stack.cm-inline-ready:not(.rail):has(>.cm-inline-today [data-cm-today=cost][data-cm-amount=plan]){grid-template-columns:minmax(0,1.52fr) minmax(min-content,1fr);column-gap:8px}
        body .cm-footer-stack.cm-inline-ready>.cm-inline-balance.cm-foot,body .cm-footer-stack.cm-inline-ready>.cm-inline-balance .cm-bbox-head{min-width:0;width:100%;flex-wrap:wrap;row-gap:0}
        .cm-inline-ready .cm-inline-balance .cm-num.cm-bal-amt{flex-shrink:1;max-width:8.6em;white-space:normal;overflow-wrap:break-word}
        .cm-inline-ready .cm-inline-balance .cm-balance-name{max-width:8.6em}
        ${r} [data-cm-today=cost][data-cm-amount=plan]{font-size:11px;font-weight:500}
        ${m}>.cm-num,${m} .cm-today-values{display:contents}
        ${m} .cm-today-values>span{white-space:normal;overflow-wrap:anywhere;overflow:visible;min-width:0}
        :where(${m}) .cm-today-values>span{text-align:end;justify-self:end}
        :is(${o},${r}) [data-cm-today=cost]{grid-area:1/2/2/-1;font-weight:600}
        :is(${o},${r}) [data-cm-today=tokens]{color:var(--dsw-alias-label-secondary);font-weight:400}
        ${i}{grid-template-columns:auto minmax(0,1fr) fit-content(45%);gap:1px 6px;line-height:17px}
        ${i} [data-cm-amount=api]{grid-area:1/3;font-weight:600}
        ${i} [data-cm-today=tokens]{grid-area:1/2;justify-self:start;text-align:start;font-weight:400}
        ${i}:not(:has([data-cm-amount=api])) [data-cm-today=tokens]{grid-column:2/-1;justify-self:end}
        ${i} [data-cm-amount=plan],${r} .cm-today-values>.cm-today-plan{display:flex;align-items:baseline;justify-self:stretch;gap:0 4px;flex-wrap:wrap;text-align:start;font-size:11px;font-weight:400;color:var(--dsw-alias-label-secondary);margin:0}
        ${i} [data-long]>[data-cm-amount=api]{grid-column:2/-1}
        ${i} [data-long]:has([data-cm-amount=api])>[data-cm-today=tokens]{grid-area:2/1/3/-1}
        ${i} [data-cm-amount=plan]{grid-column:1/-1;order:3}
        [data-cm-amount=plan]>span{margin-inline-start:auto;text-align:end;font-variant-numeric:tabular-nums}
        ${i} [data-cm-unit-price]{grid-column:1/-1;order:4;justify-self:stretch}
        ${i} [data-cm-unit-price]::before{content:attr(data-cm-unit-price);float:inline-start}
        ${o} .cm-today-values>[data-cm-today=tokens]{grid-area:2/1/3/-1;justify-self:start;text-align:start}
        ${o}:has([data-cm-unit-price]) .cm-today-values>[data-cm-today=tokens]{grid-column-end:3}
        ${o} [data-cm-unit-price]{grid-area:2/3}
        ${o}:not(:has([data-cm-today=tokens])) [data-cm-unit-price]{grid-column:1/-1}
        ${o}:not(:has([data-cm-today=cost])) .cm-today-values>[data-cm-today=tokens]{grid-area:1/2/2/-1;justify-self:end}
        ${r} .cm-today-values>span:not([data-cm-today=cost]){grid-column:1/-1;order:4;line-height:17px}
        ${r} .cm-today-values>span:first-child:not([data-cm-today=cost]){grid-area:1/2;line-height:19px}
        ${r} .cm-today-values>.cm-today-plan{order:3}
      `,s}const f=L?.(x),y=s=>typeof s=="string"&&/^(balance|customBalance(?::\d{1,2})?|today|peak|models|go|budget|codex|(plan|gateway):[A-Za-z0-9_-]{1,100})$/.test(s);function w(s,g,o,i,r){const m=[...new Set([...s,...g])].filter(z=>y(z)&&z!==o),$=m.indexOf(i);return!y(o)||o===i||$<0||!g.includes(o)?null:(m.splice($+Number(r),0,o),m.slice(0,64))}function u(s,g,o,{useRenderedDocuments:i=!1}={}){const r=document.createElement("style");f?.managed||(r.textContent=x(),document.head.appendChild(r),f?.track(r));const m=new Map;let $=!1;function z(l){if($||!l?.body||m.has(l))return;const v=l.defaultView??globalThis;let b=null;const I=e=>{const t=[...e.children],a=t.filter(c=>c.dataset.cmDisplay),n=a.find(c=>c.dataset.cmDisplay==="today"),d=a.find(c=>c.dataset.cmDisplay==="balance")??a.find(c=>c.dataset.cmDisplay.startsWith("customBalance")),p=D&&e.classList.contains("same-line")&&!e.classList.contains("rail")&&n&&d,k=(c,R,F)=>{c.classList.contains(R)!==F&&c.classList.toggle(R,F)};k(e,"cm-inline-ready",!!p);for(const c of t)k(c,"cm-inline-today",!!p&&c===n),k(c,"cm-inline-balance",!!p&&c===d);p?e.style.setProperty("--cm-inline-row",Math.min(a.indexOf(n),a.indexOf(d))+1):e.style.removeProperty("--cm-inline-row")},h=new Set;let j=0,S=!1,D=!1,O=!1;const J=()=>{if(j=0,S)return;const e=O?l.querySelectorAll(".cm-footer-stack"):h;for(const t of e)t.isConnected&&t.ownerDocument===l&&t.classList.contains("cm-footer-stack")&&I(t);h.clear(),O=!1,A.takeRecords()},B=()=>{!j&&!S&&(j=v.requestAnimationFrame(J))},A=new v.MutationObserver(e=>{if(!O){for(const t of e){const{target:a}=t;if(a.classList.contains("cm-footer-stack")&&h.add(a),t.type==="attributes"){(t.attributeName==="data-cm-display"||a.hasAttribute("data-cm-display"))&&a.parentElement?.classList.contains("cm-footer-stack")&&h.add(a.parentElement);continue}for(const n of t.addedNodes)if(n.nodeType===1&&(n.classList.contains("cm-footer-stack")&&h.add(n),n.firstElementChild))for(const d of n.querySelectorAll(".cm-footer-stack"))h.add(d)}h.size&&B()}}),P=()=>{const e=g?.getSnapshot().state?.config?.sidebarTodayBalanceInline===!0;e!==D&&(D=e,A.disconnect(),e&&A.observe(l.body,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["class","data-cm-display"]}),O=!0,B())},G=g?.subscribe(P);P();const C=e=>e?.closest?.(".cm-sidebar-selection"),T=e=>[...e.querySelectorAll("[data-cm-order-key]")].map(t=>({node:t,key:t.dataset.cmOrderKey})).filter((t,a,n)=>y(t.key)&&n.findIndex(d=>d.key===t.key)===a),E=()=>{b?.root.querySelectorAll("[data-cm-order-drop]").forEach(e=>e.removeAttribute("data-cm-order-drop")),b=null},M=(e,t,a,n)=>{const d=JSON.parse(e.dataset.cmOrder||"[]"),p=w(d,T(e).map(k=>k.key),t,a,n);p&&JSON.stringify(d)!==JSON.stringify(p)&&e.dispatchEvent(new v.CustomEvent("cost-meter:sidebar-reorder",{detail:p}))},U=e=>{const t=e.target.closest?.("[data-cm-order-key]"),a=C(t);!a||!y(t.dataset.cmOrderKey)||(b={root:a,key:t.dataset.cmOrderKey},e.dataTransfer.effectAllowed="move",e.dataTransfer.setData("application/x-dsh-cost-sidebar",b.key),e.stopPropagation())},N=e=>{if(!b)return null;const t=C(e.target);if(t!==b.root)return null;const a=T(t).find(n=>n.node===e.target||n.node.contains(e.target));return!a||a.key===b.key?null:{...a,after:e.clientY>a.node.getBoundingClientRect().top+a.node.getBoundingClientRect().height/2}},_={dragstart:U,dragover:e=>{const t=N(e);t&&(e.preventDefault(),e.stopPropagation(),e.dataTransfer.dropEffect="move",b.root.querySelectorAll("[data-cm-order-drop]").forEach(a=>a.removeAttribute("data-cm-order-drop")),t.node.dataset.cmOrderDrop=t.after?"after":"before")},drop:e=>{const t=N(e),a=b;t&&(e.preventDefault(),e.stopPropagation(),E(),M(a.root,a.key,t.key,t.after))},dragend:E,keydown:e=>{if(e.key==="Escape"){E();return}const t=e.target.closest?.("[data-cm-order-key]"),a=C(t);if(!a||!["ArrowUp","ArrowDown"].includes(e.key))return;const n=T(a),d=n.findIndex(k=>k.key===t.dataset.cmOrderKey),p=n[d+(e.key==="ArrowUp"?-1:1)];p&&(e.preventDefault(),e.stopPropagation(),M(a,t.dataset.cmOrderKey,p.key,e.key==="ArrowDown"))}};for(const[e,t]of Object.entries(_))l.addEventListener(e,t,!0);const K=()=>{S=!0,G?.(),A.disconnect(),h.clear(),v.cancelAnimationFrame(j),E();for(const[e,t]of Object.entries(_))l.removeEventListener(e,t,!0);v.removeEventListener?.("pagehide",K),m.delete(l)};m.set(l,K),v.addEventListener?.("pagehide",K)}return i||z(document),s.effect(()=>()=>{$=!0;for(const l of m.values())l();r.remove()},"cost-meter: display preview reorder"),{observeDocument:z}}return{mount:u,move:w}}});
