/**
 * 内置余额站点登录模板。
 *
 * 背景:声明式 relogin(v1.9.100)把「用账号密码换新会话」交给用户在设置页手填六
 * 个字段——登录地址、方法、Cookie 名、会话字段、写回的变量、前缀。能跑,但对只想
 * 「填账号密码点一下登录」的人是纯负担,而且填错一项就静默失效。
 *
 * 本模块给已知站点写死这套描述:用户只填账号与密码,其余(登录地址、会话 Cookie
 * 名、写回哪个变量、前缀)全部由模板提供。未知站点仍可展开高级项手填,与旧行为
 * 完全兼容。
 *
 * 边界:
 *  · 模板是代码里的常量,不是配置——导入他人账本不会凭空多出登录动作;
 *  · 只登记确认过「账号密码换会话」的站点;Cookie 型站点(小米 MiMo、百度千帆)
 *    的平台本身不做密码登录,归入 Cookie 校验档,不在此列;
 *  · 模板里的账号密码变量名固定(如 TIERFLOW_ACCOUNT),值只存 DSH 凭据库。
 */

/**
 * 每个模板的 login 描述与 customBalances[n].relogin 同构,只是把 url/sessionCookie/
 * applyPrefix 写成固定值,body 里的 {{VAR}} 指向该站点专属的账号密码变量。
 * `hosts` 用于按余额接口主机匹配;`applyVar: null` 表示「写回条目请求头里用到的
 * 第一个占位符」——同一个站点的 Cookie 变量名可能因用户改名而不同。
 */
export const BALANCE_LOGIN_SITES = [
  {
    id: 'tierflow',
    label: '清枢智汇',
    labelEn: 'TierFlow',
    hosts: ['tierflow.cn', 'www.tierflow.cn'],
    console: 'https://tierflow.cn/console',
    login: {
      url: 'https://tierflow.cn/api/user/login',
      method: 'POST',
      body: '{"identifier":"{{TIERFLOW_ACCOUNT}}","password":"{{TIERFLOW_PASSWORD}}"}',
      sessionCookie: 'session',
      applyVar: null,
      applyPrefix: 'session=',
    },
    accountVar: 'TIERFLOW_ACCOUNT',
    passwordVar: 'TIERFLOW_PASSWORD',
  },
]

// 设置页在浏览器的 VM 沙箱里运行,那里没有 URL 全局量;按字符串取主机名,
// 与宿主侧 custom-balance 的解析口径一致(只取 scheme://host[:port] 的 host 段)。
const hostOf = value => {
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(String(value ?? '').trim())
  if (match === null) return ''
  return match[1].replace(/^[^@]*@/, '').toLowerCase()
}

/**
 * 按余额接口地址找匹配的内置模板。
 * @param {string|URL} balanceUrl
 * @returns {object|null}
 */
export function balanceLoginSite(balanceUrl) {
  const host = typeof balanceUrl === 'object' && balanceUrl !== null && typeof balanceUrl.host === 'string'
    ? balanceUrl.host.toLowerCase()
    : hostOf(balanceUrl)
  if (host === '') return null
  const bare = host.startsWith('www.') ? host.slice(4) : host
  return BALANCE_LOGIN_SITES.find(site => site.hosts.some(candidate => {
    const name = candidate.toLowerCase()
    return name === host || (name.startsWith('www.') ? name.slice(4) : name) === bare
  })) ?? null
}

/**
 * 把模板展开成该条目的 relogin 描述。
 * @param {object} site BALANCE_LOGIN_SITES 的一项
 * @param {object} entry customBalances[n]
 * @returns {object}
 */
export function reloginFromSite(site, entry) {
  const cookieHeader = Object.entries(entry?.request?.headers ?? {}).find(([name]) => name.toLowerCase() === 'cookie')?.[1]
  const variable = /^\s*\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}\s*$/.exec(cookieHeader ?? '')
  const applyVar = site.login.applyVar ?? variable?.[1] ?? ''
  const host = hostOf(entry.request.url)
  return {
    url: site.login.url.replace('://' + site.hosts[0] + '/', '://' + host + '/'),
    method: site.login.method,
    body: site.login.body,
    sessionCookie: site.login.sessionCookie,
    ...(applyVar === '' ? {} : { applyVar }),
    applyPrefix: site.login.applyPrefix,
  }
}

/**
 * 该条目是否已由模板覆盖(用户只填了账号密码,没写 url)。
 * 空 relogin({}) 表示「用模板」,旧客户端写下的完整描述仍按原样生效。
 * @param {object} entry
 * @returns {object|null}
 */
export function siteReloginFor(entry) {
  const relogin = entry?.relogin
  if (relogin === null || typeof relogin !== 'object' || Array.isArray(relogin)) return null
  if (typeof relogin.url === 'string' && relogin.url.trim() !== '') return null
  const site = balanceLoginSite(String(entry?.request?.url ?? ''))
  return site === null ? null : { site, relogin: reloginFromSite(site, entry) }
}
