# DeepSeek billing currency / DeepSeek 计价币种

## English

A new ledger can select the bundled DeepSeek USD or CNY rates once, using the active model key’s official balance or the signed-in wallet. A separate balance key, additional balance accounts or ambiguous wallets do not trigger a switch. Existing ledgers, manual rate choices and custom prices are preserved.

If the wallet later differs from the active rates, **Cost → Overview → Check billing** offers a choice. Syncing replaces matching DeepSeek rates and the default rate, including manual edits, for future calls only. If the official page is incomplete or returns the wrong currency, this action keeps the old rates. Dismissing the notice keeps your table and suppresses the same currency prompt across restarts.

**Display currency** changes how amounts are shown. **Official price currency** selects the DeepSeek price table fetched by Sync. USD prices multiplied by a display exchange rate are not the official CNY prices.

The display-currency selector lists 26 ECB reference currencies (USD, CNY, EUR, GBP, JPY, KRW, INR, HKD, SGD, AUD, CAD, CHF, NZD, BRL, MXN, ZAR, TRY, SEK, NOK, DKK, PLN, THB, IDR, MYR, PHP, ILS). CNY and EUR keep the amount recorded at the time of each call; every other currency converts at the latest daily reference rate, so its historical totals follow that rate. Switching the display currency never changes the ledger, which stays in USD.

For a CNY account, open **Settings → Cost → Prices → Official price sync**, choose **CNY**, wait for auto-save, then click **Sync from official docs** and apply. The CNY hint includes a button to select CNY; this selection alone does not fetch prices or reprice history. Check the sync result: if the CNY page is unavailable and syncing falls back to USD, the hint remains. Switching the table currency preserves recorded amounts. Historical repricing is a separate, explicitly confirmed action that creates a backup and skips records with incomplete logs. No setting changes merely because the hint appears.

For the September 2026 Flash off-peak rates, USD prices of $0.003 / $0.15 / $0.60 correspond to CNY prices of ¥0.02 / ¥1 / ¥4 per million cache-read / uncached-input / output tokens. Multiplying the USD prices by 7.2 gives ¥0.0216 / ¥1.08 / ¥4.32, 8% above that CNY table. The ratio is a comparison of those published prices, not a market exchange rate or a universal rule for every model. Sources: [DeepSeek USD prices](https://api-docs.deepseek.com/quick_start/pricing/) and [DeepSeek CNY prices](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/).

Use the matching official table when comparing bills. Exchange-rate changes apply to subsequent calls; historical statistics retain saved currency amounts. Check the model, pricing window, cache tokens and settlement time: in [issue #157](https://github.com/Han-1413141/dsh-cost-meter/issues/157), one balance test settled after about four minutes; that observation is not a guaranteed settlement interval.

## 中文

新建账本首次读到明确的 DeepSeek 美元或人民币余额时，可以直接选用对应的内置官方价表。插件只采用当前模型 Key 的官方余额或已登录账户的钱包。使用独立余额 Key、配置多个余额账号或无法判断结算币种时，插件保留原设置。升级、手动选价和自定义价格不会触发自动切换。

后续账户币种与当前价表不一致时，打开**费用 → 概览 → 计费核对**。确认同步会替换 DeepSeek 主表中同名模型和默认单价，包括手动编辑的单价，只影响后续调用。该入口收到的官方价表不完整或币种不符时，会保留原表。选择保留后，重启也不会对同一币种重复提示。

**显示币种**只决定金额如何展示；**官方价格币种**决定同步哪套 DeepSeek 价格。美元价格乘以显示汇率，不等于官方人民币报价。

展示币种选择器提供 26 种 ECB 参考汇率（USD、CNY、EUR、GBP、JPY、KRW、INR、HKD、SGD、AUD、CAD、CHF、NZD、BRL、MXN、ZAR、TRY、SEK、NOK、DKK、PLN、THB、IDR、MYR、PHP、ILS）。人民币和欧元保留每次调用发生时记录的金额，其他币种按最新每日参考汇率折算，因此历史合计会跟随该汇率变动。切换展示币种不会改动账本，账本恒以美元保存。

人民币账户请进入**设置 → 费用 → 价格 → 官方价格同步**，选择 **CNY**，等待自动保存，再点击同步并应用。提示中的按钮可以直接选择 CNY；仅选择币种不会抓取价格或重算历史。同步后应查看结果：若人民币页面不可用、回退到美元表，提示仍然保留。切换价目表币种保留已有金额；历史重定价是需要确认的独立操作，会保存备份并跳过日志不完整的记录。出现提示本身不会修改设置。

以 2026 年 9 月 Flash 谷价为例，每百万缓存读取／未命中输入／输出为 $0.003／$0.15／$0.60，对应官方 ¥0.02／¥1／¥4；美元报价乘以 7.2 后是 ¥0.0216／¥1.08／¥4.32，比这套人民币价高 8%。这个比值只描述这些报价，不是市场汇率，也不适用于所有模型。来源见上方 DeepSeek 中英文官方价格页。

对账应选择匹配的官方价格表；修改汇率用于后续调用，历史统计保留已记录的币种金额。同时核对模型、峰谷时段、缓存 tokens 和结算时间。#157 报告的一次余额实验约四分钟后才结算，这是个别观测，不是固定结算周期。
