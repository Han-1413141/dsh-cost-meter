/** Community entry, loaded only when opening Cost settings. */
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.community.js',
  factory: (require, defineStyles) => {
    const uiMode = locale => locale?.text ? locale : locale === 'en'
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    function stylesheetText() {
      return `
        .cm-community-notice{
          display:flex;align-items:center;gap:8px;min-width:0;margin-block:-12px -10px;padding-block:2px;padding-inline:10px 4px;
          border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5
        }
        .cm-community-notice>svg{flex:none}
        .cm-community-copy{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 10px;min-width:0;overflow-wrap:anywhere}
        .cm-community-notice button{
          display:grid;place-items:center;flex:none;margin-inline-start:auto;border:0;background:none;border-radius:6px;
          width:28px;height:28px;padding:0;color:inherit;cursor:pointer
        }
        .cm-community-notice button:hover{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,currentColor 7%,transparent)}
        .cm-community-notice a,.cm-community-entry a{color:var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary,#4d6bfe));text-decoration:none}
        .cm-community-notice a:hover,.cm-community-entry a:hover{text-decoration:underline}
        .cm-community-entry{display:flex;border-top:1px solid var(--dsw-alias-border-l1);padding-top:12px;font-size:12px}
        .cm-community-notice :focus-visible,.cm-community-entry a:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#4d6bfe);outline-offset:2px;border-radius:4px}
        @media (max-width:1023px){.cm-community-notice{gap:6px;padding-inline:8px 2px}}
        @media (pointer:coarse){.cm-community-notice button{width:36px;height:36px}}
        body[data-dsh-pocket-layout="mobile"] .cm-community-notice button{width:36px;height:36px}
      `
    }
    const sheet = defineStyles?.(stylesheetText)
    const React = require('react')
    const { createElement: el, useState, useEffect } = React
    // Keep this key across releases: updating the plugin must not renew the notice.
    const SEEN_KEY = 'dsh-cost-meter:community-notice-seen'
    // Star 入口只做导航：点击前不产生任何请求，因此不需要进 dshhub 网络白名单。
    const STAR_URL = 'https://github.com/Han-1413141/dsh-cost-meter/stargazers'
    const listeners = new Set()
    let dismissed = false
    function hasSeen() {
      if (dismissed) return true
      try { return window.localStorage.getItem(SEEN_KEY) === '1' } catch (_) { return false }
    }
    function Community({ locale, footer = false }) {
      const [seen, setSeen] = useState(hasSeen)
      const en = uiMode(locale)
      const url = 'https://github.com/Han-1413141/dsh-cost-meter/blob/master/' + (en ? 'README.en.md#community' : 'README.zh-CN.md#交流与反馈')
      const dismiss = () => {
        dismissed = true
        try { window.localStorage.setItem(SEEN_KEY, '1') } catch (_) { /* Closing still works without browser storage. */ }
        setSeen(true)
        for (const update of listeners) update(true)
      }
      useEffect(() => {
        listeners.add(setSeen)
        const sync = event => { if (event.key === SEEN_KEY && event.newValue === '1') { dismissed = true; for (const update of listeners) update(true) } }
        window.addEventListener('storage', sync)
        return () => { listeners.delete(setSeen); window.removeEventListener('storage', sync) }
      }, [])
      const linkProps = { href: url, target: '_blank', rel: 'noopener noreferrer' }
      const starProps = { href: STAR_URL, target: '_blank', rel: 'noopener noreferrer' }
      // 页脚两个入口共用 .cm-community-copy 的 flex 与 gap，窄宽度自动换行，不再新增样式。
      if (footer) return seen ? el('footer', { className: 'cm-community-entry' },
        el('span', { className: 'cm-community-copy' },
          el('a', linkProps, uiText(en, '交流与反馈 ↗', 'Community & feedback ↗')),
          el('a', starProps, uiText(en, '点个 Star ↗', 'Star on GitHub ↗')))) : null
      if (seen) return null
      const icon = (size, d) => el('svg', {
        width: size, height: size, viewBox: '0 0 20 20', 'aria-hidden': true, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      }, el('path', { d }))
      return el('aside', { className: 'cm-community-notice', role: 'status' },
        icon(16, 'M5 3h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H9l-5 3v-3.2A3 3 0 0 1 2 12V6a3 3 0 0 1 3-3ZM6 9h.1M10 9h.1M14 9h.1'),
        el('span', { className: 'cm-community-copy' },
          el('span', null, uiText(en, '插件交流群已开放', 'The plugin WeChat group is open')),
          el('a', linkProps, uiText(en, '查看二维码 ↗', 'View QR code ↗'))),
        el('button', { type: 'button', 'aria-label': uiText(en, '关闭交流群提示', 'Dismiss community notice'), onClick: dismiss },
          icon(14, 'M4 4l12 12M16 4 4 16')))
    }
    function mount(ctx) {
      const style = document.createElement('style')
      if (!sheet?.managed) {
        style.textContent = stylesheetText()
        document.head.appendChild(style)
        sheet?.track(style)
      }
      ctx.effect(() => () => style.remove(), 'cost-meter: community styles')
      return Community
    }
    return { mount }
  },
})
