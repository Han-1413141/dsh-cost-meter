# SuperGrok（原生 OAuth 额度）

## 中文

在「费用 → 额度」选择「添加原生 SuperGrok」，启用后点击「登录并打开授权页」，在浏览器完成 xAI 登录。插件在本机 `127.0.0.1:56121/callback` 等待回调；如果浏览器无法访问该地址（例如 DSH 运行在远程主机），把浏览器地址栏中的**完整回调 URL** 粘贴到输入框后提交。回调必须属于本次登录并带有正确的 `state`，裸授权码会被拒绝。

登录后，卡片显示上游返回的额度窗口（通常为周额度）、已用百分比、重置时间与当前套餐档位（如 SuperGrok、SuperGrok Heavy、X Premium）。只显示上游实际提供的窗口；上游未返回有效百分比时显示「未知」，不会按 0% 处理。

- **凭据**：访问令牌、刷新令牌只保存在 DSH 凭据库的结构化授权记录中（`cost-meter/supergrok`），不进入账本配置、浏览器存储或日志。令牌到期前自动刷新；退出登录只删除本插件保存的授权，不会向 xAI 撤销令牌。
- **计费归类**：显式的 `supergrok` / `grok` 订阅渠道按 Plan 归类为等值费用；普通 `xai` API 渠道仍按量计费。模型与渠道的手动分类优先。
- **与 dsh-plugin-subscriptions 共存**：启用原生 SuperGrok 后，原有 dsh-plugin-subscriptions 来源不再重复显示 Grok/xAI 账号，其余渠道不变；关闭原生来源即恢复。
- **范围**：本功能只读取订阅额度，不注册 Grok 模型或推理渠道，不读取或迁移其他插件的凭据，也不使用其代理配置。
- **宿主要求**：DSH 需提供结构化凭据记录；否则卡片显示不可用，可继续使用 dsh-plugin-subscriptions。
- **界面语言**：额度窗口名称、登录状态和额度查询失败的说明文字均按当前界面语言显示。宿主只下发稳定的状态代码，由界面按自身语言渲染，不受 DSH 语言设置影响。

网络访问仅限 `https://auth.x.ai`（OIDC 与令牌）和 `https://cli-chat-proxy.grok.com`（额度）。Grok CLI 的 OAuth 范围与额度接口属于上游兼容性边界，xAI 可能随时调整。

## English

Open **Cost → Quotas**, choose **Add native SuperGrok**, enable the card and click **Sign in and open authorization**. The plugin waits for the browser callback on `127.0.0.1:56121/callback`. When the browser cannot reach that address (for example DSH runs on a remote host), paste the **complete callback URL** from the browser and submit it. The callback must belong to the current attempt and carry the expected `state`; bare authorization codes are rejected.

Once signed in, the card shows the windows returned by upstream (usually the weekly pool), used percentage, reset time and the reported tier (SuperGrok, SuperGrok Heavy, X Premium, …). Only windows actually reported are shown; a response without a valid percentage is displayed as unknown, never as 0%.

- **Credentials**: access and refresh tokens live only in the DSH credential store as a structured grant record (`cost-meter/supergrok`). They never enter ledger configuration, browser storage or logs. Tokens refresh automatically before expiry. Logging out deletes the grant stored by this plugin and does not revoke it upstream.
- **Billing**: explicit `supergrok` / `grok` subscription routes are classified as Plan usage; ordinary `xai` API routes remain metered. Per-model and per-provider overrides still win.
- **Coexistence**: while native SuperGrok is enabled, an existing dsh-plugin-subscriptions source stops duplicating Grok/xAI accounts; other providers are unchanged and disabling the native source restores the previous display.
- **Scope**: quota only. No Grok model or inference route is registered, no other plugin's credentials are read or migrated, and that plugin's proxy settings do not apply.
- **Host requirement**: DSH must provide structured credential records. Otherwise the card reports unavailable and dsh-plugin-subscriptions remains usable.
- **Interface language**: window names, sign-in status and quota query failure text all follow the current UI language. The host reports stable status codes only and the UI renders them in its own language, independent of the DSH language preference.

Network access is limited to `https://auth.x.ai` (OIDC and tokens) and `https://cli-chat-proxy.grok.com` (billing). The Grok CLI OAuth scopes and billing interface are upstream compatibility boundaries and may change without notice.
