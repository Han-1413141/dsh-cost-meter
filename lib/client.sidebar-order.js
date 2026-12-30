;(K=>(function(p){const m=window.__ModuleLoader__,l=m[Symbol.for("@dsh-plugin/dsh-loader:load-wrap")];return(p.id==="dsh-cost-meter"&&m.load===l?.ours&&typeof l.original=="function"?l.original:m.load).call(m,p)})((function(p){const m={},l=x=>{const u=new Set,r={managed:!1,track(c){c&&u.add(c)}},b=(p.chunk??"client.js").replace(/\.js$/,".css");return m[b]={text(){r.managed=!0;for(const c of u)c.remove();return u.clear(),x()}},r};return{...p,meta:()=>({stylesheets:m}),factory:x=>p.factory(x,l)}})(K)))({id:"dsh-cost-meter",chunk:"client.sidebar-order.js",factory:(K,A)=>{function p(){let r=`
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
        .cm-footer-stack.text-only:not(.rail) .cm-mm,.cm-footer-stack.text-only:not(.rail,.simple) .cm-go-card>summary{display:flex;flex-direction:row;flex-wrap:wrap;gap:2px 12px;align-items:center}
        .cm-footer-stack.text-only:not(.rail) .cm-mm>.cm-mm-title,.cm-footer-stack.text-only:not(.rail,.simple) .cm-go-card .cm-bbox-head,.cm-footer-stack.text-only:not(.rail) .cm-codex-head,.cm-footer-stack.text-only:not(.rail) .cm-mm-reset{flex:1 0 100%;min-width:0}
        .cm-footer-stack.text-only:not(.rail) .cm-mm-row:not(.cm-mm-title){gap:4px;padding:0;min-width:0;max-width:100%}
        .cm-footer-stack.text-only:not(.rail,.simple) .cm-go-vertical .cm-mm-row{flex-basis:100%}
        .cm-footer-stack.text-only .cm-mm-row .cm-bbox-label{max-width:115px;flex:0 1 auto}.cm-footer-stack.text-only .cm-mm-row .cm-bbox-pct{min-width:0}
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
        /* Keep tokens near the label so the centre of the row remains a drag target in Display. */
        .cm-footer-stack:not(.cm-inline-ready,.summary) [data-cm-display=today]>.cm-num:has(.cm-today-values[data-both=true]){flex:1}
        .cm-footer-stack:not(.cm-inline-ready,.summary) .cm-today-values[data-both=true]{display:flex}
        .cm-footer-stack:not(.cm-inline-ready,.summary) .cm-today-values[data-both=true]>[data-cm-today=tokens]{margin-inline-end:auto}
        .cm-footer-stack .cm-today-values>[data-cm-unit-price]{color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:400;order:1;overflow-wrap:anywhere;white-space:normal;text-align:end}
        .cm-footer-stack:not(.cm-inline-ready) [data-cm-display=today]>.cm-num [data-cm-today=cost]{order:2}
        body .cm-footer-stack:not(.rail,.cm-inline-ready)>[data-cm-display=today].cm-foot{height:auto;min-height:26px;padding-block:2px}
        .cm-icons-amount [data-cm-unit-price],.cm-inline-ready .cm-inline-today [data-cm-unit-price]{display:none}
        [data-cm-order-drop=before]{box-shadow:0 -2px var(--dsw-alias-state-business-primary,#4d6bfe)!important}
        [data-cm-order-drop=after]{box-shadow:0 2px var(--dsw-alias-state-business-primary,#4d6bfe)!important}
      `;return r+=`        body .cm-footer-stack.cm-inline-ready:not(.rail){display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:10px;align-items:start}.cm-inline-ready>[data-cm-display]{grid-column:1/-1;min-width:0}.cm-inline-ready>.cm-inline-today{grid-column:1;grid-row:var(--cm-inline-row)}.cm-inline-ready>.cm-inline-balance{grid-column:2;grid-row:var(--cm-inline-row)}
        body .cm-footer-stack.cm-inline-ready>:is(.cm-inline-today,.cm-inline-balance){padding:4px 0;min-height:22px;font-size:12px;border:0;background:transparent;box-shadow:none;gap:4px;align-self:start}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) :is(.cm-num,.cm-bbox-pct,.cm-bbox-label){font-size:12px}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) .cm-bbox-head{gap:4px;margin:0 0 4px;min-height:19px}.cm-inline-ready .cm-inline-balance .cm-balance-name a{display:none}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) :is(.cm-bal-label,.cm-balance-name){min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cm-inline-ready :is(.cm-inline-today,.cm-inline-balance) .cm-num{min-width:0;overflow:hidden;text-overflow:ellipsis}.cm-inline-ready .cm-today-values{gap:4px;flex-wrap:wrap}.cm-inline-ready .cm-inline-today>.cm-num{flex:1;text-align:right}
        body .cm-footer-stack.cm-inline-ready>.cm-inline-today{padding-left:var(--cm-sidebar-inset)}body .cm-footer-stack.cm-inline-ready>.cm-inline-balance{padding-right:var(--cm-sidebar-inset)}
        body .cm-footer-stack.cm-inline-ready>:is(.cm-inline-today,.cm-inline-balance){height:auto;align-items:flex-start;line-height:19px}.cm-inline-ready .cm-inline-balance .cm-bbox-head{line-height:19px}.cm-inline-ready .cm-inline-today .cm-today-values{display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;gap:0;line-height:19px}.cm-inline-ready .cm-today-values>[data-cm-today]{max-width:100%;overflow:hidden;text-overflow:ellipsis}.cm-inline-ready .cm-today-values>[data-cm-today=cost]{order:0}.cm-inline-ready .cm-today-values>[data-cm-today=tokens]{order:1}
`,r}const m=A?.(p),l=r=>typeof r=="string"&&/^(balance|customBalance(?::\d{1,2})?|today|peak|models|go|budget|codex|(plan|gateway):[A-Za-z0-9_-]{1,100})$/.test(r);function x(r,b,c,v,g){const y=[...new Set([...r,...b])].filter(k=>l(k)&&k!==c),w=y.indexOf(v);return!l(c)||c===v||w<0||!b.includes(c)?null:(y.splice(w+Number(g),0,c),y.slice(0,64))}function u(r,b,c,{useRenderedDocuments:v=!1}={}){const g=document.createElement("style");m?.managed||(g.textContent=p(),document.head.appendChild(g),m?.track(g));const y=new Map;let w=!1;function k(n){if(w||!n?.body||y.has(n))return;const h=n.defaultView??globalThis;let f=null;const F=e=>{const t=[...e.children].filter(o=>o.dataset.cmDisplay),a=t.find(o=>o.dataset.cmDisplay==="today"),i=t.find(o=>o.dataset.cmDisplay==="balance")??t.find(o=>o.dataset.cmDisplay.startsWith("customBalance")),s=e.classList.contains("same-line")&&!e.classList.contains("rail")&&a&&i,d=(o,M,N)=>{o.classList.contains(M)!==N&&o.classList.toggle(M,N)};d(e,"cm-inline-ready",!!s);for(const o of t)d(o,"cm-inline-today",!!s&&o===a),d(o,"cm-inline-balance",!!s&&o===i);s?e.style.setProperty("--cm-inline-row",Math.min(t.indexOf(a),t.indexOf(i))+1):e.style.removeProperty("--cm-inline-row")};let O=0,S=!1,C=!1;const I=()=>{if(O=0,!S)for(const e of n.querySelectorAll(".cm-footer-stack.same-line,.cm-footer-stack.cm-inline-ready"))F(e)},T=()=>{!O&&!S&&(O=h.requestAnimationFrame(I))},D=new h.MutationObserver(e=>{e.some(t=>t.target.closest?.(".cm-footer-stack")||[...t.addedNodes].some(a=>a.nodeType===1&&(a.matches(".cm-footer-stack")||a.querySelector(".cm-footer-stack"))))&&T()}),q=()=>{const e=b?.getSnapshot().state?.config?.sidebarTodayBalanceInline===!0;e!==C&&(C=e,D.disconnect(),e&&D.observe(n.body,{childList:!0,subtree:!0,attributes:!0,attributeFilter:["class"]}),T())},J=b?.subscribe(q);q();const j=e=>e?.closest?.(".cm-sidebar-selection"),E=e=>[...e.querySelectorAll("[data-cm-order-key]")].map(t=>({node:t,key:t.dataset.cmOrderKey})).filter((t,a,i)=>l(t.key)&&i.findIndex(s=>s.key===t.key)===a),z=()=>{f?.root.querySelectorAll("[data-cm-order-drop]").forEach(e=>e.removeAttribute("data-cm-order-drop")),f=null},B=(e,t,a,i)=>{const s=JSON.parse(e.dataset.cmOrder||"[]"),d=x(s,E(e).map(o=>o.key),t,a,i);d&&JSON.stringify(s)!==JSON.stringify(d)&&e.dispatchEvent(new h.CustomEvent("cost-meter:sidebar-reorder",{detail:d}))},R=e=>{const t=e.target.closest?.("[data-cm-order-key]"),a=j(t);!a||!l(t.dataset.cmOrderKey)||(f={root:a,key:t.dataset.cmOrderKey},e.dataTransfer.effectAllowed="move",e.dataTransfer.setData("application/x-dsh-cost-sidebar",f.key),e.stopPropagation())},P=e=>{if(!f)return null;const t=j(e.target);if(t!==f.root)return null;const a=E(t).find(i=>i.node===e.target||i.node.contains(e.target));return!a||a.key===f.key?null:{...a,after:e.clientY>a.node.getBoundingClientRect().top+a.node.getBoundingClientRect().height/2}},_={dragstart:R,dragover:e=>{const t=P(e);t&&(e.preventDefault(),e.stopPropagation(),e.dataTransfer.dropEffect="move",f.root.querySelectorAll("[data-cm-order-drop]").forEach(a=>a.removeAttribute("data-cm-order-drop")),t.node.dataset.cmOrderDrop=t.after?"after":"before")},drop:e=>{const t=P(e),a=f;t&&(e.preventDefault(),e.stopPropagation(),z(),B(a.root,a.key,t.key,t.after))},dragend:z,keydown:e=>{if(e.key==="Escape"){z();return}const t=e.target.closest?.("[data-cm-order-key]"),a=j(t);if(!a||!["ArrowUp","ArrowDown"].includes(e.key))return;const i=E(a),s=i.findIndex(o=>o.key===t.dataset.cmOrderKey),d=i[s+(e.key==="ArrowUp"?-1:1)];d&&(e.preventDefault(),e.stopPropagation(),B(a,t.dataset.cmOrderKey,d.key,e.key==="ArrowDown"))}};for(const[e,t]of Object.entries(_))n.addEventListener(e,t,!0);const L=()=>{S=!0,J?.(),D.disconnect(),h.cancelAnimationFrame(O),z();for(const[e,t]of Object.entries(_))n.removeEventListener(e,t,!0);h.removeEventListener?.("pagehide",L),y.delete(n)};y.set(n,L),h.addEventListener?.("pagehide",L)}return v||k(document),r.effect(()=>()=>{w=!0;for(const n of y.values())n();g.remove()},"cost-meter: display preview reorder"),{observeDocument:k}}return{mount:u,move:x}}});
