;(C=>(function(g){const p=window.__ModuleLoader__,f=p[Symbol.for("@dsh-plugin/dsh-loader:load-wrap")];return(g.id==="dsh-cost-meter"&&p.load===f?.ours&&typeof f.original=="function"?f.original:p.load).call(p,g)})((function(g){const p={},f=h=>{const u=new Map,c={managed:!1,track(o){for(const[i,r]of u)r==="manual"&&i.isConnected===!1&&u.delete(i);o&&u.set(o,"manual")},ref(){let o;return i=>{o&&u.delete(o),i&&u.set(i,"react"),o=i}}},y=(g.chunk??"client.js").replace(/\.js$/,".css");return p[y]={text(){c.managed=!0;for(const[o,i]of u)i==="react"?o.media="not all":o.remove();return u.clear(),h()}},c};return{...g,meta:()=>({stylesheets:p}),factory:h=>g.factory(h,f)}})(C)))({id:"dsh-cost-meter",chunk:"client.sidebar-order.js",factory:(C,O)=>{function g(){let c=`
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
      `;c+=`        body .cm-footer-stack.cm-inline-ready:not(.rail){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:10px;align-items:start}.cm-inline-ready>[data-cm-display]{grid-column:1/-1;min-width:0}.cm-inline-ready>.cm-inline-today{grid-column:1;grid-row:var(--cm-inline-row)}.cm-inline-ready>.cm-inline-balance{grid-column:2;grid-row:var(--cm-inline-row)}
        body .cm-footer-stack.cm-inline-ready>:is(.cm-inline-today,.cm-inline-balance){padding:4px 0;min-height:22px;font-size:12px;border:0;background:transparent;box-shadow:none;gap:4px;align-self:start}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) :is(.cm-num,.cm-bbox-pct,.cm-bbox-label){font-size:12px}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) .cm-bbox-head{gap:4px;margin:0 0 4px;min-height:19px}.cm-inline-ready .cm-inline-balance .cm-balance-name a{display:none}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) :is(.cm-bal-label,.cm-balance-name){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) .cm-num{min-width:0;overflow:hidden;text-overflow:ellipsis}.cm-inline-ready .cm-today-values{gap:4px;flex-wrap:wrap}.cm-inline-ready .cm-inline-today>.cm-num{flex:1;text-align:right}
        body .cm-footer-stack.cm-inline-ready>.cm-inline-today{padding-left:var(--cm-sidebar-inset)}body .cm-footer-stack.cm-inline-ready>.cm-inline-balance{padding-right:var(--cm-sidebar-inset)}
        body .cm-footer-stack.cm-inline-ready>:is(.cm-inline-today,.cm-inline-balance){height:auto;align-items:flex-start;line-height:19px}.cm-inline-ready .cm-inline-balance .cm-bbox-head{line-height:19px}.cm-inline-ready .cm-inline-today .cm-today-values{display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:0;line-height:19px}.cm-inline-ready .cm-today-values>[data-cm-today]{max-width:100%;overflow:hidden;text-overflow:ellipsis}.cm-inline-ready .cm-today-values>[data-cm-today=cost]{order:0}.cm-inline-ready .cm-today-values>[data-cm-today=tokens]{order:1}
`;const y=".cm-footer-stack:not(.rail,.cm-inline-ready)>[data-cm-display=today]:is(.cm-foot,.cm-simple-summary)",o=y+":not(:has([data-daily-rows])):has(.cm-today-values[data-long], [data-cm-today] ~ [data-cm-unit-price])",i=y+":has([data-daily-rows])",r=".cm-footer-stack.cm-inline-ready>.cm-inline-today",s=`:is(${o},${i},${r})`;return c+=`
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
        ${s}>.cm-num,${s} .cm-today-values{display:contents}
        ${s} .cm-today-values>span{white-space:normal;overflow-wrap:anywhere;overflow:visible;min-width:0}
        :where(${s}) .cm-today-values>span{text-align:end;justify-self:end}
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
      `,c}const p=O?.(g),f=c=>typeof c=="string"&&/^(balance|customBalance(?::\d{1,2})?|today|peak|models|go|budget|codex|(plan|gateway):[A-Za-z0-9_-]{1,100})$/.test(c);function h(c,y,o,i,r){const s=[...new Set([...c,...y])].filter(v=>f(v)&&v!==o),k=s.indexOf(i);return!f(o)||o===i||k<0||!y.includes(o)?null:(s.splice(k+Number(r),0,o),s.slice(0,64))}function u(c,y,o,{useRenderedDocuments:i=!1}={}){const r=document.createElement("style");p?.managed||(r.textContent=g(),document.head.appendChild(r),p?.track(r));const s=new Map;let k=!1;function v(l){if(k||!l?.body||s.has(l))return;const w=l.defaultView??globalThis;let b=null;const N=e=>{const a=[...e.children].filter(n=>n.dataset.cmDisplay),t=a.find(n=>n.dataset.cmDisplay==="today"),m=a.find(n=>n.dataset.cmDisplay==="balance")??a.find(n=>n.dataset.cmDisplay.startsWith("customBalance")),d=z&&e.classList.contains("same-line")&&!e.classList.contains("rail")&&t&&m,x=(n,M,_)=>{n.classList.contains(M)!==_&&n.classList.toggle(M,_)};x(e,"cm-inline-ready",!!d);for(const n of a)x(n,"cm-inline-today",!!d&&n===t),x(n,"cm-inline-balance",!!d&&n===m);d?e.style.setProperty("--cm-inline-row",Math.min(a.indexOf(t),a.indexOf(m))+1):e.style.removeProperty("--cm-inline-row")};let $=0,A=!1,z=!1;const F=()=>{if($=0,A)return;const e=z?".cm-footer-stack.same-line,.cm-footer-stack.cm-inline-ready":".cm-footer-stack";for(const a of l.querySelectorAll(e))N(a)},T=()=>{!$&&!A&&($=w.requestAnimationFrame(F))},S=new w.MutationObserver(e=>{e.some(a=>a.target.closest?.(".cm-footer-stack")||[...a.addedNodes].some(t=>t.nodeType===1&&(t.matches(".cm-footer-stack")||t.querySelector(".cm-footer-stack"))))&&T()}),K=()=>{const e=y?.getSnapshot().state?.config?.sidebarTodayBalanceInline===!0;e!==z&&(z=e,S.disconnect(),e&&S.observe(l.body,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["class"]}),T())},I=y?.subscribe(K);K();const D=e=>e?.closest?.(".cm-sidebar-selection"),E=e=>[...e.querySelectorAll("[data-cm-order-key]")].map(a=>({node:a,key:a.dataset.cmOrderKey})).filter((a,t,m)=>f(a.key)&&m.findIndex(d=>d.key===a.key)===t),j=()=>{b?.root.querySelectorAll("[data-cm-order-drop]").forEach(e=>e.removeAttribute("data-cm-order-drop")),b=null},q=(e,a,t,m)=>{const d=JSON.parse(e.dataset.cmOrder||"[]"),x=h(d,E(e).map(n=>n.key),a,t,m);x&&JSON.stringify(d)!==JSON.stringify(x)&&e.dispatchEvent(new w.CustomEvent("cost-meter:sidebar-reorder",{detail:x}))},J=e=>{const a=e.target.closest?.("[data-cm-order-key]"),t=D(a);!t||!f(a.dataset.cmOrderKey)||(b={root:t,key:a.dataset.cmOrderKey},e.dataTransfer.effectAllowed="move",e.dataTransfer.setData("application/x-dsh-cost-sidebar",b.key),e.stopPropagation())},B=e=>{if(!b)return null;const a=D(e.target);if(a!==b.root)return null;const t=E(a).find(m=>m.node===e.target||m.node.contains(e.target));return!t||t.key===b.key?null:{...t,after:e.clientY>t.node.getBoundingClientRect().top+t.node.getBoundingClientRect().height/2}},P={dragstart:J,dragover:e=>{const a=B(e);a&&(e.preventDefault(),e.stopPropagation(),e.dataTransfer.dropEffect="move",b.root.querySelectorAll("[data-cm-order-drop]").forEach(t=>t.removeAttribute("data-cm-order-drop")),a.node.dataset.cmOrderDrop=a.after?"after":"before")},drop:e=>{const a=B(e),t=b;a&&(e.preventDefault(),e.stopPropagation(),j(),q(t.root,t.key,a.key,a.after))},dragend:j,keydown:e=>{if(e.key==="Escape"){j();return}const a=e.target.closest?.("[data-cm-order-key]"),t=D(a);if(!t||!["ArrowUp","ArrowDown"].includes(e.key))return;const m=E(t),d=m.findIndex(n=>n.key===a.dataset.cmOrderKey),x=m[d+(e.key==="ArrowUp"?-1:1)];x&&(e.preventDefault(),e.stopPropagation(),q(t,a.dataset.cmOrderKey,x.key,e.key==="ArrowDown"))}};for(const[e,a]of Object.entries(P))l.addEventListener(e,a,!0);const L=()=>{A=!0,I?.(),S.disconnect(),w.cancelAnimationFrame($),j();for(const[e,a]of Object.entries(P))l.removeEventListener(e,a,!0);w.removeEventListener?.("pagehide",L),s.delete(l)};s.set(l,L),w.addEventListener?.("pagehide",L)}return i||v(document),c.effect(()=>()=>{k=!0;for(const l of s.values())l();r.remove()},"cost-meter: display preview reorder"),{observeDocument:v}}return{mount:u,move:h}}});
