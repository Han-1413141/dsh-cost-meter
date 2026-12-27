# 自定义余额配置

[English](custom-balance-sources.en.md) · [功能与截图](features.md)

## 添加额度服务商

在「设置 → 费用 → 额度」右上角点「添加额度服务商」。如果列表里已有这家服务商，直接在原卡片打开「额度查询」即可。只想调用模型时，点[接入模型](quota-models.md)。

1. 填写服务商提供的 HTTPS 余额查询接口，例如 `https://api.example.com/v1/balance`。填写完整路径，地址中不要带密钥、查询参数或片段。名称留空会使用域名。
2. 选择返回数据的原始单位和认证方式。支持 Bearer、X-API-Key 或无需密钥。核对域名后填写查询密钥，点「添加并启用查询」。每张新卡使用独立的凭据引用，密钥保存到 DSH 凭据库。
3. 新卡会显示在列表前面。常见的 `balance`、`data.balance`、`data.available_balance`、`result.remaining` 等字段可自动识别。如果识别失败，点卡片名称，在「剩余额度字段」填写实际路径。

快速添加适用于返回 JSON 的 GET 接口。需要 POST、多个请求头、登录或额度换算时，展开卡片编辑高级配置，也可以在页面底部点「添加配置」手动配置。自定义余额共用 8 个名额。

## OpenAI API 赠送额度

在「设置 → 费用 → 额度」选择「添加 OpenAI API 赠送额度」。填写绑定的 API 组织在 [Credit grants](https://platform.openai.com/settings/organization/billing/credit-grants) 显示的赠送金额、生效日期及到期日期（UTC），然后保存该组织的 Admin API Key 并开启查询。密钥通过 DSH 凭据库保存，也可在服务端设置 `DSH_OPENAI_COST_ADMIN_KEY`。

插件按 [OpenAI Costs API](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs) 返回的该组织期间费用计算预估余额。在额度页可看总额、组织费用、预估剩余和到期日，侧栏悬停可看明细。多个赠送额度叠加、不同费用的抵扣规则或统计延迟会影响预估，以官方 Credit grants 为准。

## 请求与响应配置

**POST 携带 JSON 请求体：**进入**设置 → 费用 → 额度**，展开自定义余额，选择 **POST**，在**请求体 (JSON)** 中填写接口要求的内容。例如接口需要账号参数，并返回 `{"data":{"balance":12.5}}`：

```json
{"account_id":"example-account","include_credit":true}
```

把**解析规则 (JSON)** 设为 `{"remaining":"data.balance"}`。有效 JSON 按原文独立保存并发送，保留嵌套值和大整数 ID；格式错误会显示提示，保留上一次有效配置。清空编辑框后不再发送请求体；切换 GET/HEAD 不发送请求体，切回 POST 时保留原内容。未配置 Content-Type 时自动使用 `application/json`，手动请求头不区分大小写。

兼容已有 `request.body` 对象和原始字符串。请求体属于普通持久化配置，`{{VAR}}` 凭据替换只用于请求头；使用请求头认证时，可填写 `{"Authorization":"Bearer {{MY_API_KEY}}"}`，并通过下方凭据输入框设置密钥。

**按显示币种折算：**进入**设置 → 费用 → 额度**，展开一条自定义余额配置，开启**按显示币种折算（USD 余额）**。每条配置默认关闭；“余额原币种”仍应填写端点实际返回的币种。例如原余额为 USD 54.3792，显示币种为 CNY、汇率为 7.2、精度为两位小数时，显示 **¥391.53**。侧栏、设置页与悬停明细中的已用金额、接口上限和手动上限一起折算；进度比例和原始余额不变。手动上限按原币种输入。对应持久化字段为该 `customBalances[]` 条目的 `convertToDisplayCurrency: true`，也兼容旧 `customBalance` 配置。

全局汇率表示**美元到显示币种**的换算。原币种为 CNY/EUR 或积分时保留原单位，开关不可用；阿里云余额以接口返回币种为准。切换开关不查询汇率、不额外请求余额，关闭后立即恢复原币种。

**余额显示币种（官方与自定义共用）：**在**设置 → 费用 → 显示 → 侧栏 → 官方余额 → 余额显示币种**可选择**原币种**（默认）、**跟随显示币种**或币种目录中的任一代码。选定后官方余额、已赠送/已充值、自定义余额的剩余与已用金额都会按当前每日参考汇率换算展示；金额使用币种目录中的符号显示（如 `£7.5`）。缺口径的代码（目录外或缺少汇率）保持原币种，避免符号与数值错配。选中非“原币种”时，上文的每条“按显示币种折算（USD 余额）”开关不再生效；预算上限与进度比例仍按余额记账币种计算（金额随所选币种换算展示），原始快照不变。切换只改展示，不查询汇率、不额外请求余额、保留已取回的余额快照，也不改动账本。

千问 / 阿里云资金账户余额可直接点击「添加千问 / 阿里云余额」，使用 RAM AccessKey 签名查询，显示接口返回的可用金与币种；配置步骤、所需权限及口径见[千问余额说明](qianwen-balance.md)。

**代金券。** 卡片汇总资金账户可用额度和币种一致、当前可用于通用或百炼按量付费的有效券余额。券按 `Balance` 统计。券数据不完整或查询失败时，卡片会提示当前金额的范围。查询资金账户需要 `bss:DescribeBillingAccount`，查询券需要 `bss:DescribeCoupons`。实际抵扣以阿里云账单为准。

千问 Token Plan 可在卡片内选择[官方 CLI 订阅额度](qwen-cli-quota.md)，需在 DSH 主机以同一系统账号安装 CLI 并运行 `qianwen auth login`。默认保留本地估算；CLI 模式显示账号当前 Credits，不修改本地账本。

千问 Token Plan 的本地 Credits 统计归属千问套餐的 Plan 调用。保留 `qwen`、`qwen-tokenplan` 等订阅别名，自定义渠道也可在「按模型统计 → 计费方式」选择千问套餐，或使用明确的厂商名与套餐特征自动识别。显式 API 调用不计；`qianwen` 按量渠道不会仅因同名模型自动归入。模型不在抵扣表中时需补充三项费率。

TokenPlus 用户可在「设置 → 费用 → 额度」保存 www.tokenplus.cn 的登录 Cookie，或在 DSH 主机设置 `TOKENPLUS_COOKIE`。只使用 `tokflow_session` 查询当前账号的资金和代金券。可用额度和已用金额按资金、充值与有效代金券估算。代金券查询失败时仅显示资金接口余额，登录失效时需重新复制 Cookie。

百度千帆 Token Plan 个人版现已支持[通过控制台 Cookie 查询额度](baidu-token-plan.md)，分别显示积分制和 Token 制用量。在百度额度卡片保存 Cookie，或在 DSH 主机配置 `BAIDU_QIANFAN_COOKIE`。

小米 MiMo Token Plan 的额度查询使用**控制台 Cookie**(而非 API Key):登录 `mimo.mi.com/platform` 后按 F12 →「网络」→ 找到 `balanceAlertConfig` 请求,把请求头 `cookie` 整段粘贴进「设置 → 费用 → 额度」的 MiMo 卡片(需含 `mimo-mi-st_serviceToken` 与 `userId`,DSH 凭据库以 `MIMO_COOKIE` 托管)。卡片显示套餐/补偿积分窗口与周期截止重置(北京时间)及余额行。控制台 Cookie 过期后，按卡片提示重新复制。此控制台查询不接受 Token Plan 推理专用 Key(`tp-*` / `ttp-*`)。本地套餐统计按自然月汇总；补偿积分和余额只展示查询结果，不用无法区分归属的本地调用估算。

CLIProxyAPI 网关来源卡片可勾选「只显示 Gemini 额度」，仅影响该来源的 Antigravity 分组。默认显示全部分组；过滤后无可见额度时显示空列表，解析错误仍单独报告。

自定义 Provider 余额的 `extract` 规则支持数字常量、点路径、加减乘除、嵌套运算、`expression` 算式与 `sum` 数组汇总，示例见下方“复杂计算与订阅余额”。**`divide` 适用于 NewApi 等以 quota 整数计量的端点**(1 USD = 500000 quota,与 cc-switch 同款换算)。

- **`unit: "CREDITS"`**：非货币计数端点可选 `CREDITS`，按小数精度设置显示并标明 Credits。美元花费不转换为积分，也不显示由它推算的今日积分消耗；进度条仅使用接口返回的积分上限，全局货币预算不适用。
- **本机回环端点支持明文 HTTP**:端点主机为 `127.0.0.1` / `localhost` / `[::1]` 时允许 `http://`(流量不出网卡),用于只监听回环、不提供 TLS 的本地只读路由(如 `dsh-workbuddy-connect` 的 `/plugins/dsh-workbuddy-connect/status`)。局域网 HTTP 需显式启用 `allowInsecureHttp`，并在 `allowedHosts` 填写精确的 `host:port`，见下方说明。

### WorkBuddy 积分示例(本机插件路由)

“费用 → 额度”的 **WorkBuddy 积分** 卡现已支持 dsh-xdpool。多个连接插件同时使用时，可将“积分来源”选为 dsh-xdpool；支持国内／国际池的当前、全部或勾选账号。详见[适配说明](update-notes-1.9.38.md#中文)。

已安装 `dsh-workbuddy-connect` 时,其 Web 状态路由直接返回聚合积分,无需复制任何凭据:

```json
{
  "enabled": true,
  "display": "sidebar",
  "refreshMinutes": 15,
  "label": "WorkBuddy 积分",
  "labelEn": "WorkBuddy Credits",
  "unit": "CREDITS",
  "request": { "url": "http://127.0.0.1:3080/plugins/dsh-workbuddy-connect/status", "method": "GET", "headers": {} },
  "extract": { "remaining": "credits.total" }
}
```

端口和响应字段按实际本机服务调整。该示例要求对应插件已提供此路由；本插件拒绝跟随重定向，现有凭据主机白名单继续生效。

以 NewApi 的 `GET /api/usage/token` 为例(响应 `{ "code": 200, "data": { "total_granted": ..., "total_used": ..., "total_available": ..., "unlimited_quota": false } }`):

```json
{
  "enabled": true,
  "display": "both",
  "refreshMinutes": 15,
  "label": "NewApi",
  "labelEn": "NewApi",
  "unit": "USD",
  "request": {
    "url": "https://你的NewApi域名/api/usage/token",
    "method": "GET",
    "headers": { "Authorization": "Bearer {{NEWAPI_API_KEY}}" }
  },
  "extract": {
    "remaining": { "op": "divide", "path": "data.total_available", "by": 500000 },
    "maxBudget": { "op": "divide", "path": "data.total_granted", "by": 500000 },
    "spend": { "op": "divide", "path": "data.total_used", "by": 500000 },
    "unit": "USD"
  }
}
```

- `{{NEWAPI_API_KEY}}` 从 DSH 凭据库或环境变量解析(**仅请求头支持占位符**,URL 不支持占位符，可填完整地址或以单斜杠开头的宿主相对路径);
- 无限额度 token(`unlimited_quota: true`)没有 `total_available`,无法提取 `remaining`,查询会报「remaining is missing or not numeric」——请改用有限额度 token,或在中间层端点换算;
- 配置入口:设置 → 费用(额度标签)→「自定义 Provider 余额」展开配置;或直接改 `storages/cost-meter/ledger.json` 的 `config.customBalance`。

### 凭据与安全

- **变量名命名规则**:`{{VAR_NAME}}` 的参考格式为 `<ROUTE>_API_KEY`——`<ROUTE>` 对应 DSH 模型配置页(设置 → 模型)里的 Provider ID,把 ID 大写、非字母数字字符替换为下划线,例如 `openai`→`{{OPENAI_API_KEY}}`、`anthropic`→`{{ANTHROPIC_API_KEY}}`、`abc23-d`→`{{ABC23_D_API_KEY}}`。与模型页共用同一变量名,自定义余额查询与模型调用即**共用同一把密钥**(都从 DSH 凭据库解析)。该说明也展示在设置页「请求头 (JSON)」输入框上方。
- **凭据输入框**:展开条目配置后,「凭据输入」区会为请求头里出现的每个 `{{VAR}}` 占位符显示一行 write-only 输入框,密钥直接存入 DSH 凭据库（不写入插件配置和账本，不回显）,无需再手改环境变量或凭据文件。
- **明文密钥自动迁移**:旧版本把 `Bearer sk-…` 明文写在请求头里时会明文落盘;插件在启动时自动把这类明文导入 DSH 凭据库,并把头值替换为 `{{CUSTOM_BALANCE_KEY_…}}` 占位符(名称由条目 host + 头名派生,跨重启稳定),功能不受影响。此后 `ledger.json` 与下发给浏览器的配置**永不包含明文密钥**——疑似密钥头(Authorization / X-Api-Key / Bearer / sk- 前缀 / 长不透明串)一律置空,占位符与普通头照常保留。
- **凭据白名单 `allowedHosts`**:请求头携带密钥(占位符或明文)时,出站主机必须命中该白名单,否则直接拒绝——用于防止「导入他人配置」导致密钥外带。未配置白名单时放行并在日志警告一次。设置页条目面板内有「凭据白名单主机」输入框(逗号分隔)。
- **混合凭据模板**：同一头值同时含静态密钥与动态占位符时，不能自动整体迁移为嵌套凭据。插件提示待处理并阻止该值落盘、下发；请将静态部分另存为凭据，改用纯引用组合。正常的 `Bearer {{VAR}}` 或 `{{USER}}:{{PASS}}` 保留。

## 凭据失效时自动重登

很多站点的余额接口用登录会话（Cookie）鉴权，会话会随官网登录轮换。勾上「凭据失效时自动重登」之后，余额接口返回 401/403 时插件会用已保存的账号密码登录一次，再用新会话重放余额请求，并尽量把新会话写回凭据库。

### 已知站点：只填账号和密码

清枢智汇这类插件认识的站点，登录地址、请求体、会话 cookie 名都由插件内置，面板上只出现两行输入和一个按钮：

1. 展开条目，勾「凭据失效时自动重登」；
2. 在「凭据输入」里填账号、密码；
3. 点「立即登录」——立刻登录一次、写回会话、并刷新这张卡。

「立即登录」不受 30 秒冷却限制（用户手动点击总是立刻执行），但仍然单飞：连点不会并发打两次登录。「打开控制台 ↗」跳到该站点的登录页，方便先确认账号密码。

内置模板目前覆盖：

| 站点 | 余额接口主机 | 登录接口 | 会话 |
| --- | --- | --- | --- |
| 清枢智汇 TierFlow | `tierflow.cn` | `POST https://tierflow.cn/api/user/login` | `session` cookie |

模板是代码里的常量，账本里只留一个空的 `relogin: {}` 作为「已启用」的标记。这样导入他人配置时不会凭空多出登录动作，站点改版也只需要发一版插件。

### 其它站点：手填登录描述

模板没有覆盖的站点，展开面板后仍是六项手填：

| 字段 | 说明 | 例子 |
| --- | --- | --- |
| 登录地址 `relogin.url` | 登录接口地址，**必须与余额接口同一主机**且为 HTTPS（回环地址可用 HTTP） | `https://tierflow.cn/api/user/login` |
| 登录请求体 `relogin.body` | 登录请求 JSON，账号密码用 `{{变量}}` 引用 | `{"identifier":"{{TIERFLOW_ACCOUNT}}","password":"{{TIERFLOW_PASSWORD}}"}` |
| 会话 Cookie 名 `relogin.sessionCookie` | 从响应 `Set-Cookie` 取哪个 cookie 作为会话 | `session` |
| 响应会话字段 `relogin.sessionPath` | 会话在 JSON 响应里的路径（可选，与上一项二选一） | `data.token` |
| 写回凭据变量 `relogin.applyVar` | 登录成功后把新会话写回哪个凭据变量 | `TIERFLOW_COOKIE_HEADER` |
| 写回值前缀 `relogin.applyPrefix` | 拼在会话前面的固定文本 | `session=` |

填了 `relogin.url` 就以手填为准，内置模板不会覆盖它。

账号密码本身同样存进 DSH 凭据库，不出现在账本和配置里，保存后不回显。

安全边界：

- 登录地址与余额接口**必须同主机**，跨主机的配置在校验阶段就报错——插件不会把账号密码发往用户没有在查余额的那台主机。
- 登录请求**不跟随重定向**，3xx 一律拒绝；`GET`/`POST` 之外的请求体不会被发送。
- 30 秒内最多尝试一次自动登录；同一进程内并发请求共享同一次登录（单飞）。
- **没有绑定账号密码就绝不发起登录**，余额接口照旧报「登录已失效」。
- 登录失败只返回通用文案，不把密码或响应原文带进错误信息、日志和账本。

示例（清枢智汇的手填形态，与内置模板等价）：

```json
{
  "relogin": {
    "url": "https://tierflow.cn/api/user/login",
    "method": "POST",
    "body": "{\"identifier\":\"{{TIERFLOW_ACCOUNT}}\",\"password\":\"{{TIERFLOW_PASSWORD}}\"}",
    "sessionCookie": "session",
    "applyVar": "TIERFLOW_COOKIE_HEADER",
    "applyPrefix": "session="
  }
}
```

该描述也可以直接写进账本的 `customBalances[n]` 后重启 DSH 生效；导入他人配置时它会一并带过来，所以启用前请核对其中的登录地址与余额地址是否同主机。

### 哪些站点不适合

只有「账号密码换会话」的站点能这么做。API Key / OAuth / AK-SK 型的套餐（Kimi、OpenRouter、硅基流动、火山等）没有登录接口，填 Key 即可，不需要这一节。小米 MiMo、百度千帆这类走第三方 SSO（`account.xiaomi.com`、`console.bce.baidu.com`）的控制台 Cookie 站点，登录要过验证码和设备指纹，插件不做自动登录，Cookie 过期后按提示重新复制。

## 复杂计算与订阅余额

1.9.47 起，“费用 → 额度 → 自定义余额 → 解析规则 (JSON)”支持 `expression` 算式和嵌套运算。`remaining` 是剩余额度，`spend` 是已用量，`maxBudget` 是总额度；不能把接口的已用量字段直接填到 `remaining`。

例如接口返回 `{"data":{"amount_total":15000000,"amount_used":2500000}}`，且该站点使用 500000 额度单位折合 1 美元时，可以填写：

```json
{
  "remaining": {"expression": "(data.amount_total - data.amount_used) / 500000"},
  "spend": {"expression": "data.amount_used / 500000"},
  "maxBudget": {"expression": "data.amount_total / 500000"}
}
```

本例显示余额 25 美元、已用 5 美元、总额 30 美元。字段路径和换算比例按站点实际响应修改。NewAPI 的订阅对象使用 `amount_total` 和 `amount_used`，响应外层与账户余额接口有所不同，不能直接套用另一个接口的路径。[上游字段定义](https://github.com/QuantumNous/new-api/blob/main/web/src/features/subscriptions/types.ts)

如果响应的 `data.subscriptions` 是订阅数组，且每项包含 `subscription.amount_total`、`subscription.amount_used`，可先逐项计算再求和：

```json
{
  "remaining": {
    "op": "sum",
    "path": "data.subscriptions",
    "value": {"expression": "(subscription.amount_total - subscription.amount_used) / 500000"}
  },
  "spend": {
    "op": "sum",
    "path": "data.subscriptions",
    "value": {"expression": "subscription.amount_used / 500000"}
  },
  "maxBudget": {
    "op": "sum",
    "path": "data.subscriptions",
    "value": {"expression": "subscription.amount_total / 500000"}
  }
}
```

数组须对应要展示的有效订阅。已有“路径”“常量”“add/subtract 的 paths”和“divide 的 path/by”规则继续使用；新规则用 `args` 嵌套，例如：

```json
{"remaining":{"op":"divide","args":[{"op":"subtract","args":["data.amount_total","data.amount_used"]},500000]}}
```

算式支持 `+ - * / % **`、括号、数组下标，以及 `min`、`max`、`abs`、`round`、`floor`、`ceil`。不运行 JavaScript。字段缺失、非数值、除零和非有限结果会报告解析失败，不会显示为余额 0。

`sum` 还支持可选的 `where` 对象：只有所有指定字段都与给定值精确相等的数组项才会参与求和，例如 `{"op":"sum","path":"data","where":{"provider":"workbuddy"},"value":{"expression":"windows[2].limit"}}`。`where` 最多 16 个字段，键名不能是 `__proto__` / `prototype` / `constructor`。

## 侧栏跳转链接

在“费用 → 额度”展开任一自定义余额条目，填写“跳转链接（可选）”（`dashboardUrl`）。链接可指向中转站账户、充值或控制台页面，使用完整 HTTP(S) 地址，不能包含用户名或密码。保存后，侧栏余额行或进度卡的名称旁显示跳转箭头；点击箭头打开新标签页，不触发余额刷新。各条目独立设置，留空时不显示链接。余额接口 URL、请求头和凭据不会被用作跳转链接。

## 跟随 DSH 随机端口

在 **设置 → 费用 → 额度 → 自定义 Provider 余额** 中，请求 URL 可以填写以单个 `/` 开头的路径：

```json
{
  "enabled": true,
  "label": "WorkBuddy 积分",
  "unit": "CREDITS",
  "request": { "url": "/plugins/dsh-workbuddy-connect/status" },
  "extract": { "remaining": "credits.total" }
}
```

插件在查询时读取 DSH `webServer.port`，访问当前宿主的本机 HTTP 服务。端口改变后旧余额缓存失效，配置仍保存相对路径。服务尚未监听时提示稍后重试；不会扫描端口、改写账本中的 URL，或把浏览器提供的 origin 当作查询目标。`//host/path`、反斜杠和带凭据的 URL 不被接受，重定向不会被跟随。

`dsh-workbuddy-connect` 的状态路由与独立部署的 WorkBuddy2API 是两种来源。只有宿主内注册的路由使用相对路径；独立服务填写其实际 URL。

## 局域网 HTTP

HTTPS 和本机回环 HTTP 继续可用。访问 `http://192.168.1.20:8790` 等非回环地址时，在同一条余额配置中：

1. 在凭据白名单填写准确的 `192.168.1.20:8790`。
2. 勾选“允许非回环 HTTP”。

这对应 `allowedHosts: ["192.168.1.20:8790"]` 和 `allowInsecureHttp: true`。两个条件缺一不可；白名单按准确的主机和端口匹配，不接受 `192.168.*.*`。HTTP 会明文传输请求头中的凭据，开关默认关闭。已有 CLIProxyAPI 网关配置仍使用其原有的同名开关和白名单。

## WorkBuddy2API 积分预设

点击 **+ WorkBuddy2API 积分**，会创建一条默认关闭的可编辑配置：

```json
{
  "label": "WorkBuddy2API 积分",
  "unit": "CREDITS",
  "refreshMinutes": 15,
  "request": {
    "url": "http://127.0.0.1:8790/api/credits/expiry?package_limit=1",
    "method": "GET",
    "headers": { "X-Admin-Token": "{{WORKBUDDY2API_ADMIN_TOKEN}}" }
  },
  "extract": { "remaining": "summary.available_remaining" },
  "allowedHosts": ["127.0.0.1:8790"],
  "allowInsecureHttp": false
}
```

填入实际地址和端口，在凭据输入框保存 WorkBuddy2API 管理后台的 **X-Admin-Token**，再启用卡片。该令牌与模型推理 API Key 不同；过期后需要更新。密钥通过 DSH 凭据库保存，不写入上述配置。修改服务地址时同步修改白名单。

显示的是**活跃账号池的可用积分**，不与美元费用换算，也不把仅覆盖部分账号的到期快照 `summary.total_remaining` 当成全部余额。没有可信的总额度就不编造进度条上限。查询只读取服务器已有统计，不发模型请求、不触发账号积分刷新任务。`package_limit=1` 缩小不需要的积分包明细；插件只保留提取后的数字。

上游契约核对于 2026-10-18，commit `02f82cdf3282475ce3c1e87f01afdc044636f549`：

- [积分路由和汇总字段](https://github.com/xiaofan6ya/workbuddy2api/blob/02f82cdf3282475ce3c1e87f01afdc044636f549/admin/routers/credits.py)
- [X-Admin-Token 鉴权](https://github.com/xiaofan6ya/workbuddy2api/blob/02f82cdf3282475ce3c1e87f01afdc044636f549/admin/security.py)
- [默认监听端口](https://github.com/xiaofan6ya/workbuddy2api/blob/02f82cdf3282475ce3c1e87f01afdc044636f549/admin/config.py)

本轮验证包括真实本地 HTTP 服务的随机端口切换、配置往返和合成 WorkBuddy2API 响应；未连接用户的真实 WorkBuddy2API 账号。

贡献来源：@Jav1es 在 [#311](https://github.com/Han-1413141/dsh-cost-meter/issues/311) 提供随机端口复现及相对路径建议；@snhun 在 [#309](https://github.com/Han-1413141/dsh-cost-meter/issues/309) 提出局域网 HTTP 需求，在 [#310](https://github.com/Han-1413141/dsh-cost-meter/issues/310) 提出 WorkBuddy2API 接入需求。

## Magpie WorkBuddy 积分示例

在 **费用 → 额度 → 自定义 Provider 余额** 点击「添加配置」，填入：

```json
{
  "label": "Magpie WorkBuddy 积分",
  "unit": "CREDITS",
  "refreshMinutes": 5,
  "request": {
    "url": "http://127.0.0.1:3425/v1/magpie/quotas",
    "method": "GET",
    "headers": {}
  },
  "extract": {
    "remaining": { "op": "sum", "path": "data", "where": { "provider": "workbuddy" }, "value": { "expression": "windows[2].limit * windows[2].remaining / 100" } },
    "maxBudget": { "op": "sum", "path": "data", "where": { "provider": "workbuddy" }, "value": { "expression": "windows[2].limit" } },
    "spend": { "op": "sum", "path": "data", "where": { "provider": "workbuddy" }, "value": { "expression": "windows[2].limit * windows[2].used / 100" } }
  },
  "allowedHosts": ["127.0.0.1:3425"],
  "allowInsecureHttp": false
}
```

Magpie 的 `/v1/magpie/quotas` 会返回多个 provider 和多个账号；`sum` 规则里的 `where` 按字段精确筛选，只汇总 `provider=workbuddy` 的账号，不会把 Trae、MiniMax 等其他账号的额度加进来。每个 WorkBuddy 账号的 `used` / `remaining` 是百分比（0–100），`limit` 是积分总量，因此示例用 `limit * percentage / 100` 换算成绝对积分，并取 `windows[2]`（`Total credits`，即基础额度 + 额外额度）作为总积分口径。若只想看基础月度额度，把三处 `windows[2]` 改为 `windows[0]`；只看额外积分改为 `windows[1]`。

Magpie 在本机运行（默认 `127.0.0.1:3425`）时无需 API Key；若 Magpie 在其它主机或开启了鉴权，请把 URL 改成实际地址，在请求头加入 `Authorization: Bearer {{MAGPIE_API_KEY}}`，在白名单填写准确的 `主机:端口`，然后在凭据输入框保存该密钥。优先使用 HTTPS；只有访问非回环 HTTP 地址时才勾选「允许非回环 HTTP」。查询只读取 Magpie 已有统计，不发模型请求。

该预设不依赖官方 WorkBuddy 桌面登录或 WorkBuddy 连接插件；已经安装 `dsh-magpie-quota` 的用户也可以继续使用那个插件，二者展示互不影响。

## Fireworks.ai

在「费用 → 额度」点击「+ Fireworks.ai」，展开卡片，填写返回剩余余额的完整 HTTPS 地址、对应的允许主机及 JSON 字段。预设使用 USD 和 `FIREWORKS_API_KEY` 凭据，默认允许 `api.fireworks.ai`。自有网关请改用该网关对应的主机和凭据。若接口返回 `{"wallet":{"available":12.5}}`，将解析规则设为 `{"remaining":"wallet.available"}`。启用后可手动刷新，查询成功后在侧栏显示；卡片上的开关控制侧栏可见性。

Fireworks 的公开账单摘要提供按时间段统计的费用。插件将余额接口留给用户填写；可直接在 Fireworks 控制台查看预付费余额。[官方账单接口](https://docs.fireworks.ai/api-reference/get-billing-summary) · [预付费说明](https://docs.fireworks.ai/faq-new/billing-pricing/how-does-billing-and-credit-usage-work)

In **Cost → Quotas**, add **Fireworks.ai** and configure a trusted HTTPS endpoint returning your remaining balance. Enter its exact allowed hostname and the JSON path for the remaining amount. Save the endpoint credential in DSH, then enable the source. The result shows the balance, its unit and the last successful lookup time. Fireworks' documented billing summary reports spending over a date range. The billing console is available from the card.
