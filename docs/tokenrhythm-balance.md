# Token Rhythm 余额

## 中文

在 **费用 → 额度 → 添加 Token Rhythm 余额** 中展开卡片，保存网站登录 Cookie，再启用卡片。余额可显示在侧栏、设置页或两处，默认每 15 分钟刷新，也可以手动刷新。

获取 Cookie：

1. 在浏览器登录 [Token Rhythm 账户页](https://tokenrhythm.studio/account)。
2. 打开开发者工具，在“应用 / 存储 → Cookie”中找到 `tr_session`，复制它的值；也可以在“网络”中查看账户请求，复制请求头中的 `Cookie`。
3. 填入插件的 **Token Rhythm Cookie** 输入框并保存。支持裸 `tr_session` 值、`tr_session=值` 或完整 Cookie 请求头；查询时只发送 `tr_session`。

Cookie 保存在 DSH 凭据库，不写入费用配置或账本，也不会回显。已有环境变量 `TOKENRHYTHM_COOKIE` 时可直接使用。此处使用网站登录凭据，不使用模型 API Key。

### 账号密码自动重登

Cookie 会随官网登录轮换，换过之后卡片只会报登录失效。也可以只填 **账号** 和 **密码**：余额查询返回 401 或 403 时，插件用它们向 `POST /api/auth/login` 换取新会话，重放一次余额查询，并把拿到的 `tr_session` 写回凭据库。之后每次轮询直接复用，不必再手动复制。

- 同时填了 Cookie 时优先用 Cookie；Cookie 失效后才用账号密码重登一次。
- 两项缺一就不提交登录，只在侧栏报登录失效，避免拿半个凭据反复试密码。
- 同一份凭据两次登录之间至少间隔 30 秒，并发刷新共用同一次登录。
- 密码只写入 DSH 凭据库（`TOKENRHYTHM_PASSWORD`，`TOKENRHYTHM_ACCOUNT` 同理），不进入费用配置、账本或界面回显，也不出现在任何错误信息里。已在环境变量里托管 Cookie 时，自动重登拿到的会话不会覆盖那份 Cookie。
- 官网改版或启用二次验证后自动登录可能被拒，此时改回粘贴 Cookie 即可。

显示值与当前官网账户页一致：读取 `GET https://tokenrhythm.studio/api/wallet/summary` 的 `availableBalanceCny`，按人民币显示。冻结金额、累计获赠和历史消费不计入可用余额；接口缺少有效金额时显示错误，真正的零余额正常显示。接口没有预算上限，因此不据此生成使用百分比。

沿用现有余额缓存、并行请求合并和取消机制。反复打开设置不会重查未过期的余额；改换或清除凭据后，旧结果立即失效。该功能仅查询余额，不发起模型调用。

### 侧栏图标

侧栏切到「图标」布局后，这张卡显示基元律动的标志。标志是单色路径，跟随主题文字颜色，浅色与深色模式共用同一份资源。标志只按内置适配器认定：自己添加的 HTTP 余额卡始终使用中性图标，填写的标签不会变成某个服务的官方标志。多张余额卡各占一个图标，侧栏排序里第一条沿用 `customBalance`，其余为 `customBalance:<序号>`。

### 来源与验证

- [ykoneee 的 issue #290](https://github.com/Han-1413141/dsh-cost-meter/issues/290) 提出余额显示需求，并提供参考插件。
- [162568316/dsh-tokenrhythm-bill](https://github.com/162568316/dsh-tokenrhythm-bill/tree/d6ee046d083571810fa8fc12030f67b4132841ec) 提供 `tr_session` 认证方式及字段参考；本插件使用现有余额适配器框架独立实现。
- 2026-10-16 核对官网账户页前端版本 `037ffef75d824b1638e65b609018b5054e368f71`，确认账户页已使用 `/wallet/summary` 的 `availableBalanceCny`，因此不再沿用参考插件的旧 `/usage-summary` 查询。
- 官方端点无凭据请求返回 HTTP 401；金额、鉴权、取消、缓存、凭据与设置交互使用模拟响应验证，未查询真实账户。
- 自动重登的登录请求、Set-Cookie 解析、30 秒冷却和凭据回写同样只用模拟响应验证，未用真实账号登录。

## English

Open **Cost → Quotas → Add Token Rhythm balance**, expand the card, save your website session cookie and enable the card. Choose the sidebar, settings or both. The default refresh interval is 15 minutes; manual refresh is available.

Sign in at the [official account page](https://tokenrhythm.studio/account). In browser DevTools, copy `tr_session` from Application / Storage → Cookies, or copy the account request's Cookie header from Network. Paste the raw session value, `tr_session=value`, or the full Cookie header into **Token Rhythm Cookie**. Only `tr_session` is sent upstream.

Credentials use the DSH credential store and are never returned to the UI or written to the ledger/configuration. `TOKENRHYTHM_COOKIE` is also supported as an environment fallback. A model API key cannot replace the website session cookie.

### Automatic sign-in with account and password

The cookie rotates whenever you sign in on the website. Instead of pasting it again, fill in **account** and **password**: when the balance query returns 401 or 403, the plugin exchanges them for a new session at `POST /api/auth/login`, replays the balance query once, and stores the resulting `tr_session` back into the credential store. Later polls reuse it.

- A saved cookie is used first; account and password are only tried after it expires.
- With only one of the two saved, no sign-in is attempted; the card reports the expired session instead of guessing.
- Two sign-ins for the same credential are at least 30 seconds apart, and concurrent refreshes share a single sign-in.
- The password is written only to the DSH credential store (`TOKENRHYTHM_PASSWORD`, and `TOKENRHYTHM_ACCOUNT` likewise). It never reaches the cost configuration, the ledger, the UI or any error message. When `TOKENRHYTHM_COOKIE` is managed through the environment, a renewed session does not overwrite it.
- If the website changes or asks for a second factor, automatic sign-in may be refused; paste a cookie again in that case.

The integration reads `availableBalanceCny` from `GET https://tokenrhythm.studio/api/wallet/summary`, matching the current account page's available CNY balance. Frozen funds, lifetime gifts and historical spend are separate. Missing amounts produce an error; valid zero balances remain zero. No usage percentage is invented without a budget limit.

Existing balance caching, request sharing and cancellation are reused. Reopening settings reuses a fresh result. Changing or clearing the credential invalidates the old result. No model calls are made.

### Sidebar icon

In the icon sidebar layout this card shows the Token Rhythm mark. The mark is a monochrome path that follows the theme's text colour, so one asset serves both light and dark mode. It is claimed by the built-in adapter only: a user-defined HTTP balance card always keeps the neutral icon, and a typed label can never become a service's official mark. Each balance card owns its own icon; the first custom balance keeps the `customBalance` order key and the rest use `customBalance:<index>`.

Thanks to [ykoneee](https://github.com/ykoneee) for [the request and reference](https://github.com/Han-1413141/dsh-cost-meter/issues/290), and [162568316](https://github.com/162568316/dsh-tokenrhythm-bill/tree/d6ee046d083571810fa8fc12030f67b4132841ec) for the authentication/field reference. The current endpoint and available-balance field were checked against the official frontend on 2026-10-16. Automated checks use synthetic responses; no authenticated live account was tested, including the automatic sign-in path.
