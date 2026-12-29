import { attemptUsage } from './session-billing-events.js'
import { installStepBilling } from './session-step-billing.js'
import { registerCostMeterTypert } from './register-typert.js'
import { traeAccountQuotas } from './trae-quota.js'
import { currencyLedger } from './currency-view.js'
import { decideInitialPricing, officialPriceSyncTable, walletPricingCurrency } from './official-price-sync.js'
/**
 * dsh-cost-meter 宿主插件。
 *
 * 单一 Loader 行(见 cordis.patch.yml)挂载本模块,职责:
 *  1. 打开/维护账本($DSH_HOME/storages/cost-meter/ledger.json);
 *  2. 包裹 `llm/stream` 瀑布,捕获每次模型调用的 usage 块并按官方价格计费;
 *  3. 注册 `costUsage` 会话投影(纯 token 桶 + 按模型拆分,客户端按价表计价);
 *  4. 提供 `costMeter` 服务(手写 typertRemote 绑定,配合 ./typert 清单走
 *     Typert 网关),客户端经 `remote.costMeter.*` 读写状态与配置。
 *
 * 不导入 cordis/dsh-* 运行时包中的 Service/Context 类:仅用 ctx API 与 Node
 * 内建能力,因此与宿主进程共享同一套运行时实例;dsh-credentials 只用于
 * 余额查询的凭证引用构造(credentialRef 为纯函数,无跨实例状态)。
 */

import * as z from './host-zod.js'
import { hostLocaleOf, localeOf, patchLocale, invalidateHostLocale, forgetHostLocale } from './locale.js'
import { HOST_SETTINGS_CACHE_MAX_AGE_MS, readHostModelRouteSetting, readProviderProfileSection, unwrapVolatile, invalidateHostRouteCache, isReadingHostSettings } from './host-settings.js'
import fs from 'node:fs'
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { join, dirname, isAbsolute } from 'node:path'
import { QUERY_ACCOUNT_SOURCES, selectedQueryAccount, queryAccountTarget } from './query-accounts.js'
import { createBalanceAccounts } from './balance-accounts.js'
import { Config, commandCodeSettingsNamespace } from './commandcode-settings-namespace.js'
export { Config }
import { installCommandCodeProvider } from './commandcode-provider.js'
import { createCommandCodeAuth, hasConfiguredCommandCodeAccount, saveCommandCodeCredential } from './commandcode-auth.js'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { Ledger, resolveAccountBilling, applyConfigPatch, localDayKey, pickBalanceInfo, reconcileBalanceDelta, zeroDay, splitLedgerApiCost, repairLedgerPricing, dedupeWrapperProviderDays, unpriceLocalOriginModels, stripSecrets, stripSecretPatch, secretRefOf, readSecret, writeSecret, SECRET_TARGETS, looksLikeSecretHeaderValue } from './store.js'
import { backfillLegacyLedger, importLegacyHistory, repairForkSeed, repairProviderDupes, recomputeLedgerPricingBasis, repairPlanHourBuckets } from './backfill.js'
import { createExchangeRateRefresh } from './exchange-rate-refresh.js'
import { displayUsd, fxRatesOf } from './exchange-rates.js'
import { createLlmStreamBilling } from './billing-stream.js'
import { contextActivity } from './context-activity.js'
import { installBillionContextBilling, syncBillionHooks, syncBillionContextBilling, billionContextBillingStatus } from './billion-context-billing.js'
import { installNativeSearchBilling, nativeSearchReconcile, isNativeSearchUsageEvent } from './native-search-billing.js'
import { requestFeeCostCny } from './web-request-pricing.js'
import { OFFICIAL_PRICING_URL, OFFICIAL_PRICING_URL_ZH, LEGACY_BASE_BOUNDARY, FLASH_PRICE_EFFECTIVE_AT, parsePricingHtml, repairDefaultPeakPrice, upgradeDeepSeekPriceTable, mountMissingDeepSeekFlashModels, costOf, providerPriceEntryFor, buildPriceCatalog, usdFromCost, isWrapperProviderId, wrapperUpstreamProvider, responseModelOfEvent, resolveResponseModelFallback } from './pricing.js'
import { createUsageDeduper, USAGE_DEDUP_WINDOW_MS, usageFingerprint } from './usage-dedup.js'
import { CODING_PLAN_PROVIDERS, CODING_PLAN_PROVIDER_IDS, planCredentialOwner, queryCodingPlan, qwenTokenPlanWindows, emptyCustomBalance, queryCustomBalance, normalizeVolcengineKey } from './coding-plans.js'
import { resolveWorkBuddyCredential } from './workbuddy.js'
import { observeWorkBuddyAccounts } from './workbuddy-statistics.js'
import { recordSamples, buildPlanStats, canonicalWindowKey, quotaWindowStart, aggregateUsageSince, enabledPlanSetOf, billingClassOf, planProviderIdOf, pruneHourBuckets, suggestPlanAutoClasses } from './plan-billing.js'
import { fetchWithRetry, readJsonBounded, readTextBounded } from './net.js'
import { balanceHttpError, balanceRetryState } from './balance-retry.js'
import { createOpenRouterPriceRefresh, lockedOpenRouterIds, releaseOpenRouterLock, repairOpenRouterLedger } from './openrouter-pricing.js'
import { createOpenDesignPriceRefresh } from './opendesign-pricing.js'
import { OPENDESIGN_PROVIDER_IDS, OPEN_DESIGN_QUOTA_FAILURES } from './opendesign.js'
import { startOpenDesignDeviceAuthorization, waitOpenDesignDeviceAuthorization, openAuthorizationPage, resolveOpenDesignWorkspace } from './opendesign-login.js'
import { createOpenRouterCatalog } from './openrouter-catalog.js'
import { queryGatewayQuota, emptyGatewayQuota, managementKeyVarOf, gatewaySourceFingerprint, visibleMagpieQuota } from './gateway-quotas.js'
import { stateSchema, TYPERT, billingStorageOptionsSchema } from './typert.host.js'
import { readLedgerConfigBackup } from './ledger-persistence.js'
import { manageBillionStorage } from './billion-context-storage.js'
import { createModelLabelReader } from './model-labels.js'
// dsh-codex-subscription 兼容(契约 A/C/D):纯本地检测 + 历史 codex 用量归类。
// applyCodexCompatHistory 以别名导入,避免与服务方法/RPC 同名遮蔽。
import { ourFreeModelStatus } from './our-free-model.js'
import { detectCodexSubscription, codexRuntimeEnabled, codexCompatStatus, ensureCodexCompatPlan, applyCodexCompatHistory as applyCodexCompatHistoryToLedger, dismissCodexCompatPrompt } from './codex-subscription-compat.js'
import { modelStatisticsAggregate } from './model-statistics.js'
import { buildLocalSavings } from './local-savings.js'
import { createForecast } from './codex-reset-forecast.js'
import { createPiAiCodexQuota } from './pi-ai-codex-quota.js'
import { createChatgptSubQuota } from './chatgpt-sub-quota.js'
import { createSuperGrokAuth } from './supergrok-auth.js'
import { querySuperGrokGatewayQuota, superGrokSampleWindows } from './supergrok-gateway.js'
// @eddyskywalker/dsh-chatgpt-subscription 兼容(W1):9 条订阅线路 provider 归 Plan。
import { detectChatgptSubscription, ensureChatgptSubscriptionPlan } from './chatgpt-subscription-compat.js'
// 会话存储兼容(T3):宿主装 better-session(@morlay/session-rdb,SQLite)后会话不再落
// JSONL 文件,回填/导入/重定价改由统一记录源读数据库;探测失败按 JSONL 兼容。
import { createSessionRecordSource, probeSessionStorage } from './session-storage-compat.js'
import { customBalanceCredentialVars, customBalanceHostOrigin, isHostRelativeBalanceUrl, resolveCustomBalanceUrl } from './custom-balance.js'
import { loginReloginSession, reloginCredentialVars, resolveRelogin } from './balance-relogin.js'
import { registerPriceCalculator, findRecordedQuote } from './dynamic-pricing.js'
import { queryAgyLinkQuota } from './agy-link-quota.js'
import { queryAntigravityAcpQuota, visibleAntigravityAcpQuota } from './antigravity-acp-quota.js'
import { discoverZaiClaudeCredential, ZAI_CODING_CN_REF, zaiAuthRejected, zaiChinaCredential } from './zai-credentials.js'
import { createScnetQuota } from './scnet-quota.js'
import { createScnetWeb } from './scnet-web.js'
import { createDeepSeekProjects } from './deepseek-projects.js'
import { readExternalUsageSnapshot, externalTodayCostForReconcile } from './external-usage.js'
import { queryQwenCli } from './qwen-cli.js'
import { normalizeTokenPlusCookie } from './tokenplus.js'
import { validModelGoToken } from './modelgo-balance.js'
import { createQuotaModelAccess } from './quota-model-access.js'
import { writeCredential } from './credential-write.js'
import { quotaPriceRoutes } from './quota-price-routes.js'
import { queryBailianCli, loginBailianCli, checkBailianAuth } from './bailian-cli.js'
import { ALIYUN_BALANCE_CREDENTIAL_VARS } from './aliyun-balance.js'
import { queryQwenAccessKey } from './qwen-aliyun-ak.js'
import { getSessionCost as readSessionCost, getSessionListCosts, sessionCostView, conversationRows, refreshSessionTitles, todaySessionRows } from './session-tree.js'
import { getTurnCost, getSessionBilling } from './turn-cost.js'
import { createBillingExporter } from './billing-export.js'
import { getContextCosts, getContextIntegration } from './context-costs.js'
import { getTurnInspection } from './turn-inspection.js'
import { getCallInspection } from './call-inspection.js'
import { getSessionTrajectory } from './trajectory.js'
import { createStatisticsWarmup, warmSessionStatistics } from './statistics-warmup.js'
import { readBillingStatistics } from './billing-statistics.js'
import { pricingConfigAt } from './billing-history.js'
import { repairBillionHostLedger } from './billion-context-repair.js'

export const name = 'cost-meter'

const LOADED_PACKAGE_VERSION = (() => {
  try { return String(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version ?? '') } catch { return '' }
})()

function diskPackageVersionNotice(en) {
  if (!LOADED_PACKAGE_VERSION) return ''
  try {
    const current = String(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version ?? '')
    if (!current || current === LOADED_PACKAGE_VERSION) return ''
    return en
      ? ` Plugin files on disk were updated (${LOADED_PACKAGE_VERSION} -> ${current}); restart DSH to load the updated service.`
      : ` 检测到插件已更新（当前运行 ${LOADED_PACKAGE_VERSION}，磁盘版本 ${current}），请重启 DSH 使新版本生效。`
  } catch {
    return ''
  }
}

// ── 多语言(中/英) ─────────────────────────────────────────────────────────

/** 服务端用户可见文案(zh/en)。 */
const SERVER_MESSAGES = {
  zh: {
    apiKeyMissing: '未配置 DeepSeek 开放平台 API Key：请在 设置→费用→官方账户余额 中保存专用 Key，或配置 {env}；在 DSH 桌面版登录官方账号后也可直接读取账号余额。',
    balanceHttp: '余额接口 HTTP {code}',
    balanceUnauthorized: '余额接口 HTTP 401：当前凭据未通过开放平台认证。账号登录的推理令牌不能用于余额查询，请在 设置→费用→官方账户余额 中保存有效的开放平台 API Key。',
    balanceNoInfos: '余额接口响应缺少 balance_infos',
    balanceEndpointNotOfficial: '余额查询仅支持官方端点(api.deepseek.com):当前配置的 baseURL {url} 不是官方域名,为保护 API Key 已拒绝发起请求',
    balanceSettingsUnavailable: '无法读取模型余额设置,请重试',
    balanceAccountFailed: '账号余额查询失败，请在 设置→账号 中确认登录状态后重试',
    pageTooShort: '页面内容过短,可能被网关拦截',
    noModelsParsed: '官方页面中未解析出任何模型价格,页面结构可能已变化,请稍后重试或手动编辑价格',
    configRejected: '配置更新被拒绝:{errors}',
    balanceDisplayOff: '余额显示已关闭,请先在 显示设置 中开启',
    balanceRefreshed: '余额已刷新',
    balanceQueryFailed: '余额查询失败:{message}',
    reconcileWarn: '对账提示:自本次对账起点以来,本地账本及外部来源费用 {cost} 与官方余额变动 {delta} 偏差较大,请核对价格表或近期账单',
    reconcileGrantedRelease: '对账提示:官方余额减少 {delta} 全部来自赠送余额桶(充值余额未变),同期本地账本及外部来源费用仅 {cost},该差额更可能是赠送余额到期/回收而非消费。已重置本次对账基准;如确有官方渠道消费未入账,请核对近期账单',
    goQuotaKeyMissing: '未找到可用的 OpenCode Go API Key。请检查模型设置中 https://opencode.ai/inference/go 路由的凭据，或在 设置→费用→额度→OpenCode Go 中填写 Key、配置 OPENCODE_GO_API_KEY，或登录 OpenCode 后勾选「允许使用 OpenCode CLI 登录信息」。',
    goQuotaNetwork: '未能连接 OpenCode Go 额度接口，请稍后刷新。',
    goQuotaRateLimit: 'OpenCode Go 额度接口暂时限流（HTTP 429），请稍后刷新。',
    goQuotaHttp: 'OpenCode Go 额度接口 HTTP {code}',
    goQuotaUnauthorized: 'OpenCode Go 额度接口 HTTP 401：当前 Key 未通过认证，不能据此判断没有订阅。请在 设置→费用→额度→OpenCode Go 中编辑凭据，保存订阅工作区的官方 API Key 后刷新；自动读取时请检查模型路由的凭据或 OpenCode 登录态。',
    goQuotaNoSub: 'OpenCode Go 额度接口 HTTP 403：当前 Key 所属工作区没有 Go 订阅权限。若已订阅，请确认 Key 来自拥有订阅的工作区；没有订阅可关闭「启用」。',
    goQuotaForbidden: 'OpenCode Go 额度接口 HTTP 403：请求被上游拒绝，未能确认订阅权限。请检查官方控制台与网络访问后刷新。',
    goQuotaKeyInvalid: 'OpenCode Go Key 格式无效：请粘贴 API Key 本身或 Bearer 后的 Key，不要粘贴整段请求头、换行或其他文字。',
    goQuotaNoUsage: 'OpenCode Go 额度响应未包含有效的用量窗口',
    goQuotaDisabled: 'OpenCode Go 额度未启用,请先在 费用设置 中开启',
    goQuotaDisplayOff: 'OpenCode Go 额度显示已关闭,请先在 显示设置 中开启',
    goQuotaRefreshed: 'OpenCode Go 额度已刷新',
    // 网关额度刷新(v1.7.8,issue #87)
    gatewayQuotaRefreshed: '网关额度已刷新',
    gatewayQuotaRefreshFailed: '网关额度刷新失败:{message}',
    gatewayQuotaUnknownSource: '未知的网关额度来源:{source}',
    gatewayQuotaNoSource: '尚未配置网关额度来源,请先在网关额度面板添加',
    // 密钥写入凭据库(v1.6.8)
    credentialSaved: '密钥已存入 DSH 凭据库',
    credentialCleared: '密钥已从 DSH 凭据库移除',
    credentialEmpty: '密钥不能为空',
    credentialUnknownTarget: '未知的密钥目标:{target}',
    credentialStoreUnavailable: '宿主未提供凭据服务,无法保存密钥;请改用环境变量配置',
    goQuotaStoreError: '无法更新宿主凭据，请检查凭据库是否可写。',
    credentialWriteFailed: '凭据写入失败，请检查凭据库的写入权限或改用环境变量。',
    tokenPlusCookieInvalid: '请粘贴包含 tokflow_session 的 TokenPlus 登录 Cookie。',
    modelGoTokenInvalid: '请填写有效的 ModelGo 个人访问令牌（mgpat_ 开头）。模型 API Key 不能用于余额查询。',
    modelGoTenantInvalid: 'ModelGo 租户 ID 格式无效。',
    modelGoChooseTenant: '无法确定要查询的 ModelGo 租户，请填写租户 ID。',
    modelGoForbidden: '无权读取该 ModelGo 租户的余额，请检查租户 ID 和访问权限。',
    modelGoRateLimited: 'ModelGo 查询过于频繁，请稍后重试。',
    modelGoUnavailable: '暂时无法读取 ModelGo 可用余额，请稍后重试。',
    credentialClearFailed: '凭据移除失败，请检查凭据库是否可写。',
    secretMigrationPending: '以下密钥仍以明文留在本地账本,未能自动迁入凭据库,请手动导出对应环境变量后重启:{list}',
    // 自定义余额请求头密钥治理(v1.7.6,issue #86)
    customHeaderSecretImported: '自定义余额请求头中的 {count} 个明文密钥已迁入 DSH 凭据库(请求头已替换为 {{VAR}} 占位符,功能不受影响)',
    customHeaderSecretPending: '自定义余额请求头中的 {count} 个明文密钥未能迁入凭据库,已原样保留(仅运行期使用,不落盘不下发);建议在设置页用「凭据输入」框存入对应变量后重启',
    customVarMissingName: '凭据目标 {target} 缺少变量名;customVar: 后需跟 {{VAR_NAME}} 形式的名称',
    customVarIllegalName: '变量名 {name} 不合法:仅允许大写字母、数字与下划线(如 OPENAI_API_KEY)',
    customVarReserved: '变量名 {name} 与插件内置密钥冲突,请换一个名称',
    credentialConfiguredOf: '已配置(来源:{source})',
    credentialNotConfigured: '未配置',
    credentialSave: '保存',
    credentialClear: '清除',
    credentialInputHint: '留空表示不修改;密钥只写入 DSH 凭据库,不会保存在账本里',
    goQuotaQueryFailed: 'OpenCode Go 额度查询失败:{message}',
    customBalanceDisabled: '自定义 Provider 余额未启用',
    customBalanceDisplayOff: '自定义 Provider 余额显示已关闭',
    customBalanceRefreshed: '自定义 Provider 余额已刷新',
    customBalanceQueryFailed: '自定义 Provider 余额查询失败:{message}',
    customBalanceLoginUnavailable: '这条余额卡没有配置登录方式,无法自动登录',
    customBalanceLoginFailed: '登录失败:{message}',
    pricesSynced: '已从官方文档同步 {ids} 的价格',
    pricingChanged: '余额或价表已变化，请刷新后重试。',
    pricingWrongCurrency: '官方页面未提供所选币种的价格，已保留原价表。',
    pricesSyncedFallback: '所选币种官方页同步失败({error}),已回退另一语言官方页,同步 {ids} 的价格;可稍后重试切换回目标币种',
    pricesRecomputed: '价格币种已切换,历史账目按新价目重算:{days} 天 / {sessions} 个会话(日志覆盖不全的会话保持原口径)',
    priceSyncFailed: '官方价格同步失败:{error}',
    openrouterRefreshed: 'OpenRouter 模型价格已刷新:{count} 个模型',
    openrouterRefreshFailed: 'OpenRouter 价格刷新失败(已保留本地快照):{error}',
    codingPlanKeyMissing: '未找到 {provider} 的凭据。请在下方填写 API Key,或配置对应环境变量/CLI 登录态;没有订阅可关闭该家的「启用」开关。',
    zaiPlanKeyMissing: '请填写智谱个人或团队 Coding Plan 的 API Key。',
    codingPlanUnauthorized: '{provider} 凭据无效或没有生效的订阅(接口返回 {code})。没有订阅可关闭该家的「启用」开关。',
    miniMaxAuthFailed: 'MiniMax 在 {origin} 验证密钥失败（错误码 {code}）。请检查订阅密钥是否有效，并确认查询域名与密钥所属的国内站或国际站一致。',
    miniMaxApiError: 'MiniMax 额度接口 {origin} 返回业务错误码 {code}。',
    miniMaxNetworkError: '无法连接 MiniMax 额度接口（{origins}）。请检查网络或更换查询域名。',
    volcanoQuotaError: '{provider} 查询失败（{action}，错误码 {code}）。',
    volcanoQuotaEmpty: '{provider} 当前没有生效的额度窗口，请检查该账号的订阅状态。',
    volcanoQuotaInactive: '{provider} 订阅状态为 {status}，当前没有生效的额度窗口。请检查订阅状态和所选账号。',
    volcanoCodingReclaimed: '火山方舟 Coding Plan 已回收（Reclaimed），当前没有生效的额度窗口。如果你订阅的是 Agent Plan，请关闭此卡并启用「火山方舟 Volcano Ark Agent Plan」。',
    codingPlanHttp: '{provider} 额度接口 HTTP {code}({url})',
    codingPlanNoSubscription: '{provider} 当前没有生效的套餐订阅（未订阅或已到期）。',
    codingPlanNoUsage: '{provider} 额度响应中未解析出用量窗口,接口结构可能已变化',
    codingPlanDegraded: '{provider} 上游返回了不完整的降级额度响应(缺少计数与重置时间),已忽略本次占位读数',
    codingPlanInvalidJson: '{provider} 额度响应无法读取为有效 JSON({url})',
    codingPlanCandidatesFailed: '{provider} 额度查询全部候选失败（按尝试顺序）',
    codingPlanUnknown: '未知的 coding plan 提供商:{provider}',
    codingPlanDisplayOff: '{provider} 额度显示已关闭,请先在面板中开启',
    codingPlanDisabled: '{provider} 额度未启用,请先在面板中开启',
    codingPlanRefreshed: '{provider} 额度已刷新',
    codingPlanQueryFailed: '{provider} 额度查询失败:{message}',
    factoryOrgInvalid: 'Factory 组织 ID 格式无效。',
    factoryQueryFailed: 'Factory 额度查询失败，请检查网络后刷新。',
    factoryUnauthorized: 'Factory 凭据无效、已过期或无权读取该组织额度，请更新额度查询凭据。',
    codingPlanLoginNotSupported: '登录按钮仅用于百炼 CLI 额度来源。',
    codingPlanLoginSuccess: '百炼 CLI 控制台登录完成，额度已刷新。',
    codingPlanLoginQuotaFailed: '百炼 CLI 控制台登录完成，但额度查询失败：{message}',
    codingPlanLoginFailed: '百炼 CLI 登录失败，请在 DSH 主机检查后重试。',
    codingPlanLoginCancelled: '百炼 CLI 登录已取消，额度配置已变更或插件已卸载。',
    // OpenDesign 一键获取(设备码授权):授权页与验证码按设计只写入宿主日志,
    // 因此在返回给用户的文案里明确指引去哪里看。
    openDesignLoginSuccess: 'OpenDesign 授权完成，额度已刷新。',
    openDesignLoginQuotaFailed: 'OpenDesign 授权完成，但额度查询失败：{message}',
    openDesignLoginWorkspaceFailed: '未能读取当前工作区，已沿用原有工作区设置；如额度为空请在下方填写工作区 ID。',
    openDesignLoginCancelled: 'OpenDesign 授权已取消，额度设置已变更或插件已卸载。',
    openDesignLoginFailed: 'OpenDesign 授权未完成或凭据写入失败。授权链接与验证码已写入 DSH 日志；若浏览器未自动打开，请按日志里的链接完成批准后重试。',
    mimoCookieMissing: '未找到 {provider} 的凭据。请粘贴小米开放平台控制台的 Cookie(登录 mimo.mi.com/platform 后 F12→网络→balanceAlertConfig→请求头 cookie 整段复制),或配置 MIMO_COOKIE 环境变量;tp-*/ttp-* 专用 Key 无用量端点,不支持额度查询。',
    mimoCookieInvalid: '{provider} 的 Cookie 缺少必需字段(需要 mimo-mi-st_serviceToken 或旧版 serviceToken，以及 userId)。请从浏览器重新复制整段 cookie 请求头;tp-*/ttp-* 专用 Key 不支持额度查询。',
    mimoLoginExpired: '{provider} 的控制台登录态已过期。请重新登录 mimo.mi.com/platform 并复制新的 Cookie。',
    workbuddyNotInstalled: '未找到 {provider} 的登录凭据。请先在 WorkBuddy App 登录，并启用 WorkBuddy 连接插件或 dsh-xdpool。',
    workbuddyAuthEncrypted: '{provider} 的登录文件已加密。请在当前 DSH 中启用 WorkBuddy 连接插件或 dsh-xdpool，然后刷新积分。',
    workbuddyConnectUnavailable: '无法读取 WorkBuddy 积分来源，请确认所选连接插件或 dsh-xdpool 已启用并完成启动。',
    workbuddyConnectLoginFailed: 'WorkBuddy 连接插件无法读取登录状态。请在其插件卡片查看登录诊断，并检查 WorkBuddy App 的安装路径与登录状态。',
    workbuddyConnectCreditsFailed: 'WorkBuddy 已登录，但连接插件未返回有效积分。请在对应 WorkBuddy 连接插件卡片刷新并查看查询结果。',
    workbuddyTokenExpired: '{provider} 的登录态已过期。请打开 WorkBuddy App 重新登录后重试。',
    workbuddyUnlimited: '{provider} 积分不限量。',
    workbuddyCreditsNote: '积分按包发放，每包有自己的周期；到期日指仍有余量的包中最早的一个。没有 5 小时 / 每周 / 每月这类速率限额。',
    traeConnectUnavailable: '未检测到 dsh-connect-trae 插件接口，请先安装并启用 dsh-connect-trae。',
    traeNotSignedIn: 'dsh-connect-trae 当前无已登录 Trae 账号，请先在 Trae 客户端登录。',
    traeUnsupportedRegion: '检测到 {region} 区域 Trae 登录，dsh-connect-trae 暂不支持该区域。',
    traeConnectFailed: '读取 dsh-connect-trae 积分失败，请在插件卡片检查状态后重试。',
    qwenPlanCreditsInvalid: '千问月度 Credits 额度无效,请填写大于 0 的数值。',
    legacyImportDone: '导入完成:更新 {days} 天、新增 {sessions} 个会话(扫描 {scanned} 份会话日志)。',
    legacyImportNone: '没有可导入的安装前历史(扫描 {scanned} 份会话日志,缺失日期为空或已导入)。',
    legacyImportNoneRdb: '当前宿主使用 SQLite 会话存储(已扫描 {scanned} 个会话):没有可导入的安装前历史,或数据库会话已全部导入。',
    legacyImportRepair: '已纠正 {repaired} 个会话的费用日期，更新 {times} 条会话明细的时间。',
    legacyInstallDay: '已核对并补入安装当天 {restored} 个会话的早期用量。',
    legacyImportSkipped: '有 {skipped} 个会话缺少可核对的完整日志，已保留原账。',
    legacyImportFailed: '导入安装前历史失败:{message}',
    priceLockReleased: '{id} 已交回自动同步,下次刷新将采用官方价。',
    priceLockUnknown: '未找到价格条目 {id}。',
  },
  en: {
    apiKeyMissing: 'No DeepSeek API key: save a dedicated key in Settings → Cost → Account balance, configure {env}, or sign in to the official account in DSH Desktop to read the account balance directly.',
    balanceHttp: 'Balance API returned HTTP {code}',
    balanceUnauthorized: 'Balance API returned HTTP 401: the credential failed Open Platform authentication. Account-login inference tokens cannot query balances. Save a valid Open Platform API key in Settings → Cost → Account balance.',
    balanceNoInfos: 'Balance API response is missing balance_infos',
    balanceEndpointNotOfficial: 'Balance lookup only supports the official endpoint (api.deepseek.com): the configured baseURL {url} is not an official host, so the API key will not be sent there',
    balanceSettingsUnavailable: 'Unable to read model balance settings. Please retry.',
    balanceAccountFailed: 'Could not read the signed-in official account balance; check the sign-in state in Settings → Account and retry',
    pageTooShort: 'Page content too short; the request may have been blocked by the gateway',
    noModelsParsed: 'No model prices could be parsed from the official page; the page structure may have changed — try again later or edit the price table manually.',
    configRejected: 'Config update rejected: {errors}',
    balanceDisplayOff: 'Balance display is off; enable it in Display settings first',
    balanceRefreshed: 'Balance refreshed',
    balanceQueryFailed: 'Balance query failed: {message}',
    reconcileWarn: 'Reconciliation notice: local and external usage cost since the current baseline ({cost}) deviates significantly from the official balance change ({delta}); please check the price table or recent bills',
    reconcileGrantedRelease: 'Reconciliation notice: the official balance decrease ({delta}) came entirely from the granted-balance bucket with the top-up balance unchanged, while local and external usage since the baseline is only {cost}. That difference is more likely granted balance expiring or being reclaimed than consumption, so the reconciliation baseline was reset; check recent bills if official-channel usage may be missing.',
    goQuotaKeyMissing: 'No usable OpenCode Go API key found. Check the credential for your https://opencode.ai/inference/go route in Models, save a key in Settings → Cost → Quotas → OpenCode Go, set OPENCODE_GO_API_KEY, or sign in to OpenCode and select “Allow OpenCode CLI login data”.',
    goQuotaNetwork: 'Could not reach the OpenCode Go quota service. Refresh to try again.',
    goQuotaRateLimit: 'The OpenCode Go quota endpoint is rate-limiting requests (HTTP 429). Try again later.',
    goQuotaHttp: 'OpenCode Go quota API returned HTTP {code}',
    goQuotaUnauthorized: 'OpenCode Go quota API returned HTTP 401: the key failed authentication; this does not establish that the subscription is missing. Edit the credential in Settings → Cost → Quotas → OpenCode Go, save the official API key from the subscribed workspace and refresh. For automatic discovery, check the model-route credential or OpenCode sign-in data.',
    goQuotaNoSub: 'OpenCode Go quota API returned HTTP 403: this key’s workspace has no Go entitlement. If subscribed, verify that the key belongs to the subscribed workspace; otherwise turn off Enable.',
    goQuotaForbidden: 'OpenCode Go quota API returned HTTP 403: the upstream service rejected the request without confirming subscription entitlement. Check the official console and network access, then refresh.',
    goQuotaKeyInvalid: 'Invalid OpenCode Go key format: paste the API key itself or the key after Bearer, without the full header, line breaks or other text.',
    goQuotaNoUsage: 'OpenCode Go quota response contains no valid usage windows',
    goQuotaDisabled: 'OpenCode Go quota is disabled; enable it in the Cost settings first',
    goQuotaDisplayOff: 'OpenCode Go quota display is off; enable it in Display settings first',
    goQuotaRefreshed: 'OpenCode Go quota refreshed',
    // 网关额度刷新(v1.7.8,issue #87)
    gatewayQuotaRefreshed: 'Gateway quotas refreshed',
    gatewayQuotaRefreshFailed: 'Gateway quota refresh failed:{message}',
    gatewayQuotaUnknownSource: 'Unknown gateway quota source:{source}',
    gatewayQuotaNoSource: 'No gateway quota source is configured; add one in the Gateway quota panel first',
    // 密钥写入凭据库(v1.6.8)
    credentialSaved: 'Credential stored in the DSH credential store',
    credentialCleared: 'Credential removed from the DSH credential store',
    credentialEmpty: 'Credential cannot be empty',
    credentialUnknownTarget: 'Unknown credential target: {target}',
    credentialStoreUnavailable: 'The host exposes no credential service, so the key cannot be stored; use an environment variable instead',
    goQuotaStoreError: 'Could not update the Go credential. Check that the host credential store is writable.',
    credentialWriteFailed: 'Failed to store the credential. Check write access or use an environment variable.',
    tokenPlusCookieInvalid: 'Paste the TokenPlus login cookie including tokflow_session.',
    modelGoTokenInvalid: 'Enter a valid ModelGo personal access token starting with mgpat_. Model API keys cannot read balances.',
    modelGoTenantInvalid: 'Invalid ModelGo tenant ID.',
    modelGoChooseTenant: 'Enter a ModelGo tenant ID to choose which balance to read.',
    modelGoForbidden: 'Cannot access this ModelGo balance. Check the tenant ID and your permissions.',
    modelGoRateLimited: 'ModelGo rate limit reached. Try again later.',
    modelGoUnavailable: 'Could not read the available ModelGo balance. Try again later.',
    credentialClearFailed: 'Failed to remove the credential. Check write access to the credential store.',
    secretMigrationPending: 'These credentials are still stored in plaintext in the local ledger and could not be migrated automatically — export the matching environment variables and restart: {list}',
    // Custom-balance header credential governance (v1.7.6, issue #86)
    customHeaderSecretImported: '{count} plaintext key(s) in custom-balance headers were imported into the DSH credential store (headers now use {{VAR}} placeholders; nothing breaks)',
    customHeaderSecretPending: '{count} plaintext key(s) in custom-balance headers could not be imported into the credential store and were kept as-is (runtime-only, never written to disk or sent to the browser); store them via the credential input field in Settings and restart',
    customVarMissingName: 'Credential target {target} is missing a variable name; customVar: must be followed by a {{VAR_NAME}}-style name',
    customVarIllegalName: 'Invalid variable name {name}: only uppercase letters, digits and underscores are allowed (e.g. OPENAI_API_KEY)',
    customVarReserved: 'Variable name {name} conflicts with a plugin built-in credential; pick another name',
    credentialConfiguredOf: 'Configured (source: {source})',
    credentialNotConfigured: 'Not configured',
    credentialSave: 'Save',
    credentialClear: 'Clear',
    credentialInputHint: 'Leave blank to keep unchanged; the key is written to the DSH credential store only and never saved in the ledger',
    goQuotaQueryFailed: 'OpenCode Go quota query failed: {message}',
    customBalanceDisabled: 'Custom provider balance is disabled',
    customBalanceDisplayOff: 'Custom provider balance display is off',
    customBalanceRefreshed: 'Custom provider balance refreshed',
    customBalanceQueryFailed: 'Custom provider balance query failed: {message}',
    customBalanceLoginUnavailable: 'This balance card has no sign-in method configured',
    customBalanceLoginFailed: 'Sign-in failed: {message}',
    pricesSynced: 'Synced prices for {ids} from the official docs',
    pricingChanged: 'The balance or price table changed. Refresh and try again.',
    pricingWrongCurrency: 'The official page returned a different currency. Existing prices were kept.',
    pricesSyncedFallback: 'Syncing the official page for the selected currency failed ({error}); fell back to the other language page and synced prices for {ids}. You can switch back and retry later.',
    pricesRecomputed: 'Pricing currency switched; history has been re-costed on the new price table: {days} day(s) / {sessions} session(s) (sessions without full log coverage keep their original basis)',
    priceSyncFailed: 'Official price sync failed: {error}',
    openrouterRefreshed: 'OpenRouter model prices refreshed: {count} models',
    openrouterRefreshFailed: 'OpenRouter price refresh failed (kept local snapshot): {error}',
    codingPlanKeyMissing: 'No credentials found for {provider}. Enter the API key below, or configure the matching environment variable / CLI login; turn off the Enable switch if you have no subscription.',
    zaiPlanKeyMissing: 'Enter the API key for your personal or team GLM Coding Plan.',
    codingPlanUnauthorized: '{provider} credentials are invalid or no active subscription was detected (API returned {code}). Turn off the Enable switch if you have no subscription.',
    miniMaxAuthFailed: 'MiniMax rejected the key at {origin} (code {code}). Check the subscription key and select the matching mainland China or international quota origin.',
    miniMaxApiError: 'The MiniMax quota API at {origin} returned error code {code}.',
    miniMaxNetworkError: 'Could not connect to the MiniMax quota API ({origins}). Check the network or change the quota origin.',
    volcanoQuotaError: '{provider} query failed ({action}, error code {code}).',
    volcanoQuotaEmpty: '{provider} has no active quota windows. Check the subscription for this account.',
    volcanoQuotaInactive: '{provider} subscription status is {status}. No quota windows are active. Check your subscription and the selected account.',
    volcanoCodingReclaimed: 'Volcano Ark Coding Plan has been reclaimed (Reclaimed). No quota windows are active. If you subscribe to Agent Plan, disable this card and enable Volcano Ark Agent Plan.',
    codingPlanHttp: '{provider} quota API returned HTTP {code} ({url})',
    codingPlanNoSubscription: '{provider} has no active plan subscription (not subscribed or expired).',
    codingPlanNoUsage: 'No usage windows could be parsed from the {provider} quota response; the API shape may have changed',
    codingPlanDegraded: '{provider} returned an incomplete degraded quota response (missing counters and reset times); placeholder reading ignored',
    codingPlanInvalidJson: '{provider} quota response could not be read as valid JSON ({url})',
    codingPlanCandidatesFailed: 'All {provider} quota candidates failed (in request order)',
    codingPlanUnknown: 'Unknown coding plan provider: {provider}',
    codingPlanDisplayOff: '{provider} quota display is off; enable it in the panel first',
    codingPlanDisabled: '{provider} quota is disabled; enable it in the panel first',
    codingPlanRefreshed: '{provider} quota refreshed',
    codingPlanQueryFailed: '{provider} quota query failed: {message}',
    factoryOrgInvalid: 'Invalid Factory organization ID.',
    factoryQueryFailed: 'Factory quota query failed. Check the network and refresh.',
    factoryUnauthorized: 'Factory credential is invalid, expired or cannot read this organization quota. Update the quota credential.',
    codingPlanLoginNotSupported: 'The login button is available only for the Bailian CLI quota source.',
    codingPlanLoginSuccess: 'Bailian CLI console login completed and quota refreshed.',
    codingPlanLoginQuotaFailed: 'Bailian CLI console login completed, but quota query failed: {message}',
    codingPlanLoginFailed: 'Bailian CLI login failed. Check the DSH host and retry.',
    codingPlanLoginCancelled: 'Bailian CLI login cancelled because the quota settings changed or the plugin was unloaded.',
    // OpenDesign one-click device authorization: the approval URL and code are only
    // written to the host log by design, so the message says where to look.
    openDesignLoginSuccess: 'OpenDesign authorization completed and quota refreshed.',
    openDesignLoginQuotaFailed: 'OpenDesign authorization completed, but the quota query failed: {message}',
    openDesignLoginWorkspaceFailed: 'The current workspace could not be read; the existing workspace setting was kept. Enter a workspace ID below if the quota stays empty.',
    openDesignLoginCancelled: 'OpenDesign authorization was cancelled because the quota settings changed or the plugin was unloaded.',
    openDesignLoginFailed: 'OpenDesign authorization did not complete, or the credential could not be stored. The approval link and code are in the DSH log; approve the page there and retry if the browser did not open.',
    mimoCookieMissing: 'No credentials found for {provider}. Paste the Xiaomi MiMo console cookie (log in at mimo.mi.com/platform, then F12 → Network → balanceAlertConfig → copy the full cookie request header), or set the MIMO_COOKIE environment variable; tp-*/ttp-* plan keys have no usage endpoint and cannot query quotas.',
    mimoCookieInvalid: 'The {provider} cookie is missing required fields (mimo-mi-st_serviceToken or a legacy serviceToken, plus userId). Copy the full cookie request header from your browser again; tp-*/ttp-* plan keys cannot query quotas.',
    mimoLoginExpired: 'The {provider} console login has expired. Log in at mimo.mi.com/platform again and copy a fresh cookie.',
    workbuddyNotInstalled: 'No {provider} login credential found. Sign in to the WorkBuddy app and enable a WorkBuddy connector or dsh-xdpool.',
    workbuddyAuthEncrypted: 'The {provider} auth file is encrypted. Enable a WorkBuddy connector or dsh-xdpool in this DSH host, then refresh credits.',
    workbuddyConnectUnavailable: 'Cannot read the WorkBuddy credit source. Check that the selected connector or dsh-xdpool is enabled and has finished starting.',
    workbuddyConnectLoginFailed: 'The WorkBuddy connector cannot read the login. Check its plugin card diagnostics and the WorkBuddy app installation path and login.',
    workbuddyConnectCreditsFailed: 'WorkBuddy is signed in, but the connector returned no valid credits. Refresh its plugin card and check the query result.',
    workbuddyTokenExpired: 'The {provider} login has expired. Open the WorkBuddy app, sign in again, and retry.',
    workbuddyUnlimited: '{provider} credits are unlimited.',
    workbuddyCreditsNote: 'Credits come in packages, each with its own cycle; the expiry date is the earliest future cycle end among packages that still have credits. There is no 5-hour / weekly / monthly rate limit.',
    traeConnectUnavailable: 'dsh-connect-trae endpoint not detected; install and enable dsh-connect-trae first.',
    traeNotSignedIn: 'No signed-in Trae account found in dsh-connect-trae. Sign in to Trae first.',
    traeUnsupportedRegion: 'Detected a {region} Trae account, which dsh-connect-trae does not support yet.',
    traeConnectFailed: 'Failed to read Trae credits from dsh-connect-trae; check its plugin card and retry.',
    qwenPlanCreditsInvalid: 'Invalid Qwen monthly credits quota; enter a value greater than 0.',
    legacyImportDone: 'Import finished: {days} day(s) updated, {sessions} session(s) added (scanned {scanned} session logs).',
    legacyImportNone: 'No pre-install history to import (scanned {scanned} session logs; missing dates are empty or already imported).',
    legacyImportNoneRdb: 'This host uses SQLite session storage (scanned {scanned} session(s)): no pre-install history to import, or the database sessions are already imported.',
    legacyImportRepair: 'Corrected billing dates for {repaired} session(s) and updated {times} daily session timestamp(s).',
    legacyInstallDay: 'Verified and added earlier usage in {restored} session(s) on the installation day.',
    legacyImportSkipped: 'Kept the original entries for {skipped} session(s) without matching log evidence.',
    legacyImportFailed: 'Failed to import pre-install history: {message}',
    priceLockReleased: '{id} is back on auto-sync; the next refresh applies the official price.',
    priceLockUnknown: 'No price entry found for {id}.',
  },
}

/** 取服务端文案(zh/en),支持 {var} 插值。 */
function tmsg(locale, code, vars) {
  const dict = locale === 'en' ? SERVER_MESSAGES.en : SERVER_MESSAGES.zh
  let text = dict[code] ?? code
  if (vars) for (const key of Object.keys(vars)) text = text.split(`{${key}}`).join(String(vars[key]))
  return text
}

// ── costUsage 会话投影 ─────────────────────────────────────────────────────

const magpieRouteSchema = z.object({ requestedModel: z.string(), provider: z.string() })
const usageProjectionSchema = z.object({
  magpieRoute: magpieRouteSchema.optional(),
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
  byModel: z.record(z.string(), z.object({
    input: z.number(),
    output: z.number(),
    cacheRead: z.number(),
    cacheWrite: z.number(),
    reasoning: z.number().optional(),
    cost: z.number(),
  })),
  byProviderModel: z.record(z.string(), z.object({
    input: z.number(),
    output: z.number(),
    cacheRead: z.number(),
    cacheWrite: z.number(),
    reasoning: z.number(),
    cost: z.number(),
  })).optional(),
})

/** 投影内部 state 的持久化校验 schema(dsh 0.1.1-rc.1 起的 stateSchema 契约)。 */
const usageProjectionBuckets = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
})
const usageProjectionByModel = z.record(z.string(), z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number().optional(),
  cost: z.number(),
}))
const usageProjectionByProviderModel = z.record(z.string(), z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
}))
const usageProjectionStateSchema = z.object({
  magpieRoute: magpieRouteSchema.nullable().optional(),
  sessionId: z.string().optional(),
  stepStart: z.object({ key: z.string(), at: z.number() }).optional(),
  provider: z.string(),
  model: z.string(),
  totals: usageProjectionBuckets,
  byModel: usageProjectionByModel,
  byProviderModel: usageProjectionByProviderModel.optional(),
  last: z.object({
    key: z.string(),
    provider: z.string(),
    model: z.string(),
    buckets: z.object({
      input: z.number(),
      output: z.number(),
      cacheRead: z.number(),
      cacheWrite: z.number(),
      reasoning: z.number(),
    }),
    cost: z.number(),
  }).nullable(),
  createdAt: z.number(),
  // fork 种子边界(session/end-seed 事件的 seq;-1 = 未见过边界/非 fork 会话)。
  seedEndSeq: z.number(),
  // 影子累计(仅 totals/byModel/byProviderModel,与主聚合同链推进):fork 边界
  // 到达前无法区分种子事件,先照常入主聚合并同步记入影子;边界到达时整段扣回。
  shadow: z.object({
    totals: usageProjectionBuckets,
    byModel: usageProjectionByModel,
    byProviderModel: usageProjectionByProviderModel,
  }),
  // v6(issue #61):seedLength 来自 fork header 的 parentSession/seedLength(若提供),
  // seedDeducted 标记影子是否已扣回(多 end-seed 场景的延迟扣除)。
  seedLength: z.number().optional(),
  seedDeducted: z.boolean().optional(),
  // 指纹窗口去重的滚动状态(issue #76):近期 (model, 五桶指纹) 列表,10s 窗,
  // w=1 表示包装层改挂样本。有界(fold 内截断 ≤25),旧 checkpoint 缺省视为空。
  recent: z.array(z.object({
    fp: z.string(),
    at: z.number(),
    w: z.number().optional(),
  })).max(32).optional(),
  nativeSearchIds: z.array(z.string()).max(128).optional(),
})

const projectionViews = new WeakMap()
/** DSH compares views by identity. A step start or request header only changes internal state. */
function projectionView(state) {
  const previous = projectionViews.get(state.totals)
  if (previous && previous.byModel === state.byModel && previous.byProviderModel === state.byProviderModel
    && previous.magpieRoute === state.magpieRoute) return previous
  const view = {
    ...(state.magpieRoute ? { magpieRoute: state.magpieRoute } : {}),
    input: state.totals.input,
    output: state.totals.output,
    cacheRead: state.totals.cacheRead,
    cacheWrite: state.totals.cacheWrite,
    reasoning: state.totals.reasoning,
    cost: state.totals.cost,
    byModel: state.byModel,
    byProviderModel: state.byProviderModel,
  }
  projectionViews.set(state.totals, view)
  return view
}

/**
 * 按 sign(+1/-1)把 source 的聚合(totals/byModel/byProviderModel)并入 target,
 * 返回新对象(不改入参)。fork 边界扣回影子累计时以 sign = -1 调用。
 */
function mergeBuckets(target, source, sign) {
  const totals = { ...target.totals }
  const byModel = { ...target.byModel }
  const byProviderModel = { ...(target.byProviderModel ?? {}) }
  for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'cost']) {
    totals[field] = (totals[field] ?? 0) + sign * (source.totals?.[field] ?? 0)
  }
  for (const [model, bucket] of Object.entries(source.byModel ?? {})) {
    const current = byModel[model] ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 }
    byModel[model] = {
      input: current.input + sign * (bucket.input ?? 0),
      output: current.output + sign * (bucket.output ?? 0),
      cacheRead: current.cacheRead + sign * (bucket.cacheRead ?? 0),
      cacheWrite: current.cacheWrite + sign * (bucket.cacheWrite ?? 0),
      reasoning: (current.reasoning ?? 0) + sign * (bucket.reasoning ?? 0),
      cost: current.cost + sign * (bucket.cost ?? 0),
    }
  }
  for (const [providerKey, bucket] of Object.entries(source.byProviderModel ?? {})) {
    const current = byProviderModel[providerKey] ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 }
    byProviderModel[providerKey] = {
      input: current.input + sign * (bucket.input ?? 0),
      output: current.output + sign * (bucket.output ?? 0),
      cacheRead: current.cacheRead + sign * (bucket.cacheRead ?? 0),
      cacheWrite: current.cacheWrite + sign * (bucket.cacheWrite ?? 0),
      reasoning: current.reasoning + sign * (bucket.reasoning ?? 0),
      cost: current.cost + sign * (bucket.cost ?? 0),
    }
  }
  return { totals, byModel, byProviderModel }
}

/**
 * costUsage 会话投影工厂:闭包账本,按事件时刻(event.time)用当时的价格档位
 * 逐次计费(峰谷时代前按 legacyBase,之后按峰谷两档),保证会话徽章历史正确。
 */
function makeCostUsageProjection(ledger) {
  const zeroBuckets = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 })
  const emptyShadow = () => ({ totals: zeroBuckets(), byModel: {}, byProviderModel: {} })
  // 扣回影子累计(种子量)并清理空桶/last,标记已扣除。
  const deductShadow = (state) => {
    const shadow = state.shadow ?? emptyShadow()
    const hasShadow = shadow.totals.input !== 0 || shadow.totals.output !== 0 || shadow.totals.cacheRead !== 0 || shadow.totals.cacheWrite !== 0 || shadow.totals.reasoning !== 0 || shadow.totals.cost !== 0
      || Object.keys(shadow.byModel ?? {}).length > 0 || Object.keys(shadow.byProviderModel ?? {}).length > 0
    if (!hasShadow) return { ...state, shadow: emptyShadow(), seedDeducted: true, last: null }
    const source = { totals: shadow.totals, byModel: shadow.byModel, byProviderModel: shadow.byProviderModel }
    const merged = mergeBuckets({ totals: state.totals, byModel: state.byModel, byProviderModel: state.byProviderModel }, source, -1)
    for (const [model, bucket] of Object.entries(merged.byModel)) {
      if ((bucket.input ?? 0) === 0 && (bucket.output ?? 0) === 0 && (bucket.cacheRead ?? 0) === 0
        && (bucket.cacheWrite ?? 0) === 0 && (bucket.reasoning ?? 0) === 0 && (bucket.cost ?? 0) === 0) delete merged.byModel[model]
    }
    for (const [providerKey, bucket] of Object.entries(merged.byProviderModel)) {
      if ((bucket.input ?? 0) === 0 && (bucket.output ?? 0) === 0 && (bucket.cacheRead ?? 0) === 0
        && (bucket.cacheWrite ?? 0) === 0 && (bucket.reasoning ?? 0) === 0 && (bucket.cost ?? 0) === 0) delete merged.byProviderModel[providerKey]
    }
    return { ...state, ...merged, shadow: emptyShadow(), seedDeducted: true, last: null }
  }
  return {
    key: 'costUsage',
    // 新旧宿主双兼容:dsh 0.1.1-rc.1 起契约为 stateSchema + wire(见下),
    // 0.1.0 及更早版本读取 schema + view——两套字段并存,各自宿主各取所需。
    schema: usageProjectionSchema,
    stateSchema: usageProjectionStateSchema,
    // v4→v5(issue #55):新增 seedEndSeq/shadow 字段并改用 session/end-seed
    // 边界过滤种子段;版本不匹配的旧 checkpoint 被宿主拒绝后全量重放自愈。
    // v5→v6(issue #61):seedLength/seedDeducted 延迟扣除,修复“种子段含父会话自己的 end-seed”
    // 导致的首个边界过小、中间种子漏扣的问题;取种子段内最大 end-seed,延迟至首个 own 事件再整段扣回。
    // v6→v7(issue #63):seedLength 仅显式取值,普通会话的 length 不再误作种子边界,避免非 fork 会话代币漏计。
    // v7→v8(issue #77):折叠计入 compaction/summary(压缩摘要调用,此前漏计);
    // 升版本触发宿主对旧 checkpoint 全量重放,历史摘要调用量随之补齐。
    // v8→v9(issue #109):默认回退补齐峰谷档位，旧金额 checkpoint 需按事件重放。
    // v10 (#130):新版宿主 init(header, inheritedEventCount) 区分恢复和继承。
    // 普通重启也追加 end-seed，不能把恢复前已付费的调用当作 fork 种子扣掉。
    // v13 (#558):配置模型无法识别计价时回落到 assistant/message.source.replayState.response.responseModel。
    // v14: when the host supplies an exact prefix, event sequence decides ownership.
    // v15: each failed attempt is a separate paid request, even on the same step.
    // v16: use the returned model for unpriced routes in assistant/attempt.
    stateVersion: 16,
    init: (header, inheritedEventCount) => {
      const known = Number.isInteger(inheritedEventCount) && inheritedEventCount >= 0
      const boundary = known ? inheritedEventCount : -1
      return { sessionId: header?.id ?? '', provider: 'deepseek', model: 'default', totals: zeroBuckets(), byModel: {}, byProviderModel: {}, last: null,
        createdAt: Number(header?.createdAt) || 0, seedEndSeq: boundary, shadow: emptyShadow(),
        seedLength: boundary, seedDeducted: known, recent: [] }
    },
    apply(state, event) {
      if (event.type === 'llm/retry' || event.type === 'llm/retry-started') {
        const next = { ...state, last: null, recent: [] }
        if (event.type === 'llm/retry-started' && event.time > 0) next.stepStart = { key: `${event.data?.turn ?? 0}:${event.data?.step ?? 0}`, at: event.time }
        return next
      }
      if (event.type === 'step/start' && Number.isFinite(event.time)) return { ...state, stepStart: { key: `${event.data?.turn ?? 0}:${event.data?.step ?? 0}`, at: event.time } }
      // 兼容旧 checkpoint 的缺字段(版本升级前持久化的 v5 状态):缺省回落。
      if (state.seedDeducted === undefined) state.seedDeducted = false
      if (state.seedLength === undefined) state.seedLength = -1
      if (state.shadow === undefined) state.shadow = emptyShadow()
      if (state.recent === undefined) state.recent = []
      // fork 种子过滤(issue #38 / #55 / #61):DSH 的 fork 把父会话事件流整段拷贝进
      // 子会话日志。判定层级:
      // ① 新宿主(dsh 0.1.1-rc.1+,issue #55 主修复):日志含 session/end-seed 边界事件;
      //    v6 起延迟至首个 own 事件再整段扣回,解决种子段内父会话自身的 end-seed 被拷
      //    贝、首个边界过小而中间种子漏扣的问题(issue #61)。
      // ② 增强:若 header 携带 seedLength/parentSession(0.1.1-rc.2 起的 fork header),
      //    直接以 seedLength 为边界,无需依赖 end-seed 事件。
      // ③ 旧宿主兼容:仍按 time < createdAt 过滤(v1.5.34 起的旧规则)。
      if (event.type === 'session') {
        const created = Number(event.createdAt ?? event.data?.createdAt ?? event.header?.createdAt)
        // seedLength 仅取显式字段;旧版 fork 头曾用 length 表示种子长度,仅当 header 携带
        // parentSession(即确认为 fork 会话)时才回退 length,避免普通会话的 length(日志总长度)被误作种子边界(issue #63)。
        let rawSeedLen = event.seedLength ?? event.data?.seedLength ?? event.header?.seedLength ?? -1
        if (!(Number.isFinite(Number(rawSeedLen)) && Number(rawSeedLen) > 0)) {
          const isFork = event.parentSession != null || event.data?.parentSession != null || event.header?.parentSession != null
          if (isFork) rawSeedLen = event.length ?? event.data?.length ?? event.header?.length ?? -1
        }
        const seedLen = Number(rawSeedLen)
        let next = state
        let changed = false
        if (Number.isFinite(created) && created > 0 && created !== state.createdAt) {
          next = { ...next, createdAt: created }
          changed = true
        }
        if (Number.isFinite(seedLen) && seedLen > 0 && seedLen !== state.seedLength) {
          next = { ...next, seedLength: seedLen }
          // seedLength 即边界(seq < seedLength 为种子)
          if (seedLen > (next.seedEndSeq ?? -1)) next = { ...next, seedEndSeq: seedLen }
          changed = true
        }
        if (changed) return next
        return state
      }
      if (event.type === 'session/end-seed') {
        if (state.seedDeducted === true) return state
        const seq = Number(event.seq)
        if (!Number.isFinite(seq) || seq < 0) return state
        const eventMs = Number(event.time)
        // 父会话拷来的 end-seed 与子会话自己重启的 end-seed 区分:
        // 种子段的 end-seed 满足 time < createdAt(若有)或 seq < seedLength(若有);否则按全部计入 max(旧行为)。
        if (Number.isFinite(state.seedLength) && state.seedLength > 0 && seq >= state.seedLength) return state
        if (state.createdAt > 0 && Number.isFinite(eventMs) && eventMs > 0 && eventMs >= state.createdAt) return state
        if (seq <= (state.seedEndSeq ?? -1)) return state
        // 延迟扣除:仅更新边界,影子继续累计,首个 own 事件时整段扣回(issue #61)。
        return { ...state, seedEndSeq: seq }
      }
      const eventMs = Number(event.time)
      const eventSeq = Number(event.seq)
      const hasExactBoundary = state.seedLength >= 0 && Number.isSafeInteger(event.seq) && event.seq >= 0
      const isSeedBySeq = state.seedEndSeq >= 0 && Number.isFinite(eventSeq) && eventSeq < state.seedEndSeq
      const isSeedByTime = state.createdAt > 0 && Number.isFinite(eventMs) && eventMs > 0 && eventMs < state.createdAt
      const isSeed = hasExactBoundary ? eventSeq < state.seedLength : isSeedBySeq || isSeedByTime
      if (event.type === 'request/header') {
        // header 一律更新计费口径(与回放器/旧版状态机一致):种子 header
        // 只推进 provider/model 状态;fork 后自己首轮若未带新 header,
        // 沿用父会话最后的模型比回退 default 更接近真实计费。
        const model = event.data?.header?.config?.model
        const provider = event.data?.header?.config?.provider
        const nextModel = typeof model === 'string' && model.length > 0 ? model : 'default'
        const nextProvider = typeof provider === 'string' && provider.length > 0 ? provider : 'deepseek'
        return nextModel === state.model && nextProvider === state.provider ? state : { ...state, model: nextModel, provider: nextProvider }
      }
      // 延迟扣除(issue #61):首个 own 事件到达时,若存在未扣除的影子且 fork 边界已知,则整段扣回。
      // 解决种子段含多个 end-seed(父会话自身重启标记被拷贝)时,首个边界过小导致中间种子漏扣的问题。
      if (!isSeed && state.seedDeducted !== true && (state.seedEndSeq >= 0 || (Number.isFinite(state.seedLength) && state.seedLength > 0))) {
        const shadow = state.shadow ?? emptyShadow()
        const hasShadow = shadow.totals.input !== 0 || shadow.totals.output !== 0 || shadow.totals.cacheRead !== 0 || shadow.totals.cacheWrite !== 0 || shadow.totals.reasoning !== 0 || shadow.totals.cost !== 0
          || Object.keys(shadow.byModel ?? {}).length > 0 || Object.keys(shadow.byProviderModel ?? {}).length > 0
        // 只要 fork 边界已知,即便影子为空也标记已扣除,避免后续重复判断与对子会话自身 end-seed 的误处理
        if (hasShadow) {
          state = deductShadow(state)
        } else {
          state = { ...state, seedDeducted: true, shadow: emptyShadow(), last: null }
        }
      }
      if (isSeed) return state
      if (event.type === 'assistant/message') {
        const source = event.data?.message?.source
        const response = source?.replayState?.response
        const requestedModel = source?.model
        const provider = response?.magpieProvider
        // Use only the successful main message's per-response attribution. Never infer an owner from the vendor model.
        const magpieRoute = source?.provider === 'dsh-magpie-connector-routing' &&
          response?.kind === 'dsh-magpie-connector-pi' && response.version === 1 &&
          typeof requestedModel === 'string' && /^(?:group|auto)\/.+/.test(requestedModel) &&
          typeof provider === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(provider)
          ? { requestedModel, provider: provider.toLowerCase() } : null
        if (magpieRoute || state.magpieRoute) state = { ...state, magpieRoute }
      }
      let usage = null
      let turn = 0
      let step = 0
      // compaction/summary(issue #77):压缩摘要调用是真实的一次 provider 计费
      // (走 ctx.llm.stream,实时账本钩子本就覆盖),但事件为 log-only、不是循环步
      // ——不占 (turn, step),自带路由(provider/model,两代宿主形态:
      // data.message.source.{provider,model} 与 data.{provider,model} 都兼容)。
      // 折叠按事件自带路由归因,缺省回落 header 状态;去重键独立于循环步。
      let eventProvider = null
      let eventModel = null
      let eventResponseModel = ''
      let keyOverride = null
      const nativeSearch = isNativeSearchUsageEvent(event)
      let nativeSearchIds = state.nativeSearchIds ?? []
      // 判空用 != null:usage === null 时 !== undefined 会放行,随后读
      // usage.inputTokens 直接抛 TypeError 打断投影;billing-stream 侧同处
      // 还会让 null 覆盖先前捕获的有效 usage 快照导致整次调用漏计。
      if (event.type === 'assistant/chunk' && event.data?.chunk?.type === 'usage' && event.data.chunk.usage != null) {
        usage = event.data.chunk.usage
        turn = event.data.turn ?? 0
        step = event.data.step ?? 0
      } else if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
        usage = attemptUsage(event.data)
        if (!usage) return event.type === 'assistant/attempt' ? { ...state, last: null, recent: [] } : state
        turn = event.data.turn ?? 0
        step = event.data.step ?? 0
        eventProvider = event.data.message?.source?.provider
        eventModel = event.data.message?.source?.model
        eventResponseModel = responseModelOfEvent(event)
      } else if (nativeSearch && event.data?.usage != null && typeof event.data.requestId === 'string') {
        if (nativeSearchIds.includes(event.data.requestId)) return state
        nativeSearchIds = [...nativeSearchIds.slice(-127), event.data.requestId]
        usage = event.data.usage
        eventProvider = event.data.provider
        eventModel = event.data.model
        keyOverride = `search:${event.data.requestId}`
      } else if (event.type === 'compaction/summary' && event.data?.usage != null) {
        usage = event.data.usage
        const source = event.data.message?.source ?? {}
        eventProvider = typeof source.provider === 'string' && source.provider.length > 0 ? source.provider
          : (typeof event.data.provider === 'string' && event.data.provider.length > 0 ? event.data.provider : null)
        eventModel = typeof source.model === 'string' && source.model.length > 0 ? source.model
          : (typeof event.data.model === 'string' && event.data.model.length > 0 ? event.data.model : null)
        eventResponseModel = responseModelOfEvent(event)
        const seqNum = Number(event.seq)
        keyOverride = `compaction:${Number.isFinite(seqNum) && seqNum >= 0 ? seqNum : 't' + String(event.time ?? '')}`
      } else {
        return state
      }
      // modlens 视觉包装层(modlens-<upstream> / deepseek-modlens)把同一份 usage
      // 经上游 llm.stream 再转发一次:日志里同一调用出现两套 header+usage 事件
      // (issue #70)。v1.6.10 及之前对包装层 provider 状态一律跳过——整条链路均
      // 为包装型 id 的转售路由(如 modlens-go-ds4f)因此整单漏计,投影恒 0
      // (issue #76)。v1.6.11 起与账本入账钩子同语义:包装层样本先改挂上游 id,
      // 再按 (model, 五桶指纹) 10s 窗与已计入样本互斥——上游真实流先到或后到
      // 都只计一次;包装层单链照常计入,不再整单漏计。
      const rawProvider = typeof (eventProvider ?? state.provider) === 'string' ? (eventProvider ?? state.provider) : ''
      const wrapped = isWrapperProviderId(rawProvider)
      const effectiveProvider = wrapped ? (wrapperUpstreamProvider(rawProvider) ?? rawProvider) : rawProvider
      let model = typeof eventModel === 'string' && eventModel.length > 0 ? eventModel : state.model
      const buckets = {
        input: usage.inputTokens ?? 0,
        output: usage.outputTokens ?? 0,
        cacheRead: usage.cacheReadTokens ?? 0,
        cacheWrite: usage.cacheWriteTokens ?? 0,
        reasoning: usage.reasoningTokens ?? 0,
      }
      const key = keyOverride ?? `${turn}:${step}`
      // 按事件时刻计费(历史正确):峰谷时代前用 legacyBase,之后按峰谷两档。
      const billingTime = nativeSearch ? event.data.startedAtMs : event.time
      const atMs = Number.isFinite(Number(billingTime)) && Number(billingTime) > 0 ? Number(billingTime) : Date.now()
      const pricedAtMs = state.stepStart?.key === key && !nativeSearch ? state.stepStart.at : atMs
      const requestFee = nativeSearch ? event.data.requestFee : undefined
      let pricing = pricingConfigAt(ledger.config, pricedAtMs, state.sessionId, `${effectiveProvider}:${model}`)
      let resolved = requestFee ? { priced: true, entry: {}, currency: 'CNY', billingMode: 'flat' } : providerPriceEntryFor(effectiveProvider, model, pricing?.prices, {
        mode: pricing?.priceMatch === 'exact' ? 'exact' : 'auto',
        overrides: pricing?.priceOverrides,
      })
      let quote = !nativeSearch && findRecordedQuote(ledger.config, localDayKey(pricedAtMs), state.sessionId, effectiveProvider + ':' + model, buckets, pricedAtMs, atMs)
      if (!nativeSearch && !requestFee && eventResponseModel) {
        const fallback = resolveResponseModelFallback({
          configuredModel: model,
          responseModel: eventResponseModel,
          primaryResolved: resolved,
          hasConfiguredQuote: Boolean(quote),
          resolveFallback: candidate => {
            const nextPricing = pricingConfigAt(ledger.config, pricedAtMs, state.sessionId, `${effectiveProvider}:${candidate}`)
            const nextResolved = providerPriceEntryFor(effectiveProvider, candidate, nextPricing?.prices, {
              mode: nextPricing?.priceMatch === 'exact' ? 'exact' : 'auto',
              overrides: nextPricing?.priceOverrides,
            })
            const nextQuote = findRecordedQuote(ledger.config, localDayKey(pricedAtMs), state.sessionId, effectiveProvider + ':' + candidate, buckets, pricedAtMs, atMs)
            return { pricing: nextPricing, resolved: nextResolved, quote: nextQuote || null }
          },
        })
        if (fallback !== null) {
          model = fallback.model
          pricing = fallback.pricing
          resolved = fallback.resolved
          quote = fallback.quote || false
        }
      }
      const prev = state.last !== null && state.last.key === key ? state.last : null
      if (prev !== null && prev.provider === effectiveProvider && prev.model === model
        && prev.buckets.input === buckets.input && prev.buckets.output === buckets.output
        && prev.buckets.cacheRead === buckets.cacheRead && prev.buckets.cacheWrite === buckets.cacheWrite
        && prev.buckets.reasoning === buckets.reasoning) {
        return event.type === 'assistant/attempt' ? { ...state, last: null, recent: [] } : state
      }
      // 指纹窗口去重(与 lib/usage-dedup.js 同语义的序列化形态):先按窗口清扫
      // 滚动列表,重复转发跳过(清扫结果仍落回 state,保持窗口推进)。有界:
      // 超过 24 条先截断再判定,checkpoint 体积恒定。compaction/summary 不参与:
      // 它是单源事件(摘要结果只写一条日志,没有包装转发对),豁免既消除与
      // 邻近循环步同指纹的极小误杀面,也避免它影响其它样本的窗口判定。
      const fp = usageFingerprint(model, buckets, effectiveProvider)
      let recent = (Array.isArray(state.recent) ? state.recent : [])
        .filter(entry => entry !== null && typeof entry === 'object' && Number.isFinite(entry.at))
      if (recent.length > 24) recent = recent.slice(-24)
      const hitPlain = recent.some(entry => entry.w !== 1 && entry.fp === fp && Math.abs(atMs - entry.at) <= USAGE_DEDUP_WINDOW_MS)
      const hitRemapped = recent.some(entry => entry.w === 1 && entry.fp === fp && Math.abs(atMs - entry.at) <= USAGE_DEDUP_WINDOW_MS)
      if (keyOverride === null && (wrapped ? (hitPlain || hitRemapped) : hitRemapped)) {
        return event.type === 'assistant/attempt' ? { ...state, last: null, recent: [] } : { ...state, recent }
      }
      if (keyOverride === null) recent.push({ fp, at: atMs, ...(wrapped ? { w: 1 } : {}) })
      const peak = { enabled: pricing?.peakEnabled === true, effectiveAtMs: Date.parse(pricing?.peakEffectiveAt ?? ''), windows: pricing?.peakWindows, holidays: pricing?.peakHolidays }
      peak.enabled = ['deepseek-peak', 'utc-peak'].includes(resolved.billingMode) && peak.enabled
      const priced = requestFee ? requestFeeCostCny(requestFee, atMs) : resolved.priced ? costOf(buckets, resolved.entry, pricedAtMs, peak) : 0
      const billed = quote ? quote.total / quote.fx[quote.currency] : usdFromCost(priced, resolved.currency, fxRatesOf(pricing).CNY)
      // 同一 (turn, step) 的最终样本替换流式样本,先减后加,避免重复计数。
      const totals = { ...state.totals, reasoning: state.totals.reasoning ?? 0 }
      const byModel = { ...state.byModel }
      const byProviderModel = { ...(state.byProviderModel ?? {}) }
      // 影子累计与主聚合同链推进(共享 prev/last 去重基准,净增量恒一致):
      // fork 边界未到达且未扣除期间每个计入主聚合的样本同步记入影子;首个 own 事件时整段扣回;
      // 已扣除或非 fork 会话不镜像,节省状态体积。非 fork 会话影子随行增长但永不扣回——单遍折叠无法预知会话是否 fork。
      const mainAgg = { totals, byModel, byProviderModel }
      const mirrorSeed = state.seedDeducted !== true
      const shadowAgg = !mirrorSeed ? state.shadow ?? emptyShadow() : {
        totals: { ...(state.shadow?.totals ?? zeroBuckets()) },
        byModel: { ...(state.shadow?.byModel ?? {}) },
        byProviderModel: { ...(state.shadow?.byProviderModel ?? {}) },
      }
      const shiftInto = (agg, provider, model, bucket, cost, sign) => {
        agg.totals.input += sign * bucket.input
        agg.totals.output += sign * bucket.output
        agg.totals.cacheRead += sign * bucket.cacheRead
        agg.totals.cacheWrite += sign * bucket.cacheWrite
        agg.totals.reasoning += sign * bucket.reasoning
        agg.totals.cost += sign * cost
        const current = agg.byModel[model] ?? zeroBuckets()
        const nextModel = {
          input: current.input + sign * bucket.input,
          output: current.output + sign * bucket.output,
          cacheRead: current.cacheRead + sign * bucket.cacheRead,
          cacheWrite: current.cacheWrite + sign * bucket.cacheWrite,
          reasoning: (current.reasoning ?? 0) + sign * bucket.reasoning,
          cost: current.cost + sign * cost,
        }
        if (sign < 0 && nextModel.input === 0 && nextModel.output === 0 && nextModel.cacheRead === 0
          && nextModel.cacheWrite === 0 && nextModel.reasoning === 0 && nextModel.cost === 0) delete agg.byModel[model]
        else agg.byModel[model] = nextModel
        const providerKey = `${provider}:${model}`
        const providerCurrent = agg.byProviderModel[providerKey] ?? zeroBuckets()
        const nextProvider = {
          input: providerCurrent.input + sign * bucket.input,
          output: providerCurrent.output + sign * bucket.output,
          cacheRead: providerCurrent.cacheRead + sign * bucket.cacheRead,
          cacheWrite: providerCurrent.cacheWrite + sign * bucket.cacheWrite,
          reasoning: providerCurrent.reasoning + sign * bucket.reasoning,
          cost: providerCurrent.cost + sign * cost,
        }
        if (sign < 0 && nextProvider.input === 0 && nextProvider.output === 0 && nextProvider.cacheRead === 0
          && nextProvider.cacheWrite === 0 && nextProvider.reasoning === 0 && nextProvider.cost === 0) delete agg.byProviderModel[providerKey]
        else agg.byProviderModel[providerKey] = nextProvider
      }
      if (prev !== null) shiftInto(mainAgg, prev.provider, prev.model, prev.buckets, prev.cost, -1)
      shiftInto(mainAgg, effectiveProvider, model, buckets, billed, 1)
      if (mirrorSeed) {
        if (prev !== null) shiftInto(shadowAgg, prev.provider, prev.model, prev.buckets, prev.cost, -1)
        shiftInto(shadowAgg, effectiveProvider, model, buckets, billed, 1)
      }
      // Close the replacement window only after reconciling a legacy chunk
      // with its own terminal event. Identical tokens on a retry are billable.
      const closed = event.type === 'assistant/attempt'
      // createdAt/seedLength/seedDeducted 必须随状态携带:usage 样本更新不能丢掉 fork 过滤基准。
      // recent 随行:包装层转发对去重的滚动窗口状态(有界 ≤25 条)。
      return { sessionId: state.sessionId, stepStart: state.stepStart, provider: state.provider, model: state.model, totals, byModel, byProviderModel, createdAt: state.createdAt, seedEndSeq: state.seedEndSeq, seedLength: state.seedLength, seedDeducted: state.seedDeducted, shadow: shadowAgg, recent: closed ? [] : recent, nativeSearchIds, ...(state.magpieRoute ? { magpieRoute: state.magpieRoute } : {}), last: closed ? null : nativeSearch ? state.last : { key, provider: effectiveProvider, model, buckets, cost: billed } }
    },
    view: projectionView,
    // DSH 0.1.1-rc.1 起会话投影需声明 wire 才会向客户端推送(PR #39 by
    // @aaronlei):无 wire 的投影在 snapshot/onChanged/refold 中被跳过,
    // 客户端 useProjection('costUsage') 恒为空,输入区下方的会话费用随之
    // 隐藏。stateSchema 同为新契约必填——持久化恢复路径 restore() 会调用
    // stateSchema.parse(row.val) 且无 try-catch,缺省会在 checkpoint 恢复
    // 时 TypeError。wire.view 与外层 view 复用同一实现,避免两份取值漂移。
    wire: {
      // The open conversation receives the full projection. Session list amounts use getSessionListCosts.
      summary: false,
      viewSchema: usageProjectionSchema,
      view: projectionView,
    },
  }
}

/**
 * 测试导出(verify.mjs 行为级断言用;不参与宿主加载路径)。
 * issue #43 教训:宿主 restore() 对版本匹配的 checkpoint 行调用
 * stateSchema.parse(row.val) 且无 try-catch——schema 与真实 state 的
 * 匹配性必须行为级验证,源码字符串断言不能发现字段漂移。
 */
export const __testProjection = { usageProjectionSchema, usageProjectionStateSchema, projectionView, makeCostUsageProjection }

/** 服务端文案表仅供回归断言中英键集一致(issue:空串/漏译在界面表现为空白)。 */
export const __testServerMessages = SERVER_MESSAGES

// ── 服务 ───────────────────────────────────────────────────────────────────

/** 余额占位(未开启显示或查询失败时的空值)。 */
function emptyBalance() {
  return { status: 'off', message: '', fetchedAt: 0, currency: '', totalBalance: 0, grantedBalance: 0, toppedUpBalance: 0 }
}

/** OpenCode Go 订阅额度端点(官方固定域名)。 */
const GO_QUOTA_URL = 'https://opencode.ai/inference/go/v1/usage'

/** OpenCode Go 额度占位(未开启显示或查询失败时的空值)。 */
function emptyGoQuota() {
  return { status: 'off', message: '', fetchedAt: 0, rolling: null, weekly: null, monthly: null }
}

/** 从 opencode auth.json 自动发现 opencode-go 的 API Key(与 opencode CLI 共用登录态)。 */
function findGoKeyInAuthJson(config) {
  const settings = config?.goQuota
  if (settings?.enabled !== true || settings.useCliLogin !== true || quotaDisplayOff(settings)) return null
  const keyOf = data => {
    const auth = data?.['opencode-go']
    return auth?.type === undefined || auth.type === 'api' ? normalizeGoKey(auth?.key) : null
  }
  // OpenCode's environment payload overrides its file, including an empty login set.
  if (process.env.OPENCODE_AUTH_CONTENT) {
    try { return keyOf(JSON.parse(process.env.OPENCODE_AUTH_CONTENT)) } catch { /* Invalid JSON falls back to the file, as in OpenCode. */ }
  }
  const home = process.env.USERPROFILE || process.env.HOME || ''
  const dataHome = process.env.XDG_DATA_HOME
  // An explicit data directory selects one login store, even if absent or corrupt.
  const candidates = dataHome && isAbsolute(dataHome) ? [join(dataHome, 'opencode', 'auth.json')] : [
    home ? join(home, '.local', 'share', 'opencode', 'auth.json') : '',
    process.env.XDG_CONFIG_HOME ? `${process.env.XDG_CONFIG_HOME}/opencode/auth.json` : '',
    home ? `${home}/.config/opencode/auth.json` : '',
  ]
  for (const path of candidates.filter(Boolean)) {
    try {
      const data = JSON.parse(fs.readFileSync(path, 'utf8'))
      // A valid current login file is authoritative. Do not resurrect an older login.
      return keyOf(data)
    } catch {
      // 文件不存在或不可读:继续尝试下一个位置。
    }
  }
  return null
}

function normalizeGoKey(value) {
  if (typeof value !== 'string') return null
  const key = value.trim().replace(/^Bearer[ \t]+/i, '').trim()
  return key || null
}

/**
 * 查询与配置状态共用候选顺序。只从官方 Go 端点读取 apiKeyEnv，避免
 * 将其他提供商、代理或 OpenCode Zen 路由的凭据用于 Go 额度查询。
 * 每次读取当前 settings 快照，路由改名或凭据轮换后无需重启插件。
 */
function goRoutes(ctx, force = false) {
  const refs = new Set()
  let configured = false
  const add = (profile, accountRefs = []) => {
    profile = unwrapVolatile(profile)
    const baseURL = unwrapVolatile(profile?.baseURL)
    if (typeof baseURL !== 'string') return
    try {
      const url = new URL(baseURL)
      if (url.origin !== 'https://opencode.ai' || url.username || url.password || url.search || url.hash) return
      const path = url.pathname
      if (path !== '/inference/go' && !path.startsWith('/inference/go/') && path !== '/zen/go/v1' && path !== '/zen/go/v1/') return
      configured = true
      const refsOf = [unwrapVolatile(profile.apiKeyEnv), ...accountRefs]
      for (const raw of refsOf) {
        const ref = typeof raw === 'string' ? raw.trim() : ''
        if (ref && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ref)) refs.add(ref)
      }
    } catch { /* Invalid profile or reference. */ }
  }
  try {
    const section = readProviderProfileSection(ctx, 'llm-pi-ai', force)
    for (const profile of Object.values(unwrapVolatile(section?.providers) ?? {})) add(profile)
  } catch { /* Optional adapter. */ }
  try {
    // dsh-opencode-go's loader entry ID is the settings namespace.
    const native = readProviderProfileSection(ctx, 'opencode-go', force)
    const accounts = unwrapVolatile(native?.accounts)
    if (unwrapVolatile(native?.enabled) !== false && accounts?.length !== 0) {
      const accountRefs = Array.isArray(accounts) ? accounts.map(row => unwrapVolatile(unwrapVolatile(row)?.apiKeyEnv)) : []
      add(native, accountRefs)
    }
  } catch { /* Optional dsh-opencode-go profile. */ }
  return { configured, refs: [...new Set(['OPENCODE_GO_API_KEY', ...refs, 'OPENCODE_API_KEY'])] }
}

/**
 * 解析 OpenCode Go API Key：专用引用 → 官方 Go 路由引用 → 兼容旧名
 * OPENCODE_API_KEY → opencode auth.json → config 遗留明文。
 * 每个引用先查 DSH 凭据库，再查同名环境变量。
 *
 * 「显式配置」由首选降为**末位兜底**:v1.6.8 起密钥统一由 DSH 凭据库托管,config 里的
 * goQuota.apiKey 只是迁移前遗留的明文(启动期 runSecretMigration 导入凭据库后即清空,
 * 且不再写盘)。保留兜底是为了两段时间窗内功能不中断:(1) 启动后 3 秒延迟内迁移尚未跑完;
 * (2) 凭据库不可写导致迁移失败时,明文被有意保留、功能照常可用。
 * @param ctx - 宿主插件上下文(用于读取凭证服务)。
 * @param config - 插件配置(goQuota.apiKey,仅作末位兜底)。
 */
async function resolveSelectedQueryKey(ctx, config, target) {
  const account = queryAccountTarget(config, target, secretRefOf)
  if (!account) return null
  try {
    const hit = await ctx?.get?.('credentials')?.resolve(credentialRef(account.ref))
    return typeof hit?.value === 'string' && hit.value.trim() ? hit.value.trim() : null
  } catch { return null }
}
async function describeSelectedQueryKey(credentials, config, target) {
  const account = queryAccountTarget(config, target, secretRefOf)
  const fallback = { keyConfigured: false, keySource: '' }
  if (!account) return fallback
  try {
    const info = await credentials?.describe(credentialRef(account.ref))
    return info?.configured ? { keyConfigured: true, keySource: typeof info.source === 'string' ? info.source : '' } : fallback
  } catch { return fallback }
}

async function resolveGoKey(ctx, config, signal) {
  if (config?.goQuota?.enabled !== true || quotaDisplayOff(config.goQuota)) return null
  if (selectedQueryAccount(config, 'goQuota') !== 'default') return normalizeGoKey(await resolveSelectedQueryKey(ctx, config, 'goQuota'))
  const credentials = ctx.get('credentials')
  for (const name of goRoutes(ctx, true).refs) {
    if (credentials !== undefined) {
      try {
        const hit = await credentials.resolve(credentialRef(name))
        const key = normalizeGoKey(hit?.value)
        if (key !== null) return key
      } catch {
        // 单个引用不可用时继续尝试环境变量及其他候选。
      }
    }
    const value = normalizeGoKey(process.env[name])
    if (value !== null) return value
  }
  if (signal?.aborted) return null
  const discovered = findGoKeyInAuthJson(config)
  if (discovered !== null) return discovered
  return normalizeGoKey(config?.goQuota?.apiKey)
}

/** 归一化单个额度窗口(percent + resetsAt)。 */
function normalizeGoWindow(raw) {
  if (raw === null || typeof raw !== 'object') return null
  if (typeof raw.percent !== 'number' && (typeof raw.percent !== 'string' || !raw.percent.trim())) return null
  const percent = Number(raw.percent)
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null
  if (raw.status !== undefined && !['ok', 'rate-limited'].includes(raw.status)) return null
  const resetTime = raw.resetsAt == null || raw.resetsAt === '' ? null : Date.parse(raw.resetsAt)
  if (resetTime !== null && (typeof raw.resetsAt !== 'string' || !Number.isFinite(resetTime))) return null
  return { percent, resetsAt: resetTime === null ? '' : new Date(resetTime).toISOString(), ...(raw.status ? { status: raw.status } : {}) }
}

/**
 * 查询 OpenCode Go 订阅额度(GET {GO_QUOTA_URL})。
 * 返回 rolling(滚动 5 小时)/ weekly(本周)/ monthly(本月) 三档用量百分比与重置时间。
 * 凭证只发往官方域名 opencode.ai;Key 解析顺序见 resolveGoKey。
 * @param ctx - 宿主插件上下文(用于解析 DSH 凭据库中的 Key)。
 * @param config - 插件配置(goQuota.apiKey / 消息语言)。
 * @param locale - 消息语言(zh/en)。
 */
async function queryGoQuota(ctx, config, locale, signal) {
  const key = await resolveGoKey(ctx, config, signal)
  if (key === null) {
    const error = new Error(tmsg(locale, 'goQuotaKeyMissing'))
    error.soft = true // 未登录/未配置 Key 属预期场景,面板以中性提示展示
    throw error
  }
  if (/[^\x21-\x7e]/.test(key)) throw Object.assign(new Error(tmsg(locale, 'goQuotaKeyInvalid')), { cacheable: true })
  // Cloudflare 前置会间歇性重置连接(ECONNRESET → fetch failed):瞬时网络错误
  // 自动重试,401/403 等业务状态仍走下方原语义(issue #28)。
  const response = await fetchWithRetry(GO_QUOTA_URL, {
    signal,
    redirect: 'error',
    headers: {
      authorization: `Bearer ${key}`,
      accept: 'application/json',
      'user-agent': 'dsh-cost-meter (OpenCode Go quota)',
    },
  }, { timeoutMs: 15000 }).catch(() => {
    signal?.throwIfAborted()
    throw new Error(tmsg(locale, 'goQuotaNetwork'))
  })
  if (!response.ok) {
    if (response.status !== 403) {
      try { await response.body?.cancel?.() } catch { /* Preserve the HTTP status. */ }
    }
    if (response.status === 429) throw Object.assign(new Error(tmsg(locale, 'goQuotaRateLimit')), { cacheable: true })
    if (response.status === 401) {
      throw Object.assign(new Error(tmsg(locale, 'goQuotaUnauthorized')), { cacheable: true })
    }
    if (response.status === 403) {
      let data
      try { data = await readJsonBounded(response, 16384, { signal }) } catch { signal?.throwIfAborted() }
      const noSub = data?.error?.type === 'EntitlementError'
      throw Object.assign(new Error(tmsg(locale, noSub ? 'goQuotaNoSub' : 'goQuotaForbidden')), { soft: noSub, cacheable: true })
    }
    throw new Error(tmsg(locale, 'goQuotaHttp', { code: String(response.status) }))
  }
  const data = await readJsonBounded(response, 262144, { signal })
  const usage = data?.usage
  if (usage === null || typeof usage !== 'object') throw new Error(tmsg(locale, 'goQuotaNoUsage'))
  const result = {
    rolling: normalizeGoWindow(usage.rolling),
    weekly: normalizeGoWindow(usage.weekly),
    monthly: normalizeGoWindow(usage.monthly),
  }
  if (!Object.values(result).some(Boolean) || Object.keys(result).some(k => usage[k] != null && !result[k])) throw new Error(tmsg(locale, 'goQuotaNoUsage'))
  return result
}

/** Coding plan 额度占位(未启用/未查询/失败时的空值)。 */
function emptyCodingPlan() {
  return { status: 'off', message: '', fetchedAt: 0, windows: {} }
}

/** 从 Claude Code 登录态文件自动发现 Anthropic OAuth access token。 */
function findAnthropicOAuthToken() {
  const home = process.env.USERPROFILE || process.env.HOME || ''
  if (home.length === 0) return null
  try {
    const data = JSON.parse(fs.readFileSync(`${home}/.claude/.credentials.json`, 'utf8'))
    const token = data?.claudeAiOauth?.accessToken
    if (typeof token === 'string' && token.length > 0) return token
  } catch {
    // 文件不存在或不可读:视为未登录 Claude Code。
  }
  return null
}

/**
 * 解析单家 coding plan 凭据(v1.6.8 起优先级调整):
 * DSH 凭据库(各家环境变量名)→ 环境变量 → CLI 登录态兜底(仅 Anthropic 的
 * ~/.claude/.credentials.json)→ config 遗留明文兜底。
 *
 * 「显式配置」降为末位兜底的理由同 resolveGoKey:密钥已改由凭据库托管,config 中的
 * apiKey 只是迁移前遗留明文,导入成功后即清空。
 * @param ctx - 宿主插件上下文。
 * @param provider - anthropic | zai | minimax | kimi | openrouter | siliconflow | commandcode。
 * @param config - 插件配置(codingPlans[provider].apiKey,仅作末位兜底)。
 */
async function resolveCodingPlanKey(ctx, provider, config) {
  // 火山 Agent Plan 与 Coding Plan 共用同一组 AK/SK(含「查询账号」的选择):凭据一律按 Coding Plan 解析。
  const owner = planCredentialOwner(provider)
  if (owner !== provider) return resolveCodingPlanKey(ctx, owner, config)
  const target = 'codingPlans.' + provider
  if (selectedQueryAccount(config, target) !== 'default') {
    if (provider === 'volcengine') {
      const [accessKeyId, secretAccessKey] = await Promise.all(['ak', 'sk'].map(part => resolveSelectedQueryKey(ctx, config, target + '.' + part)))
      return accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null
    }
    return resolveSelectedQueryKey(ctx, config, target)
  }
  // volcengine 走双凭据分支(返回 {accessKeyId,secretAccessKey} 或 null)
  if (provider === 'volcengine') return resolveVolcengineKeys(ctx, config)
  // Resolve once inside the quota query, where errors are translated.
  if (provider === 'workbuddy' || provider === 'trae') return { hostOrigin: customBalanceHostOrigin(ctx) }
  const envs = CODING_PLAN_PROVIDERS[provider]?.credentialEnvs ?? []
  const keyFor = (name, value) => name === ZAI_CODING_CN_REF ? zaiChinaCredential(value) : value
  const credentials = ctx.get('credentials')
  if (credentials !== undefined) {
    for (const name of envs) {
      try {
        const hit = await credentials.resolve(credentialRef(name))
        if (typeof hit?.value === 'string' && hit.value.trim()) return keyFor(name, hit.value)
      } catch {
        // 凭证解析失败时继续尝试下一个候选名。
      }
    }
  }
  for (const name of envs) {
    const value = String(process.env[name] ?? '').trim()
    if (value.length > 0) return keyFor(name, value)
  }
  if (provider === 'anthropic') {
    const token = findAnthropicOAuthToken()
    if (token !== null) return token
  }
  const legacy = String(config?.codingPlans?.[provider]?.apiKey ?? '').trim()
  if (legacy) return legacy
  return provider === 'zai' ? discoverZaiClaudeCredential() : null
}

async function queryPlanForAccount(ctx, config, id, key, locale, options) {
  const query = credential => queryCodingPlan(id, credential, locale, tmsg, options)
  try {
    return await query(key)
  } catch (error) {
    // A stale generic key can hide the host's domestic subscription (#671).
    // Never switch a named account or retry network and parsing failures.
    if (id !== 'zai' || typeof key !== 'string' || selectedQueryAccount(config, 'codingPlans.zai') !== 'default'
      || !zaiAuthRejected(error)) throw error
    options.signal?.throwIfAborted()
    const native = await resolveCredentialValue(ctx, ZAI_CODING_CN_REF)
    if (!native || native === key.trim()) throw error
    const result = await query(zaiChinaCredential(native))
    return { ...result, message: locale === 'en'
      ? 'Used the DSH zai-coding-cn credential after the default key was rejected.'
      : '默认密钥未通过验证，已使用 DSH 的 zai-coding-cn 凭据查询。' }
  }
}

/**
 * 解析火山方舟 Volcano Ark 双凭据 AK/SK(issue #60)。
 * 优先级:显式配置 accessKeyId/secretAccessKey(及 apiKey 兼容)→ DSH 凭据库→ 环境变量。
 * 支持 apiKey 承载 "AKID:SK" 冒号形式。返回 { accessKeyId, secretAccessKey } 或 null。
 */
async function resolveVolcengineKeys(ctx, config) {
  const entry = config?.codingPlans?.volcengine ?? {}
  const idEnvs = CODING_PLAN_PROVIDERS.volcengine?.credentialEnvs ?? []
  const secretEnvs = CODING_PLAN_PROVIDERS.volcengine?.credentialEnvsSecret ?? []
  const credentials = ctx.get('credentials')
  let id = ''
  let secret = ''
  // 1. DSH 凭据库(首选;v1.6.8 起密钥由它托管)
  if (credentials !== undefined) {
    for (const name of idEnvs) {
      try {
        const hit = await credentials.resolve(credentialRef(name))
        if (typeof hit?.value === 'string' && hit.value.trim().length > 0) { id = hit.value.trim(); break }
      } catch {}
    }
    for (const name of secretEnvs) {
      try {
        const hit = await credentials.resolve(credentialRef(name))
        if (typeof hit?.value === 'string' && hit.value.trim().length > 0) { secret = hit.value.trim(); break }
      } catch {}
    }
  }
  // 2. 环境变量
  if (id.length === 0) {
    for (const name of idEnvs) {
      const v = String(process.env[name] ?? '').trim()
      if (v.length > 0) { id = v; break }
    }
  }
  if (secret.length === 0) {
    for (const name of secretEnvs) {
      const v = String(process.env[name] ?? '').trim()
      if (v.length > 0) { secret = v; break }
    }
  }
  // 3. config 遗留明文兜底(迁移窗口内 / 凭据库不可写导致迁移失败时保持可用)
  if (id.length === 0) id = String(entry.accessKeyId ?? entry.apiKey ?? '').trim()
  if (secret.length === 0) secret = String(entry.secretAccessKey ?? '').trim()
  // 4. 冒号形式 "AKID:SK" 的 apiKey 直接拆分为双凭据(仅在 secret 仍缺时拆分)
  if (secret.length === 0 && id.includes(':')) {
    const idx = id.indexOf(':')
    const a = id.slice(0, idx).trim()
    const s = id.slice(idx + 1).trim()
    if (a.length > 0 && s.length > 0) return { accessKeyId: a, secretAccessKey: s }
  }
  if (id.length > 0 && secret.length > 0) {
    const norm = normalizeVolcengineKey({ accessKeyId: id, secretAccessKey: secret })
    if (norm !== null) return norm
  }
  return null
}

/** 官方余额端点:仅允许官方域名(api.deepseek.com),防止 API Key 被发往非官方端点;非法端点返回 null。 */
function balanceEndpoint(baseURL) {
  let base = String(baseURL ?? '').trim().replace(/\/+$/, '')
  if (base.length === 0) base = String(process.env.DEEPSEEK_BASE_URL ?? '').trim().replace(/\/+$/, '')
  if (base.length === 0) base = 'https://api.deepseek.com'
  let url
  try { url = new URL(base) } catch { return null }
  if (url.protocol !== 'https:' || url.host !== 'api.deepseek.com' || url.username || url.password || url.search || url.hash
    || !['/', '/anthropic', '/anthropic/v1'].includes(url.pathname) && !/^\/v\d+$/i.test(url.pathname)) return null
  return 'https://api.deepseek.com/user/balance'
}

function balanceModelRoute(ctx, previous = { settingsNs: 'llm-deepseek' }, { force = false } = {}) {
  try {
    const providers = ctx?.get?.('llm')?.listConfigurableProviders?.()
    const provider = Array.isArray(providers) ? providers.find(row => row?.provider === 'deepseek-official') : undefined
    const namespaces = typeof provider?.settingsNs === 'string' && provider.settingsNs.length > 0
      ? [provider.settingsNs] : ['llm-deepseek', 'llm-deepseek-api-key']
    const settingsPath = Array.isArray(provider?.settingsPath) ? provider.settingsPath : []
    const resolved = readHostModelRouteSetting(ctx, namespaces, settingsPath, { force })
    if (resolved.reentrant) return previous
    const environment = ctx?.get?.('launchEnvironment')
    const ambientBase = environment ? environment.get?.('DEEPSEEK_BASE_URL')?.value : process.env.DEEPSEEK_BASE_URL
    return {
      settingsNs: resolved.ns ?? namespaces[0],
      legacy: resolved.legacy,
      fast: resolved.fast,
      available: true,
      apiKeyEnv: typeof resolved.apiKeyEnv === 'string' && resolved.apiKeyEnv.length > 0 ? resolved.apiKeyEnv : 'DEEPSEEK_API_KEY',
      baseURL: String(resolved.baseURL ?? '').trim() || String(ambientBase ?? '').trim() || 'https://api.deepseek.com',
    }
  } catch { return { ...previous, available: false } }
}

/** 先查询宿主凭据库，再读取同名环境变量。 */
async function resolveCredentialValue(ctx, name) {
  try {
    const hit = await ctx?.get?.('credentials')?.resolve(credentialRef(name))
    if (typeof hit?.value === 'string' && hit.value.trim()) return hit.value.trim()
  } catch { /* 与旧宿主兼容，凭据服务缺席时读取同名环境变量。 */ }
  return String(process.env[name] ?? '').trim() || null
}

/** 仅描述专用凭据，供输入框显示；不返回密钥。 */
async function describeBalanceKey(ctx, config) {
  if (selectedQueryAccount(config, 'balance') !== 'default') return describeSelectedQueryKey(ctx?.get?.('credentials'), config, 'balance')
  const name = secretRefOf('balance')
  try {
    const info = await ctx?.get?.('credentials')?.describe(credentialRef(name))
    if (info?.configured) return { keyConfigured: true, keySource: typeof info.source === 'string' ? info.source : '' }
  } catch {}
  return { keyConfigured: Boolean(String(process.env[name] ?? '').trim()), keySource: process.env[name]?.trim() ? 'env' : '' }
}

/**
 * 调用官方开放平台余额接口(GET {endpoint})并归一化响应;非 2xx 按业务错误抛出。
 * @param endpoint - balanceEndpoint() 返回的官方 HTTPS 端点。
 * @param apiKey - 开放平台 API Key(Bearer 鉴权)。
 * @param locale - 消息语言(zh/en)。
 * @param signal - 取消信号(保存/清除凭据时作废在途请求)。
 * @returns { currency, totalBalance, grantedBalance, toppedUpBalance }。
 */
async function fetchOfficialBalance(endpoint, apiKey, locale, signal, forModel = false) {
  // 瞬时网络错误自动重试(issue #28 同一封装);非 2xx 状态仍按业务错误处理。
  const response = await fetchWithRetry(endpoint, {
    signal,
    redirect: 'error',
    headers: { authorization: `Bearer ${apiKey}` },
  }, { timeoutMs: 15000 })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw balanceHttpError(tmsg(locale, response.status === 401 ? 'balanceUnauthorized' : 'balanceHttp', { code: String(response.status) }), response)
  }
  const data = await readJsonBounded(response, 262144, { signal })
  // 多币种账号返回 CNY/USD 两条且顺序不稳定(#24/#25):按余额与币种挑选,不固定取首条。
  const info = pickBalanceInfo(data?.balance_infos)
  if (info === undefined) throw new Error(tmsg(locale, 'balanceNoInfos'))
  const num = value => {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return {
    ...(forModel ? { pricingCurrency: walletPricingCurrency(data.balance_infos) } : {}),
    currency: typeof info.currency === 'string' ? info.currency : '',
    totalBalance: num(info.total_balance),
    grantedBalance: num(info.granted_balance),
    toppedUpBalance: num(info.topped_up_balance),
  }
}

/** 账号钱包分组:拒绝损坏金额,避免把协议失败显示为零余额。 */
function accountWalletGroup(list) {
  if (!Array.isArray(list)) return null
  const wallets = []
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object' || !['CNY', 'USD'].includes(String(entry.currency).toUpperCase())
      || typeof entry.balance !== 'string' || entry.balance.trim().length === 0 || !Number.isFinite(Number(entry.balance))) return null
    wallets.push({ currency: entry.currency.toUpperCase(), amount: Number(entry.balance) })
  }
  return wallets
}

/** 账号钱包(normal=充值,bonus=赠送) → 插件余额结构;多币种沿用 pickBalanceInfo 同一挑选规则。 */
function accountBalanceOf(details) {
  const normal = accountWalletGroup(details?.value)
  const bonus = accountWalletGroup(details?.bonusWallets)
  if (normal === null || bonus === null) return null
  const totals = new Map()
  for (const wallet of [...normal, ...bonus]) totals.set(wallet.currency, (totals.get(wallet.currency) ?? 0) + wallet.amount)
  const infos = [...totals].map(([currency, total]) => ({ currency, total_balance: total }))
  const picked = pickBalanceInfo(infos)
  const currency = typeof picked?.currency === 'string' ? picked.currency : ''
  if (currency.length === 0) return null
  const sumOf = group => group.reduce((acc, wallet) => wallet.currency === currency ? acc + wallet.amount : acc, 0)
  const toppedUpBalance = sumOf(normal)
  const grantedBalance = sumOf(bonus)
  if (![toppedUpBalance, grantedBalance, toppedUpBalance + grantedBalance].every(Number.isFinite)) return null
  return { currency, totalBalance: toppedUpBalance + grantedBalance, grantedBalance, toppedUpBalance, pricingCurrency: walletPricingCurrency(infos) }
}

// Cordis creates a new caller-bound proxy for each ctx.get(); only its original
// target identifies a service generation. Keep invoking methods through the proxy.
const accountServiceIdentity = account => account?.[Symbol.for('cordis.original')] ?? account

/**
 * 读取账号渠道余额(DSH 桌面版登录官方账号时,模型凭据不落开放平台 Key)。
 * 该钱包与 设置→账号 页面同源,由宿主账号服务持有并负责鉴权,余额查询不接触 token。
 * 宿主插件不是 UI 客户端,client 元数据只带宿主可观测到的字段:账号服务要求 client 是对象
 * (缺省会在拼头时抛错),而 x-client-* 只是陈述性遥测——platform.deepseek.com 对空值同样
 * 返回同一份钱包,故这里传空版本号而不伪造构建号。
 * @param ctx - 宿主插件上下文。
 * @param locale - 消息语言(zh/en)。
 * @returns 余额对象;当前 profile 无账号服务、未登录或凭据已失效时返回 null(由调用方回退)。
 * @throws 查询失败时抛出脱敏错误,保留可见失败状态并按刷新周期重试。
 */
async function queryAccountBalance(ctx, locale, signal) {
  const account = ctx?.get?.('deepseekAccount')
  const identity = accountServiceIdentity(account)
  if (typeof account?.getBalance !== 'function') return null
  try {
    const details = await account.getBalance({
      version: '',
      locale: typeof locale === 'string' && locale.length > 0 ? locale : 'en',
      timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
    })
    // null 也可能表示查询中更换了 grant;不能悄悄切换到另一模型 Key 的账户。
    if (signal?.aborted || accountServiceIdentity(ctx?.get?.('deepseekAccount')) !== identity) throw new Error('account changed')
    if (details === null) {
      if (typeof account.getState === 'function' && (await account.getState())?.status !== 'signed-out') throw new Error('account unavailable')
      if (signal?.aborted || accountServiceIdentity(ctx?.get?.('deepseekAccount')) !== identity) throw new Error('account changed')
      return null
    }
    const balance = details.status === 'ready' ? accountBalanceOf(details) : null
    if (balance !== null) return balance
  } catch {
    // 宿主错误可能含凭据/路径/请求内容,只向客户端传固定双语文案。
  }
  const err = new Error(tmsg(locale, 'balanceAccountFailed'))
  err.balanceRetry = true
  throw err
}

/**
 * 余额来源优先级:专用凭据 → 模型渠道的 API Key → 账号渠道。
 * 专用凭据是用户显式指定,固定请求官方 HTTPS 端点且失败即报错;模型渠道的 API Key 代表
 * 用户实际付费的账户,优先于 DSH 桌面版登录账号的钱包;账号渠道只在没有模型 API Key 时使用。
 * @param ctx - 宿主插件上下文。
 * @param locale - 消息语言(zh/en)。
 * @param signal - 取消信号(仅开放平台凭据路径使用)。
 * @returns { currency, totalBalance, grantedBalance, toppedUpBalance }。
 */
function safeEndpointHost(raw) {
  try {
    const parsed = new URL(String(raw ?? '').trim())
    return parsed.hostname || '(invalid URL)'
  } catch {
    return '(invalid URL)'
  }
}

async function queryBalance(ctx, locale, signal, config, { modelRoute, onSource }) {
  if (selectedQueryAccount(config, 'balance') !== 'default') {
    onSource('selected')
    const key = await resolveSelectedQueryKey(ctx, config, 'balance')
    signal?.throwIfAborted()
    if (!key) { const error = new Error(tmsg(locale, 'credentialNotConfigured')); error.soft = true; throw error }
    return fetchOfficialBalance('https://api.deepseek.com/user/balance', key, locale, signal)
  }
  onSource('default')
  const dedicated = await resolveCredentialValue(ctx, secretRefOf('balance'))
  signal?.throwIfAborted()
  onSource(dedicated !== null ? 'dedicated' : 'model')
  if (dedicated !== null) return await fetchOfficialBalance('https://api.deepseek.com/user/balance', dedicated, locale, signal)
  if (config?.balance?.source === 'account') {
    onSource('account')
    const account = await queryAccountBalance(ctx, locale, signal)
    if (account !== null) return account
    throw Object.assign(new Error(tmsg(locale, 'balanceAccountFailed')), { balanceRetry: true })
  }
  // 没有模型 Key 时，账号钱包不依赖模型设置服务是否可读。
  const { baseURL, apiKeyEnv = 'DEEPSEEK_API_KEY' } = modelRoute
  const apiKey = await resolveCredentialValue(ctx, apiKeyEnv)
  signal?.throwIfAborted()
  if (apiKey !== null && apiKey.length > 0) {
    if (!modelRoute.available) { const error = new Error(tmsg(locale, 'balanceSettingsUnavailable')); error.soft = true; throw error }
    const endpoint = balanceEndpoint(baseURL)
    // 非官方端点(中转/代理)没有可读的官方钱包;此处不改读账号钱包冒充该 Key 的余额。
    if (endpoint === null) {
      const err = new Error(tmsg(locale, 'balanceEndpointNotOfficial', { url: safeEndpointHost(baseURL) }))
      err.soft = true
      throw err
    }
    return await fetchOfficialBalance(endpoint, apiKey, locale, signal, true)
  }
  onSource('account')
  const account = await queryAccountBalance(ctx, locale, signal)
  if (account !== null) return account
  // 守卫错误(不会自愈,重试无意义)标记 soft:与 coding-plans 的软失败同语义。
  const err = new Error(tmsg(locale, 'apiKeyMissing', { env: secretRefOf('balance') }))
  err.soft = true
  throw err
}

/** 宿主机 IANA 时区名(issue #74):「今日/本月」的日键按宿主机进程时区
 * (`localDayKey` → `new Date()` 本地字段)取,宿主与用户浏览器时区不同时,
 * 用户本地午夜后的调用会落到前一日键下——前端据此显示时区错位提示。
 * Intl 不可用/异常时返回空串(缺省不下发该键)。
 */
function hostTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return typeof tz === 'string' ? tz : ''
  } catch {
    return ''
  }
}

/** Read the public default selection without inspecting provider credentials. */
function defaultModelProvider(ctx) {
  try {
    const provider = ctx?.get?.('agentDefaultModel')?.currentSelection?.()?.provider
    return typeof provider === 'string' && provider.length <= 200 ? provider : undefined
  } catch { return undefined }
}

function quotaDisplayOff(entry) { return entry?.display === 'off' && entry?.showInComposer !== true }

/** Failed legacy-key migrations expose environment variable names, never values. */
function secretMigrationNotice(ledger) {
  const sm = ledger?.secretMigration
  if (sm === null || typeof sm !== 'object' || sm.ran !== true) return null
  if (!Array.isArray(sm.pending) || sm.pending.length === 0) return null
  return { pending: sm.pending.map(target => secretRefOf(target) ?? target) }
}

/**
 * 组装对客户端的完整账本快照(异步:需查询密钥在凭据库中的配置状态)。
 * @param ledger - 账本。
 * @param balance - 官方余额快照。
 * @param goQuota - OpenCode Go 额度快照。
 * @param codingPlans - 各家 coding plan 合并快照(mergedCodingPlans 产出)。
 * @param customBalance - 自定义 Provider 余额快照(旧单条镜像;多配置形态为第一条可见)。
 * @param reconcile - 余额差对账提示。
 * @param ctx - 宿主上下文(可选;用于查询密钥配置状态,缺省则只下发未配置)。
 * @param customBalances - 多配置形态的全部条目快照(v1.7.0,issue #79;缺省 = [])。
 * @param gatewayQuotas - 网关额度公开快照(issue #87;缺省 = [])。
 * @param codexCompatDetection - dsh-codex-subscription 检测结果(缺省 null = 不下发兼容状态)。
 */
async function buildState(ledger, balance = emptyBalance(), goQuota = emptyGoQuota(), codingPlans = {}, customBalance = emptyCustomBalance(), reconcile = { ok: true, message: '' }, ctx = null, customBalances = [], gatewayQuotas = [], codexCompatDetection = null) {
  const now = Date.now()
  const sharedLocale = hostLocaleOf(ctx)
  const dayKey = localDayKey(now)
  const monthKey = dayKey.slice(0, 7)
  const secretMigration = secretMigrationNotice(ledger)
  const routes = goRoutes(ctx)
  const goKeyInfo = await describeGoKey(ctx, ledger.config, routes)
  // 自定义余额 {{VAR}} 占位符的凭据配置状态(v1.7.6,issue #86):与 keyConfigured 同
  // 语义的 describe 摘要,前端据此渲染 write-only 输入框;无占位符/凭据服务缺席时空表。
  const customVarStatus = {}
  {
    const credentials = ctx?.get?.('credentials')
    const names = new Set()
    if (ledger.config.codingPlans?.qwen?.quotaSource === 'aliyun-ak') {
      for (const name of ALIYUN_BALANCE_CREDENTIAL_VARS) names.add(name)
    }
    for (const entry of (Array.isArray(ledger.config?.customBalances) ? ledger.config.customBalances : [])) {
      for (const name of customBalanceCredentialVars(entry)) names.add(name)
    }
    for (const source of (Array.isArray(ledger.config?.gatewayQuotas?.sources) ? ledger.config.gatewayQuotas.sources : [])) {
      if (!['agy-link', 'antigravity-acp', 'subscriptions', 'supergrok'].includes(source.type)) names.add(managementKeyVarOf(source))
    }
    if (credentials !== undefined) {
      for (const name of names) {
        try {
          const info = await credentials.describe(credentialRef(name))
          if (info?.configured === true) customVarStatus[name] = { configured: true, source: typeof info.source === 'string' ? info.source : '' }
          else customVarStatus[name] = { configured: false, source: '' }
        } catch {
          customVarStatus[name] = { configured: false, source: '' }
        }
      }
    } else {
      for (const name of names) customVarStatus[name] = { configured: process.env[name] !== undefined, source: 'env' }
    }
  }
  // Plan 百分比采样历史裁剪(90 天)后组装 Token Plan 统计(issue #64)。
  ledger.planHourBuckets = pruneHourBuckets(ledger.planHourBuckets, now)
  const planStats = buildPlanStats({
    days: ledger.days ?? {},
    hourBuckets: ledger.planHourBuckets,
    samples: ledger.planSamples,
    // Account-wide CLI and AK readings cannot be attributed to this DSH ledger's calls.
    codingPlans: ['cli', 'bailian', 'aliyun-ak'].includes(ledger.config.codingPlans?.qwen?.quotaSource) ? { ...codingPlans, qwen: undefined } : codingPlans,
    goQuota,
    config: ledger.config,
    nowMs: now,
  })
  // 手改过价格的 OpenRouter 模型(与刷新跳过覆盖同源):仅供前端展示锁定状态。
  const priceLockIds = lockedOpenRouterIds(ledger)
  // 预算已用金额(美元):按配置周期聚合;custom 区间左闭右闭,结束为空 = 今日。
  // 真金白银口径(issue #64):默认只计 API 渠道(apiCost);开启「含 Plan 总额」
  // (showTotalWithPlan)后按总等值金额(cost)计,与概览卡片口径一致。
  const withPlan = ledger.config?.showTotalWithPlan === true
  const budgetCostOf = agg => displayUsd(modelStatisticsAggregate(agg, ledger.config, 'budget'), ledger.config, !withPlan)
  const budget = ledger.config?.budget ?? {}
  let budgetUsed
  if (budget.period === 'day') budgetUsed = budgetCostOf(ledger.today())
  else if (budget.period === 'all') budgetUsed = budgetCostOf(ledger.sumDays(undefined))
  else if (budget.period === 'custom') {
    const start = typeof budget.customStart === 'string' ? budget.customStart : null
    const end = typeof budget.customEnd === 'string' && budget.customEnd.length > 0 ? budget.customEnd : dayKey
    budgetUsed = start === null ? 0 : budgetCostOf(ledger.sumRange(start, end))
  } else budgetUsed = budgetCostOf(ledger.sumDays(monthKey))
  // 密钥脱敏(v1.6.8):config 中的密钥字段一律置空,只附带「是否已配置 / 来自哪一层」
  // 的描述性状态;前端据此渲染 write-only 输入框,永不拿到密钥值本身。
  const rawConfig = stripSecrets(ledger.config)
  // 各家 plan 的状态直接复用 mergedCodingPlans 已算好的结果,避免重复 describe 调用。
  const planKeyStatus = {}
  for (const [id, entry] of Object.entries(codingPlans)) {
    if (entry === null || typeof entry !== 'object') continue
    planKeyStatus[id] = {
      keyConfigured: entry.keyConfigured === true,
      keySource: typeof entry.keySource === 'string' ? entry.keySource : '',
    }
  }
  const clientCodingPlans = rawConfig.codingPlans !== null && typeof rawConfig.codingPlans === 'object' && !Array.isArray(rawConfig.codingPlans)
    ? Object.fromEntries(Object.entries(rawConfig.codingPlans).map(([id, entry]) => [
      id,
      entry !== null && typeof entry === 'object' && !Array.isArray(entry) && planKeyStatus[id] !== undefined
        ? { ...entry, ...planKeyStatus[id] }
        : entry,
    ]))
    : rawConfig.codingPlans
  const clientConfig = {
    ...rawConfig,
    goQuota: rawConfig.goQuota !== null && typeof rawConfig.goQuota === 'object' && !Array.isArray(rawConfig.goQuota)
      ? { ...rawConfig.goQuota, keyConfigured: goKeyInfo.keyConfigured, keySource: goKeyInfo.keySource }
      : rawConfig.goQuota,
    // 网关来源透传派生变量名(issue #87):让客户端直接定位 write-only 凭据目标,
    // 避免客户端按前缀猜测 collision(home vs home-cpa)。
    ...(rawConfig.gatewayQuotas !== null && typeof rawConfig.gatewayQuotas === 'object' && !Array.isArray(rawConfig.gatewayQuotas)
      ? { gatewayQuotas: { ...rawConfig.gatewayQuotas, sources: (Array.isArray(rawConfig.gatewayQuotas.sources) ? rawConfig.gatewayQuotas.sources : []).map(source => source && !['agy-link', 'antigravity-acp', 'subscriptions', 'supergrok'].includes(source.type) ? { ...source, keyVar: managementKeyVarOf(source) } : source) } }
      : {}),
    ...(clientCodingPlans !== undefined ? { codingPlans: clientCodingPlans } : {}),
  }
  const publicGatewayQuotas = Array.isArray(gatewayQuotas) ? gatewayQuotas.map(entry => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null
    const source = entry
    return {
      id: typeof source.id === 'string' ? source.id : '',
      type: typeof source.type === 'string' ? source.type : 'cliproxyapi',
      ...(source.browserAccessDenied === true ? { browserAccessDenied: true } : {}),
      ...(source.type === 'supergrok' && typeof source.code === 'string' ? { code: source.code } : {}),
      ...(source.type === 'magpie' && Array.isArray(source.magpieAccounts) ? { magpieAccounts: source.magpieAccounts } : {}),
      label: typeof source.label === 'string' ? source.label : '',
      status: ['off', 'loading', 'ok', 'partial', 'stale', 'error'].includes(source.status) ? source.status : 'error',
      message: typeof source.message === 'string' ? source.message : '',
      fetchedAt: Number.isFinite(Number(source.fetchedAt)) ? Number(source.fetchedAt) : 0,
      attemptedAt: Number.isFinite(Number(source.attemptedAt)) ? Number(source.attemptedAt) : 0,
      serverVersion: typeof source.serverVersion === 'string' ? source.serverVersion : '',
      keyConfigured: source.keyConfigured === true,
      keySource: typeof source.keySource === 'string' ? source.keySource : '',
      accounts: Array.isArray(source.accounts) ? source.accounts : [],
      unsupportedProviders: Array.isArray(source.unsupportedProviders) ? source.unsupportedProviders.filter(v => typeof v === 'string').slice(0, 32) : [],
    }
  }).filter(Boolean) : []
  const freeModel = ourFreeModelStatus(ctx)
  const defaultProvider = defaultModelProvider(ctx)
  const localSavings = buildLocalSavings(ledger.days, ledger.config, now)
  const today = modelStatisticsAggregate(ledger.today(), ledger.config, 'today')
  today.sessions = await todaySessionRows(today, ledger.config, ctx, ledger.days)
  const state = {
    ...(freeModel ? { ourFreeModel: freeModel } : {}),
    ...(billionContextBillingStatus(ledger) ? { billionContext: billionContextBillingStatus(ledger) } : {}),
    ...(localSavings ? { localSavings } : {}),
    today,
    month: modelStatisticsAggregate(ledger.sumDays(monthKey), ledger.config, 'summary'),
    total: modelStatisticsAggregate(ledger.sumDays(undefined), ledger.config, 'summary'),
    budgetUsed,
    balance: { ...balance, ...await describeBalanceKey(ctx, ledger.config) },
    goQuota: { ...goQuota, ...goKeyInfo, routeConfigured: routes.configured },
    customBalance,
    // 多配置形态(v1.7.0,issue #79):全部自定义 Provider 余额条目快照。
    customBalances,
    gatewayQuotas: publicGatewayQuotas,
    // 自定义余额 {{VAR}} 占位符凭据状态(v1.7.6,issue #86):变量名 → { configured, source }。
    customVarStatus,
    // 余额差交叉校验提示(issue #18):本地今日合计与官方余额当日变动偏差超阈时 ok=false。
    reconcile: nativeSearchReconcile(ledger, localeOf(ledger.config, ctx), reconcile),
    codingPlans,
    planStats,
    history: ledger.history(90),
    // 独立来源账本只读快照；today/month/history 继续仅指 DSH，官方余额对账不混入外部费用。
    ...(await readExternalUsageSnapshot(join(dirname(ledger.path), 'external_usage.json'), ledger.config, now)
      .then(externalUsage => externalUsage ? { externalUsage } : {})),
    // 密钥脱敏(v1.6.8):下发给前端的 config 不含任何明文密钥,只留空占位字符串。
    config: clientConfig,
    // 手改过价格的 OpenRouter 模型 id(与刷新跳过覆盖的判定同源):前端据此标注
    // 「已自定义 · 不会被自动同步覆盖」并给出交回自动同步的入口。缺省不下发。
    ...(priceLockIds.length > 0 ? { priceLockIds } : {}),
    meta: {
      now,
      ...(sharedLocale ? { locale: sharedLocale } : {}),
      timezoneOffsetMinutes: -new Date(now).getTimezoneOffset(),
      ...(defaultProvider ? { defaultProvider } : {}),
      // 宿主机 IANA 时区名(issue #74):「今日/本月」日键按宿主机时区取,与浏览器
      // 时区不一致时前端据此提示(如宿主跑在 UTC,本地(+8)0-8 点的调用记前一日)。
      // 仅在取到非空名时携带:网关 JSON 安全校验拒绝显式 undefined 键。
      ...(hostTimezone() ? { timezone: hostTimezone() } : {}),
      dayKey,
      monthKey,
    },
    // 存量密钥迁移提示(v1.6.8):仅在确实有密钥没能自动导入凭据库时下发(缺省不占字段),
    // 前端据此提示用户手动导出对应环境变量。值为环境变量名而非密钥本身。
    ...(secretMigration !== null ? { secretMigration } : {}),
  }
  // dsh-codex-subscription 兼容(契约 C):仅检测到该插件时下发;键缺席 = 旧宿主/未安装。
  if (codexCompatDetection !== null) {
    const enabled = codexRuntimeEnabled(ctx)
    if (enabled) ensureCodexCompatPlan(ledger, codexCompatDetection)
    state.codexCompat = codexCompatStatus(ledger, codexCompatDetection, enabled)
  }
  return state
}

function validateStateSnapshot(state) {
  // 可用性兑底:若快照与 strict codec 漂移(新增字段 schema 未同步等),
  // 逐级降级(空 codingPlans → 空额度状态)重试,而不是让整个 getState 被拒导致「账本不可用」。
  // 注意剔除键必须用解构省略而非赋 undefined:被 schema 声明的 optional 键若显式给
  // undefined,会被网关 JSON 安全校验拒绝(值合法但属性不安全)。
  const check = stateSchema.safeParse(state)
  if (check.success) return state
  console.warn('[dsh-cost-meter] state 与 codec 漂移,尝试降级恢复可用性:', JSON.stringify(check.error.issues?.slice(0, 3) ?? check.error))
  const attempts = [
    { ...state, codingPlans: {} },
    { ...state, codingPlans: {}, balance: emptyBalance(), goQuota: emptyGoQuota(), customBalance: emptyCustomBalance(), customBalances: [] },
  ]
  for (const fallback of attempts) {
    if (stateSchema.safeParse(fallback).success) return fallback
  }
  return state
}

/** 带超时抓取官方定价页(瞬时网络错误自动重试,issue #28 同一封装)。 */
async function fetchPricingHtml(locale, pricingCurrency) {
  // 官方价格币种(issue #47):人民币 → 中文页(元计价),美元 → 英文页($计价)。
  const url = pricingCurrency === 'CNY' ? OFFICIAL_PRICING_URL_ZH : OFFICIAL_PRICING_URL
  const response = await fetchWithRetry(url, {
    headers: { 'user-agent': 'dsh-cost-meter/0.4 (DeepSeek Harness plugin)' },
  }, { timeoutMs: 20000 })
  if (!response.ok) {
    await response.body?.cancel?.().catch(() => {})
    throw new Error(`HTTP ${String(response.status)}`)
  }
  const text = await readTextBounded(response, 2 * 1024 * 1024, { timeoutMs: 20000 })
  if (text.length < 500) throw new Error(tmsg(locale, 'pageTooShort'))
  return text
}

/** fetchPrices 的 OpenRouter 附加腿:成功返回 tmsg 备注,失败返回失败备注,
 *  永不抛错(不翻转官方同步的 ok 状态)。 */
async function openRouterRefreshNote(openRouterPrices, locale) {
  try {
    const { count } = await openRouterPrices.refresh()
    return tmsg(locale, 'openrouterRefreshed', { count })
  } catch (error) {
    const detail = error?.code === 'ERR_NO_MODELS'
      ? tmsg(locale, 'noModelsParsed')
      : (error instanceof Error ? error.message : String(error))
    return tmsg(locale, 'openrouterRefreshFailed', { error: detail })
  }
}

async function additionalPriceRefreshNote(openRouterPrices, openDesignPrices, locale) {
  const router = await openRouterRefreshNote(openRouterPrices, locale)
  try {
    const { count } = await openDesignPrices.refresh()
    return router + (locale === 'zh' ? `。OpenDesign 模型价格已刷新：${count} 个` : `. OpenDesign model prices refreshed: ${count}`)
  } catch {
    return router + (locale === 'zh' ? '。OpenDesign 价格刷新失败，保留本地目录' : '. OpenDesign prices unavailable; kept local catalog')
  }
}

/**
 * 创建 costMeter 服务对象。手写 `typertRemote` 绑定(service/serviceKey/namespace)
 * 满足 Typert 网关的 validateBinding 校验;方法按清单参数顺序位置调用。
 * @param ctx - 宿主插件上下文。
 * @param ledger - 账本。
 * @param codexSubscription - dsh-codex-subscription 检测结果(缺省 null = 未检测/未安装)。
 * @param sessionSource - 统一会话记录源(T3;缺省 null = 旧 JSONL 文件枚举)。
 * @returns 服务对象。
 */
/**
 * 查询单家 coding plan 密钥的**配置状态**(永不返回密钥值本身)。
 *
 * 两个来源合并判定:DSH 凭据库的 describe() 结果,以及 config 中尚未迁走的遗留明文
 * (迁移 pending 时明文被有意保留且仍可经 resolve 兜底生效,UI 上应显示为「已配置」,
 * 否则用户会看到一个明明在用的密钥被标成未配置)。
 *
 * @param credentials - 宿主凭据服务(可能 undefined)。
 * @param id - 厂商 id(anthropic | zai | minimax | kimi | openrouter | siliconflow | commandcode | scnet | volcengine)。
 * @param config - 插件配置(用于判定遗留明文)。
 * @returns {{ keyConfigured: boolean, keySource: string }}
 */
async function describePlanKey(credentials, id, config) {
  // 火山 Agent Plan 的密钥配置状态就是 Coding Plan 的(同一组 AK/SK)。
  if (planCredentialOwner(id) !== id) return describePlanKey(credentials, planCredentialOwner(id), config)
  const target = 'codingPlans.' + id
  if (selectedQueryAccount(config, target) !== 'default') {
    if (id !== 'volcengine') return describeSelectedQueryKey(credentials, config, target)
    const [ak, sk] = await Promise.all(['ak', 'sk'].map(part => describeSelectedQueryKey(credentials, config, target + '.' + part)))
    return { keyConfigured: ak.keyConfigured && sk.keyConfigured, keySource: ak.keyConfigured && sk.keyConfigured ? ak.keySource : '' }
  }
  const fallback = { keyConfigured: false, keySource: '' }
  // 火山方舟是 AK+SK 双凭据:两者都就位才算已配置。
  if (id === 'volcengine') {
    const legacy = readSecret(config, 'codingPlans.volcengine.ak').length > 0
      && readSecret(config, 'codingPlans.volcengine.sk').length > 0
    if (credentials === undefined) return legacy ? { keyConfigured: true, keySource: 'legacy' } : fallback
    const akRef = secretRefOf('codingPlans.volcengine.ak')
    const skRef = secretRefOf('codingPlans.volcengine.sk')
    if (akRef === null || skRef === null) return fallback
    try {
      const [ak, sk] = await Promise.all([
        credentials.describe(credentialRef(akRef)),
        credentials.describe(credentialRef(skRef)),
      ])
      if (ak?.configured === true && sk?.configured === true) {
        return { keyConfigured: true, keySource: [ak.source, sk.source].filter(Boolean).join('+') }
      }
    } catch {
      // describe 不可用:退回遗留明文判定。
    }
    return legacy ? { keyConfigured: true, keySource: 'legacy' } : fallback
  }
  const legacy = readSecret(config, `codingPlans.${id}`).length > 0
  const refs = CODING_PLAN_PROVIDERS[id]?.credentialEnvs ?? []
  // workbuddy 凭据不入配置:探测登录文档(keySource 'file'),找不到即未配置。
  if (id === 'workbuddy') {
    if (config.codingPlans?.workbuddy?.enabled !== true) return fallback
    try { resolveWorkBuddyCredential({ env: process.env }); return { keyConfigured: true, keySource: 'file' } } catch { return fallback }
  }
  if (refs.length === 0) return fallback
  // Match resolveCodingPlanKey: all credential aliases precede environment aliases.
  // In particular VELA_CONTROL_KEY is just as usable as OPENDESIGN_CONTROL_KEY.
  if (credentials !== undefined) for (const ref of refs) {
    try {
      const info = await credentials.describe(credentialRef(ref))
      if (info?.configured === true) return { keyConfigured: true, keySource: typeof info.source === 'string' ? info.source : '' }
    } catch { /* Try the remaining sources, just like the resolver. */ }
  }
  if (refs.some(ref => String(process.env[ref] ?? '').trim().length > 0)) return { keyConfigured: true, keySource: 'env' }
  if (legacy) return { keyConfigured: true, keySource: 'legacy' }
  const discovered = id === 'zai' && config.codingPlans?.zai?.enabled === true ? discoverZaiClaudeCredential() : null
  return discovered ? { keyConfigured: true, keySource: discovered.source } : fallback
}

/**
 * 查询 OpenCode Go 密钥的配置状态(永不返回值本身),语义同 describePlanKey。
 * @param ctx - 宿主上下文(可能 null)。
 * @param config - 插件配置(用于判定遗留明文)。
 * @returns {{ keyConfigured: boolean, keySource: string }}
 */
async function describeGoKey(ctx, config, routes = goRoutes(ctx)) {
  if (selectedQueryAccount(config, 'goQuota') !== 'default') return describeSelectedQueryKey(ctx?.get?.('credentials'), config, 'goQuota')
  const credentials = ctx?.get?.('credentials')
  const fallback = { keyConfigured: false, keySource: '' }
  const legacy = readSecret(config, 'goQuota').length > 0
  for (const name of routes.refs) {
    if (credentials !== undefined) {
      try {
        const info = await credentials.describe(credentialRef(name))
        if (info?.configured === true) {
          return { keyRef: name, keyConfigured: true, keySource: typeof info.source === 'string' ? info.source : '' }
        }
      } catch { /* 单个引用不可用时继续尝试其他来源。 */ }
    }
    if (String(process.env[name] ?? '').trim()) return { keyRef: name, keyConfigured: true, keySource: 'env' }
  }
  // 自动发现路径(opencode auth.json)也是「已配置」,但不暴露来源文件细节。
  if (findGoKeyInAuthJson(config) !== null) return { keyConfigured: true, keySource: 'auto' }
  return legacy ? { keyConfigured: true, keySource: 'legacy' } : fallback
}

function createService(ctx, ledger, openRouterPrices, openDesignPrices, codexSubscription = null, sessionSource = null, startup = null) {
  const sessionImports = new Map()
  const emptySessions = new Map()
  async function readOpenedSessionCost(sessionId) {
    ledger.refresh()
    const existing = await readSessionCost(ledger, ctx, sessionId)
    if (existing.found || !sessionSource || (startup && !startup.historyVisible) || ledger.historyReset || !(ledger.config.legacyAutoImportedAt > 0)) return existing
    if ((emptySessions.get(sessionId) ?? 0) > Date.now()) return existing
    // A conversation recorded while the plugin was absent can be newer than the first
    // history import. Read just this opened session, sharing concurrent requests.
    let pending = sessionImports.get(sessionId)
    if (!pending) {
      pending = importLegacyHistory(ledger, join(resolveDshHome(), 'sessions'), sessionSource, { onlySessionIds: new Set([sessionId]) })
        .then(result => {
          if (!result.sessions && !result.unread) {
            if (emptySessions.size >= 128) emptySessions.delete(emptySessions.keys().next().value)
            emptySessions.set(sessionId, Date.now() + 60_000)
          }
          return result.sessions > 0
        }).finally(() => sessionImports.delete(sessionId))
      sessionImports.set(sessionId, pending)
    }
    return await pending ? readSessionCost(ledger, ctx, sessionId) : existing
  }
  const billingExporter = createBillingExporter(ledger, ctx)
  ctx.effect(() => () => billingExporter.dispose(), 'cost-meter: export cleanup')
  const openRouterCatalog = createOpenRouterCatalog()
  ctx.effect(() => () => openRouterCatalog.dispose(), 'cost-meter: public price catalog')
  let active = true
  let planRepairTimer = null, planRepairEpoch = 0, planRepairJob = Promise.resolve()
  const schedulePlanHourRepair = () => {
    const epoch = ++planRepairEpoch
    if (planRepairTimer !== null) clearTimeout(planRepairTimer)
    planRepairTimer = setTimeout(() => {
      planRepairTimer = null
      planRepairJob = planRepairJob.catch(() => {}).then(() => {
        if (active && epoch === planRepairEpoch) return repairPlanHourBuckets(ledger, join(resolveDshHome(), 'sessions'), { isActive: () => active && epoch === planRepairEpoch }, sessionSource).then(result => {
          if (active && !ledger.closed && epoch === planRepairEpoch && ledger.quotaStatsNeedRepair
            && (result.days > 0 || isJsonlSessionBackend(sessionSource))) {
            ledger.quotaStatsNeedRepair = false
            if (!ledger.migrations.includes('quota-token-window-v2')) ledger.migrations.push('quota-token-window-v2')
            ledger.scheduleWrite()
          }
          return result
        })
      }).catch(error => { console.warn(`[dsh-cost-meter] 套餐近期用量恢复失败: ${String(error?.message ?? error)}`) })
    }, 400)
    planRepairTimer.unref?.()
  }
  ctx.effect(() => () => { ++planRepairEpoch; if (planRepairTimer !== null) clearTimeout(planRepairTimer) }, 'cost-meter: plan attribution repair')
  // 余额进程内缓存:display=off 时不清缓存但不下发;按 refreshMinutes 过期。
  let balanceCache = { fetchedAt: 0, value: emptyBalance() }
  const balanceAccounts = createBalanceAccounts()
  const balanceIdentityNonce = randomBytes(32)
  // OpenCode Go 订阅额度进程内缓存(同上策略)。
  let goQuotaCache = { fetchedAt: 0, value: emptyGoQuota() }
  // Coding plan 额度进程内缓存(每家一个条目,同上策略)。
  let codingPlanCaches = {}
  const scnetWeb = createScnetWeb(dirname(ledger.path), ctx.get?.('profileContext')?.name)
  const scnet = createScnetQuota(ctx, scnetWeb)
  ctx.effect(() => () => scnetWeb.stop(), 'cost-meter: SCNet browser')
  const projects = createDeepSeekProjects(ctx)
  ctx.effect(() => projects.invalidate, 'cost-meter: DeepSeek project totals')
  const extraPlanCaches = new Map()
  const forecastEnabled = () => {
    const c = ledger.config
    return c.codexQuotaEnabled === true && (c.codexResetAlerts === true || c.codexResetForecast === true)
      && (c.codexQuotaSidebar !== false || (c.codexQuotaStrip !== false && c.quotaStrip?.enabled === true))
  }
  const forecast = createForecast({
    enabled: forecastEnabled, alerts: () => ledger.config.codexResetAlerts === true, version: LOADED_PACKAGE_VERSION,
  })
  ctx.effect(() => () => forecast.dispose(), 'cost-meter: Codex reset forecast')
  const piAiCodexQuota = createPiAiCodexQuota(ctx, { enabled: () => ledger.config.codexQuotaEnabled === true, locale: () => localeOf(ledger.config, ctx) })
  ctx.effect(() => () => piAiCodexQuota.dispose(), 'cost-meter: pi-ai Codex quota')
  const chatgptSubQuota = createChatgptSubQuota(ctx, { enabled: () => ledger.config.codexQuotaEnabled === true, locale: () => localeOf(ledger.config, ctx) })
  ctx.effect(() => () => chatgptSubQuota.dispose(), 'cost-meter: ChatGPT sub quota')
  let qwenLogin = null
  // OpenDesign 设备码授权进行中的 job(同一时刻只跑一份;与 qwenLogin 同款节奏)。
  let openDesignLogin = null
  const commandCodeProvider = startup?.useCommandCodeLedger?.(ledger) ?? installCommandCodeProvider(ctx, ledger)
  const commandCodeQuotaLifetime = new AbortController()
  const commandCodeAuth = createCommandCodeAuth({
    ctx, config: () => ledger.config,
    async save(id, value, current) {
      const source = 'codingPlans.commandcode'
      const target = queryAccountTarget(ledger.config, source + '@' + id, secretRefOf)
      if (!target) throw new Error('missing')
      await writeCredential(target.ref, async () => {
        if (!current()) throw new Error('cancelled')
        await saveCommandCodeCredential(ctx.get('credentials'), target.ref, value, current)
        if (id === 'default' && readSecret(ledger.config, source)) {
          ledger.config = writeSecret(ledger.config, source, '')
          ledger.scheduleWrite()
        }
        resetQueryCache(source)
      })
    },
  })
  ctx.effect(() => () => {
    commandCodeAuth.dispose()
    commandCodeQuotaLifetime.abort()
  }, 'cost-meter: CommandCode login and quota requests')
  let queryEpoch = 0
  // 同一组火山凭据可以查询两份订阅。只在账号或密钥改变时同时失效，卡片开关互不影响。
  const accountPlanIds = source => source === 'codingPlans.volcengine'
    ? ['volcengine', 'volcengine-agent']
    : [source === 'goQuota' ? 'go' : source.slice('codingPlans.'.length)]
  const discardExtraAccount = (source, accountId) => {
    for (const id of accountPlanIds(source)) {
      const slot = id + '@' + accountId
      extraPlanCaches.get(slot)?.controller.abort()
      extraPlanCaches.delete(slot)
    }
    queryEpoch++
  }
  const resetAccountCache = (source, options) => {
    resetQueryCache(source, options)
    if (source === 'codingPlans.volcengine') resetQueryCache('codingPlans.volcengine-agent')
  }
  // A sibling host can switch the active account or default workspace on disk
  // without calling this service's updateConfig. Never relabel a warm wallet.
  const openDesignScope = () => {
    const plan = ledger.config?.codingPlans?.opendesign
    return JSON.stringify([selectedQueryAccount(ledger.config, 'codingPlans.opendesign'),
      plan?.workspaceId ?? '', plan?.enabled === true && !quotaDisplayOff(plan)])
  }
  let cachedOpenDesignScope = openDesignScope()
  const syncOpenDesignCache = () => {
    if (cachedOpenDesignScope === openDesignScope()) return false
    resetQueryCache('codingPlans.opendesign')
    return true
  }
  // A tenant change from a sibling host must also invalidate in-flight balance reads.
  const modelGoScope = () => {
    const plan = ledger.config?.codingPlans?.modelgo
    return plan?.enabled && !quotaDisplayOff(plan) ? plan.tenantId ?? '' : null
  }
  let cachedModelGoScope = modelGoScope()
  const syncModelGoCache = () => {
    if (cachedModelGoScope === modelGoScope()) return false
    resetQueryCache('codingPlans.modelgo')
    return true
  }
  const resetQueryCache = (target, { keepLogin = false } = {}) => {
    queryEpoch++
    if (target === 'balance') {
      balanceAccounts.reset()
      balanceCache.controller?.abort()
      balanceCache = { fetchedAt: 0, value: emptyBalance() }
      balanceSource = null
      lastAccountStateCheckAt = 0
    } else if (target === 'goQuota') {
      for (const [slot, cache] of extraPlanCaches) if (slot.startsWith('go@')) { cache.controller.abort(); extraPlanCaches.delete(slot) }
      goQuotaCache.controller?.abort()
      goQuotaCache = { fetchedAt: 0, value: emptyGoQuota() }
    } else if (target.startsWith('codingPlans.')) {
      const id = target.split('.')[1]
      for (const [slot, cache] of extraPlanCaches) {
        if (slot.startsWith(id + '@')) { cache.controller.abort(); extraPlanCaches.delete(slot) }
      }
      if (id === 'scnet') scnet.invalidate()
      if (id === 'qwen') qwenLogin?.controller.abort()
      if (id === 'modelgo') cachedModelGoScope = modelGoScope()
      // keepLogin:登录流程自己在写凭据/工作区后失效缓存,不能因此取消自己。
      if (id === 'opendesign') {
        cachedOpenDesignScope = openDesignScope()
        if (!keepLogin) openDesignLogin?.controller.abort()
      }
      codingPlanCaches[id]?.controller?.abort()
      delete codingPlanCaches[id]
    }
  }
  ctx.effect(() => () => {
    active = false
    for (const cache of extraPlanCaches.values()) cache.controller.abort()
    extraPlanCaches.clear()
    scnet.invalidate()
    qwenLogin?.controller.abort()
    openDesignLogin?.controller.abort()
    for (const cache of Object.values(gatewayQuotaCaches)) cache.controller?.abort()
    gatewayQuotaCaches = {}
    resetQueryCache('balance')
    resetQueryCache('goQuota')
    for (const id of Object.keys(codingPlanCaches)) resetQueryCache('codingPlans.' + id)
  }, 'cost-meter: quota query cancellation')
  // 余额差对账提示(drift 时 ok=false 携带文案,其余静默)。
  let reconcileNotice = { ok: true, message: '' }
  let balanceAccountService = accountServiceIdentity(ctx?.get?.('deepseekAccount'))
  let balanceRoute = balanceModelRoute(ctx)
  let balanceRouteReadAt = Date.now(), readingBalanceRoute = false
  // Read initial locale after balanceRoute so fallback describe() hosts populate both in one pass.
  let lastLocale = localeOf(ledger.config, ctx)
  let balanceSource = null
  const balanceSelection = () => [ledger.config.balance?.source, selectedQueryAccount(ledger.config, 'balance')].join(':')
  let lastBalanceSelection = balanceSelection()
  let lastAccountStateCheckAt = 0
  const usesModelBalanceRoute = () => ledger.config.balance?.source !== 'account' && selectedQueryAccount(ledger.config, 'balance') === 'default' && balanceSource !== 'dedicated'
  const invalidateAccountBalance = () => {
    if (!active) return
    projects.invalidate()
    resetQueryCache('balance')
    balanceSource = null
    lastAccountStateCheckAt = 0
    reconcileNotice = { ok: true, message: '' }
    if (ledger.balanceRef !== null) {
      ledger.balanceRef = null
      ledger.scheduleWrite()
    }
  }
  const syncBalanceModelRoute = (force = false) => {
    // Modern describe() can emit document-updated synchronously; share one re-entrancy guard and cache.
    if (readingBalanceRoute || isReadingHostSettings(ctx)) return
    if (!force && !balanceRoute.fast && Date.now() - balanceRouteReadAt < HOST_SETTINGS_CACHE_MAX_AGE_MS) return
    readingBalanceRoute = true
    try {
      const route = balanceModelRoute(ctx, balanceRoute, { force })
      const changed = route.apiKeyEnv !== balanceRoute.apiKeyEnv || route.baseURL !== balanceRoute.baseURL || route.available !== balanceRoute.available
      balanceRoute = route
      balanceRouteReadAt = Date.now()
      if (changed && usesModelBalanceRoute()) invalidateAccountBalance()
    } finally { readingBalanceRoute = false }
  }
  const syncBalanceSource = () => {
    const selection = balanceSelection()
    if (selection !== lastBalanceSelection) {
      lastBalanceSelection = selection
      invalidateAccountBalance()
    }
    if (balanceConfig().display !== 'off' && usesModelBalanceRoute()) syncBalanceModelRoute()
    const account = accountServiceIdentity(ctx?.get?.('deepseekAccount'))
    if (account === balanceAccountService) return
    balanceAccountService = account
    invalidateAccountBalance()
  }
  // 通过公开生命周期事件清除缓存,事件处理器不读取凭据。
  ctx.on('credentials/reference-updated', ref => {
    resetQueryCache('codingPlans.scnet')
    if (ref === secretRefOf('codingPlans.modelgo')) resetQueryCache('codingPlans.modelgo')
    const goAccount = queryAccountTarget(ledger.config, 'goQuota', secretRefOf)
    if (ref === goAccount?.ref || goAccount?.id === 'default' && goRoutes(ctx).refs.includes(ref)) resetQueryCache('goQuota')
    if (String(ref).startsWith('DSH_COST_METER_ACCOUNT_BALANCE_') || ref === 'DEEPSEEK_BALANCE_API_KEY') balanceAccounts.reset()
    const selected = queryAccountTarget(ledger.config, 'balance', secretRefOf)
    if (ref === selected?.ref || usesModelBalanceRoute() && ref === balanceRoute.apiKeyEnv) invalidateAccountBalance()
    for (const [slot, cache] of extraPlanCaches) {
      const [id, accountId] = slot.split('@'), owner = planCredentialOwner(id), source = owner === 'go' ? 'goQuota' : 'codingPlans.' + owner
      // 凭据属于 owner(火山 Agent Plan 用的是 Coding Plan 的 AK/SK),按 owner 的凭据位置判断失效。
      const bases = owner === 'volcengine' ? [source + '.ak', source + '.sk'] : [source]
      if (bases.some(base => queryAccountTarget(ledger.config, base + '@' + accountId, secretRefOf)?.ref === ref)
        || accountId === 'default' && (CODING_PLAN_PROVIDERS[owner]?.credentialEnvs?.includes(ref) || CODING_PLAN_PROVIDERS[owner]?.credentialEnvsSecret?.includes(ref) || id === 'go' && ref === secretRefOf('goQuota'))) {
        cache.controller.abort(); extraPlanCaches.delete(slot); queryEpoch++
      }
    }
    if (ALIYUN_BALANCE_CREDENTIAL_VARS.includes(ref)) invalidateCustomBalanceCachesForVar(ref)
    const ark = 'codingPlans.volcengine'
    const arkMeta = CODING_PLAN_PROVIDERS.volcengine
    const matchesArk = ['ak', 'sk'].some(part => queryAccountTarget(ledger.config, ark + '.' + part, secretRefOf)?.ref === ref)
    if (matchesArk || selectedQueryAccount(ledger.config, ark) === 'default'
      && (arkMeta.credentialEnvs.includes(ref) || arkMeta.credentialEnvsSecret.includes(ref))) resetAccountCache(ark)
    const zai = queryAccountTarget(ledger.config, 'codingPlans.zai', secretRefOf)
    if (ref === zai?.ref || zai?.id === 'default' && CODING_PLAN_PROVIDERS.zai.credentialEnvs.includes(ref)) {
      resetQueryCache('codingPlans.zai')
    }
  })
  ctx.on('settings/document-updated', ns => {
    if (!isReadingHostSettings(ctx)) scnet.invalidateRoutes()
    if ((ns === 'llm-pi-ai' || ns === 'opencode-go') && invalidateHostRouteCache(ctx, ns)) resetQueryCache('goQuota')
    if (ns === balanceRoute.settingsNs || ns === 'llm-deepseek' || ns === 'llm-deepseek-api-key') {
      if (invalidateHostRouteCache(ctx, ns)) syncBalanceModelRoute(true)
    }
  })
  ctx.on('llm/adapters-updated', () => {
    scnet.invalidateRoutes()
    if (invalidateHostRouteCache(ctx)) syncBalanceModelRoute(true)
  })
  // 旧版 credentials 没有 credentialKey 导出,沿用其公开 <scope>/<id> 字符串语法。
  ctx.on('credentials/record-updated', key => {
    if (key === 'deepseek-account-platform/default') invalidateAccountBalance()
    if (key === 'cost-meter/supergrok') invalidateSuperGrokQuota()
  })
  ctx.on('deepseek-account/signed-out', invalidateAccountBalance)
  ctx.on('deepseek-account/session-expired', invalidateAccountBalance)
  // 磁盘旧基准没有账号或 Key 身份;插件停用期间可能换号,重挂载时重新建立基准。
  invalidateAccountBalance()
  // Gateway quota 每个 source 独立缓存；value 保留 last-known-good，失败时只改状态。
  let gatewayQuotaCaches = {}
  const invalidateSuperGrokQuota = () => {
    queryEpoch++
    for (const source of gatewaySourceConfigs()) {
      if (source.type !== 'supergrok') continue
      const cache = gatewayQuotaCaches[source.id]
      if (cache) cache.fetchedAt = 0
    }
  }
  const superGrok = createSuperGrokAuth(ctx, {
    onChanged: invalidateSuperGrokQuota,
  })
  ctx.effect(() => () => superGrok.dispose(), 'cost-meter: SuperGrok OAuth and billing')

  const balanceConfig = () => ledger.config?.balance ?? { display: 'both', refreshMinutes: 5 }
  const goQuotaConfig = () => ledger.config?.goQuota ?? { enabled: false, display: 'both', refreshMinutes: 15, apiKey: '' }
  const codingPlanConfigOf = id => ({
    enabled: false,
    display: 'settings',
    refreshMinutes: 15,
    apiKey: '',
    ...(ledger.config?.codingPlans?.[id] ?? {}),
  })
  const gatewaySourceConfigs = () => Array.isArray(ledger.config?.gatewayQuotas?.sources)
    ? ledger.config.gatewayQuotas.sources
    : []
  const emptyGatewayForSource = source => emptyGatewayQuota(source)
  const gatewaySourceConfigFingerprintOf = source => gatewaySourceFingerprint(source, false)
  const gatewayValueIsLastGood = value => value !== null && typeof value === 'object'
    && (value.status === 'ok' || value.status === 'partial')
  const gatewayCacheHasLkg = (cache, source) => cache !== null && typeof cache === 'object'
    && Number(cache.fetchedAt) > 0
    && gatewayValueIsLastGood(cache.lastGood)
    && (source === undefined || cache.configFingerprint === gatewaySourceConfigFingerprintOf(source))
  const syncGatewayQuotaCaches = (beforeSources, afterSources) => {
    const before = Array.isArray(beforeSources) ? beforeSources : []
    const after = Array.isArray(afterSources) ? afterSources : []
    const beforeById = new Map(before.filter(source => source !== null && typeof source === 'object').map(source => [source.id, source]))
    const next = {}
    for (const source of after) {
      if (source === null || typeof source !== 'object' || typeof source.id !== 'string') continue
      const previous = gatewayQuotaCaches[source.id]
      const priorSource = beforeById.get(source.id)
      if (previous !== undefined && priorSource !== undefined
        && previous.configFingerprint === gatewaySourceConfigFingerprintOf(priorSource)
        && gatewaySourceConfigFingerprintOf(priorSource) === gatewaySourceConfigFingerprintOf(source)) {
        next[source.id] = previous
      }
    }
    for (const [id, cache] of Object.entries(gatewayQuotaCaches)) if (next[id] !== cache) cache.controller?.abort()
    gatewayQuotaCaches = next
  }
  const resolveGatewayKeyConfigured = async (serviceCtx, source) => {
    if (['agy-link', 'antigravity-acp', 'subscriptions', 'supergrok'].includes(source.type)) return false
    const varName = managementKeyVarOf(source)
    const credentials = serviceCtx?.get?.('credentials')
    if (credentials !== undefined) {
      try {
        const info = await credentials.describe(credentialRef(varName))
        return info?.configured === true
      } catch {}
    }
    return typeof process.env[varName] === 'string' && process.env[varName].trim() !== ''
  }

  // 额度刷新成功后的百分比采样(issue #64):每 provider×window 记录
  // {t,p,lt,lc,r,s},相邻样本差分推算每 1% 与满窗用量;本地累计按各窗口周期起点聚合。
  const recordQuotaSamples = (providerId, windows) => {
    const now = Date.now()
    const enabled = enabledPlanSetOf(ledger.config)
    ledger.planSamples = recordSamples(ledger.planSamples, providerId, windows, {
      forWindow: (wk, win) => aggregateUsageSince(
        ledger.days ?? {},
        ledger.planHourBuckets,
        providerId,
        quotaWindowStart(canonicalWindowKey(wk), now, win),
        now,
        ledger.config.planBilling,
        enabled,
        ledger.config.prices,
      ),
    }, now)
  }

  /** 按需刷新余额(过期或 force);失败落 error 状态,不影响其余状态字段。 */
  const ensureBalance = async (force = false) => {
    if (!active) return
    if (force && !balanceRoute.available) syncBalanceModelRoute(true)
    syncBalanceSource()
    const config = balanceConfig()
    if (config.display === 'off') {
      balanceCache.controller?.abort()
      balanceCache = { fetchedAt: Date.now(), value: emptyBalance() }
      return
    }
    if (!force && balanceCache.inFlight === undefined && balanceCache.value.status === 'off' && balanceSource === 'account' && Date.now() - lastAccountStateCheckAt >= 3000) {
      const account = ctx?.get?.('deepseekAccount')
      if (typeof account?.getBalance === 'function' && typeof account?.getState === 'function') {
        lastAccountStateCheckAt = Date.now()
        try {
          const accountState = await account.getState()
          if (!active || balanceConfig().display === 'off') return
          if (balanceCache.inFlight === undefined && balanceCache.value.status === 'off' && balanceSource === 'account' && accountState?.status && accountState.status !== 'signed-out') {
            invalidateAccountBalance()
            // Keep the 3s cooldown across a recovery trigger so repeated soft failures cannot spin.
            lastAccountStateCheckAt = Date.now()
          }
        } catch {}
        if (!active || balanceConfig().display === 'off') return
      }
    }
    const interval = Math.max(1, Number(config.refreshMinutes) || 5) * 60_000
    if (Date.now() < (balanceCache.retryUntil || 0)) return
    if (!force && Date.now() - balanceCache.fetchedAt < interval) return
    while (balanceCache.inFlight !== undefined) {
      const prev = balanceCache.inFlight
      if (!force) { await prev; return }
      // force 链式等待:等上一个任务结束后由本调用继续走新建流程,
      // 保证手动强制刷新不被在途任务吞掉(否则返回的是即将过期的旧数据)。
      await prev.catch(() => {})
      if (!active || balanceConfig().display === 'off') return
      if (Date.now() < (balanceCache.retryUntil || 0)) return
      if (balanceCache.inFlight === prev) break // 上一个任务结束后由本调用继续走新建流程
    }
    const controller = new AbortController()
    const task = queryBalance(ctx, localeOf(ledger.config, ctx), controller.signal, ledger.config, {
      modelRoute: balanceRoute,
      onSource: source => { if (!controller.signal.aborted) balanceSource = source },
    }).then(async result => {
      if (!active || balanceCache.inFlight !== task) return
      ledger.refresh()
      syncBalanceSource()
      if (!active || balanceCache.inFlight !== task) return
      // An extra or dedicated balance key may belong to a different payer.
      // Only the active model key or signed-in wallet can identify the price unit.
      const { pricingCurrency, ...balance } = result
      const candidate = ledger.config.queryAccounts?.balance?.accounts?.length || balanceConfig().source !== config.source
        || balanceConfig().display === 'off' ? undefined : pricingCurrency
      balanceCache = { ...balanceCache, pricingCurrency: candidate, retryUntil: 0, fetchedAt: Date.now(), value: { status: 'ok', message: '', fetchedAt: Date.now(), ...balance } }
      decideInitialPricing(ledger, candidate)
      // 余额差交叉校验(issue #18):官方余额当日变动 vs 本地账本今日官方渠道费用,偏差超阈提示。
      // issue #36:Coding Plan / 自定义 Provider 的费用不动官方余额,对账只统计 deepseek 渠道,否则订阅用户会恒报 drift。
      if ((ledger.config?.balance?.reconcile ?? true) === true && balanceCache.value.status === 'ok') {
        const nowMs = Date.now()
        const usd = v => '$' + Number(v).toFixed(4)
        // 币种符号一致(issue #81):对账警告同一句话里的两侧金额必须同币种——
        // 余额账户为 CNY 时,本地费用(美元口径)固定按 CNY 参考汇率折算为 ¥ 并附
        // ≈USD 参考,与「变动」侧同币种可比;此前借展示汇率,切到其他币种后 ¥ 侧会错。
        const currencyOf = event => (String(event?.spentCurrency ?? '').toUpperCase() === 'CNY' ? 'CNY' : 'USD')
        const cnyRate = Number(fxRatesOf(ledger.config).CNY)
        const exchangeRate = Number.isFinite(cnyRate) && cnyRate > 0 ? cnyRate : 7.2
        const nativeCost = event => {
          if (currencyOf(event) !== 'CNY') return usd(event.todayCost)
          const cny = Number(event.todayCost) * exchangeRate
          return '¥' + cny.toFixed(4) + '（≈' + usd(event.todayCost) + '）'
        }
        // 变动金额按余额条目的真实币种显示符号(CNY 余额账号此前被错标成 $),
        // 并附 ≈USD 折算参考与本地账本同币种可比(zh/en 两份模板共用参数,不做字典改动)。
        const nativeDelta = event => {
          const symbol = currencyOf(event) === 'CNY' ? '¥' : '$'
          const converted = Number.isFinite(event.spentUsd) && Math.abs(event.spentUsd - event.spent) > 0.005
            ? '（≈' + usd(event.spentUsd) + '）'
            : ''
          return symbol + Number(event.spent).toFixed(4) + converted
        }
        const external = await readExternalUsageSnapshot(join(dirname(ledger.path), 'external_usage.json'), ledger.config, nowMs)
        if (!active || balanceCache.inFlight !== task) return
        const externalCost = externalTodayCostForReconcile(external)
        ledger.refresh()
        const todayCost = ledger.todayOfficialCost() + (externalCost ?? 0)
        const { ref, event } = reconcileBalanceDelta(ledger.balanceRef, balanceCache.value, externalCost === null ? NaN : todayCost, localDayKey(nowMs), nowMs, { exchangeRate })
        if (ref !== ledger.balanceRef) {
          ledger.balanceRef = ref
          ledger.scheduleWrite()
        }
        // drift 与「赠送余额到期/回收」(issue #302)才携带提示:前者要求核对账单,后者
        // 说明减量更可能是赠送余额释放且基准已重置;其余状态(ok/flat/重置)静默。
        const reconcileMessage = externalCost === null || event === null ? null
          : event.kind === 'drift'
            ? tmsg(localeOf(ledger.config, ctx), 'reconcileWarn', { cost: nativeCost(event), delta: nativeDelta(event) })
            : event.kind === 'granted-release'
              ? tmsg(localeOf(ledger.config, ctx), 'reconcileGrantedRelease', { cost: nativeCost(event), delta: nativeDelta(event) })
              : null
        reconcileNotice = reconcileMessage === null ? { ok: true, message: '' } : { ok: false, message: reconcileMessage }
      }
    }, error => {
      syncBalanceSource()
      if (!active || balanceCache.inFlight !== task) return
      // 软失败(未配置 Key / 非官方端点等守卫错误,不会自愈)标记 fetchedAt 避免无意义重试;
      // 硬失败(网络超时等临时性问题)写入 error 状态但保留外层 fetchedAt——UI 仍显示失败原因,
      // 且下次轮询自动重试,不再被缓存有效期钉死(PR #40 补全)。
      // 账号查询失败、401/403 等待刷新间隔;429 同时限制手动刷新并遵守 Retry-After。
      const now = Date.now()
      const message = error instanceof Error ? error.message : String(error)
      if (error && error.soft === true) {
        balanceCache = { fetchedAt: now, value: { ...emptyBalance(), status: 'off', message, fetchedAt: now } }
      } else {
        balanceCache = { ...balanceCache, ...balanceRetryState(error, interval, now), value: { ...emptyBalance(), status: 'error', message, fetchedAt: now } }
      }
    }).finally(() => {
      if (balanceCache.inFlight === task) delete balanceCache.inFlight
    })
    balanceCache.inFlight = task
    balanceCache.controller = controller
    await task
  }

  const ensureAllBalances = async (force = false) => {
    await ensureBalance(force)
    if (!active || balanceConfig().display === 'off') { balanceAccounts.reset(); return }
    const config = ledger.config, group = config.queryAccounts?.balance
    if (!group?.accounts?.length) { balanceAccounts.reset(); return }
    const selectedId = selectedQueryAccount(config, 'balance'), locale = localeOf(config, ctx)
    const refresh = balanceAccounts.refresh({ force, interval: Math.max(1, Number(balanceConfig().refreshMinutes) || 5) * 60_000,
      empty: emptyBalance, selected: () => balanceCache.value,
      prepare: async () => {
        const rows = []
        for (const row of [{ id: 'default', label: locale === 'zh' ? '默认账号' : 'Default account' }, ...group.accounts]) {
          const selected = row.id === selectedId
          let key
          if (row.id === 'default') {
            key = await resolveCredentialValue(ctx, 'DEEPSEEK_BALANCE_API_KEY')
            // Automatic model/account discovery represents the current source, not an extra saved account.
            if (!key && selected && config.balance?.source !== 'account') key = await resolveCredentialValue(ctx, balanceRoute.apiKeyEnv ?? 'DEEPSEEK_API_KEY')
            if (!key && selected && balanceCache.value.status === 'ok') {
              rows.push({ ...row, selected, identity: 'signed-in-wallet' }); continue
            }
          } else {
            const accountConfig = { ...config, queryAccounts: { ...config.queryAccounts, balance: { ...group, selected: row.id } } }
            key = await resolveSelectedQueryKey(ctx, accountConfig, 'balance')
          }
          // A per-service challenge identifies equal API keys without reusable credential hashes.
          if (key) rows.push({ ...row, selected, key, identity: createHmac('sha256', key).update(balanceIdentityNonce).digest('hex') })
        }
        return rows
      },
      query: (account, signal) => fetchOfficialBalance('https://api.deepseek.com/user/balance', account.key, locale, signal),
    })
    if (force) await refresh
    else refresh.catch(() => {})
  }

  /** 按需刷新 OpenCode Go 额度(过期或 force);未启用/显示关闭/失败均落空或 error 状态。 */
  const ensureGoQuota = async (force = false) => {
    if (!active) return
    const config = goQuotaConfig()
    if (config.enabled !== true || quotaDisplayOff(config)) {
      goQuotaCache.controller?.abort()
      goQuotaCache = { fetchedAt: Date.now(), value: emptyGoQuota() }
      return
    }
    const interval = Math.max(1, Number(config.refreshMinutes) || 15) * 60_000
    if (!force && Date.now() - goQuotaCache.fetchedAt < interval) return
    while (goQuotaCache.inFlight !== undefined) {
      const prev = goQuotaCache.inFlight
      if (!force) { await prev; return }
      // force 链式等待:等上一个任务结束后由本调用继续走新建流程,
      // 保证手动强制刷新不被在途任务吞掉(否则返回的是即将过期的旧数据)。
      await prev.catch(() => {})
      if (!active || goQuotaConfig().enabled !== true || quotaDisplayOff(goQuotaConfig())) return
      if (goQuotaCache.inFlight === prev) break // 上一个任务结束后由本调用继续走新建流程
    }
    const controller = new AbortController()
    const task = queryGoQuota(ctx, ledger.config, localeOf(ledger.config, ctx), controller.signal).then(result => {
      if (!active || goQuotaCache.inFlight !== task) return
      const now = Date.now()
      goQuotaCache = { fetchedAt: now, value: { status: 'ok', message: '', fetchedAt: now, lastSuccessAt: now, ...result } }
      recordQuotaSamples('go', { rolling: result.rolling, weekly: result.weekly, monthly: result.monthly })
    }, error => {
      if (!active || goQuotaCache.inFlight !== task) return
      // 失败不更新外层 fetchedAt:让下次轮询重试,而非在缓存有效期内一直跳过(PR #40)。
      // 未登录/明确无权限显示中性提示；401/访问拒绝显示错误但按刷新间隔缓存，
      // 手动刷新或保存新 Key 可立即重试。瞬时网络失败保留旧缓存时间供下轮重试。
      const now = Date.now()
      const lastSuccessAt = goQuotaCache.value.lastSuccessAt ?? 0
      const message = error instanceof Error ? error.message : String(error)
      if (error && error.soft === true) {
        goQuotaCache = { fetchedAt: now, value: { ...emptyGoQuota(), lastSuccessAt, status: 'off', message, fetchedAt: now } }
      } else {
        goQuotaCache = { ...goQuotaCache, ...(error?.cacheable ? { fetchedAt: now } : {}), value: { ...emptyGoQuota(), lastSuccessAt, status: 'error', message, fetchedAt: now } }
      }
    }).finally(() => {
      if (goQuotaCache.inFlight === task) delete goQuotaCache.inFlight
    })
    goQuotaCache.inFlight = task
    goQuotaCache.controller = controller
    await task
  }

  /** 按需刷新自定义 Provider 余额(过期或 force)。
   * v1.7.0(issue #79)起为多配置形态:每条 config.customBalances[i] 独立缓存
   * (customBalanceCaches[i] = { fetchedAt, value, inFlight });旧单配置形态由
   * sanitizeConfig 迁移为 entries[0],运行期统一按数组处理。index 指定时只刷
   * 该条;缺省(ambient 快照)刷全部可见条目。
   */
  const customBalanceConfigs = () => Array.isArray(ledger.config?.customBalances)
    ? ledger.config.customBalances : []
  const customBalanceCaches = {}
  const customBalanceFingerprint = index => {
    // Currency conversion is presentation-only; it must preserve the API snapshot.
    const { convertToDisplayCurrency, labelEn, settingsHidden, ...query } = customBalanceConfigs()[index] ?? {}
    return JSON.stringify([query, isHostRelativeBalanceUrl(query?.request?.url) ? customBalanceHostOrigin(ctx) : null, localeOf(ledger.config, ctx)])
  }
  const discardCustomBalanceCache = index => {
    customBalanceCaches[index]?.controller?.abort()
    delete customBalanceCaches[index]
  }
  ctx.effect(() => () => {
    for (const index of Object.keys(customBalanceCaches)) discardCustomBalanceCache(index)
  }, 'cost-meter: custom balance cancellation')
  /**
   * 作废引用了指定变量的全部自定义余额快照缓存(v1.7.6,issue #86):
   * setCredential / clearCredential 写过 customVar 后调用,下一次状态组装
   * 会因 fetchedAt=0 视为过期而带着新密钥重查,不再等 15 分钟刷新间隔。
   */
  const invalidateCustomBalanceCachesForVar = varName => {
    if (ledger.config.codingPlans?.qwen?.quotaSource === 'aliyun-ak' && ALIYUN_BALANCE_CREDENTIAL_VARS.includes(varName)) {
      resetQueryCache('codingPlans.qwen')
    }
    const entries = customBalanceConfigs()
    for (const key of Object.keys(customBalanceCaches)) {
      const index = Number(key)
      const uses = customBalanceCredentialVars(entries[index]).includes(varName)
      if (uses) discardCustomBalanceCache(index)
    }
  }
  const customBalanceCacheAt = index => {
    const fingerprint = customBalanceFingerprint(index)
    if (customBalanceCaches[index]?.fingerprint !== fingerprint) discardCustomBalanceCache(index)
    if (customBalanceCaches[index] === undefined) {
      customBalanceCaches[index] = { fingerprint, fetchedAt: 0, value: emptyCustomBalance() }
    }
    return customBalanceCaches[index]
  }
  const ensureCustomBalance = async (force = false, index = null) => {
    if (!active) return
    const entries = customBalanceConfigs()
    for (const key of Object.keys(customBalanceCaches)) {
      if (!entries[key]) discardCustomBalanceCache(key)
      else customBalanceCacheAt(key)
    }
    const targets = []
    if (index === null) {
      // ambient:全部启用且非 off 的条目;一条都没有时清理出空缓存(与旧单条 off 行为一致)。
      entries.forEach((entry, i) => {
        if (entry?.enabled === true && entry.display !== 'off') targets.push(i)
      })
      if (targets.length === 0) {
        for (const key of Object.keys(customBalanceCaches)) {
          discardCustomBalanceCache(key)
        }
        return
      }
    } else {
      if (entries[index]?.enabled !== true || entries[index].display === 'off') return
      targets.push(index)
    }
    await Promise.all(targets.map(i => ensureCustomBalanceEntry(force, i)))
  }
  const ensureCustomBalanceEntry = async (force, index) => {
    const config = customBalanceConfigs()[index]
    const cache = customBalanceCacheAt(index)
    const current = () => active && customBalanceCaches[index] === cache && cache.fingerprint === customBalanceFingerprint(index)
    const interval = Math.max(1, Number(config?.refreshMinutes) || 15) * 60_000
    if (Date.now() < (cache.retryUntil || 0)) return
    if (!force && Date.now() - cache.fetchedAt < interval) return
    while (cache.inFlight !== undefined) {
      const prev = cache.inFlight
      if (!force) { await prev; return }
      // force 链式等待:等上一个任务结束后由本调用继续走新建流程,
      // 保证手动强制刷新不被在途任务吞掉(否则返回的是即将过期的旧数据)。
      await prev.catch(() => {})
      if (!current()) return
      if (Date.now() < (cache.retryUntil || 0)) return
      if (cache.inFlight === prev) break // 上一个任务结束后由本调用继续走新建流程
    }
    // queryCustomBalance 的单条入参重载:customBalances[i] 视图(兼容旧键,设置页
    // 面向 entries 编辑)。
    const configForEntry = { ...ledger.config, locale: localeOf(ledger.config, ctx), customBalance: config, customBalances: undefined }
    cache.controller = new AbortController()
    const task = queryCustomBalance(ctx, configForEntry, { signal: cache.controller.signal }).then(result => {
      if (!current()) return
      cache.fetchedAt = Date.now()
      cache.retryUntil = 0
      cache.value = { status: 'ok', message: '', fetchedAt: cache.fetchedAt, index, ...result }
    }, error => {
      if (!current()) return
      // 401/403/429 等待刷新间隔;其他临时失败仍可在下次轮询恢复。
      const now = Date.now()
      const message = error instanceof Error ? error.message : String(error)
      if (error && error.soft === true) {
        cache.fetchedAt = now
        cache.value = {
          ...emptyCustomBalance(),
          label: typeof config?.label === 'string' ? config.label : '',
          status: 'off',
          message,
          fetchedAt: now,
          index,
        }
      } else {
        Object.assign(cache, balanceRetryState(error, interval, now))
        cache.value = {
          ...emptyCustomBalance(),
          label: typeof config?.label === 'string' ? config.label : '',
          status: 'error',
          message,
          fetchedAt: now,
          index,
        }
      }
    }).finally(() => {
      if (cache.inFlight === task) {
        delete cache.inFlight
        delete cache.controller
      }
    })
    cache.inFlight = task
    await task
  }
  /** 多条快照(仅含有缓存值的条目;旧单条镜像取第一条可见条目)。 */
  const customBalanceSnapshots = () => {
    const entries = customBalanceConfigs()
    const out = []
    entries.forEach((entry, index) => {
      const cached = active ? customBalanceCacheAt(index) : undefined
      if (cached === undefined) return
      out.push({ ...emptyCustomBalance(), ...cached.value, index })
    })
    return out
  }
  const customBalanceMirror = () => {
    const snapshots = customBalanceSnapshots()
    if (snapshots.length === 0) return emptyCustomBalance()
    // 旧客户端镜像:优先取「侧边栏可见且 ok」的第一条,否则第一条。
    return snapshots.find(s => s.status === 'ok') ?? snapshots[0]
  }

  /**
   * 合并配置与运行时额度状态,得到对客户端的 codingPlans 快照。
   * v1.6.8:apiKey 恒为空串(不下发明文),改以 keyConfigured / keySource 描述密钥
   * 在凭据库中的配置状态;前端据此渲染 write-only 输入框。
   */
  // 火山 Agent Plan 共用 Coding Plan 的凭据,所以多账号的「查询账号」分组也跟随 Coding Plan(planCredentialOwner)。
  const extraSource = id => id === 'go' ? 'goQuota' : 'codingPlans.' + planCredentialOwner(id)
  const extraPlanConfig = id => id === 'go' ? goQuotaConfig() : codingPlanConfigOf(id)
  // Before 1.9.90 a group only stored the selected account. Keep the original
  // credential slot when it exists and never replace an explicit visibility choice.
  const restoreLegacyPlanDisplays = async () => {
    const config = ledger.config
    const pending = Object.entries(config.queryAccounts ?? {}).filter(([source, group]) =>
      source !== 'balance' && group.displayed === undefined && group.accounts.length > 0 &&
      (source === 'goQuota' ? config.goQuota : config.codingPlans?.[source.slice(12)])?.enabled)
    if (!pending.length) return
    const credentials = ctx.get?.('credentials')
    const restored = await Promise.all(pending.map(async ([source, group]) => {
      const scoped = { ...config, queryAccounts: { ...config.queryAccounts, [source]: { ...group, selected: 'default' } } }
      const hasDefault = group.selected === 'default' || (source === 'goQuota'
        ? await describeGoKey(ctx, scoped)
        : await describePlanKey(credentials, source.slice(12), scoped)).keyConfigured
      if (!hasDefault && !credentials?.describe) return null
      const displayed = group.accounts.map(row => row.id)
      if (hasDefault) displayed.unshift('default')
      return { source, group, displayed }
    }))
    if (!active) return
    const groups = { ...ledger.config.queryAccounts }
    let changed = false
    for (const row of restored) {
      if (!row || groups[row.source] !== row.group) continue
      groups[row.source] = { ...row.group, displayed: row.displayed }
      changed = true
    }
    if (changed) {
      ledger.config = { ...ledger.config, queryAccounts: groups }
      queryEpoch++
      ledger.scheduleWrite()
    }
  }
  const extraAccountIds = (id, group = ledger.config.queryAccounts?.[extraSource(id)]) =>
    ['qwen', 'scnet'].includes(id) ? (codingPlanConfigOf(id).localAccounts ?? []).filter(row => row.enabled).map(row => row.id) :
    (group?.displayed ?? []).filter(accountId => accountId !== group.selected)
  const accountLabel = (group, accountId) => group.accounts.find(row => row.id === accountId)?.label
    ?? (localeOf(ledger.config, ctx) === 'en' ? 'Default account' : '默认账号')
  const ensureExtraPlan = async (id, accountId, force = false) => {
    const config = ledger.config, source = extraSource(id), group = config.queryAccounts?.[source]
    const plan = extraPlanConfig(id)
    if (!active || !plan.enabled || quotaDisplayOff(plan) || !extraAccountIds(id, group).includes(accountId)) return
    const slot = id + '@' + accountId
    const existing = extraPlanCaches.get(slot)
    if (existing?.pending) return existing.pending
    if (existing?.retryAfterUntil > Date.now()) return
    if (!force && existing && Date.now() - existing.value.fetchedAt < Math.max(1, Number(plan.refreshMinutes) || 15) * 60000) return
    const cache = { controller: new AbortController(), value: existing?.value ?? { ...emptyCodingPlan(), status: 'loading' } }
    extraPlanCaches.set(slot, cache)
    const current = () => active && extraPlanCaches.get(slot) === cache && extraAccountIds(id).includes(accountId)
      && extraPlanConfig(id).enabled && !quotaDisplayOff(extraPlanConfig(id))
    cache.pending = (async () => {
      if (id === 'qwen') {
        const account = plan.localAccounts.find(row => row.id === accountId)
        const entry = { ...plan, planStart: account.planStart, planCredits: account.planCredits }
        const result = qwenTokenPlanWindows(ledger.days, entry, Date.now(), undefined,
          provider => provider === account.provider, localeOf(config, ctx))
        if (current() && result) cache.value = { status: 'ok', windows: result.windows, fetchedAt: Date.now(),
          message: result.message || (localeOf(config, ctx) === 'en' ? 'Estimated from this provider’s local ledger.' : '按此账号绑定渠道的本地账本估算。') }
        return
      }
      const scoped = { ...config, queryAccounts: { ...config.queryAccounts, [source]: { ...group, selected: accountId } } }
      if (id === 'go') {
        const windows = await queryGoQuota(ctx, scoped, localeOf(config, ctx), cache.controller.signal)
        if (current()) cache.value = { status: 'ok', message: '', fetchedAt: Date.now(), windows: Object.fromEntries(Object.entries(windows).filter(([, value]) => value != null)) }
        return
      }
      const key = await resolveCodingPlanKey(ctx, id, scoped)
      if (!current()) return
      const result = await queryPlanForAccount(ctx, scoped, id, key, localeOf(config, ctx), {
        signal: cache.controller.signal, baseUrl: plan.baseUrl, factoryPool: plan.factoryPool,
        ...(id === 'opendesign' && accountId === 'default' ? { workspaceId: plan.workspaceId } : {}),
      })
      if (current()) cache.value = { status: 'ok', message: result.message ?? '', fetchedAt: Date.now(), windows: result.windows }
    })().catch(error => {
      if (error?.retryAfterUntil) cache.retryAfterUntil = error.retryAfterUntil
      if (current()) cache.value = { ...emptyCodingPlan(), status: error?.soft ? 'off' : 'error',
        message: error?.message || tmsg(localeOf(config, ctx), 'unknownError'), fetchedAt: Date.now() }
    }).finally(() => { delete cache.pending })
    return cache.pending
  }

  const extraSnapshot = id => {
    const cfg = extraPlanConfig(id), ids = extraAccountIds(id)
    if (id === 'scnet' || !cfg.enabled || quotaDisplayOff(cfg) || !ids.length) return {}
    if (cfg.localAccounts) return { accountLabel: localeOf(ledger.config, ctx) === 'en' ? 'Primary account' : '原账号',
      accountQuotas: cfg.localAccounts.filter(row => row.enabled).map(row => ({ accountId: row.id, accountLabel: row.label,
        ...(extraPlanCaches.get(id + '@' + row.id)?.value ?? emptyCodingPlan()) })) }
    const group = ledger.config.queryAccounts[extraSource(id)]
    return { accountLabel: accountLabel(group, group.selected),
      accountQuotas: ids.map(accountId => ({ accountId, accountLabel: accountLabel(group, accountId),
        ...(extraPlanCaches.get(id + '@' + accountId)?.value ?? emptyCodingPlan()) })) }
  }
  const poolAccounts = (id, cached) => {
    if (id === 'trae') return traeAccountQuotas(cached.trae, cached.fetchedAt)
    const selected = new Set(cached.workbuddy?.selectedIds ?? [])
    const accounts = (cached.workbuddy?.accounts ?? []).filter(row => selected.has(row.id))
    return accounts.map((row, i) => {
      const amount = row.remaining
      const accountId = 'pool-' + createHash('sha256').update(row.id).digest('hex').slice(0, 24)
      return { accountId, accountLabel: row.name || '#' + (i + 1), fetchedAt: cached.fetchedAt,
        status: Number.isFinite(amount) ? 'ok' : 'off', message: '', windows: Number.isFinite(amount) ? { balance: { text: String(amount), resetsAt: '' } } : {} }
    })
  }
  const mergedCodingPlans = async () => {
    // 可选调用:测试替身与宿主降级路径下 ctx 可能不带 get / credentials。
    const credentials = ctx?.get?.('credentials')
    const out = {}
    for (const id of CODING_PLAN_PROVIDER_IDS) {
      const cfg = codingPlanConfigOf(id)
      const entry = codingPlanCaches[id]
      const fingerprint = id === 'qwen' ? qwenFingerprint() : id === 'minimax' ? miniMaxFingerprint() : entry?.fingerprint
      const cached = entry?.fingerprint !== fingerprint ? emptyCodingPlan() : entry?.value ?? emptyCodingPlan()
      out[id] = {
        enabled: cfg.enabled === true,
        display: typeof cfg.display === 'string' ? cfg.display : 'settings',
        refreshMinutes: Number.isFinite(Number(cfg.refreshMinutes)) && Number(cfg.refreshMinutes) > 0 ? Number(cfg.refreshMinutes) : 15,
        apiKey: '',
        ...(id === 'minimax' ? { baseUrl: cfg.baseUrl ?? '' } : {}),
        ...(id === 'factory' ? { orgId: cfg.orgId ?? '', factoryPool: cfg.factoryPool ?? 'standard' } : {}),
        ...(id === 'opendesign' ? { workspaceId: cfg.workspaceId ?? '' } : {}),
        ...(id === 'modelgo' ? { tenantId: cfg.tenantId ?? '' } : {}),
        ...(id === 'trae' ? { editionScope: ['auto', 'cn', 'enterprise', 'ai'].includes(cfg.editionScope) ? cfg.editionScope : 'auto' } : {}),
        ...await describePlanKey(credentials, id, ledger.config),
        ...extraSnapshot(id),
        ...(cfg.showAccountQuotas && cfg.enabled && !quotaDisplayOff(cfg) ? { accountLabel: localeOf(ledger.config, ctx) === 'en' ? 'Plan overview' : '套餐概览', accountQuotas: poolAccounts(id, cached) } : {}),
        ...cached,
        windows: cached.windows !== null && typeof cached.windows === 'object' ? cached.windows : {},
        // 本地计量配置透传(scnet/qwen,issue #26/#78):设置页编辑入口需看到当前值。
        ...(id === 'scnet' || id === 'qwen' ? {
          ...(Number.isFinite(Number(cfg.planCredits)) && Number(cfg.planCredits) > 0 ? { planCredits: Number(cfg.planCredits) } : {}),
          ...(typeof cfg.planStart === 'string' ? { planStart: cfg.planStart } : {}),
        } : {}),
        ...(id === 'qwen' && cfg.rates !== null && typeof cfg.rates === 'object' && !Array.isArray(cfg.rates) ? { rates: cfg.rates } : {}),
        ...(id === 'qwen' ? { quotaSource: ['cli', 'bailian', 'aliyun-ak'].includes(cfg.quotaSource) ? cfg.quotaSource : 'local' } : {}),
      }
    }
    return out
  }

  // 查询缓存只依赖接口参数。月费、币种和显示位置变更时复用已有读数。
  const querySettings = entry => {
    const { display, settingsHidden, sidebarAfterSuccess, detail, main, textLayout, showProgressBar, showSource, showInComposer,
      budgetCap, refreshMinutes, clickHintSeen, currency, officialChannelOnly, quickHide, reconcile,
      monthlyFee, feeCurrency, ...settings } = entry ?? {}
    return { ...settings, displayEnabled: !quotaDisplayOff(entry) }
  }
  const queryFingerprint = id => JSON.stringify([querySettings(codingPlanConfigOf(id)), localeOf(ledger.config, ctx)])
  const qwenFingerprint = () => queryFingerprint('qwen')
  const ensureQwenPlan = async force => {
    const config = codingPlanConfigOf('qwen'), fingerprint = qwenFingerprint()
    if (qwenLogin?.fingerprint !== fingerprint) qwenLogin?.controller.abort()
    let cache = codingPlanCaches.qwen
    if (cache?.fingerprint !== fingerprint) {
      cache?.controller?.abort()
      cache = codingPlanCaches.qwen = { fingerprint, fetchedAt: 0, value: emptyCodingPlan() }
    }
    if (config.enabled !== true || quotaDisplayOff(config)) return
    if (!active || (qwenLogin?.loggingIn && !qwenLogin.controller.signal.aborted)) return
    const locale = localeOf(ledger.config, ctx)
    if (!['cli', 'bailian', 'aliyun-ak'].includes(config.quotaSource)) {
      const enabledPlans = enabledPlanSetOf(ledger.config)
      const result = qwenTokenPlanWindows(ledger.days ?? {}, config, Date.now(),
        (provider, model) => billingClassOf(provider, model, ledger.config.planBilling, enabledPlans, ledger.config.prices) === 'plan',
        (provider, model) => !(config.localAccounts ?? []).some(row => row.provider === provider) && planProviderIdOf(provider, ledger.config.planBilling, model) === 'qwen', locale)
      cache.fetchedAt = Date.now()
      cache.value = result === null
        ? { ...emptyCodingPlan(), message: tmsg(locale, 'qwenPlanCreditsInvalid') }
        : { status: 'ok', message: '', fetchedAt: cache.fetchedAt, windows: result.windows }
      return
    }
    if (cache.inFlight) return cache.inFlight
    if (!force && Date.now() - cache.fetchedAt < Math.max(1, Number(config.refreshMinutes) || 15) * 60_000) return
    cache.controller = new AbortController()
    const current = () => active && codingPlanCaches.qwen === cache && qwenFingerprint() === fingerprint
    const options = { signal: cache.controller.signal }
    const request = config.quotaSource === 'aliyun-ak'
      ? queryQwenAccessKey(ctx, locale, options)
      : (config.quotaSource === 'bailian' ? queryBailianCli : queryQwenCli)(locale, options)
    cache.inFlight = request.then(result => {
      if (current()) cache.value = { status: 'ok', message: '', fetchedAt: Date.now(), windows: result.windows }
    }, async error => {
      let loginRequired = config.quotaSource === 'bailian' && error.code === 'auth'
      if (current() && config.quotaSource === 'bailian' && error.code === 'failed') {
        try {
          const auth = await checkBailianAuth(locale, { signal: cache.controller.signal })
          loginRequired = !auth.authenticated
        } catch { /* A failed status check is not proof of missing credentials. */ }
      }
      if (current()) {
        cache.value = {
          ...emptyCodingPlan(),
          status: error.soft ? 'off' : 'error',
          message: error.message,
          fetchedAt: Date.now(),
          ...(loginRequired ? { loginRequired: true } : {})
        }
      }
    }).finally(() => {
      cache.fetchedAt = Date.now() // Failures also observe the interval; manual refresh retries immediately.
      delete cache.inFlight
      delete cache.controller
    })
    return cache.inFlight
  }

  const miniMaxFingerprint = () => queryFingerprint('minimax')
  const ensureMiniMaxPlan = async force => {
    const config = codingPlanConfigOf('minimax'), fingerprint = miniMaxFingerprint()
    let cache = codingPlanCaches.minimax
    if (cache?.fingerprint !== fingerprint) {
      cache?.controller?.abort()
      cache = codingPlanCaches.minimax = { fingerprint, fetchedAt: 0, value: emptyCodingPlan() }
    }
    if (config.enabled !== true || quotaDisplayOff(config)) return
    if (cache.inFlight) return cache.inFlight
    if (!force && Date.now() - cache.fetchedAt < Math.max(1, Number(config.refreshMinutes) || 15) * 60_000) return
    cache.controller = new AbortController()
    const current = () => codingPlanCaches.minimax === cache && miniMaxFingerprint() === fingerprint
    cache.inFlight = (async () => {
      const key = await resolveCodingPlanKey(ctx, 'minimax', ledger.config)
      if (!current()) return
      const result = await queryCodingPlan('minimax', key, localeOf(ledger.config, ctx), tmsg, { baseUrl: config.baseUrl, signal: cache.controller.signal })
      if (!current()) return
      cache.value = { status: 'ok', message: '', fetchedAt: Date.now(), windows: result.windows }
      recordQuotaSamples('minimax', result.windows)
    })().catch(error => {
      if (current()) cache.value = { ...emptyCodingPlan(), status: error.soft ? 'off' : 'error', message: error.message, fetchedAt: Date.now() }
    }).finally(() => {
      cache.fetchedAt = Date.now()
      delete cache.inFlight
      delete cache.controller
    })
    return cache.inFlight
  }

  /** 按需刷新单家 coding plan 额度(过期或 force);未启用/显示关闭/失败均落空或 error 状态。 */
  const ensureCodingPlan = async (id, force = false, localOnly = false) => {
    if (!active) return
    if (id === 'qwen') return ensureQwenPlan(force)
    if (id === 'minimax') return ensureMiniMaxPlan(force)
    const config = codingPlanConfigOf(id)
    if (config.enabled !== true || quotaDisplayOff(config)) {
      if (id === 'scnet') {
        scnet.invalidate()
        if (scnetWeb.isBusy()) await scnetWeb.stop()
      }
      codingPlanCaches[id]?.controller?.abort()
      codingPlanCaches[id] = { fetchedAt: Date.now(), value: emptyCodingPlan() }
      return
    }
    if (id === 'scnet') {
      const configAtRead = ledger.config
      const next = await scnet.read(ledger, config, localeOf(configAtRead, ctx), { force, localOnly })
      if (!active) return
      // Credentials, routes or the billing period can change during an async read.
      if (!next || configAtRead !== ledger.config) return ensureCodingPlan(id, false, localOnly)
      codingPlanCaches[id] = next
      return
    }
    const interval = Math.max(1, Number(config.refreshMinutes) || 15) * 60_000
    let cache = codingPlanCaches[id]
    // Workspace and credential changes replace this cache. A click for the
    // same OpenDesign account can use the fresh quota request already underway.
    if (cache?.retryAfterUntil > Date.now()) return
    if (['opendesign', 'ollama-cloud', 'modelgo'].includes(id) && cache?.inFlight) return cache.inFlight
    const retryDue = cache?.value?.retryAt > 0 && Date.now() >= cache.value.retryAt
    if (!force && !retryDue && cache !== undefined && Date.now() - cache.fetchedAt < interval) return
    while (cache !== undefined && cache.inFlight !== undefined) {
      const prev = cache.inFlight
      if (!force) { await prev; return }
      // force 链式等待:等上一个任务结束后由本调用继续走新建流程,
      // 保证手动强制刷新不被在途任务吞掉(否则返回的是即将过期的旧数据)。
      await prev.catch(() => {})
      if (!active || codingPlanConfigOf(id).enabled !== true || quotaDisplayOff(codingPlanConfigOf(id))) return
      // 任务完成时代码会整体替换 codingPlanCaches[id] 条目:必须重读活引用后再
      // 回到 while 条件判定,否则旧对象上的 inFlight 恒等于 prev,并发 force 刷新
      // 会各自重复发起任务(双重上游请求)。
      cache = codingPlanCaches[id]
    }
    const locale = localeOf(ledger.config, ctx)
    const controller = new AbortController()
    const task = (async () => {
      const accountConfig = ledger.config
      const key = await resolveCodingPlanKey(ctx, id, accountConfig)
      return queryPlanForAccount(ctx, accountConfig, id, key, locale, {
        signal: controller.signal,
        ...(id === 'factory' ? { orgId: config.orgId, factoryPool: config.factoryPool } : {}),
        ...(id === 'modelgo' ? { tenantId: config.tenantId } : {}),
        ...(id === 'workbuddy' ? { workbuddyConfig: config } : {}),
        ...(id === 'trae' ? { traeConfig: config } : {}),
        // The shared workspace ID belongs to the default OpenDesign account.
        // Named accounts resolve their own active workspace from their credential.
        ...(id === 'opendesign' && selectedQueryAccount(accountConfig, 'codingPlans.opendesign') === 'default' ? { workspaceId: config.workspaceId } : {}),
        onAttempt: attempt => ctx.logger?.debug?.('[cost-meter] quota candidate', attempt),
      })
    })().then(result => {
      if (!active || codingPlanCaches[id]?.inFlight !== task) return
      let workbuddy = result.workbuddy
      if (workbuddy?.accounts?.length) {
        try { workbuddy = observeWorkBuddyAccounts(join(dirname(ledger.path), 'workbuddy-statistics.json'), workbuddy) }
        catch { workbuddy = { ...workbuddy, historyUnavailable: true } }
      }
      codingPlanCaches[id] = { fetchedAt: Date.now(), value: { status: 'ok', message: result.message ?? '', fetchedAt: Date.now(), windows: result.windows, ...(workbuddy ? { workbuddy } : {}), ...(result.trae ? { trae: result.trae } : {}) } }
      // SCNet 百分比来自本地自估(自我引用),不参与采样估算。
      if (id !== 'scnet') recordQuotaSamples(id, result.windows)
    }, error => {
      if (!active || codingPlanCaches[id]?.inFlight !== task) return
      // 失败不更新外层 fetchedAt:让下次轮询重试(PR #40,与 ensureGoQuota 同策略)。
      // 软失败(未配置凭据/无订阅)完整缓存;硬失败写 error 状态但保留旧 fetchedAt。
      const now = Date.now()
      const message = error instanceof Error ? error.message : String(error)
      const previous = codingPlanCaches[id]
      if (error && error.soft === true) {
        codingPlanCaches[id] = { fetchedAt: now, value: { ...emptyCodingPlan(), status: 'off', message, fetchedAt: now, ...(error.browserFallback ? { browserFallback: true } : {}) } }
      } else if (error?.preservePrevious === true && previous?.value?.status === 'ok' && Object.keys(previous.value.windows ?? {}).length > 0) {
        // 上游偶发降级占位响应(如 Kimi issue #559):保留上次有效读数与采样时刻,
        // 不以假 0% 或 error 覆盖面板;按较短退避(最多 60s)冷却后自动重试。
        const retryDelay = Math.min(interval, 60_000)
        codingPlanCaches[id] = {
          fetchedAt: Math.max(0, now - interval + retryDelay),
          value: previous.value,
          degradedMessage: message,
        }
        ctx.logger?.warn?.(`[cost-meter] ${id} quota returned degraded placeholder; preserving previous reading`)
      } else {
        codingPlanCaches[id] = {
          ...(codingPlanCaches[id] ?? { fetchedAt: 0, value: emptyCodingPlan() }),
          value: { ...emptyCodingPlan(), status: 'error', message, fetchedAt: now, ...(error?.browserFallback ? { browserFallback: true } : {}) },
        }
        delete codingPlanCaches[id].degradedMessage
        // Factory failures respect its refresh interval; state polling must not
        // repeatedly hit the billing endpoint. Manual refresh still bypasses it.
        if (['factory', 'opendesign', 'workbuddy', 'trae', 'ollama-cloud', 'modelgo'].includes(id)) codingPlanCaches[id].fetchedAt = now
        if (error?.retryAfterUntil) codingPlanCaches[id].retryAfterUntil = error.retryAfterUntil
        // A temporary outage on the first automatic read gets one early retry. Later failures
        // respect the normal interval. A manual refresh still uses the same in-flight request.
        if (id === 'opendesign' && !force && !previous?.value?.fetchedAt &&
          (error?.code === OPEN_DESIGN_QUOTA_FAILURES.network || error?.retryable === true)) {
          codingPlanCaches[id].value.retryAt = now + 3000
        }
      }
    }).finally(() => {
      if (codingPlanCaches[id]?.inFlight === task) delete codingPlanCaches[id].inFlight
    })
    const existing = codingPlanCaches[id]
    const value = (id === 'zai' || id === 'opendesign') && !(existing?.value?.fetchedAt > 0)
      ? { ...emptyCodingPlan(), status: 'loading' } : existing?.value ?? emptyCodingPlan()
    codingPlanCaches[id] = { fetchedAt: existing?.fetchedAt ?? 0, value, inFlight: task, controller }
    await task
  }

  /** 按需并行刷新 SCNet 以外的 coding plan；SCNet 在 build 中单独等待。 */
  const ensureCodingPlans = async (force = false) => {
    // SCNet reads all its accounts together in build(), including on local-only saves.
    await Promise.all(CODING_PLAN_PROVIDER_IDS.filter(id => id !== 'scnet').map(async id => {
      await ensureCodingPlan(id, force)
      for (const accountId of extraAccountIds(id)) await ensureExtraPlan(id, accountId, force)
    }))
  }

  const ensureGatewayQuota = async (source, force = false) => {
    const id = source.id
    if (source.type === 'subscriptions') {
      const value = { ...emptyGatewayForSource(source), status: source.enabled === false || source.display === 'off' ? 'off' : 'loading', message: '' }
      gatewayQuotaCaches[id] = { fetchedAt: Date.now(), value, lastGood: null, sourceFingerprint: gatewaySourceFingerprint(source, false), configFingerprint: gatewaySourceConfigFingerprintOf(source), keyConfigured: false }
      return value
    }
    const configured = await resolveGatewayKeyConfigured(ctx, source)
    const fingerprint = gatewaySourceFingerprint(source, configured)
    const configFingerprint = gatewaySourceConfigFingerprintOf(source)
    const currentSource = () => active && gatewaySourceConfigs().some(entry => entry.id === id && entry.enabled !== false
      && gatewaySourceConfigFingerprintOf(entry) === configFingerprint)
    if (!currentSource()) return emptyGatewayForSource(source)
    let cache = gatewayQuotaCaches[id]
    if (cache === undefined || cache.configFingerprint !== configFingerprint || cache.keyConfigured !== configured) {
      // A changed source cancels its old request and starts with an empty cache.
      cache?.controller?.abort()
      cache = { fetchedAt: 0, value: emptyGatewayForSource(source), lastGood: null, sourceFingerprint: fingerprint,
        configFingerprint, keyConfigured: configured }
      gatewayQuotaCaches[id] = cache
    }
    const interval = Math.max(1, Number(source.refreshMinutes) || 15) * 60_000
    const acp = source.type === 'antigravity-acp'
    // Transient ACP failures/stale reads should recover within a short cooldown
    // instead of pinning the error for the full refreshMinutes interval, while still
    // throttling UI polling so missing CLI or signed-out hosts do not spawn loops.
    const cacheTtl = acp && !gatewayValueIsLastGood(cache.value)
      ? Math.min(interval, 60_000)
      : interval
    if (!force && Date.now() - cache.fetchedAt < cacheTtl && (source.type === 'agy-link'
      || acp || source.type === 'supergrok' || gatewayCacheHasLkg(cache, source))) return cache.value
    if (cache.inFlight !== undefined) {
      const current = cache.inFlight
      if (!force) {
        await current.catch(() => {})
        return gatewayQuotaCaches[id]?.value ?? cache.value
      }
      // Force intentionally waits for the current request, then starts a new one.
      await current.catch(() => {})
      if (!currentSource()) return emptyGatewayForSource(source)
      cache = gatewayQuotaCaches[id]
      if (cache === undefined || cache.inFlight !== undefined) return ensureGatewayQuota(source, true)
    }
    const controller = new AbortController()
    const signal = controller.signal
    const query = source.type === 'agy-link'
      ? queryAgyLinkQuota({ ...emptyGatewayForSource(source), attemptedAt: Date.now() },
        { hostOrigin: customBalanceHostOrigin(ctx), force, locale: localeOf(ledger.config, ctx), signal })
      : acp
        ? queryAntigravityAcpQuota(ctx, { ...emptyGatewayForSource(source), attemptedAt: Date.now() }, {
          source, force, locale: localeOf(ledger.config, ctx), signal,
          previousAccounts: cache.value?.accounts,
          previousFetchedAt: cache.value?.fetchedAt,
          deferGeminiFilter: true,
        })
        : source.type === 'supergrok'
          ? querySuperGrokGatewayQuota(superGrok, { ...emptyGatewayForSource(source), attemptedAt: Date.now() }, {
            signal, previousAccounts: cache.lastGood?.accounts ?? cache.value?.accounts ?? [],
          })
          : queryGatewayQuota(ctx, source, { signal, deferMagpieDisplay: true })
    const task = query.then(value => {
      const active = gatewayQuotaCaches[id]
      if (active?.inFlight !== task || active.sourceFingerprint !== fingerprint) return value
      const ok = gatewayValueIsLastGood(value)
      const nativeOff = source.type === 'supergrok' && value.status === 'off'
      // ACP already reconciles each account. Restoring the entire old list
      // would bring back signed-out or removed accounts after a failed read.
      const lastGood = ok ? value : nativeOff || acp || value.browserAccessDenied ? null : active.lastGood
      const next = ok || nativeOff || acp ? value : {
        ...(lastGood ?? emptyGatewayForSource(source)), browserAccessDenied: value.browserAccessDenied === true, status: lastGood ? 'stale' : 'error',
        message: typeof value?.message === 'string' ? value.message : '', attemptedAt: value?.attemptedAt ?? Date.now(),
        ...(source.type === 'supergrok' ? { code: value.code } : {}),
        keyConfigured: value?.keyConfigured === true, keySource: typeof value?.keySource === 'string' ? value.keySource : 'none',
      }
      gatewayQuotaCaches[id] = { ...active, fetchedAt: ok || nativeOff || ['agy-link', 'antigravity-acp', 'supergrok'].includes(source.type) ? Date.now() : (active.fetchedAt ?? 0), value: next, lastGood }
      if (ok && source.type === 'supergrok') {
        const samples = superGrokSampleWindows(value.accounts)
        if (samples) recordQuotaSamples('supergrok', samples)
      }
      return next
    }).catch(error => {
      const active = gatewayQuotaCaches[id]
      if (active?.inFlight !== task || active.sourceFingerprint !== fingerprint) return active?.value ?? emptyGatewayForSource(source)
      const lastGood = acp ? null : active.lastGood
      const next = { ...(lastGood ?? emptyGatewayForSource(source)), status: lastGood ? 'stale' : 'error', message: 'gateway query failed', attemptedAt: Date.now() }
      gatewayQuotaCaches[id] = { ...active, fetchedAt: active.fetchedAt ?? 0, value: next, lastGood }
      return next
    }).finally(() => {
      if (gatewayQuotaCaches[id]?.inFlight === task) {
        const { inFlight: _drop, controller: _controller, ...rest } = gatewayQuotaCaches[id]
        gatewayQuotaCaches[id] = rest
      }
    })
    gatewayQuotaCaches[id] = { ...cache, inFlight: task, controller, sourceFingerprint: fingerprint }
    return task
  }

  const ensureGatewayQuotas = async (force = false, sourceId = null) => {
    const sources = gatewaySourceConfigs().filter(source => source?.enabled !== false)
    const selected = sourceId === null ? sources : sources.filter(source => source.id === sourceId)
    await Promise.all(selected.map(source => ensureGatewayQuota(source, force)))
  }

  const gatewayQuotaSnapshots = () => gatewaySourceConfigs().map(source => {
    const cache = gatewayQuotaCaches[source.id], cached = cache?.value
    if (cache?.inFlight && !cache.lastGood) return { ...emptyGatewayForSource(source), status: 'loading', message: localeOf(ledger.config, ctx) === 'en' ? 'Loading quota…' : '正在查询额度…' }
    if (cached && source.type === 'magpie') return visibleMagpieQuota(cached, source)
    if (cached && source.type === 'antigravity-acp') return visibleAntigravityAcpQuota(cached, source, localeOf(ledger.config, ctx))
    return cached ?? emptyGatewayForSource(source)
  })

  // Async credential descriptions can yield while an account changes. Publish the
  // current balance/reconciliation only after assembly, so no RPC leaks an old wallet.
  const syncMessageLocale = () => {
    if (!active) return
    const locale = localeOf(ledger.config, ctx)
    if (locale === lastLocale) return
    lastLocale = locale
    // Localized cached failures must not survive a live DSH preference switch.
    for (const target of ['balance', 'goQuota', ...Object.keys(codingPlanCaches).map(id => 'codingPlans.' + id)]) resetQueryCache(target)
    for (const index of Object.keys(customBalanceCaches)) discardCustomBalanceCache(index)
    reconcileNotice = { ok: true, message: '' }
  }
  const onLocaleChanged = () => {
    if (!active) return
    invalidateHostLocale(ctx)
  }
  ctx.on('settings/document-updated', ns => {
    if (ns === undefined || ns === 'locale') onLocaleChanged()
  })
  ctx.on('locale/change', onLocaleChanged)
  ctx.effect(() => () => forgetHostLocale(ctx), 'cost-meter: host locale cache')

  // ── 价格表下发去重 ────────────────────────────────────────────────────────
  // 版本绑定返回快照中的价格对象，不能在异步读取结束后改用 ledger 的新对象。
  // 同一对象直接查缓存；落盘回读、修改非价格配置产生新对象时才比较完整内容，
  // 避免价格没变却反复重发。随机前缀区分服务实例，WeakMap 不保留历史价格对象。
  const pricesInstance = randomUUID()
  let pricesRev = 0
  const priceVersions = new WeakMap()
  let lastPricesText, lastPricesRevision
  const priceRevisionOf = prices => {
    const cached = priceVersions.get(prices)
    if (cached) return cached
    const text = JSON.stringify(prices)
    if (text !== lastPricesText) {
      lastPricesText = text
      lastPricesRevision = pricesInstance + ':' + ++pricesRev
    }
    priceVersions.set(prices, lastPricesRevision)
    return lastPricesRevision
  }

  const proposedPricing = () => {
    const currency = balanceCache.pricingCurrency
    if (currency && balanceCache.value.status === 'ok' && balanceConfig().display !== 'off' && !ledger.config.hideOfficialBalance
      && !ledger.config.queryAccounts?.balance?.accounts?.length && currency !== (ledger.config.prices.currency ?? 'USD')
      && !ledger.migrations.includes('keep-pricing-for-' + currency)) return currency
  }

  const readModelLabels = createModelLabelReader()
  ctx.on?.('llm/adapters-updated', () => readModelLabels.clear())
  const buildCurrentState = async (clientPricesRev = null) => {
    ledger.refresh()
    if (syncModelGoCache()) await ensureCodingPlan('modelgo', false)
    // A sibling can change the account after the request started. Refill
    // both card types before returning a snapshot for that new selection.
    if (syncOpenDesignCache()) {
      await ensureCodingPlan('opendesign', false)
      for (const id of extraAccountIds('opendesign')) await ensureExtraPlan('opendesign', id)
    }
    const epoch = queryEpoch
    const plans = await mergedCodingPlans()
    const [snapshot, commandCodeKeyConfigured] = await Promise.all([
      buildState(ledger, balanceCache.value, goQuotaCache.value, plans, customBalanceMirror(), reconcileNotice, ctx, customBalanceSnapshots(), gatewayQuotaSnapshots(), codexSubscription),
      hasConfiguredCommandCodeAccount(ctx, ledger.config),
    ])
    // 在 strict codec 前完成价格协商，避免每次轮询都校验一张随后丢掉的表。
    // 只裁剪本次快照。首屏、显式 RPC 和版本不符的客户端始终拿到完整价格。
    snapshot.pricesRev = priceRevisionOf(snapshot.config.prices)
    const balancePricing = proposedPricing()
    if (balancePricing) snapshot.balancePricing = balancePricing
    if (clientPricesRev === snapshot.pricesRev) {
      const { prices: _omitted, ...configWithoutPrices } = snapshot.config
      snapshot.config = configWithoutPrices
    }
    const state = validateStateSnapshot(snapshot)
    const directory = await readModelLabels(ctx.get?.('llm'), [...Object.keys(state.total?.byProviderModel ?? {}), ...Object.keys(ledger.config.priceOverrides ?? {}), ...Object.keys(ledger.config.modelStatistics ?? {})], true)
    state.commandCodeSettingsNs = commandCodeSettingsNamespace(ctx)
    state.commandCodeKeyConfigured = commandCodeKeyConfigured
    state.modelLabels = directory.labels
    const links = quotaPriceRoutes(ctx, ledger.config)
    if (directory.availability || links.selection || Object.keys(links.routes).length) {
      state.modelDirectory = { ...directory.availability, ...links }
    }
    syncBalanceSource()
    state.balance = { ...state.balance, ...balanceCache.value }
    state.goQuota = { ...state.goQuota, ...extraSnapshot('go') }
    state.balanceAccounts = balanceConfig().display === 'off' ? [] : balanceAccounts.snapshot().map(row => ({ ...row,
      label: ledger.config.queryAccounts?.balance?.accounts?.find(account => account.id === row.id)?.label ?? row.label }))
    state.reconcile = nativeSearchReconcile(ledger, localeOf(ledger.config, ctx), reconcileNotice)
    // Credential descriptions and model labels can yield while the account changes.
    if (epoch !== queryEpoch || cachedOpenDesignScope !== openDesignScope() || cachedModelGoScope !== modelGoScope()) return buildCurrentState(clientPricesRev)
    return state
  }

  const build = async (forceBalance = false, immediate = false, clientPricesRev = null) => {
    ledger.refresh()
    syncOpenDesignCache()
    syncModelGoCache()
    await restoreLegacyPlanDisplays()
    syncMessageLocale()
    syncBalanceSource()
    // serve-stale(issue #76 附带 / 今日费用实时化):有过任一快照(缓存
    // fetchedAt > 0)时,过期的余额/额度刷新转入后台,getState 立即用现有值
    // 组装返回——ambient 快照(60s 轮询/投影联动刷新)不再被 15-20s 的网络
    // 查询阻塞,下一个轮询周期自然收敛;首次加载(无任何缓存)仍内联等待,
    // 保证首屏是真实数据。显式刷新 RPC(refreshBalance 等)不走本路径,
    // 保持内联强刷语义。
    const pending = []
    const kick = (warm, ensure) => {
      const task = ensure()
      if (immediate || warm && !forceBalance) task.catch(() => {})
      else pending.push(task)
    }
    kick(balanceCache.fetchedAt > 0, () => ensureAllBalances(forceBalance))
    kick(goQuotaCache.fetchedAt > 0, async () => {
      await ensureGoQuota(false)
      for (const accountId of extraAccountIds('go')) await ensureExtraPlan('go', accountId)
    })
    const customWarm = customBalanceConfigs().every((entry, index) => entry?.enabled !== true || entry.display === 'off'
      || customBalanceCacheAt(index).fetchedAt > 0)
    kick(customWarm, () => ensureCustomBalance(false))
    const plansWarm = CODING_PLAN_PROVIDER_IDS.some(id => {
      const plan = codingPlanConfigOf(id)
      return id !== 'scnet' && plan.enabled === true && !quotaDisplayOff(plan) && codingPlanCaches[id]?.value?.fetchedAt > 0
    })
    kick(plansWarm, () => ensureCodingPlans(false))
    // A local save must return the new estimate, without waiting for a console request.
    pending.push(ensureCodingPlan('scnet', false, immediate))
    const enabledGatewaySources = gatewaySourceConfigs().filter(source => source?.enabled !== false && source?.type !== 'subscriptions')
    const gatewayWarm = enabledGatewaySources.length === 0
      || enabledGatewaySources.every(source => gatewayCacheHasLkg(gatewayQuotaCaches[source.id], source))
    kick(gatewayWarm, () => ensureGatewayQuotas(false))
    await Promise.all(pending)
    return buildCurrentState(clientPricesRev)
  }

  let repricing = false
  const accessModels = createQuotaModelAccess({
    ctx, config: () => ledger.config, active: () => active,
    onSaved({ source, accountId }) {
      const selected = selectedQueryAccount(ledger.config, source) === accountId
      if (selected) resetAccountCache(source)
      else if (source !== 'balance') discardExtraAccount(source, accountId)
      if (source === 'balance') balanceAccounts.reset()
      if (source === 'balance' && selected) {
        ledger.balanceRef = null
        reconcileNotice = { ok: true, message: '' }
        ledger.scheduleWrite()
      }
      if (accountId === 'default' && readSecret(ledger.config, source)) {
        ledger.config = writeSecret(ledger.config, source, '')
        ledger.scheduleWrite()
      }
    },
  })
  const saveOfficialPrices = (parsed, locale, target) => {
    const patch = {
      prices: officialPriceSyncTable(ledger.config.prices, parsed, locale),
      priceSource: 'official',
      fetchedAt: new Date().toISOString(),
    }
    // 页面带生效时间才更新;页面无值时**不碰** peakEffectiveAt——它是峰谷
    // 时代的分界锚点(tierFor 据此判定历史事件档位),旧实现回落 new Date()
    // 会把「同步时刻之前」的全部峰时事件在重算路径(refold/backfill)里压到
    // base 档(base 与谷档同值,峰时事件被半价)。用户实测两次被重置。
    if (typeof parsed.effectiveAt === 'string' && !Number.isNaN(Date.parse(parsed.effectiveAt))) {
      patch.peakEffectiveAt = parsed.effectiveAt
    }
    if (Array.isArray(parsed.peakWindows) && parsed.peakWindows.length > 0) {
      patch.peakWindows = parsed.peakWindows
    }
    if (target) patch.pricingCurrency = target
    const { config, errors } = applyConfigPatch(ledger.config, patch, locale)
    if (errors.length > 0) throw new Error(errors.join(';'))
    ledger.config = config
    ledger.scheduleWrite()
  }
  const service = {
    quotaModelAccess(request) {
      ledger.refresh()
      return accessModels(request)
    },
    commandCodeAuth: request => commandCodeAuth.rpc(request),
    async commandCodeRuntime({ refresh = false, quotaAccountId, modelAccountId } = {}) {
      const config = ledger.config
      const source = 'codingPlans.commandcode'
      if ([quotaAccountId, modelAccountId].some(id => id !== undefined && !queryAccountTarget(config, source + '@' + id, secretRefOf))) {
        throw new Error(localeOf(config, ctx) === 'en' ? 'Unknown CommandCode account.' : 'CommandCode 账号不存在。')
      }
      const runtime = await (refresh ? commandCodeProvider.refreshModels(modelAccountId) : commandCodeProvider.snapshot())
      if (quotaAccountId === undefined) return runtime
      const scoped = { ...config, queryAccounts: { ...config.queryAccounts,
        [source]: { ...config.queryAccounts?.[source], selected: quotaAccountId } } }
      const locale = localeOf(scoped, ctx)
      const signal = commandCodeQuotaLifetime.signal
      let quota
      try {
        const key = await resolveCodingPlanKey(ctx, 'commandcode', scoped)
        const result = await queryCodingPlan('commandcode', key, locale, tmsg, { signal })
        quota = { ...result.account, status: 'ok', windows: result.windows, message: result.message ?? '' }
      } catch (error) {
        signal.throwIfAborted()
        quota = { status: error?.soft ? 'off' : 'error', windows: {},
          message: locale === 'en' ? 'Quota unavailable. Check the account connection and retry.' : '额度查询失败，请检查账号连接后重试。' }
      }
      return { ...runtime, quota: { ...quota, accountId: quotaAccountId, fetchedAt: Date.now() } }
    },
    // Existing clients and hosts keep the zero-argument getState contract.
    async getState() { return build(false) },
    async getStateSince(pricesRev) { return build(false, false, typeof pricesRev === 'string' ? pricesRev : null) },
    async getLocalState() { return build(false, true) },
    async getOpenDesignState() {
      ledger.refresh()
      syncOpenDesignCache()
      await ensureCodingPlan('opendesign', false)
      return buildCurrentState()
    },
    async getQuotaSourceRecovery() {
      const saved = ledger.path ? readLedgerConfigBackup(ledger.path)?.quotaRecovery : null
      return stripSecrets({ gatewayQuotas: { sources: saved?.gatewayQuotas?.sources ?? [] }, customBalances: saved?.customBalances ?? [] })
    },
    async billingStorage(options) {
      const request = billingStorageOptionsSchema.parse(options)
      if (request.apply) await syncBillionContextBilling(ledger)
      return manageBillionStorage(ledger.path, request)
    },

    async updateConfig(patch) {
      const before = ledger.config
      const gatewayBefore = ledger.config?.gatewayQuotas
      const gatewayBeforeSources = gatewayBefore?.sources
      if (patch?.currency && patch.exchangeRateAuto !== false && ledger.config.exchangeRateAuto !== false) patch = { ...patch, exchangeRate: fxRatesOf(ledger.config)[patch.currency] ?? patch.exchangeRate }
      const locale = patchLocale(ledger.config, patch, ctx)
      const { config, errors } = applyConfigPatch(ledger.config, patch, locale)
      if (errors.length > 0) {
        throw new Error(tmsg(locale, 'configRejected', { errors: errors.join(locale === 'zh' ? ';' : '; ') }))
      }
      ledger.config = config
      if (['pricingCurrency', 'prices', 'priceOverrides'].some(key => Object.hasOwn(patch, key))) decideInitialPricing(ledger, undefined, { manual: true })
      if (!forecastEnabled()) forecast.cancel()
      if (before.billionContextEnabled !== config.billionContextEnabled) syncBillionHooks(ledger)
      if (before.queryAccounts !== config.queryAccounts) commandCodeAuth.prune()
      if (patch?.commandCodeProvider !== undefined || Object.hasOwn(patch?.queryAccounts ?? {}, 'codingPlans.commandcode')) {
        commandCodeProvider.settingsChanged()
      }
      let queryChanged = false
      if (JSON.stringify(before.queryAccounts?.balance?.accounts?.map(row => row.id)) !== JSON.stringify(config.queryAccounts?.balance?.accounts?.map(row => row.id))) balanceAccounts.reset()
      if (before.balance?.source !== config.balance?.source) invalidateAccountBalance()
      for (const source of QUERY_ACCOUNT_SOURCES) {
        const displayChanged = JSON.stringify(before.queryAccounts?.[source]?.displayed) !== JSON.stringify(config.queryAccounts?.[source]?.displayed)
        if (selectedQueryAccount(before, source) === selectedQueryAccount(config, source)) {
          if (displayChanged) {
            const id = source === 'goQuota' ? 'go' : source.slice('codingPlans.'.length)
            for (const accountId of extraAccountIds(id, before.queryAccounts?.[source])) {
              if (!extraAccountIds(id).includes(accountId)) {
                discardExtraAccount(source, accountId)
              }
            }
            queryEpoch++; queryChanged = true
          }
          continue
        }
        resetAccountCache(source); queryChanged = true
        if (source !== 'balance' && ledger.planSamples) {
          for (const id of accountPlanIds(source)) delete ledger.planSamples[id]
        }
        if (source === 'balance') { ledger.balanceRef = null; reconcileNotice = { ok: true, message: '' } }
      }
      // Cache values belong to their query settings and credential generation.
      // Reset before build() so disabled or changed queries cannot publish late results.
      for (const target of ['balance', 'goQuota', ...CODING_PLAN_PROVIDER_IDS.map(id => 'codingPlans.' + id)]) {
        const value = cfg => target.startsWith('codingPlans.') ? cfg.codingPlans?.[target.split('.')[1]] : cfg[target]
        if (JSON.stringify(querySettings(value(before))) !== JSON.stringify(querySettings(value(config)))) {
          resetQueryCache(target); queryChanged = true
        }
      }
      if (patch?.gatewayQuotas !== undefined || gatewayBefore !== config.gatewayQuotas) {
        syncGatewayQuotaCaches(gatewayBeforeSources, config.gatewayQuotas?.sources)
      }
      if (config.balance?.reconcile !== true) reconcileNotice = { ok: true, message: '' }
      // Plan 分类相关配置变更(issue #64):幂等重算历史 apiCost,保持历史与
      // 新调用同一口径(静默自动归类/用户手动调整都走这里,无需额外 RPC)。
      if (JSON.stringify([before.planBilling, [...enabledPlanSetOf(before)]]) !== JSON.stringify([config.planBilling, [...enabledPlanSetOf(config)]])) {
        splitLedgerApiCost(ledger)
        if (JSON.stringify(before.planBilling) !== JSON.stringify(config.planBilling)) ledger.planSamples = {}
        if (JSON.stringify([before.planBilling, [...enabledPlanSetOf(before)]]) !== JSON.stringify([config.planBilling, [...enabledPlanSetOf(config)]])) schedulePlanHourRepair()
      }
      ledger.scheduleWrite()
      // Reopening the balance must return a visible result to the settings client.
      // The disabled snapshot is not a successful query and must not survive its TTL.
      if ((before.balance?.display === 'off' || before.balance?.source !== config.balance?.source) && config.balance?.display !== 'off') {
        if (usesModelBalanceRoute() && invalidateHostRouteCache(ctx)) syncBalanceModelRoute(true)
        await ensureBalance(false)
      }
      // A local setting save must not wait for unrelated first-time quota reads.
      // Explicit balance/quota refresh buttons still await their own result.
      const local = await build(false, true)
      if (queryChanged) queueMicrotask(() => { void build(false).catch(() => {}) })
      return local
    },

    // dsh-codex-subscription 兼容(契约 D):历史 codex 用量统一归 Plan,apiCost 归零。
    // 归类变更影响 Plan 配额基线,与 updateConfig 的 planBilling 变更同款处理:
    // 清空采样基准 + 延迟重放小时桶,保证历史聚合与新口径一致。
    async applyCodexCompatHistory() {
      const result = applyCodexCompatHistoryToLedger(ledger, { ...codexSubscription, installed: codexSubscription?.installed === true && codexRuntimeEnabled(ctx) })
      if (result.changed) {
        ledger.planSamples = {}
        schedulePlanHourRepair()
      }
      return build(false, true)
    },

    // 永久关闭一次性兼容提示(×/保持现状/ESC 同语义)。
    async dismissCodexCompat() {
      dismissCodexCompatPrompt(ledger)
      return build(false, true)
    },

    async getCodexResetForecast() {
      if (arguments.length) return null
      ledger.refresh()
      return forecast.read()
    },
    async getPiAiCodexQuota() {
      return piAiCodexQuota.read()
    },
    async getChatgptSubQuota() {
      return chatgptSubQuota.read()
    },

    /** 把手改过的 OpenRouter 价格交回自动同步(前端「恢复自动同步」按钮)。
     *  只把该条基线记为当前值,不改价格、不发请求:下一次 OpenRouter 刷新即用
     *  官方价覆盖。期间该模型仍按现值计费,不会被误判为未定价。 */
    async releasePriceLock(id) {
      ledger.refresh()
      const locale = localeOf(ledger.config, ctx)
      if (!releaseOpenRouterLock(ledger, String(id))) {
        return { ok: false, message: tmsg(locale, 'priceLockUnknown', { id: String(id) }) }
      }
      ledger.scheduleWrite()
      return { ok: true, message: tmsg(locale, 'priceLockReleased', { id: String(id) }), state: await buildCurrentState() }
    },

    // The static catalog is only needed when restoring an unmounted model.
    async getPriceCatalog() {
      ledger.refresh()
      return buildPriceCatalog(ledger.config.prices?.currency === 'CNY' ? 'CNY' : 'USD')
    },

    async getRepricingHistory() {
      return Object.values(ledger.pricingHistory?.runs ?? {}).sort((a, b) => b.at - a.at)
    },

    async repriceModelHistory(confirmed, model) {
      if (typeof model !== 'string' || !model.length) throw new Error('Select a channel/model to recalculate')
      return service.repriceHistory(confirmed, model)
    },

    async repriceHistory(confirmed, model = '') {
      if (confirmed !== true) throw new Error('Explicit confirmation is required')
      if (typeof model !== 'string' || model.length > 2048 || /[\r\n]/.test(model)
        || (model && (model.indexOf(':') <= 0 || model.endsWith(':')))) throw new Error('Invalid channel/model')
      if (repricing) throw new Error('Historical recalculation is already running')
      repricing = true
      const at = Date.now(), en = localeOf(ledger.config, ctx) === 'en'
      try {
        ledger.refresh()
        if (model && !Object.values(ledger.days).some(day => Object.hasOwn(day.byProviderModel ?? {}, model))) throw new Error(en ? 'This channel/model has no retained history' : '此渠道模型没有保留的历史记录')
        const sessions = model ? new Set(Object.values(ledger.days).flatMap(day => (day.sessions ?? [])
          .filter(row => Object.hasOwn(row.byProviderModel ?? {}, model)).map(row => row.id))) : null
        const backup = `${ledger.path}.before-reprice-${at}.json`
        fs.writeFileSync(backup, JSON.stringify(ledger.snapshot()), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
        const stats = await recomputeLedgerPricingBasis(ledger, join(resolveDshHome(), 'sessions'), undefined, sessions, true, model, sessionSource)
        ledger.pricingHistory.runs[String(at)] = { at, before: stats.before, after: stats.after, days: stats.recostedDays, sessions: stats.recostedSessions, skipped: stats.skippedSessions, skippedDetails: stats.skippedDetails,
          ...(model ? { model, beforeCny: stats.beforeCny, afterCny: stats.afterCny, beforeEur: stats.beforeEur, afterEur: stats.afterEur } : {}) }
        ledger.scheduleWrite()
        ledger.flush()
        if (ledger.pendingWrite) throw new Error(en ? 'Could not save recalculation; original ledger backup retained.' : '重算结果未能写入，已保留原账本备份。')
        schedulePlanHourRepair()
        const restartNotice = diskPackageVersionNotice(en)
        return { ok: true, message: (en
          ? `${model ? model + ': ' : ''}Recalculated ${stats.recostedSessions} session/day records; ${stats.skippedSessions} unchanged.${stats.skippedSessions ? ' See details in recalculation records.' : ''}`
          : `${model ? model + '：' : ''}已重算 ${stats.recostedSessions} 条会话日期记录，${stats.skippedSessions} 条保留原金额。${stats.skippedSessions ? '差异见重算记录。' : ''}`) + restartNotice, state: await build(false, true) }
      } finally { repricing = false }
    },

    async refreshBalance() {
      const locale = localeOf(ledger.config, ctx)
      if (balanceConfig().display === 'off') {
        return { ok: false, message: tmsg(locale, 'balanceDisplayOff') }
      }
      await ensureAllBalances(true)
      const state = await buildCurrentState()
      const value = state.balance
      return {
        ok: value.status === 'ok',
        message: value.status === 'ok' ? tmsg(locale, 'balanceRefreshed') : tmsg(locale, 'balanceQueryFailed', { message: value.message }),
        state,
      }
    },

    async refreshCustomBalance(index = null) {
      const locale = localeOf(ledger.config, ctx)
      const entries = customBalanceConfigs()
      // index 指定:单条强刷(多配置形态设置页/侧边栏逐条刷新按钮);缺省:全量。
      const idx = Number.isInteger(index) && index >= 0 && index < 8 ? index : null
      const entry = idx !== null ? entries[idx] : entries.find(e => e?.enabled === true && e.display !== 'off')
      if (entry === undefined || entry === null || entry.enabled !== true) {
        return { ok: false, message: tmsg(locale, 'customBalanceDisabled') }
      }
      if (entry.display === 'off') {
        return { ok: false, message: tmsg(locale, 'customBalanceDisplayOff') }
      }
      await ensureCustomBalance(true, idx)
      const value = idx !== null ? (customBalanceCaches[idx]?.value ?? emptyCustomBalance()) : customBalanceMirror()
      return {
        ok: value.status === 'ok',
        message: value.status === 'ok' ? tmsg(locale, 'customBalanceRefreshed')
          : value.status === 'off' && value.message ? value.message
            : tmsg(locale, 'customBalanceQueryFailed', { message: value.message }),
        state: await buildCurrentState(),
      }
    },

    async loginCustomBalance(index = null) {
      const locale = localeOf(ledger.config, ctx)
      const entries = customBalanceConfigs()
      const idx = Number.isInteger(index) && index >= 0 && index < 8 ? index : null
      const target = idx !== null ? idx : entries.findIndex(e => e?.enabled === true && e.display !== 'off')
      const entry = target === -1 ? null : entries[target]
      if (entry === null || entry === undefined || entry.enabled !== true) {
        return { ok: false, message: tmsg(locale, 'customBalanceDisabled') }
      }
      if (entry.display === 'off') {
        return { ok: false, message: tmsg(locale, 'customBalanceDisplayOff') }
      }
      // 登录前先确认这条配置真的能登录:手填 relogin 或命中内置站点模板。
      // 不满足时直接说明,而不是等 acquire 里抛一个内部错误。
      try {
        const url = resolveCustomBalanceUrl(entry.request?.url ?? '', ctx)
        if (!resolveRelogin(entry, url, locale)) return { ok: false, message: tmsg(locale, 'customBalanceLoginUnavailable') }
        await loginReloginSession(ctx, entry, url, { locale })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { ok: false, message: tmsg(locale, 'customBalanceLoginFailed', { message }), state: await buildCurrentState() }
      }
      // 会话已写回凭据库;作废该变量的缓存后强刷这一条,让卡片立刻显示新余额。
      for (const name of [...reloginCredentialVars(entry), ...customBalanceCredentialVars(entry)]) {
        invalidateCustomBalanceCachesForVar(name)
      }
      await ensureCustomBalance(true, target)
      const value = customBalanceCaches[target]?.value ?? emptyCustomBalance()
      return {
        ok: value.status === 'ok',
        message: value.status === 'ok' ? tmsg(locale, 'customBalanceRefreshed')
          : tmsg(locale, 'customBalanceQueryFailed', { message: value.message }),
        state: await buildCurrentState(),
      }
    },

    async refreshGoQuota() {
      const locale = localeOf(ledger.config, ctx)
      if (goQuotaConfig().enabled !== true) {
        return { ok: false, message: tmsg(locale, 'goQuotaDisabled') }
      }
      if (quotaDisplayOff(goQuotaConfig())) {
        return { ok: false, message: tmsg(locale, 'goQuotaDisplayOff') }
      }
      await ensureGoQuota(true)
      const value = goQuotaCache.value
      return {
        ok: value.status === 'ok',
        message: value.status === 'ok' ? tmsg(locale, 'goQuotaRefreshed')
          : value.status === 'off' && value.message ? value.message
            : tmsg(locale, 'goQuotaQueryFailed', { message: value.message }),
        state: await buildCurrentState(),
      }
    },

    async refreshGatewayQuota(sourceId = null) {
      const locale = localeOf(ledger.config, ctx)
      const sources = gatewaySourceConfigs()
      const id = typeof sourceId === 'string' && sourceId.trim() !== '' ? sourceId.trim() : null
      if (id !== null && !sources.some(source => source.id === id)) {
        return { ok: false, message: tmsg(locale, 'gatewayQuotaUnknownSource', { source: id }) }
      }
      const selected = id === null ? sources.filter(source => source.type !== 'subscriptions') : sources.filter(source => source.id === id)
      if (selected.length === 0) return { ok: false, message: tmsg(locale, 'gatewayQuotaNoSource') }
      await ensureGatewayQuotas(true, id)
      const values = gatewayQuotaSnapshots()
      const selectedIds = new Set(selected.map(source => source.id))
      const selectedValues = values.filter(value => selectedIds.has(value.id))
      const ok = selectedValues.length > 0 && selectedValues.every(value => value.status === 'ok' || value.status === 'partial')
      return {
        ok,
        message: ok ? tmsg(locale, 'gatewayQuotaRefreshed')
          : tmsg(locale, 'gatewayQuotaRefreshFailed', { message: selectedValues.map(value => value.message).filter(Boolean).join(locale === 'zh' ? ';' : '; ') }),
        state: await buildCurrentState(),
      }
    },

    async superGrokAuth(request) {
      return superGrok.rpc(request)
    },

    async refreshCodingPlan(provider) {
      await restoreLegacyPlanDisplays()
      const [id, accountId, unexpected] = (typeof provider === 'string' ? provider : '').split('@')
      if (id === 'scnet') ledger.refresh()
      if (id === 'modelgo') {
        ledger.refresh()
        syncModelGoCache()
      }
      if (id === 'opendesign') {
        ledger.refresh()
        syncOpenDesignCache()
      }
      const locale = localeOf(ledger.config, ctx)
      const pooled = accountId && ['trae', 'workbuddy'].includes(id) && codingPlanConfigOf(id).showAccountQuotas
        && poolAccounts(id, codingPlanCaches[id]?.value ?? {}).some(row => row.accountId === accountId)
      if (!(CODING_PLAN_PROVIDER_IDS.includes(id) || id === 'go' && accountId !== undefined) || unexpected !== undefined || accountId !== undefined && !pooled && !extraAccountIds(id).includes(accountId)) {
        return { ok: false, message: tmsg(locale, 'codingPlanUnknown', { provider: id }) }
      }
      const label = id === 'go' ? 'OpenCode Go' : CODING_PLAN_PROVIDERS[id].label
      const config = extraPlanConfig(id)
      if (config.enabled !== true) {
        return { ok: false, message: tmsg(locale, 'codingPlanDisabled', { provider: label }) }
      }
      if (quotaDisplayOff(config)) {
        return { ok: false, message: tmsg(locale, 'codingPlanDisplayOff', { provider: label }) }
      }
      if (id === 'scnet') await ensureCodingPlan(id, true, accountId !== undefined)
      else if (accountId !== undefined && !pooled) await ensureExtraPlan(id, accountId, true)
      else await ensureCodingPlan(id, true)
      const cache = accountId === undefined || pooled ? codingPlanCaches[id]
        : id === 'scnet' ? { value: codingPlanCaches.scnet?.value.accountQuotas?.find(row => row.accountId === accountId) }
          : extraPlanCaches.get(id + '@' + accountId)
      const value = cache?.value ?? emptyCodingPlan()
      if (cache?.degradedMessage) {
        return {
          ok: false,
          message: tmsg(locale, 'codingPlanQueryFailed', { provider: label, message: cache.degradedMessage }),
          state: await buildCurrentState(),
        }
      }
      return {
        ok: value.status === 'ok',
        message: value.status === 'ok' ? value.message || tmsg(locale, 'codingPlanRefreshed', { provider: label })
          : value.status === 'off' && value.message ? value.message
            : tmsg(locale, 'codingPlanQueryFailed', { provider: label, message: value.message }),
        state: await buildCurrentState(),
      }
    },

    async deepseekProjects() {
      if (!active) return { status: 'local' }
      const first = Object.keys(ledger.days).filter(date => /^\d{4}-\d\d-\d\d$/.test(date)).sort()[0]
      const result = await projects.read(first)
      return active ? result : { status: 'local' }
    },

    async scnetConsole(action) {
      const locale = localeOf(ledger.config, ctx)
      if (!active || !['login', 'status', 'cancel', 'disconnect'].includes(action)) {
        return { ok: false, message: tmsg(locale, 'codingPlanLoginNotSupported') }
      }
      ledger.refresh()
      const cfg = codingPlanConfigOf('scnet')
      if (action === 'login' && (!cfg.enabled || quotaDisplayOff(cfg))) {
        return { ok: false, message: tmsg(locale, 'codingPlanDisabled', { provider: 'SCNet' }) }
      }
      if (action === 'status' && scnetWeb.isBusy()) return { ok: true, message: '' }
      await scnetWeb.action(action)
      resetQueryCache('codingPlans.scnet')
      await ensureCodingPlan('scnet', false, true)
      const message = codingPlanCaches.scnet?.degradedMessage ?? ''
      return { ok: !message, message, state: await buildCurrentState() }
    },
    async loginCodingPlan(provider) {
      const locale = localeOf(ledger.config, ctx)
      const id = typeof provider === 'string' ? provider : ''
      const config = codingPlanConfigOf(id)
      if (id !== 'qwen' || config.quotaSource !== 'bailian') {
        return { ok: false, message: tmsg(locale, 'codingPlanLoginNotSupported') }
      }
      if (config.enabled !== true) {
        return { ok: false, message: tmsg(locale, 'codingPlanDisabled', { provider: CODING_PLAN_PROVIDERS[id].label }) }
      }
      if (quotaDisplayOff(config)) {
        return { ok: false, message: tmsg(locale, 'codingPlanDisplayOff', { provider: CODING_PLAN_PROVIDERS[id].label }) }
      }
      if (!active) return { ok: false, message: tmsg(locale, 'codingPlanLoginCancelled') }
      const fingerprint = qwenFingerprint()
      if (qwenLogin?.fingerprint === fingerprint && !qwenLogin.controller.signal.aborted) return qwenLogin.promise
      qwenLogin?.controller.abort()
      const job = { fingerprint, controller: new AbortController(), loggingIn: true }
      qwenLogin = job
      const current = () => active && qwenLogin === job && !job.controller.signal.aborted && qwenFingerprint() === fingerprint
      // No background quota query should race the explicit login.
      const cache = codingPlanCaches.qwen
      cache?.controller?.abort()
      job.promise = (async () => {
        await cache?.inFlight
        job.controller.signal.throwIfAborted()
        await loginBailianCli(locale, { signal: job.controller.signal })
        if (!current()) throw new Error('cancelled')
        job.loggingIn = false
        await ensureQwenPlan(true)
        if (!current()) throw new Error('cancelled')
        const value = codingPlanCaches.qwen?.value ?? emptyCodingPlan()
        if (value.loginRequired) return { ok: false, message: value.message, state: await buildCurrentState() }
        return { ok: true, message: tmsg(locale, value.status === 'ok' ? 'codingPlanLoginSuccess' : 'codingPlanLoginQuotaFailed', { message: value.message }), state: await buildCurrentState() }
      })().catch(async error => ({
        ok: false,
        message: !current() ? tmsg(locale, 'codingPlanLoginCancelled')
          : ['missing', 'auth', 'loginFailed', 'loginTimeout', 'loginInvalid', 'loginBrowser', 'loginConfig'].includes(error.code) ? error.message : tmsg(locale, 'codingPlanLoginFailed'),
        ...(active ? { state: await buildCurrentState() } : {}),
      })).finally(() => { if (qwenLogin === job) qwenLogin = null })
      return job.promise
    },

    /**
     * OpenDesign 一键获取额度凭据(设备码授权)。
     *
     * 与千问「登录按钮」同款结构(job / current 守卫 / 先让后台查询 / 成功后强刷),
     * 执行体换成官方设备码流程:
     *  1. POST /api/v1/cli/device-authorizations 取得 deviceId + userCode + 授权页;
     *  2. 打开授权页,用户批准后轮询 .../token;
     *  3. 把 controlKey 写入发起授权的账号槽位。只有默认账号会回填共享工作区 ID。
     *     命名账号在刷新额度时通过 workspaces/current 读取自己的活动工作区。
     *  4. 立刻强制查询一次额度,一次点击即可看到 5h/7d 窗口。
     * 返回值刻意不含授权链接/验证码,只经 ctx.logger 记录为宿主日志。
     * @returns 查询结果与最新快照。
     */
    async loginOpenDesign() {
      const locale = localeOf(ledger.config, ctx)
      const config = codingPlanConfigOf('opendesign')
      if (config.enabled !== true) {
        return { ok: false, message: tmsg(locale, 'codingPlanDisabled', { provider: CODING_PLAN_PROVIDERS.opendesign.label }) }
      }
      if (quotaDisplayOff(config)) {
        return { ok: false, message: tmsg(locale, 'codingPlanDisplayOff', { provider: CODING_PLAN_PROVIDERS.opendesign.label }) }
      }
      const credentials = ctx?.get?.('credentials')
      if (credentials === undefined) {
        return { ok: false, message: tmsg(locale, 'credentialStoreUnavailable') }
      }
      if (!active) return { ok: false, message: tmsg(locale, 'openDesignLoginCancelled') }
      const target = queryAccountTarget(ledger.config, 'codingPlans.opendesign', secretRefOf)
      if (target === null) return { ok: false, message: tmsg(locale, 'openDesignLoginFailed') }
      // 授权始终属于发起时的账号和工作区设置，包括其他宿主刷新进来的变更。
      const loginSettings = () => {
        const entry = ledger.config?.codingPlans?.opendesign ?? {}
        return [entry.enabled === true, entry.display ?? 'settings', entry.showInComposer === true, entry.refreshMinutes ?? 15,
          queryAccountTarget(ledger.config, 'codingPlans.opendesign', secretRefOf)?.ref, entry.workspaceId ?? '']
      }
      const fingerprint = JSON.stringify([loginSettings(), locale])
      if (openDesignLogin?.fingerprint === fingerprint && !openDesignLogin.controller.signal.aborted) return openDesignLogin.promise
      openDesignLogin?.controller.abort()
      // job 只承载「这次授权属于哪份配置」与取消信号:配置变了或插件卸载即作废。
      const job = { fingerprint, credentialRef: target.ref, controller: new AbortController() }
      openDesignLogin = job
      const current = () => {
        if (!active || openDesignLogin !== job || job.controller.signal.aborted) return false
        ledger.refresh()
        return JSON.stringify([loginSettings(), localeOf(ledger.config, ctx)]) === job.fingerprint
      }
      // 登录与后台额度查询打同一批端点,先让位。
      codingPlanCaches.opendesign?.controller?.abort()
      job.promise = (async () => {
        await codingPlanCaches.opendesign?.inFlight
        job.controller.signal.throwIfAborted()
        if (!current()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
        const device = await startOpenDesignDeviceAuthorization(locale, { signal: job.controller.signal })
        if (!current()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
        // 授权页只写入宿主日志:一次性材料不进快照、不进历史记录。
        ctx.logger?.info?.(`[cost-meter] OpenDesign device authorization: ${device.url} code ${device.userCode}`)
        openAuthorizationPage(device.url)
        const approved = await waitOpenDesignDeviceAuthorization(device, locale, { signal: job.controller.signal })
        job.controller.signal.throwIfAborted()
        if (!current()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
        // 先落一次性的控制面密钥:设备码批准只能消费一次,不能因为后面的工作区读取失败而报废。
        // 命名账号(selectedQueryAccount ≠ default)写入该账号自己的槽位,与解析器同源;
        // 目标解析为 null 说明该账号已不存在,此时宁可失败也不能覆盖默认账号的凭据。
        await writeCredential(target.ref, async () => {
          if (!current()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
          await credentials.set(credentialRef(target.ref), approved.controlKey)
        })
        // 工作区 ID 只是补充信息:读不到就沿用配置里已有的值(可为空,由查询端读取当前工作区)。
        let workspaceNote = ''
        // Named accounts discover their own workspace once during the quota query below.
        if (target.id === 'default') {
          try {
            const workspaceId = await resolveOpenDesignWorkspace(approved.controlKey, locale, { signal: job.controller.signal })
            if (!current()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
            if (ledger.config?.codingPlans?.opendesign?.workspaceId !== workspaceId) {
              const { config: next, errors } = applyConfigPatch(ledger.config, { codingPlans: { opendesign: { workspaceId } } })
              if (errors.length === 0) {
                ledger.config = next
                job.fingerprint = JSON.stringify([loginSettings(), localeOf(ledger.config, ctx)])
                ledger.scheduleWrite()
              }
            }
          } catch (error) {
            job.controller.signal.throwIfAborted()
            if (!current()) throw error
            workspaceNote = tmsg(locale, 'openDesignLoginWorkspaceFailed')
            ctx.logger?.warn?.(`[cost-meter] OpenDesign workspace lookup failed after approval: ${String(error?.message ?? error)}`)
          }
        }
        // 登录自己刚写了凭据与工作区,失效缓存时不能顺手取消自己(keepLogin)。
        if (!current()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
        resetQueryCache('codingPlans.opendesign', { keepLogin: true })
        await ensureCodingPlan('opendesign', true)
        if (!current()) throw Object.assign(new Error('cancelled'), { code: 'cancelled' })
        const value = codingPlanCaches.opendesign?.value ?? emptyCodingPlan()
        return {
          ok: true,
          // 授权与凭据都已落地;工作区读取失败只是附注,不改变成功语义。
          message: (value.status === 'ok' ? tmsg(locale, 'openDesignLoginSuccess') : tmsg(locale, 'openDesignLoginQuotaFailed', { message: value.message }))
            + (workspaceNote.length > 0 ? ' ' + workspaceNote : ''),
          state: await buildCurrentState(),
        }
      })().catch(async error => ({
        ok: false,
        message: !active || !current() ? tmsg(locale, 'openDesignLoginCancelled')
          : error?.opendesignLogin === true && typeof error.message === 'string' ? error.message
            : tmsg(locale, 'openDesignLoginFailed'),
        ...(active ? { state: await buildCurrentState() } : {}),
      })).finally(() => { if (openDesignLogin === job) openDesignLogin = null })
      return job.promise
    },

    /**
     * 写入一枚密钥到 DSH 凭据库(v1.6.8)。
     * 密钥不再经 updateConfig 传递——config 中的密钥字段只留空占位(且已不落盘),
     * 值一律存进宿主凭据库;UI 只拿得到 describe() 的「是否已配置」,拿不到值本身。
     * v1.7.6(issue #86)新增 customVar:<NAME> 目标:自定义余额请求头 {{VAR}} 占位符
     * 的同名密钥也走这同一入口写入(如 customVar:OPENAI_API_KEY),与 Models 页共享
     * 同一变量名即共用同一把密钥。
     * @param target - 'balance' | 'goQuota' | 'codingPlans.<id>' | 'codingPlans.volcengine.ak' | 'codingPlans.volcengine.sk' | 'customVar:VAR_NAME'
     * @param value - 密钥明文(非空)。
     */
    async setCredential(target, value) {
      const locale = localeOf(ledger.config, ctx)
      const key = typeof target === 'string' ? target : ''
      const customVar = parseCustomVarTarget(key)
      const account = customVar === null ? queryAccountTarget(ledger.config, key, secretRefOf) : null
      const ref = customVar ?? account?.ref ?? null
      if (ref === null) {
        return { ok: false, message: tmsg(locale, 'credentialUnknownTarget', { target: String(target ?? '') }) }
      }
      if (customVar !== null && customVarErrorOf(customVar, locale) !== null) {
        return { ok: false, message: customVarErrorOf(customVar, locale) }
      }
      if (typeof value !== 'string' || value.trim().length === 0) {
        return { ok: false, message: tmsg(locale, 'credentialEmpty') }
      }
      if (account?.source === 'codingPlans.tokenplus') {
        value = normalizeTokenPlusCookie(value)
        if (!value) return { ok: false, message: tmsg(locale, 'tokenPlusCookieInvalid') }
      }
      if (account?.source === 'codingPlans.modelgo' && !validModelGoToken(value)) {
        return { ok: false, message: tmsg(locale, 'modelGoTokenInvalid') }
      }
      const credentials = ctx?.get?.('credentials')
      if (credentials === undefined) {
        return { ok: false, message: tmsg(locale, 'credentialStoreUnavailable') }
      }
      try {
        if (openDesignLogin?.credentialRef === ref) openDesignLogin.controller.abort()
        if (account?.source === 'codingPlans.commandcode') {
          const status = await commandCodeAuth.replace(account.id, value.trim())
          if (status !== 'ok') return { ok: false, message: 'CommandCode · ' + status }
        } else {
          await writeCredential(ref, () => credentials.set(credentialRef(ref), value.trim()))
        }
      } catch {
        // A credential provider can include the supplied secret in its error.
        if (account?.source === 'goQuota') return { ok: false, message: tmsg(locale, 'goQuotaStoreError') }
        return { ok: false, message: tmsg(locale, 'credentialWriteFailed') }
      }
      // 写入成功后清掉 config 中可能残留的旧明文(迁移 pending / 旧版本遗留),立即落盘。
      if (account?.id === 'default' && readSecret(ledger.config, account.base).length > 0) {
        ledger.config = writeSecret(ledger.config, account.base, '')
        ledger.scheduleWrite()
      }
      // customVar 写入后作废该变量下所有自定义余额快照缓存:条目请求头引用此变量
      // 的下一次刷新才会真正带上新密钥(否则 15 分钟内仍展示旧值/旧错误)。
      if (customVar !== null) {
        invalidateCustomBalanceCachesForVar(customVar)
        for (const source of gatewaySourceConfigs()) if (managementKeyVarOf(source) === customVar) { gatewayQuotaCaches[source.id]?.controller?.abort(); delete gatewayQuotaCaches[source.id] }
      }
      else if (account.id === selectedQueryAccount(ledger.config, account.source)) {
        resetAccountCache(account.source, { keepLogin: account.source === 'codingPlans.opendesign' })
        if (account.source === 'codingPlans.zai') void ensureCodingPlan('zai').catch(() => {})
        if (account.source === 'codingPlans.modelgo') await ensureCodingPlan('modelgo')
      }
      if (account && (account.source === 'goQuota' || account.source.startsWith('codingPlans.')) && account.id !== selectedQueryAccount(ledger.config, account.source)) {
        discardExtraAccount(account.source, account.id)
      }
      if (account?.source === 'balance') balanceAccounts.reset()
      if (account?.source === 'balance' && account.id === selectedQueryAccount(ledger.config, 'balance')) {
        ledger.balanceRef = null
        reconcileNotice = { ok: true, message: '' }
        ledger.scheduleWrite()
      }
      return {
        ok: true,
        message: tmsg(locale, 'credentialSaved'),
        state: await buildCurrentState(),
      }
    },

    /**
     * 从 DSH 凭据库移除一枚密钥(v1.6.8)。
     * 同时清空 config 中的遗留明文(若存在),避免「清了凭据库、账本里还有一份」。
     * @param target - 同 setCredential。
     */
    async clearCredential(target) {
      const locale = localeOf(ledger.config, ctx)
      const key = typeof target === 'string' ? target : ''
      const customVar = parseCustomVarTarget(key)
      const account = customVar === null ? queryAccountTarget(ledger.config, key, secretRefOf) : null
      const ref = customVar ?? account?.ref ?? null
      if (ref === null) {
        return { ok: false, message: tmsg(locale, 'credentialUnknownTarget', { target: String(target ?? '') }) }
      }
      if (customVar !== null && customVarErrorOf(customVar, locale) !== null) {
        return { ok: false, message: customVarErrorOf(customVar, locale) }
      }
      const credentials = ctx?.get?.('credentials')
      if (credentials === undefined) {
        return { ok: false, message: tmsg(locale, 'credentialStoreUnavailable') }
      }
      try {
        if (openDesignLogin?.credentialRef === ref) openDesignLogin.controller.abort()
        if (account?.source === 'codingPlans.commandcode') commandCodeAuth.forget(account.id)
        await writeCredential(ref, () => credentials.unset(credentialRef(ref)))
      } catch {
        // A credential provider can include the supplied secret in its error.
        if (account?.source === 'goQuota') return { ok: false, message: tmsg(locale, 'goQuotaStoreError') }
        return { ok: false, message: tmsg(locale, 'credentialClearFailed') }
      }
      if (account?.id === 'default' && readSecret(ledger.config, account.base).length > 0) {
        ledger.config = writeSecret(ledger.config, account.base, '')
        ledger.scheduleWrite()
      }
      if (customVar !== null) {
        invalidateCustomBalanceCachesForVar(customVar)
        for (const source of gatewaySourceConfigs()) if (managementKeyVarOf(source) === customVar) { gatewayQuotaCaches[source.id]?.controller?.abort(); delete gatewayQuotaCaches[source.id] }
      }
      else if (account.id === selectedQueryAccount(ledger.config, account.source)) resetAccountCache(account.source, { keepLogin: account.source === 'codingPlans.opendesign' })
      if (account && (account.source === 'goQuota' || account.source.startsWith('codingPlans.')) && account.id !== selectedQueryAccount(ledger.config, account.source)) {
        discardExtraAccount(account.source, account.id)
      }
      if (account?.source === 'balance') balanceAccounts.reset()
      if (account?.source === 'balance' && account.id === selectedQueryAccount(ledger.config, 'balance')) {
        ledger.balanceRef = null
        reconcileNotice = { ok: true, message: '' }
        ledger.scheduleWrite()
      }
      return {
        ok: true,
        message: tmsg(locale, 'credentialCleared'),
        state: await buildCurrentState(),
      }
    },

    getOpenRouterCatalog() { return openRouterCatalog.read() },

    async resolveBalancePricing(choice) {
      const locale = localeOf(ledger.config, ctx)
      const check = () => {
        ledger.refresh()
        syncBalanceSource()
        if (!active || !['USD', 'CNY'].includes(choice?.currency) || proposedPricing() !== choice.currency
          || choice.preference !== ledger.config.pricingCurrency || choice.pricesRev !== priceRevisionOf(ledger.config.prices)) {
          throw new Error(tmsg(locale, 'pricingChanged'))
        }
      }
      try {
        check()
        if (choice.sync === false) {
          ledger.migrations.push('keep-pricing-for-' + choice.currency)
          ledger.scheduleWrite()
          return { ok: true, message: '' }
        }
        if (choice.sync !== true) throw new Error(tmsg(locale, 'pricingChanged'))
        // This action authorizes only the advertised currency. Never apply the
        // other language's fallback or save the preference before validation.
        const parsed = parsePricingHtml(await fetchPricingHtml(locale, choice.currency))
        check()
        if (parsed.currency !== choice.currency) throw new Error(tmsg(locale, 'pricingWrongCurrency'))
        saveOfficialPrices(parsed, locale, choice.currency)
        return { ok: true, message: tmsg(locale, 'pricesSynced', { ids: Object.keys(parsed.models).join(', ') }) }
      } catch (error) {
        return { ok: false, message: tmsg(locale, 'priceSyncFailed', { error: error.message }) }
      }
    },

    async fetchPrices() {
      ledger.refresh()
      decideInitialPricing(ledger, undefined, { manual: true })
      const locale = localeOf(ledger.config, ctx)
      try {
        // 官方价格币种(issue #47):CNY 抓中文官方页(人民币价)、USD 抓英文页;
        // 目标页失败(网络错误 / CDN 缓存旧版结构)时回退另一语言页并在结果中注明。
        const wanted = ledger.config.pricingCurrency === 'CNY' ? 'CNY' : 'USD'
        const revision = priceRevisionOf(ledger.config.prices)
        let parsed
        let fallbackError = null
        try {
          parsed = parsePricingHtml(await fetchPricingHtml(locale, wanted))
        } catch (error) {
          fallbackError = error
          parsed = parsePricingHtml(await fetchPricingHtml(locale, wanted === 'CNY' ? 'USD' : 'CNY'))
        }
        ledger.refresh()
        if (!active || wanted !== ledger.config.pricingCurrency || revision !== priceRevisionOf(ledger.config.prices)) {
          throw new Error(tmsg(locale, 'pricingChanged'))
        }
        saveOfficialPrices(parsed, locale)
        const ids = Object.keys(parsed.models)
        const joined = ids.join(locale === 'zh' ? '、' : ', ')
        const baseMessage = fallbackError === null
          ? tmsg(locale, 'pricesSynced', { ids: joined })
          : tmsg(locale, 'pricesSyncedFallback', { error: fallbackError instanceof Error ? fallbackError.message : String(fallbackError), ids: joined })
        // OpenRouter 附加腿(Phase2):官方页不管成败都尝试刷新,不翻转 ok。
        const orNote = await additionalPriceRefreshNote(openRouterPrices, openDesignPrices, locale)
        const parts = [baseMessage, orNote]
        return {
          ok: true,
          message: parts.join('。'),
          state: await build(false),
        }
      } catch (error) {
        const detail = error?.code === 'ERR_NO_MODELS'
          ? tmsg(locale, 'noModelsParsed')
          : (error instanceof Error ? error.message : String(error))
        // 官方页失败也不放弃 OpenRouter 腿:两路独立源,备注如实说明。
        const orNote = await additionalPriceRefreshNote(openRouterPrices, openDesignPrices, locale)
        return {
          ok: false,
          message: `${tmsg(locale, 'priceSyncFailed', { error: detail })}。${orNote}`,
          state: await build(false),
        }
      }
    },

    async resetHistory() {
      // 清空全部历史:除 days 外,Plan 百分比采样/小时桶与余额对账基准一并
      // 重置,否则残留样本仍会推算出 planStats、对账基准继续引用旧日合计,
      // 与「清空全部历史」语义不一致。
      ledger.resetHistory()
      return build(false)
    },

    // 导入安装前历史(issue #27):回放宿主全部会话日志,为账本缺失的日期
    // 重建费用条目，并核对安装当天跨越首次计费的会话。
    async importLegacyHistory() {
      const locale = localeOf(ledger.config, ctx)
      try {
        const stats = await importLegacyHistory(ledger, join(resolveDshHome(), 'sessions'), sessionSource)
        if (stats.days || stats.sessions || stats.repaired || stats.restored) schedulePlanHourRepair()
        // 空结果要区分「SQLite 后端扫描 0 条(可能尚未持久化/数据库未就绪)」与
        // 「确实没有安装前历史」,避免 JSONL 文案误导 better-session 用户。
        const backendIsRdb = !isJsonlSessionBackend(sessionSource)
        const messages = []
        if (stats.days || stats.sessions) messages.push(tmsg(locale, 'legacyImportDone', stats))
        if (stats.repaired || stats.times) messages.push(tmsg(locale, 'legacyImportRepair', stats))
        if (stats.restored) messages.push(tmsg(locale, 'legacyInstallDay', stats))
        if (stats.skipped) messages.push(tmsg(locale, 'legacyImportSkipped', stats))
        if (!messages.length) messages.push(tmsg(locale, backendIsRdb ? 'legacyImportNoneRdb' : 'legacyImportNone', stats))
        const message = messages.join(' ')
        return {
          ok: true,
          message,
          state: await build(false),
        }
      } catch (error) {
        return {
          ok: false,
          message: tmsg(locale, 'legacyImportFailed', { message: error instanceof Error ? error.message : String(error) }),
        }
      }
    },

    // 按需读取某一天的完整记录(含会话明细;issue #22):history() 输出为轻量副本
    // 不含会话,历史各天的会话明细由本 RPC 展开时才拉取,避免 state 膨胀。
    async getDaySessions(date) {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error('invalid date')
      }
      ledger.refresh()
      const day = ledger.days[date]
      return day === undefined ? zeroDay(date) : ledger.copyDay(day)
    },

    // 跨全部日期返回前 N 个会话(issue #22 按会话视角,不分日期)。
    // sort:cost(费用) | time(会话创建时间) | recent(实时顺序,即账本/侧边栏顺序);dir:asc | desc。
    getSessionCost: readOpenedSessionCost,
    async getTurnCost(sessionId, startSeq, endSeq, displayCurrency) {
      return getTurnCost(ledger, ctx, sessionId, startSeq, endSeq, displayCurrency)
    },
    async getTurnCostDetails(sessionId, startSeq, endSeq, displayCurrency) {
      return getTurnCost(ledger, ctx, sessionId, startSeq, endSeq, displayCurrency, true)
    },
    async getSessionListCosts(query) { ledger.refresh(); return getSessionListCosts(ledger, ctx, query) },
    async getBillingStatistics(query) {
      ledger.refresh()
      return readBillingStatistics(currencyLedger(ledger, query?.displayCurrency), ctx, query)
    },
    async getSessionBilling(query) { ledger.refresh(); warmSessionStatistics(ledger, query?.sessionId); return getSessionBilling(currencyLedger(ledger, query?.displayCurrency), ctx, query) },
    async getBillingExport(query) { return billingExporter.get(query) },
    async getTurnInspection(query) { return getTurnInspection(ctx, query) },
    async getCallInspection(query) { return getCallInspection(ctx, query) },
    async getSessionTrajectory(query) { ledger.refresh(); warmSessionStatistics(ledger, query?.sessionId); return getSessionTrajectory(currencyLedger(ledger, query?.displayCurrency), ctx, query) },
    async getContextCosts(query) { return getContextCosts(ledger, ctx, query) },
    async getContextIntegration() { return getContextIntegration(ctx) },
    async getTopSessions(limit, sort = 'cost', dir = 'desc') {
      ledger.refresh()
      const n = Math.max(1, Math.min(500, Math.floor(Number(limit)) || 100))
      const sortKey = sort === 'time' || sort === 'recent' ? sort : 'cost'
      const asc = dir === 'asc'
      const view = await sessionCostView(ledger, ctx, null)
      const all = conversationRows(view.days, view.headers, ledger.config.includeSubagentCost, view.roomOwners, ledger.config, undefined, ctx)
      const cost = row => ledger.config.showTotalWithPlan ? row.cost : row.apiCost
      const direction = asc ? 1 : -1
      if (sortKey === 'cost') all.sort((a, b) => direction * (cost(a) - cost(b)))
      else if (sortKey === 'time') all.sort((a, b) => direction * ((a.at ?? (asc ? Infinity : 0)) - (b.at ?? (asc ? Infinity : 0))))
      else all.sort((a, b) => direction * (a.recent - b.recent))
      for (const row of all) delete row.recent
      return { sessions: await refreshSessionTitles(all.slice(0, n), ctx, view.headers) }
    },
  }
  // Host-only functions are absent from the Typert manifest.
  Object.defineProperty(service, 'registerPriceCalculator', { value: spec => registerPriceCalculator(ledger, spec) })
  Object.defineProperty(service, 'typertRemote', {
    configurable: false,
    enumerable: false,
    writable: false,
    value: { service, serviceKey: 'costMeter', namespace: 'costMeter' },
  })
  // Pure ledger/session/analytics reads never consume localized cached quota errors.
  const NON_LOCALIZED_SERVICE_METHODS = new Set([
    'getQuotaSourceRecovery', 'billingStorage', 'getDaySessions', 'quotaModelAccess',
    'getSessionCost', 'getTurnCost', 'getTurnCostDetails', 'getSessionListCosts',
    'getBillingStatistics', 'getSessionBilling', 'getBillingExport',
    'getTurnInspection', 'getCallInspection', 'getSessionTrajectory',
    'getContextCosts', 'getContextIntegration', 'getTopSessions',
  ])
  for (const [name, method] of Object.entries(service)) {
    if (NON_LOCALIZED_SERVICE_METHODS.has(name)) continue
    service[name] = (...args) => { syncMessageLocale(); return method(...args) }
  }
  return service
}

// ── 插件主体 ───────────────────────────────────────────────────────────────

/** 存量密钥导入凭据库的迁移 id(记入账本 migrations,已完成的不再重跑)。 */
export const SECRET_MIGRATION_ID = 'secrets-to-credential-store-v1'

/**
 * 存量明文密钥导入 DSH 凭据库(v1.6.8)。
 *
 * v1.6.7 及更早把 API Key / AK-SK 明文存在 config 里,而 config 是整对象落盘 + 整对象
 * 下发前端的,于是密钥既写进 ledger.json 又抵达浏览器。本函数把遗留明文迁到凭据库后清空
 * config 字段,配合 store.js 的 stripSecrets 彻底切断明文落盘与下发两条路径。
 *
 * **为什么不放进 CONFIG_MIGRATIONS**:那套迁移是同步 apply(cfg)、拿不到宿主 ctx,
 * 而 credentials.set/describe 都是异步的。故仿照 runStartupImports,在 apply(ctx) 里
 * 跑一个带 ctx 的异步启动钩子。
 *
 * **绝不静默丢弃用户密钥**:逐目标三种结局——
 *   1. 凭据库/环境已有值(configured)→ 只清空遗留明文,不覆盖已有值;
 *   2. 可写(writable)→ set() 成功后清空;
 *   3. 不可写且未配置 → **原样保留明文**,记入 pending 供 UI 提示用户手动导出环境变量,
 *      下个启动周期再试(因此此时不写迁移完成标记)。
 * 第 3 种情况下 readSecret 的末位兜底仍生效,功能不中断。
 *
 * @param ctx - 宿主插件上下文(提供 credentials 服务)。
 * @param ledger - 已打开的账本。
 * @returns { imported, cleared, pending } 各目标的迁移结局。
 */
export async function runSecretMigration(ctx, ledger) {
  // 可选调用:测试替身与宿主降级路径下 ctx 可能不带 get / credentials。
  const credentials = ctx?.get?.('credentials')
  let config = ledger.config
  const imported = []
  const cleared = []
  const pending = []

  // 火山方舟历史配置可能把 "AKID:SK" 整体塞在 accessKeyId(或 apiKey)里:先拆成两个字段,
  // 否则会把 "AKID:SK" 原样写进 VOLC_ACCESSKEY,得到一把永远用不了的坏凭据。
  const volcAk = readSecret(config, 'codingPlans.volcengine.ak')
  const volcSk = readSecret(config, 'codingPlans.volcengine.sk')
  if (volcSk.length === 0 && volcAk.includes(':')) {
    const idx = volcAk.indexOf(':')
    const ak = volcAk.slice(0, idx).trim()
    const sk = volcAk.slice(idx + 1).trim()
    if (ak.length > 0 && sk.length > 0) {
      config = writeSecret(config, 'codingPlans.volcengine.ak', ak)
      config = writeSecret(config, 'codingPlans.volcengine.sk', sk)
    }
  }

  for (const target of SECRET_TARGETS) {
    const value = readSecret(config, target)
    if (value.length === 0) continue
    const ref = secretRefOf(target)
    if (ref === null) { pending.push(target); continue }
    if (credentials === undefined) { pending.push(target); continue }

    let info = { configured: false, writable: false }
    try {
      info = await credentials.describe(credentialRef(ref))
    } catch {
      // describe 不可用(宿主版本较旧):按不可写处理,保留明文而非冒险清空。
      pending.push(target)
      continue
    }

    if (info.configured === true) {
      // 凭据库或环境变量已经有了值:不覆盖,只清掉遗留明文。
      config = writeSecret(config, target, '')
      cleared.push(target)
      continue
    }
    if (info.writable !== true) {
      // 不可写(例如被只读源遮蔽)且当前未配置:保留明文,等用户手动处理。
      pending.push(target)
      continue
    }
    try {
      await credentials.set(credentialRef(ref), value)
      config = writeSecret(config, target, '')
      imported.push(target)
    } catch {
      // Credential backend diagnostics may echo the supplied value.
      console.warn(`[dsh-cost-meter] 密钥 ${target} 导入凭据库失败,已保留原值`)
      pending.push(target)
    }
  }

  ledger.config = config
  ledger.secretMigration = { ran: true, pending }

  // 只在**全部目标都处理干净**后才记完成标记;仍有 pending 时不记,下个启动周期重试。
  if (pending.length === 0) {
    if (!ledger.migrations.includes(SECRET_MIGRATION_ID)) ledger.migrations.push(SECRET_MIGRATION_ID)
    ledger.scheduleWrite()
  } else {
    // pending 存在时也要落盘(部分成功的清空需要持久化,避免下轮重复 set)。
    ledger.scheduleWrite()
  }

  if (imported.length > 0) {
    console.log(`[dsh-cost-meter] 存量密钥已导入凭据库:${imported.map(t => secretRefOf(t)).join('、')}`)
  }
  if (cleared.length > 0) {
    console.log(`[dsh-cost-meter] 以下密钥凭据库已有值,已清理遗留明文:${cleared.map(t => secretRefOf(t)).join('、')}`)
  }
  if (pending.length > 0) {
    console.warn(`[dsh-cost-meter] 以下密钥无法自动导入凭据库,请手动导出对应环境变量:${pending.map(t => secretRefOf(t) ?? t).join('、')}`)
  }
  return { imported, cleared, pending }
}

// ── 自定义余额请求头密钥治理(v1.7.6,issue #86) ─────────────────────────
//
// config.customBalances[].request.headers 可能带着明文 key(Bearer sk-… 或直接
// X-Api-Key: sk-…):v1.6.8 的密钥治理只覆盖 goQuota/codingPlans 专属字段,这些明文
// 会原样落盘 ledger.json 并随 getState 抵达浏览器。三件事堵住:
//   · store.js 的 stripSecrets / stripSecretPatch 置空疑似密钥头(落盘/下发/补丁);
//   · 本迁移把 config 首屏遗留的明文导入 DSH 凭据库,并把头值替换为
//     {{CUSTOM_BALANCE_KEY_xxx}} 占位符——名称由「该条目 host 的稳定哈希 + 头名」
//     派生(同一条目同一头每次重启得到同一个名,内存兜底丢不了;不同条目/头互不冲突);
//   · setCredential 新增 customVar:<NAME> 目标 + customVarStatus 下发,
//     UI 里就能对占位符 write-only 存取(与新用户直接写 {{OPENAI_API_KEY}} 互通)。

/** 自定义余额占位符名前缀。 */
const CUSTOM_BALANCE_VAR_PREFIX = 'CUSTOM_BALANCE_KEY_'

/** 派生稳定占位符名:host + 头名哈希取 12 位十六进制,防跨条目/跨头冲突。 */
function customBalanceVarNameOf(url, headerName) {
  const host = (() => { try { return new URL(url).host.toLowerCase() } catch { return String(url ?? '') } })()
  const hash = createHash('sha256').update(`${host}\n${headerName.toLowerCase()}`).digest('hex').slice(0, 12)
  const suffix = headerName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'KEY'
  return `${CUSTOM_BALANCE_VAR_PREFIX}${suffix}_${hash}`
}

/** customVar:<NAME> 目标名合法性:大写字母/数字/下划线,且不与插件内置密钥名冲突。 */
function validateCustomVarTarget(name) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return 'illegal'
  if (name.startsWith(CUSTOM_BALANCE_VAR_PREFIX)) return 'reserved'
  if (reservedCredentialNames.has(name) || /^DSH_COST_METER_(ACCOUNT|MODEL)_/.test(name)) return 'reserved'
  return 'ok'
}

/**
 * 解析 customVar:<NAME> 形式的密钥目标(v1.7.6);非该前缀返回 null。
 * @param {unknown} target
 * @returns {string | null} 合法变量名,或 null(非 customVar 目标)。
 */
export function parseCustomVarTarget(target) {
  if (typeof target !== 'string' || !target.startsWith('customVar:')) return null
  const name = target.slice('customVar:'.length).trim()
  if (name.length === 0) return ''
  return name
}

/**
 * customVar 变量名的错误文案;合法返回 null。
 * @param {string} name
 * @param {string} locale
 */
export function customVarErrorOf(name, locale) {
  const verdict = validateCustomVarTarget(name)
  if (verdict === 'ok') return null
  if (verdict === 'illegal') return tmsg(locale, 'customVarIllegalName', { name })
  return tmsg(locale, 'customVarReserved', { name })
}

const reservedCredentialNames = new Set(SECRET_TARGETS.map(secretRefOf))

/** customBalances 数组条目的纯函数变换(不改原数组,无变化返回原引用)。 */
function mapCustomBalanceEntries(config, transform) {
  const entries = config?.customBalances
  if (!Array.isArray(entries)) return config
  let changed = false
  const next = entries.map((entry, entryIndex) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry
    const out = transform(entry, entryIndex)
    if (out !== entry) changed = true
    return out
  })
  if (!changed) return config
  return { ...config, customBalances: next }
}

/**
 * 扫描 config.customBalances 请求头里的疑似明文密钥,给出迁移待办清单。
 * @param {Record<string, unknown>} config
 * @returns {Array<{ entryIndex: number, headerName: string, value: string, varName: string }>}
 */
function collectCustomBalanceHeaderSecrets(config) {
  const out = []
  const entries = Array.isArray(config?.customBalances) ? config.customBalances : []
  const seenVars = new Map()
  entries.forEach((entry, entryIndex) => {
    const headers = entry?.request?.headers
    if (headers === null || typeof headers !== 'object' || Array.isArray(headers)) return
    for (const [name, value] of Object.entries(headers)) {
      if (!looksLikeSecretHeaderValue(name, value)) continue
      const varName = customBalanceVarNameOf(entry?.request?.url, name)
      // 同 host 同头名的多值(理论上不该有)只取首个,避免同变量名互相顶掉。
      if (seenVars.has(varName) && seenVars.get(varName) !== String(value)) continue
      seenVars.set(varName, String(value))
      out.push({ entryIndex, headerName: name, value: String(value), varName })
    }
  })
  return out
}

/**
 * 把自定义余额请求头中的存量明文密钥迁入 DSH 凭据库,并把头值替换为同名占位符。
 * 与 runSecretMigration 同一套结局语义:已配置不覆盖 / 不可写保留明文不丢密钥。
 * 运行期请求解析顺序为凭据库 → 环境变量 → config 头原值,迁移成功后 config 里
 * 只剩占位符,但凭据库已有真值,重启后功能不丢。
 * @param ctx - 宿主插件上下文(提供 credentials 服务)。
 * @param ledger - 已打开的账本。
 * @returns { imported: string[], pending: string[] } 变量名列表。
 */
export async function migrateCustomBalanceHeaderSecrets(ctx, ledger) {
  const credentials = ctx?.get?.('credentials')
  const found = collectCustomBalanceHeaderSecrets(ledger.config)
  if (found.length === 0) return { imported: [], pending: [] }
  const imported = []
  const pending = []
  // 头键 → 已解析出的变量名(null = 未迁成,保留明文)。
  const resolvedVars = new Map()
  for (const item of found) {
    const key = `${item.entryIndex}:${item.headerName}`
    // 混合明文/占位符不能整体迁为另一层引用，否则动态部分不再展开。
    // 保留运行期原值并提示拆为纯凭据引用，stripSecrets 负责不落盘、不下发。
    if (/\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/.test(item.value)) {
      pending.push(item.varName)
      resolvedVars.set(key, null)
      continue
    }
    if (credentials === undefined) { pending.push(item.varName); resolvedVars.set(key, null); continue }
    let info = { configured: false, writable: false }
    try {
      info = await credentials.describe(credentialRef(item.varName))
    } catch {
      pending.push(item.varName)
      resolvedVars.set(key, null)
      continue
    }
    if (info.configured === true) {
      resolvedVars.set(key, item.varName)
      continue
    }
    if (info.writable !== true) {
      pending.push(item.varName)
      resolvedVars.set(key, null)
      continue
    }
    try {
      await credentials.set(credentialRef(item.varName), item.value)
      imported.push(item.varName)
      resolvedVars.set(key, item.varName)
    } catch {
      pending.push(item.varName)
      resolvedVars.set(key, null)
    }
  }
  // 已解析出变量名的头替换为 {{VAR}} 占位符(pending 的头保留明文供运行期兜底,
  // stripSecrets 已保证不落盘不下发)。
  ledger.config = mapCustomBalanceEntries(ledger.config, (entry, entryIndex) => {
    const headers = entry?.request?.headers
    if (headers === null || typeof headers !== 'object' || Array.isArray(headers)) return entry
    let changed = false
    const next = {}
    for (const [name, value] of Object.entries(headers)) {
      const varName = resolvedVars.get(`${entryIndex}:${name}`)
      if (looksLikeSecretHeaderValue(name, value) && varName != null) {
        next[name] = `{{${varName}}}`
        changed = true
        continue
      }
      next[name] = value
    }
    if (!changed) return entry
    return { ...entry, request: { ...entry.request, headers: next } }
  })
  if (imported.length > 0 || pending.length > 0) ledger.scheduleWrite()
  const locale = localeOf(ledger.config, ctx)
  if (imported.length > 0) {
    console.log(tmsg(locale, 'customHeaderSecretImported', { count: String(imported.length) }))
  }
  if (pending.length > 0) {
    console.warn(tmsg(locale, 'customHeaderSecretPending', { count: String(pending.length) }))
  }
  return { imported, pending }
}

const DEFAULT_PRICE_MIGRATION = 'default-peak-price-v1'
const DEFAULT_PRICE_MIGRATION_PENDING = 'default-peak-price-pending-v1'
const SEPTEMBER_PRICE_MIGRATION = 'deepseek-september-2026-prices-v1'
const SEPTEMBER_PRICE_PENDING = 'deepseek-september-2026-prices-pending-v1'
const DEEPSEEK_OFFICIAL_PRICE_FIX = 'deepseek-official-pro-prices-v1'
const DEEPSEEK_FLASH_CATALOG_MIGRATION = 'deepseek-flash-catalog-v1'

function prepareOfficialDeepSeekPrices(ledger) {
  if (ledger.migrations.includes(DEEPSEEK_OFFICIAL_PRICE_FIX)) return
  const prices = structuredClone(ledger.config.prices)
  if (upgradeDeepSeekPriceTable(prices).length > 0) {
    // 通过 setter 建立后续价格版本；原金额、历史价格版本和同期汇率不改写。
    ledger.config = { ...ledger.config, prices }
  }
  ledger.migrations.push(DEEPSEEK_OFFICIAL_PRICE_FIX)
  ledger.scheduleWrite()
}

function prepareDeepSeekFlashCatalog(ledger) {
  if (ledger.migrations.includes(DEEPSEEK_FLASH_CATALOG_MIGRATION)) return
  const prices = structuredClone(ledger.config.prices)
  if (mountMissingDeepSeekFlashModels(prices).length > 0) {
    ledger.config = { ...ledger.config, prices }
  }
  ledger.migrations.push(DEEPSEEK_FLASH_CATALOG_MIGRATION)
  ledger.scheduleWrite()
}

function prepareSeptemberPrices(ledger) {
  if (ledger.migrations.includes(SEPTEMBER_PRICE_MIGRATION) || ledger.migrations.includes(SEPTEMBER_PRICE_PENDING)) return
  const changed = upgradeDeepSeekPriceTable(ledger.config.prices)
  ledger.migrations.push(changed.length > 0 ? SEPTEMBER_PRICE_PENDING : SEPTEMBER_PRICE_MIGRATION)
  ledger.scheduleWrite()
}

function prepareDefaultPeakPrice(ledger) {
  if (ledger.migrations.includes(DEFAULT_PRICE_MIGRATION) || ledger.migrations.includes(DEFAULT_PRICE_MIGRATION_PENDING)) return
  if (repairDefaultPeakPrice(ledger.config.prices)) {
    if (!ledger.migrations.includes(DEFAULT_PRICE_MIGRATION_PENDING)) ledger.migrations.push(DEFAULT_PRICE_MIGRATION_PENDING)
    // 同步修正新调用和投影使用的价格；重放若被退出打断，pending 随账本保存后可重试。
    ledger.scheduleWrite()
  }
}

/**
 * 会话存储是否按 JSONL 文件语义处理。无记录源/探测中/探测异常/JSONL 后端都保持
 * 旧行为(一次性迁移标记照旧写入);仅确认的 SQLite(session-rdb)后端才改变打标策略,
 * 避免 RDB 空扫描消费掉只能跑一次的迁移标记。
 * @param sessionSource - createSessionRecordSource() 返回的记录源(可空)。
 * @returns {boolean} true = 按 JSONL 语义处理。
 */
function isJsonlSessionBackend(sessionSource) {
  try {
    return sessionSource === null || sessionSource === undefined || sessionSource.mode !== 'rdb'
  } catch {
    return true
  }
}

/**
 * 启动期历史导入(issue #27):先做按模型回填,再在**本插件首次启动**(config
 * 标记 legacyAutoImportedAt 为 0)时自动导入一次安装前历史——用户无需手动触
 * 发;之后每次启动只跑回填,自动导入不再重复。导出供测试直接调用。
 * @param ledger - 已打开的账本。
 * @param sessionsRoot - 宿主会话根目录($DSH_HOME/sessions)。
 * @param sessionSource - 可选统一会话记录源(T3):JSONL 文件或 SQLite 由适配器选择;
 *   为空时保持原 JSONL 文件枚举行为(旧调用方/测试兼容)。
 */
export async function runStartupImports(ledger, sessionsRoot, sessionSource = null) {
  sessionSource?.signal?.throwIfAborted()
  // RDB 空扫描不消费一次性标记(下次启动重试);JSONL 下保持原语义。
  const jsonlBackend = isJsonlSessionBackend(sessionSource)
  prepareOfficialDeepSeekPrices(ledger)
  prepareDeepSeekFlashCatalog(ledger)
  prepareDefaultPeakPrice(ledger)
  prepareSeptemberPrices(ledger)
  // Versioned ledgers preserve recorded amounts. Old price migrations must not
  // bypass the explicit recalculation warning when an installation upgrades.
  if (ledger.pricingHistory) {
    const previous = ledger.migrations.join(',')
    ledger.migrations = [...new Set([...ledger.migrations.filter(id => ![DEFAULT_PRICE_MIGRATION_PENDING, SEPTEMBER_PRICE_PENDING].includes(id)),
      'pricing-go-fix-v1', 'local-model-unprice-v1', 'currency-basis-recompute-v1', 'holiday-offpeak-recompute-v1', DEFAULT_PRICE_MIGRATION, SEPTEMBER_PRICE_MIGRATION])]
    if (ledger.migrations.join(',') !== previous) ledger.scheduleWrite()
  }
  const needsDefaultPriceMigration = !ledger.migrations.includes(DEFAULT_PRICE_MIGRATION)
  const defaultPriceRepaired = ledger.migrations.includes(DEFAULT_PRICE_MIGRATION_PENDING)
  const oldPrices = defaultPriceRepaired ? structuredClone(ledger.config.prices) : null
  if (oldPrices) {
    const { cacheHit, cacheMiss, output } = oldPrices.default
    oldPrices.default = { cacheHit, cacheMiss, output }
  }
  try {
    // A repair can only subtract charges with a durable sequence-1 receipt.
    const repaired = Object.values(ledger.usageCursors ?? {}).includes(1)
      ? await repairBillionHostLedger(ledger, sessionSource?.signal) : { repaired: 0, skipped: 0 }
    if (repaired.repaired) console.warn(`[dsh-cost-meter] 已纠正 billion-context 的 ${repaired.repaired} 条无模型调用输入记录，移除 ${repaired.input} 个误计 Token；原账本备份：${repaired.backup}`)
    if (repaired.skipped) console.warn(`[dsh-cost-meter] ${repaired.skipped} 条 billion-context 记录缺少入账凭据或与现有账本不符，保留原账本；见 issue #458`)
  } catch (error) {
    sessionSource?.signal?.throwIfAborted()
    console.warn(`[dsh-cost-meter] billion-context 历史纠正未完成，下次启动重试：${String(error?.message ?? error)}`)
  }
  const filled = await backfillLegacyLedger(ledger, sessionsRoot, sessionSource)
  if (filled.days > 0 || filled.sessions > 0 || filled.titles > 0) {
    const extras = [
      filled.days > 0 || filled.sessions > 0 ? `${filled.days} 天 / ${filled.sessions} 个会话` : null,
      filled.titles > 0 ? `${filled.titles} 个会话标题` : null,
      filled.recosted > 0 ? `重算 ${filled.recosted} 天金额` : null,
    ].filter(Boolean).join(',')
    console.log(`[dsh-cost-meter] 历史按模型统计回填完成:${extras}(扫描 ${filled.scanned} 份会话日志)`)
  }
  // fork 种子重复计费一次性清洗(issue #38):账本 migrations 标记保证只跑一次;
  // 回放过滤(replaySessionRecords 跳过种子)已堵住新污染,此处只清历史存量。
  if (!ledger.migrations.includes('fork-seed-dedup-v1')) {
    // 无记录源时走原 JSONL 路径(测试/旧调用方);有源时交给适配器。
    const repaired = sessionSource === null
      ? await repairForkSeed(ledger, sessionsRoot)
      : await repairForkSeed(ledger, sessionsRoot, sessionSource)
    sessionSource?.signal?.throwIfAborted()
    // RDB 空扫描不消费一次性标记(数据库可能尚未持久化会话);JSONL 语义不变。
    if (jsonlBackend || repaired.scanned > 0) {
      ledger.migrations.push('fork-seed-dedup-v1')
      ledger.scheduleWrite()
    }
    if (repaired.unread) console.warn(`[dsh-cost-meter] ${repaired.unread} 份会话日志未能完整读取，已跳过这些会话的分叉清洗。`)
    if (repaired.sessions > 0) {
      console.log(`[dsh-cost-meter] fork 会话重复计费清洗完成:扣除 ${repaired.sessions} 个会话 / ${repaired.days} 天的种子污染(扫描 ${repaired.scanned} 份会话日志)`)
    }
  }
  // 包装路由重复计费一次性清洗(issue #48):旧版在 llm/stream 瀑布每层都
  // 记账,modlens/vision-router 嵌套链把同一次请求记成 official/modlens/
  // modlens-vision 三份(byProviderModel 六值指纹逐位相同)。嵌套去重
  // (billing-stream ALS 标记)已堵住新污染,此处扣除历史存量重复条目。
  if (!ledger.migrations.includes('provider-dedup-v1')) {
    const repaired = await repairProviderDupes(ledger)
    ledger.migrations.push('provider-dedup-v1')
    ledger.scheduleWrite()
    if (repaired.groups > 0) {
      console.log(`[dsh-cost-meter] 包装路由重复计费清洗完成:合并 ${repaired.groups} 组重复条目,扣除 ${repaired.removedCost.toFixed(4)} USD`)
    }
  }
  // modlens 视觉包装层镜像一次性清洗(issue #70):现行 modlens 在监听器体内
  // 急切发起上游调用,逃逸 ALS 嵌套标记,上游与包装层(modlens-<upstream> /
  // deepseek-modlens)各入账一次,token/费用整体翻倍。实时钩子/投影/回放的
  // 包装层跳过已堵住新污染,此处修正历史存量:镜像对扣除包装层份,仅包装层
  // 入账的残留(provider-dedup-v1 合并后只剩字母序靠前的包装层键)改挂上游键。
  if (!ledger.migrations.includes('modlens-wrapper-dedup-v1')) {
    const repaired = dedupeWrapperProviderDays(ledger.days ?? {})
    ledger.migrations.push('modlens-wrapper-dedup-v1')
    if (repaired.removed + repaired.renamed > 0) {
      // 改挂上游键的条目 provider 变了,plan/api 分类需按新 provider 重算。
      splitLedgerApiCost(ledger)
      ledger.scheduleWrite()
      console.log(`[dsh-cost-meter] modlens 包装层重复计费清洗完成:扣除 ${repaired.removed} 条镜像,${repaired.renamed} 条改挂上游 provider`)
    }
  }
  // Plan/API 双轨拆分一次性迁移(issue #64):历史账本按当前分类回溯重算
  // apiCost(真金白银部分),plan 类条目金额只记等值;幂等,标记防重跑。
  if (!ledger.migrations.includes('plan-billing-split-v1')) {
    const touched = splitLedgerApiCost(ledger)
    ledger.migrations.push('plan-billing-split-v1')
    ledger.scheduleWrite()
    if (touched > 0) {
      console.log(`[dsh-cost-meter] Plan/API 双轨计费拆分完成:重算 ${touched} 条记录的 apiCost`)
    }
  }
  // 历史 Plan 渠道静默自动归类(v1.5.52):扫描账本中出现过的 provider 前缀,
  // 对「默认 auto 且额度查询未启用」的已用厂商写入 providers[id]='plan' 并
  // 重算历史 apiCost——用户用过 MiniMax/Go 等订阅渠道但从未配置时,历史与新
  // 调用的双轨口径自动对齐;migrations 标记保证只跑一次(事后手动改回不翻转)。
  if (!ledger.migrations.includes('plan-autodetect-v1')) {
    const applied = suggestPlanAutoClasses(ledger.days ?? {}, ledger.config)
    ledger.migrations.push('plan-autodetect-v1')
    if (applied.length > 0) {
      for (const id of applied) ledger.config.planBilling.providers[id] = 'plan'
      splitLedgerApiCost(ledger)
      console.log(`[dsh-cost-meter] 历史使用过的 Plan 渠道已自动归类:${applied.join('、')}(providers → plan,历史 apiCost 已重算)`)
    }
    ledger.scheduleWrite()
  }
  // Go 金额偏低修复: provider 缺失时误套 DeepSeek 默认价 + muse-spark
  // contributor 误配导致 773M/¥51 等系统性低估。一次性按当前价格表重算
  // 全部 byProviderModel 桶（flat 模型与峰谷无关，阈值防抖），并重算 apiCost。
  if (!ledger.migrations.includes('pricing-go-fix-v1')) {
    const repaired = repairLedgerPricing(ledger)
    ledger.migrations.push('pricing-go-fix-v1')
    ledger.scheduleWrite()
    if (repaired.recostedBuckets > 0) {
      console.log(`[dsh-cost-meter] Go 定价修复完成:重算 ${repaired.recostedBuckets} 个模型桶 / ${repaired.touchedDays} 天 / ${repaired.touchedSessions} 个会话`)
    }
    // 新价格可能改变 plan 归类所需的 apiCost 口径，联动重算一次
    if (repaired.recostedBuckets > 0) splitLedgerApiCost(ledger)
  }
  // 离线时先按快照修复零费用的 OpenRouter 桶；全目录成功后才标记完成。
  const openRouterRepair = repairOpenRouterLedger(ledger)
  if (openRouterRepair.recostedBuckets > 0) ledger.scheduleWrite()
  // 计费口径一致性重建(v1.6.0):桶级 apiCost 按分类回写 + 容器 = Σ桶 +
  // 无明细残差归 API;修复桶/容器脱节导致的累计费用失真(用户实测:插件
  // $5.26 vs 桶级分布 $12.41)。幂等,标记防重跑。v4:去掉 modlens-zen
  // 存量特判,统一按普通规则(api)重算。
  if (!ledger.migrations.includes('billing-rebuild-v4')) {
    const touched = splitLedgerApiCost(ledger)
    for (const marker of ['billing-rebuild-v3', 'billing-rebuild-v4']) {
      if (!ledger.migrations.includes(marker)) ledger.migrations.push(marker)
    }
    ledger.scheduleWrite()
    if (touched > 0) {
      console.log(`[dsh-cost-meter] 计费口径一致性重建完成:重算 ${touched} 条记录的 apiCost`)
    }
  }
  // 峰谷生效时刻锚点修复(v1.6.7):旧实现每次价格同步在官方页无生效时间时把
  // peakEffectiveAt 重置为「同步时刻」(parsePricingHtml 恒返回 null + else 兜底
  // new Date()),分界被推到最近一次同步——重算路径(refold/backfill)对同步前的
  // 峰时事件回落 base 档(base 与谷档同值,峰时事件被半价)。tierFor 的硬编码
  // 历史分界(LEGACY_BASE_BOUNDARY)先行生效,任何 ≤ 分界的取值对全部历史判档
  // 都正确;钳到分界即安全且幂等。
  if (!ledger.migrations.includes('peak-effective-at-clamp-v1')) {
    ledger.migrations.push('peak-effective-at-clamp-v1')
    const currentMs = Date.parse(ledger.config.peakEffectiveAt ?? '')
    const boundaryMs = Date.parse(LEGACY_BASE_BOUNDARY)
    if (Number.isFinite(currentMs) && Number.isFinite(boundaryMs) && currentMs > boundaryMs) {
      ledger.config.peakEffectiveAt = LEGACY_BASE_BOUNDARY
      ledger.scheduleWrite()
      console.log('[dsh-cost-meter] 峰谷生效时刻已修复为历史分界(此前被价格同步重置为同步时刻,峰时历史事件在重算中被半价)')
    }
  }
  // 本地模型误价一次性清洗(v1.6.11,issue #76 附带):本地网关模型此前被
  // 自动匹配误套同家族云端价(lmstudio:qwen3.8-9b-heretic-… 按阿里
  // qwen3.8-max 计费)。实时零价守卫已堵住新污染,此处把历史存量桶费用
  // 归零(token 保留);置于币种重算之前,避免重算先按旧表复活这些桶。
  if (!ledger.migrations.includes('local-model-unprice-v1')) {
    const repaired = unpriceLocalOriginModels(ledger)
    ledger.migrations.push('local-model-unprice-v1')
    if (repaired.zeroedBuckets > 0) {
      splitLedgerApiCost(ledger)
      ledger.scheduleWrite()
      console.log(`[dsh-cost-meter] 本地模型误价清洗完成:归零 ${repaired.zeroedBuckets} 个桶 / ${repaired.touchedDays} 天 / ${repaired.touchedSessions} 个会话`)
    }
  }
  // 币种切换全量换基准(v1.6.7):存量「已切人民币但历史仍美元口径」的混口径
  // 账本(切换当时不重算,卡片旧口径与会话徽章 refold 新口径两套数)一次性按
  // 当前表重定价。仅 CNY 账本执行;纯 USD 账本基准确 native 无需动。此后切
  // 币种由 updateConfig/fetchPrices 实时触发,不走本迁移。
  if (!ledger.migrations.includes('currency-basis-recompute-v1') && ledger.config.prices?.currency === 'CNY') {
    const stats = await recomputeLedgerPricingBasis(ledger, sessionsRoot, undefined, null, false, '', sessionSource)
    // RDB 空扫描先不消费一次性标记(下次启动按数据库重试);JSONL 语义不变。
    if (jsonlBackend || stats.scanned > 0) {
      ledger.migrations.push('currency-basis-recompute-v1')
      ledger.scheduleWrite()
    }
    if (stats.recostedSessions > 0) {
      splitLedgerApiCost(ledger)
      ledger.scheduleWrite()
      console.log(`[dsh-cost-meter] 已按人民币价目重算历史 ${stats.recostedDays} 天 / ${stats.recostedSessions} 个会话(跳过 ${stats.skippedSessions} 个回放覆盖不全的会话)`)
    }
  }
  const alreadyImported = Number(ledger.config?.legacyAutoImportedAt) > 0
  const checkForks = !ledger.migrations.includes('dsh-023-fork-prefix-v1')
  // On upgrade, revisit just the installation day's saved sessions once.
  const checkInstall = !ledger.migrations.includes('install-day-prefix-v1') && !ledger.historyReset
  const firstSqliteScan = sessionSource?.backendName === 'session-persistence-sqlite'
    && !ledger.migrations.includes('dsh-023-sqlite-history-v1')
  if (!alreadyImported || !ledger.migrations.includes('imported-session-days-v1') || checkForks || firstSqliteScan || checkInstall) {
    const repairOnly = firstSqliteScan ? !!ledger.historyReset : alreadyImported
    const stats = await importLegacyHistory(ledger, sessionsRoot, sessionSource, { repairOnly, checkForks, checkInstall })
    sessionSource?.signal?.throwIfAborted()
    if (stats.days > 0 || stats.sessions > 0) {
      console.log(`[dsh-cost-meter] 安装前历史自动导入完成:${stats.days} 天 / ${stats.sessions} 个会话(扫描 ${stats.scanned} 份会话日志)`)
    }
    if (stats.repaired || stats.times) {
      console.log(`[dsh-cost-meter] 已纠正 ${stats.repaired} 个会话的费用日期，更新 ${stats.times} 条时间。` + (stats.backup ? `原账本备份：${stats.backup}` : ''))
    }
    if (stats.forks) console.log(`[dsh-cost-meter] 已纠正 ${stats.forks} 条包含继承用量的分支日账，原账本备份：${stats.backup}`)
    if (stats.restored) console.log(`[dsh-cost-meter] 已补入安装当天 ${stats.restored} 个会话的早期用量，原账本备份：${stats.backup}`)
    if (stats.unread) console.warn(`[dsh-cost-meter] ${stats.unread} 份会话日志未能完整读取，未导入对应会话。可在恢复日志后重新导入历史。`)
    if (stats.skipped) console.warn(`[dsh-cost-meter] ${stats.skipped} 个会话的日期缺少完整日志依据，已保留原账。可在恢复日志后重新导入历史。`)
    // JSONL 下无论是否有可导入内容都打标(空结果同样视为已完成,避免每次启动重扫,
    // test/verify.mjs 的自动导入 fixture 依赖此语义);RDB 空扫描不消费标记,下次重试。
    if (jsonlBackend || stats.scanned > 0 || (alreadyImported && !stats.skipped) || (firstSqliteScan && ledger.historyReset)) {
      const migrationCount = ledger.migrations.length
      if (!alreadyImported) ledger.config.legacyAutoImportedAt = Date.now()
      if (!ledger.migrations.includes('imported-session-days-v1')) ledger.migrations.push('imported-session-days-v1')
      if (checkForks && !stats.unread) ledger.migrations.push('dsh-023-fork-prefix-v1')
      if (checkInstall && !stats.unread && !stats.pendingInstall) ledger.migrations.push('install-day-prefix-v1')
      if (firstSqliteScan && !stats.unread && (stats.scanned > 0 || ledger.historyReset)) ledger.migrations.push('dsh-023-sqlite-history-v1')
      if (!alreadyImported || ledger.migrations.length !== migrationCount) ledger.scheduleWrite()
    }
  }
  if (needsDefaultPriceMigration) {
    let scannedBuckets = null
    if (defaultPriceRepaired) {
      const options = { mode: ledger.config.priceMatch, overrides: ledger.config.priceOverrides }
      const stats = await recomputeLedgerPricingBasis(ledger, sessionsRoot, key => {
        const sep = key.indexOf(':')
        const provider = sep > 0 ? key.slice(0, sep) : 'deepseek'
        const model = sep > 0 ? key.slice(sep + 1) : key
        // 唯一发生变化的是 default；明确命中的模型及自定义映射不受重算影响。
        const before = providerPriceEntryFor(provider, model, oldPrices, options)
        const after = providerPriceEntryFor(provider, model, ledger.config.prices, options)
        return JSON.stringify(before) !== JSON.stringify(after)
      }, null, false, '', sessionSource)
      scannedBuckets = stats.scanned
      splitLedgerApiCost(ledger)
      console.log(`[dsh-cost-meter] 已补齐默认价格峰谷档位，按日志重算 ${stats.recostedSessions} 个会话；跳过 ${stats.skippedSessions} 个覆盖不全的会话`)
    }
    // RDB 空扫描保留 pending 标记下次重试(数据库尚未持久化历史时不能当作已完成);
    // 未进重算分支(scannedBuckets === null)或 JSONL 后端则照旧收尾。
    if (scannedBuckets === null || jsonlBackend || scannedBuckets > 0) {
      ledger.migrations = ledger.migrations.filter(marker => marker !== DEFAULT_PRICE_MIGRATION_PENDING)
      ledger.migrations.push(DEFAULT_PRICE_MIGRATION)
      ledger.scheduleWrite()
    }
  }
  // Explicit credit and subscription routes also apply to existing ledgers.
  if (!ledger.migrations.includes('trae-subscription-auto-v1')) {
    splitLedgerApiCost(ledger)
    ledger.migrations.push('trae-subscription-auto-v1')
    ledger.scheduleWrite()
  }
  if (!ledger.migrations.includes('go-subscription-auto-v1')) {
    splitLedgerApiCost(ledger)
    ledger.migrations.push('go-subscription-auto-v1')
    ledger.scheduleWrite()
  }
  // 新识别的千问订阅别名同步更新历史 API/订阅金额，token 与原始 provider 键保留。
  if (!ledger.migrations.includes('qwen-provider-split-v1')) {
    splitLedgerApiCost(ledger)
    ledger.migrations.push('qwen-provider-split-v1')
    ledger.scheduleWrite()
  }
  if (!ledger.migrations.includes('scnet-provider-split-v1')) {
    splitLedgerApiCost(ledger)
    ledger.migrations.push('scnet-provider-split-v1')
    ledger.scheduleWrite()
  }
  // #364: reclassify international WorkBuddy history without repricing calls.
  if (!ledger.migrations.includes('workbuddy-ai-provider-split-v1')) {
    splitLedgerApiCost(ledger)
    ledger.migrations.push('workbuddy-ai-provider-split-v1')
    ledger.scheduleWrite()
  }
  // dsh-connect-workbuddy uses workbuddy-global for its international route.
  if (!ledger.migrations.includes('workbuddy-global-provider-split-v1')) {
    splitLedgerApiCost(ledger)
    ledger.migrations.push('workbuddy-global-provider-split-v1')
    ledger.scheduleWrite()
  }
  // XD Pool's CN/global lanes consume WorkBuddy credits; aggregate lanes are separate.
  if (!ledger.migrations.includes('xdpool-workbuddy-provider-split-v1')) {
    splitLedgerApiCost(ledger)
    ledger.migrations.push('xdpool-workbuddy-provider-split-v1')
    ledger.scheduleWrite()
  }
  if (ledger.migrations.includes(SEPTEMBER_PRICE_PENDING)) {
    const options = { mode: ledger.config.priceMatch, overrides: ledger.config.priceOverrides }
    const boundaries = new Set([FLASH_PRICE_EFFECTIVE_AT])
    const stats = await recomputeLedgerPricingBasis(ledger, sessionsRoot, (key, date) => {
      const sep = key.indexOf(':')
      const provider = sep > 0 ? key.slice(0, sep) : 'deepseek'
      const model = sep > 0 ? key.slice(sep + 1) : key
      const resolved = providerPriceEntryFor(provider, model, ledger.config.prices, options)
      if (resolved.billingMode !== 'deepseek-peak') return false
      return (resolved.entry?.rateHistory ?? []).some(period => {
        if (!boundaries.has(period.before)) return false
        const at = new Date(period.before)
        const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
        return date >= day
      })
    }, null, false, '', sessionSource)
    ledger.migrations = ledger.migrations.filter(marker => marker !== SEPTEMBER_PRICE_PENDING)
    ledger.migrations.push(SEPTEMBER_PRICE_MIGRATION)
    ledger.scheduleWrite()
    console.log(`[dsh-cost-meter] 已应用 DeepSeek 9 月新定价，按完整日志更新 ${stats.recostedSessions} 个会话；跳过 ${stats.skippedSessions} 个覆盖不全的会话`)
  }
  // 法定假日全谷价修复：日聚合桶缺少请求时刻，不能直接减半；仅对能由日志
  // 完整覆盖的会话逐笔重算，并按差额同步日/会话合计。相邻日期覆盖非北京时区。
  if (!ledger.migrations.includes('holiday-offpeak-recompute-v1')) {
    const dates = new Set()
    for (const holiday of ledger.config.peakHolidays ?? []) {
      const day = Date.parse(holiday + 'T00:00:00Z')
      for (const offset of [-1, 0, 1]) dates.add(new Date(day + offset * 86400000).toISOString().slice(0, 10))
    }
    const ids = new Set()
    for (const date of dates) for (const row of ledger.days?.[date]?.sessions ?? []) {
      if (typeof row?.id === 'string' && row.id) ids.add(row.id)
    }
    if (ids.size > 0) {
      const options = { mode: ledger.config.priceMatch, overrides: ledger.config.priceOverrides }
      const stats = await recomputeLedgerPricingBasis(ledger, sessionsRoot, (key, date) => {
        if (!dates.has(date)) return false
        const sep = key.indexOf(':')
        const provider = sep > 0 ? key.slice(0, sep) : 'deepseek'
        const model = sep > 0 ? key.slice(sep + 1) : key
        return providerPriceEntryFor(provider, model, ledger.config.prices, options).billingMode === 'deepseek-peak'
      }, ids, false, '', sessionSource)
      if (stats.recostedSessions > 0) {
        splitLedgerApiCost(ledger)
        console.log(`[dsh-cost-meter] 法定假日计价已按完整日志重算 ${stats.recostedSessions} 个会话 / ${stats.recostedDays} 天；跳过 ${stats.skippedSessions} 个覆盖不全的会话`)
      }
    }
    ledger.migrations.push('holiday-offpeak-recompute-v1')
    ledger.scheduleWrite()
  }
}

/**
 * 挂载账本、llm/stream 计费包裹、会话投影与 costMeter 服务。
 * @param ctx - 宿主插件上下文。
 */
export function apply(ctx) {
  return applyCore(ctx)
}

export function applyCore(ctx, startup, tryOpen = false) {
  // Do not register effects until the lock is acquired. A GUI request may
  // retry startup asynchronously while a different host writes its ledger.
  let ledger
  try { ledger = Ledger.open(tryOpen ? 0 : undefined, tryOpen ? startup?.lockProbe : undefined) }
  catch (error) {
    if (tryOpen && error?.code === 'EBUSY') return null
    throw error
  }
  if (Config && ctx.fiber) ctx.inject(['settings'], scope => {
    scope.effect(() => scope.settings.configure?.({ auto: false }, ctx.fiber), 'cost-meter: use the custom settings page')
  })
  // 会话存储记录源(T3):JSONL 模式仍枚举会话文件,SQLite(session-rdb)模式改走
  // 数据库;创建本身是惰性的(首次回填/导入/修复时才真正探测)。
  const sessionLifetime = new AbortController()
  let backfillTask = Promise.resolve()
  let cancelBackfill = () => sessionLifetime.abort()
  const sessionSource = createSessionRecordSource(ctx, join(resolveDshHome(), 'sessions'), { signal: sessionLifetime.signal })
  const exchangeRates = createExchangeRateRefresh(ledger)
  const refreshExchangeRates = () => exchangeRates.refresh().catch(() => {})
  const exchangeTimer = setTimeout(refreshExchangeRates, 5000)
  const exchangeDailyTimer = setInterval(refreshExchangeRates, 3600000)
  exchangeTimer.unref?.(); exchangeDailyTimer.unref?.()
  ctx.effect(() => () => { clearTimeout(exchangeTimer); clearInterval(exchangeDailyTimer); exchangeRates.dispose() }, 'cost-meter: daily exchange rates')
  const statisticsWarmup = createStatisticsWarmup(ledger, ctx)
  ctx.effect(() => () => statisticsWarmup.dispose(), 'cost-meter: statistics warmup')
  // 必须先于监听器/投影注册，避免延迟历史修复期间的新调用仍使用旧默认谷价。
  prepareOfficialDeepSeekPrices(ledger)
  prepareDeepSeekFlashCatalog(ledger)
  prepareDefaultPeakPrice(ledger)
  prepareSeptemberPrices(ledger)
  // Cache the installed package version; active runtime status is checked on every state read.
  // Only an active peer defaults new Codex usage to Plan; history still requires confirmation.
  const codexSubscription = detectCodexSubscription()
  if (codexRuntimeEnabled(ctx)) ensureCodexCompatPlan(ledger, codexSubscription)
  // @eddyskywalker/dsh-chatgpt-subscription 兼容(W1):9 条订阅线路归类为 Plan(同样只做
  // 纯本地检测 + 配置归类,不重算历史 apiCost;UI 展示留到后续任务)。
  const chatgptSubscription = detectChatgptSubscription()
  ensureChatgptSubscriptionPlan(ledger, chatgptSubscription)
  console.log(`[dsh-cost-meter] 已加载,账本:${ledger.path}`)
  // 降级暴露(Phase 1):better-session/SQLite 后端下会话日志不再落 JSONL 文件,
  // 回填/导入/重定价改由统一记录源读数据库;JSONL 修复工具(repair-sessions-cli)
  // 不适用。只打一行日志提示,不改 stateSchema/typert/client 契约。
  try {
    const storage = probeSessionStorage(ctx)
    const desktop = storage.mode === 'rdb'
      ? `${storage.backendName || 'session-rdb'} (SQLite)；回填、导入和重定价通过会话存储服务读取`
      : storage.mode === 'jsonl'
        ? 'jsonl 文件;回填/导入按 JSONL 读取'
        : 'unknown(按 jsonl 兼容处理)'
    console.log(`[dsh-cost-meter] 会话存储后端: ${desktop}`)
  } catch (error) {
    console.warn(`[dsh-cost-meter] 会话存储后端探测失败(按 jsonl 兼容处理): ${String(error?.message ?? error)}`)
  }

  // 卸载/退出前最终落盘。
  ctx.effect(() => async () => {
    await cancelBackfill()
    await ledger.close()
  }, 'cost-meter: ledger close')
  const openRouterPrices = createOpenRouterPriceRefresh(ledger)
  const openDesignPrices = createOpenDesignPriceRefresh(ledger)
  let active = true
  ctx.effect(() => () => { active = false; openRouterPrices.dispose(); openDesignPrices.dispose() }, 'cost-meter: public price requests')
  const refreshOpenDesign = () => {
    if (!active || !(ledger.config.codingPlans.opendesign?.enabled || Object.values(ledger.days).some(day => Object.keys(day.byProviderModel ?? {})
      .some(key => OPENDESIGN_PROVIDER_IDS.some(id => key.startsWith(id + ':') || key.startsWith('llm-' + id + ':')))))) return
    return openDesignPrices.refresh().catch(() => {})
  }
  let openRouterRetryTimer
  const refreshOpenRouter = () => {
    if (!active) return
    clearTimeout(openRouterRetryTimer)
    openRouterRetryTimer = undefined
    return openRouterPrices.refresh({ automatic: true }).then(result => {
      // The hourly tick may precede expiry by the startup/download duration.
      if (active && result.skipped) {
        clearTimeout(openRouterRetryTimer)
        openRouterRetryTimer = setTimeout(() => { void refreshOpenRouter() }, Math.max(1000, result.retryAfterMs))
        openRouterRetryTimer.unref?.()
      }
    }).catch(error => {
      if (active) console.warn(`[dsh-cost-meter] OpenRouter 价格刷新失败(保留本地价格): ${String(error?.message ?? error)}`)
    })
  }

  // 历史账本按模型回填 + 首次启动自动导入安装前历史(issue #27):
  // 启动后延迟执行,避免拖慢宿主启动;均幂等,只补缺失,不重复计数。
  // 存量明文密钥导入凭据库(v1.6.8)挂在同一段延迟里**先于**回填执行:密钥就位后
  // 后续的额度查询(回填会触发重算与额度刷新)才能直接命中凭据库。
  // 自定义余额请求头明文密钥迁移(v1.7.6,issue #86)同段顺跑:config 首屏遗留的
  // Bearer/X-Api-Key 明文导入凭据库并替换为 {{CUSTOM_BALANCE_KEY_xxx}} 占位符。
  const migrateCredentials = async () => {
    sessionLifetime.signal.throwIfAborted()
    try {
      await runSecretMigration(ctx, ledger)
    } catch (error) {
      console.warn(`[dsh-cost-meter] 存量密钥导入凭据库失败: ${String(error?.message ?? error)}`)
    }
    sessionLifetime.signal.throwIfAborted()
    try {
      await migrateCustomBalanceHeaderSecrets(ctx, ledger)
    } catch (error) {
      console.warn(`[dsh-cost-meter] 自定义余额请求头密钥迁移失败: ${String(error?.message ?? error)}`)
    }
  }
  // Refresh credentials early. Keep journal replay and historical migrations off
  // the renderer's cold start, including on upgrades with a large existing ledger.
  const credentialTimer = setTimeout(() => {
    backfillTask = migrateCredentials().catch(error => {
      if (!sessionLifetime.signal.aborted) console.warn('[dsh-cost-meter] 凭据迁移失败', error.message)
    })
  }, 3000)
  credentialTimer.unref?.()
  const runBackfill = async () => {
    if (!active) return
    await runStartupImports(ledger, join(resolveDshHome(), 'sessions'), sessionSource).catch(error => {
      if (!sessionLifetime.signal.aborted) console.warn(`[dsh-cost-meter] 启动期历史导入失败: ${String(error?.message ?? error)}`)
    })
    if (active && (!ledger.migrations.includes('plan-hours-attribution-v1') || ledger.quotaStatsNeedRepair)) {
      try {
        if (!ledger.migrations.includes('plan-hours-attribution-v1')) splitLedgerApiCost(ledger)
        const repaired = await repairPlanHourBuckets(ledger, join(resolveDshHome(), 'sessions'), { isActive: () => active }, sessionSource)
        // RDB 空扫描不消费一次性标记(下次启动重试);JSONL 语义不变(空扫描也标记)。
        if (active && !ledger.closed && (repaired.days > 0 || isJsonlSessionBackend(sessionSource))) {
          if (!ledger.migrations.includes('plan-hours-attribution-v1')) ledger.migrations.push('plan-hours-attribution-v1')
          if (ledger.quotaStatsNeedRepair) {
            ledger.quotaStatsNeedRepair = false
            if (!ledger.migrations.includes('quota-token-window-v2')) ledger.migrations.push('quota-token-window-v2')
          }
          ledger.scheduleWrite()
        }
      } catch (error) {
        if (!sessionLifetime.signal.aborted) console.warn(`[dsh-cost-meter] 套餐近期用量恢复失败: ${String(error?.message ?? error)}`)
      }
    }
    await refreshOpenRouter()
    await refreshOpenDesign()
  }
  let backfillTimer
  const scheduleBackfill = () => {
    backfillTimer = setTimeout(() => {
      backfillTask = backfillTask.then(runBackfill).catch(error => {
        if (!sessionLifetime.signal.aborted) console.warn(`[dsh-cost-meter] 启动期回填失败: ${String(error?.message ?? error)}`)
      })
      return backfillTask
    }, 30_000)
    backfillTimer.unref?.()
  }
  if (startup) startup.afterHistory(scheduleBackfill)
  else scheduleBackfill()
  // 已开始的扫描也要取消并等待结束，否则文件读取会阻止 Desktop Host 退出。
  cancelBackfill = async () => {
    active = false
    clearTimeout(credentialTimer)
    clearTimeout(backfillTimer)
    sessionLifetime.abort()
    openRouterPrices.dispose()
    openDesignPrices.dispose()
    await backfillTask
  }
  ctx.effect(() => () => clearTimeout(backfillTimer), 'cost-meter: backfill timer')
  const openRouterTimer = setInterval(() => { void refreshOpenRouter(); void refreshOpenDesign() }, 3600_000)
  openRouterTimer.unref?.()
  ctx.effect(() => () => { clearInterval(openRouterTimer); clearTimeout(openRouterRetryTimer) }, 'cost-meter: openrouter refresh timer')

  // 包裹 llm/stream:捕获 usage 块(位于 finish 之前),按官方价格计入账本。
  // 在其他监听器外层观察返回的流，保留其数据块与结束语义。
  // 嵌套去重(issue #48):modlens/vision-router 等包装路由在自身 stream()
  // 体内再发起 ctx.llm.stream(),旧实现在瀑布每层都记账(同请求 ×2~3);
  // createLlmStreamBilling 用 AsyncLocalStorage 深度标记识别嵌套调用,
  // 只由最外层记一次。历史污染由启动期 provider-dedup-v1 清洗兜底。
  // 包装层转发对去重(issue #70/#76):现行 modlens(modlens-<upstream> id 方案)
  // 在监听器体内(瀑布派发期)急切发起上游调用,逃逸 ALS 深度标记,上游与包装层
  // 两份 usage 都到达这里。v1.6.10 及之前对包装层 id 一律丢弃——整条链路均为
  // 包装型 id 的转售路由(如 modlens-go-ds4f)因此整单漏计。v1.6.11 起改为
  // 指纹窗口去重:包装层样本改挂上游 id 后,与上游真实流按 (model, 五桶指纹)
  // 10s 窗互斥入账,无论到达顺序只记一次;包装层单链照常入账(不再漏计)。
  const usageDeduper = createUsageDeduper()
  // 记忆插件等可创建隔离的 llm 服务；账本是全局观察者，须跨服务作用域接收用量。
  // 子会话仍按自己的 sessionId 入账；无 sessionId 的后台调用只进入日/月总计。
  const billionContext = installBillionContextBilling(ctx, ledger)
  const account = (usage, model, sessionId, atMs, provider, responseModel, meter, attempt) => {
    if (attempt?.unknown) return ledger.account({}, model, sessionId, atMs, provider, meter, undefined, undefined, attempt)
    const buckets = {
      input: usage.inputTokens ?? 0,
      output: usage.outputTokens ?? 0,
      cacheRead: usage.cacheReadTokens ?? 0,
      cacheWrite: usage.cacheWriteTokens ?? 0,
      reasoning: usage.reasoningTokens ?? 0,
    }
    // 非字符串 provider(个别路由 header 配置异常,日志渲染为 [object Object])
    // 在去重器内归一为空串,由账本按缺省渠道处理,避免脏键。
    const dedupProvider = typeof provider === 'string' && isWrapperProviderId(provider)
      ? (wrapperUpstreamProvider(provider) ?? provider) : provider
    if (responseModel) model = resolveAccountBilling(ledger, dedupProvider, model, responseModel, buckets, atMs, sessionId).modelId
    const effective = usageDeduper.admit(sessionId, model, provider, buckets, atMs, attempt?.retryKey)
    if (effective === null) return
    return ledger.account(buckets, model, sessionId, atMs, effective, meter, undefined, responseModel, attempt)
  }
  const billStream = createLlmStreamBilling({ activity: contextActivity(ctx), bridge: billionContext, account })
  let reportedFallback = false
  function billMessage(id, event, atMs, route, attempt) {
    const source = event.data.message?.source ?? route
    if ((!source?.provider || !source?.model) && !attempt?.unknown) return
    // A distinct namespace and one monotonic append cursor per session.
    const sourceHash = createHash('sha256').update(id).digest('hex')
    const meter = { source: 'f0b16112-9371-4813-b9e9-2eb343c96b0a:' + sourceHash, seq: event.seq + 1 }
    if (account(attemptUsage(event.data), source?.model, id, atMs, source?.provider, responseModelOfEvent(event), meter, attempt)
        && !attempt?.unknown && !reportedFallback) {
      reportedFallback = true
      console.warn('[dsh-cost-meter] 计费流未记录本次用量，已按会话事件入账。')
    }
  }
  if (!startup) installStepBilling(ctx, () => ({ billStream, billMessage }))

  const nativeSearch = installNativeSearchBilling(ctx, ledger, !!startup)

  ctx.inject(['sessionProjections'], (projectionCtx) => {
    projectionCtx.sessionProjections.register(makeCostUsageProjection(ledger))
  })

  const service = createService(ctx, ledger, openRouterPrices, openDesignPrices, codexSubscription, sessionSource, startup)
  if (startup) return { service, billStream, billMessage, nativeSearch }
  ctx.provide('costMeter', service)
  registerCostMeterTypert(ctx, TYPERT)
}
