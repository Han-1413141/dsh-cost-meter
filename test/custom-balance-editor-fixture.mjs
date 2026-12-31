import { readFileSync } from 'node:fs'

const editor = readFileSync(new URL('../src/plan-settings/custom-balance.js', import.meta.url), 'utf8')
// 设置页里的登录模板表由构建期注入(build.mjs 的 /* BALANCE_LOGIN_SITES_SOURCE */),
// 源码直拼的测试同样要带上,否则面板里的 balanceLoginSite 会缺失。
const loginSites = readFileSync(new URL('../lib/balance-login-sites.js', import.meta.url), 'utf8').replace(/^export /gm, '')

export function withCustomBalanceEditor(source) {
  const quota = readFileSync(new URL('../src/plan-settings/quota-section.js', import.meta.url), 'utf8')
    .replace('/* QUOTA_SETUP */', () => readFileSync(new URL('../src/plan-settings/quota-setup.js', import.meta.url), 'utf8'))
    .replace('/* QUOTA_FINDER */', () => readFileSync(new URL('../src/plan-settings/quota-finder.js', import.meta.url), 'utf8'))
  const begin = source.indexOf('    function QuotasSection(props)')
  const endQuota = source.indexOf('    function UsagePanel(props)', begin)
  if (begin < 0 || endQuota < 0) throw new Error('Quota section wrapper not found')
  // 这里绕过了 plan-settings/index.js，补上额度面板使用的布局钩子。
  const page = readFileSync(new URL('../src/plan-settings/index.js', import.meta.url), 'utf8')
  const layoutHook = '    const { useLayoutEffect = useEffect } = React\n    const subscriptionCatalog = {}\n'
    + page.slice(page.indexOf('    function QuotaEditor('), page.indexOf('    function GatewayQuotaCard('))
  source = source.slice(0, begin) + layoutHook + quota.replaceAll('el(QuotaSettingsCard,', 'el(PlanQuotaCard,') + source.slice(endQuota)
  const start = source.indexOf('    function CustomBalanceEntryPanel(props)')
  const end = source.indexOf('    function GoQuotaSettings', start)
  if (start < 0 || end < start) throw new Error('Custom balance editor wrapper not found')
  return source.slice(0, start) + loginSites + editor + source.slice(end)
}
