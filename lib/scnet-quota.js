import { dirname, join } from 'node:path'
import { scnetTokenPlanWindows } from './coding-plans.js'
import { planProviderIdOf, scnetQuotaMatcher } from './plan-billing.js'
import { scnetCreditView, readScnetSnapshot } from './scnet-snapshot.js'
import { createScnetConsoleReader, scnetConsoleMessage } from './scnet-console.js'
import { createScnetRouteReader } from './scnet-routes.js'
import { scnetWebMessage } from './scnet-web.js'

function localEstimate(ledger, plan, account, routes, now, locale) {
  const exclusions = new Set()
  const belongs = scnetQuotaMatcher(ledger.config.planBilling, plan, account, routes, exclusions)
  const result = scnetTokenPlanWindows(ledger.days, account ?? plan, now, undefined, belongs, locale, exclusions)
  if (!result) return { status: 'off', windows: {}, fetchedAt: now, message: locale === 'en'
    ? 'Enter a positive monthly SCNet credit limit.' : '请填写大于 0 的 SCNet 月度 Credits 额度。' }
  return { status: 'ok', windows: result.windows, message: result.message, fetchedAt: now }
}

// All accounts use one ledger revision and one set of resolved routes. The console
// and external file are primary-account readings, never additive billing inputs.
export function createScnetQuota(ctx, web) {
  const routes = createScnetRouteReader(ctx)
  const remote = createScnetConsoleReader(ctx)
  let revision = 0
  return {
    invalidateRoutes() {
      routes.invalidate()
      revision++
    },
    invalidate() {
      remote.invalidate()
      routes.invalidate()
      revision++
    },
    async read(ledger, plan, locale, { force, localOnly }) {
      const before = revision
      await web?.read(plan, { force, localOnly })
      const native = web && web.state() !== 'idle'
      const legacy = !native && plan.useScnetPlan
      let result = legacy ? await remote.read({ force, localOnly }) : null
      if (before !== revision) return null
      const en = locale === 'en'
      // Do not silently substitute another account's snapshot after a web
      // session expires. Only local estimates may accompany that warning.
      const file = native || result && !result.error ? null
        : await readScnetSnapshot(join(dirname(ledger.path), 'scnet_official.json'), plan, Date.now(), locale)
      const accounts = (plan.localAccounts ?? []).filter(row => row.enabled)
      const resolved = await routes.read(force)
      // A simultaneous manual refresh may have completed while a local-only
      // request was reading the file. Do not replace it with an older estimate.
      if (legacy) result = remote.peek() ?? result
      if (before !== revision) return null
      if (native) result = web.peek()
      const source = native ? en ? 'SCNet console' : 'SCNet 控制台' : 'dsh-scnet-plan'
      const snapshot = result && !result.error
        ? scnetCreditView(result, source, result.resetAt ? new Date(result.resetAt).toISOString() : '')
        : file
      // Even if the file or network read yielded to a sibling writer, compute
      // credits from the same ledger that will be returned with this response.
      ledger.refresh()
      const now = Date.now()
      resolved.reserved = new Set((ledger.config.codingPlans?.qwen?.localAccounts ?? []).map(row => row.provider))
      for (const id of resolved.plans) {
        const owner = planProviderIdOf(id)
        if (owner && owner !== 'scnet' || ['deepseek', 'deepseek-account', 'deepseek-official'].includes(id)) {
          resolved.plans.delete(id)
          resolved.unknown.add(id)
        }
      }
      const primary = snapshot ? { status: 'ok', message: '', ...snapshot }
        : localEstimate(ledger, plan, null, resolved, now, locale)
      if (web) primary.scnetWeb = web.state()
      const warning = native ? scnetWebMessage(result?.error, locale) : scnetConsoleMessage(result?.error, locale)
      if (native && (web.isBusy() || warning) && !snapshot) primary.message = ''
      if (warning) primary.message = [warning, primary.message].filter(Boolean).join(' ')
      const ids = set => [...set].filter(id => id.length <= 128 && /^[\p{L}\p{N}_.-]+$/u.test(id))
      primary.scnetRoutes = { plans: ids(resolved.plans), unknown: ids(resolved.unknown), payg: ids(resolved.payg) }
      if (accounts.length) {
        primary.accountLabel = en ? 'Primary account' : '原账号'
        primary.accountQuotas = accounts.map(row => ({
          accountId: row.id, accountLabel: row.label,
          ...localEstimate(ledger, plan, row, resolved, now, locale),
        }))
      }
      return { fetchedAt: now, value: primary, degradedMessage: warning }
    },
  }
}
