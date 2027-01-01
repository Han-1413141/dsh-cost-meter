# Features and screenshots

[简体中文](features.md) · [Home](../README.en.md)

Screenshots use sample data. Select an image for full resolution.

## Conversations and calls

The **Conversation**, **Today** and **All time** views in **Billing** hide the chat composer so charts and records extend to the bottom of the pane. Return to chat to continue editing your draft. Pending approvals, plan reviews and questions remain available.

Composer, header and turn cost entries have independent switches. Open a conversation’s details to view categories, treemaps, agent ownership or a step heatmap, then inspect each call’s rates, tokens, inputs and tool results.

On hosts with conversation tabs, **Billing** shows usage, categories, input and output costs, call trends, ownership and records together. In **Cost by category**, switch between **Categories**, **Ownership** and **Step heatmap** in place. Select a heatmap cell for step details and press Esc to return. Individual calls still show the provider and model. The tab uses the same treemap as the cost dialog. It shows known costs by activity by default. Select a group header to zoom in, or a colored tile to filter the steps below. In **By agent**, select a member header to see their activities. The expand button opens the full chart. The ownership panel lists each member’s own costs. With four or more active members, it spans the full width and compares the main conversation with the combined member total. Members appear in columns ranked by their own costs. Select a name to see only that member’s steps. The **Ownership** tree in the category card includes descendants. **Include subagents** also updates the composer total and leaves recorded charges unchanged.

**Conversation** shares the original dialog’s cost basis. Choose API cost, Plan equivalent or both. The chart spans every call in that selection. Switch between cost, tokens and cache hit rate. Focus the chart and use the arrow keys, Home or End to select a call, then press Enter to inspect it. For histories with large spikes, you can switch between square-root and linear scales. Scroll down to see multiple rows of records. Paging the list keeps the full chart in view when you scroll back up. Select a step or call to check usage and rates. **View call content** loads its contents on demand. Charts use available call logs and flag missing prices. Percentages use known costs. Exports retain both amounts.

**Today** compares usage so far with yesterday’s full day and the average of the previous seven calendar days. Inspecting earlier bars keeps rankings and exports limited to today.

**All time** covers the retained ledger. For longer histories, use the last 7 or 30 days. The chart shows the peak day, the calendar-day average and the number of days with calls. Select a bar to inspect its day or date range.

Both views let you chart cost, calls or tokens. Select a model to filter the results, then a conversation to inspect its calls. Changing the cost basis preserves both filters. The total combines API cost and Plan usage valued at API rates. Calls and tokens span all cost bases.

Below the ownership panel, switch between **Steps**, **Calls**, **By turn** and **By type**. Selecting a member filters only the steps.

[Conversation and turn details](screenshots/billing-tab-en.png) · [Today](screenshots/billing-today-en.png) · [All-time summary](screenshots/billing-summary-en.png) · [Statistics and call details](billing-statistics.md#english) · [Context costs](context-costs-design.md)

[![DeepSeek Harness desktop showing the account balance, turn cost and Codex quotas](images/conversation-light.png)](images/conversation-light.png)

| Conversation distribution | Parent/subagent ownership |
| --- | --- |
| [![Conversation distribution](images/treemap.png)](images/treemap.png) | [![Parent/subagent ownership](images/agents.png)](images/agents.png) |

| Step heatmap | Call rates and tokens |
| --- | --- |
| [![Step heatmap](images/step-costs.png)](images/step-costs.png) | [![Call rates and tokens](images/call-details.png)](images/call-details.png) |

## Statistics, budgets and exports

Today’s sessions and rankings use current session titles. Enable subagent costs to roll ordinary subagent usage into the parent in both views. Expand the Mnemon idle review group to inspect individual runs. To group other plugins, enter one `prefix=label` rule per line under Background task owner ID prefixes in Display settings, for example `daily-review-owner-=Daily review`.

**Include subagents in session cost** turns on for new installations and once on upgrade, even if previously disabled. The plugin remembers your choice thereafter. **Turn cost** includes the main conversation and calls from subagents, including nested ones, within the turn’s start and end times. Click **Subagents included** in the conversation’s **Billing** tab to show only the main conversation. Expand the amount to see subagent charges separately. The setting leaves the ledger unchanged.

Background tasks appear separately in the expanded details and never count toward Turn cost. Their start times determine which main turn in the same workspace they appear under. They may be unrelated to that turn. The latest turn refreshes about every eight seconds while expanded.

Filter costs by date, provider and model. Inspect API charges, Plan equivalents, cache hit rates, token composition and model rankings. Budgets cover today, the current month, all time or custom dates and warn at configured thresholds. Export cost records for one or all retained conversations as CSV summaries, per-call CSV or JSON.

[Statistics and exports](billing-statistics.md#english) · [Billing rules](billing.en.md)

| Overview and budgets | Trends and rankings |
| --- | --- |
| [![Overview and budgets](images/overview.png)](images/overview.png) | [![Trends and rankings](images/statistics.png)](images/statistics.png) |

| Cache and model statistics | Conversation export |
| --- | --- |
| [![Cache and model statistics](images/efficiency.png)](images/efficiency.png) | [![Conversation export](images/export.png)](images/export.png) |

## Subscription quotas and balances

In Settings → Cost → Quotas, turning on **Check quota** expands the [provider card](images/quota-cards-en.png). Turning it off collapses the card. Click the blue arrow or provider name to show or hide settings without changing the switch.

Plan cards display usage windows, percentages and reset times. Enabled cards retain their status and retry action when credentials are missing or queries fail. Sources include Codex / ChatGPT subscriptions, OpenCode Go, Coding Plan providers and WorkBuddy credits. CLIProxyAPI and Antigravity-Manager show per-account quotas. Custom balances support HTTP endpoints, credential references, response extraction and dashboard links.

Codex warns separately for the 5h and 7d windows. In the compact sidebar, gray shows usage, the colored segment on the right shows remaining quota, and the tick marks elapsed time. If gray extends past the tick, usage is ahead of time. Without a valid reset time the tick is omitted. Hover for details. When the source reports reset credits, the card shows the available count and the compact timeline marks known expiries with ▽. Hover to see expiry times in Hong Kong time (HKT) and how much earlier each window could reset.

### Codex reset alerts and credit advice

Go to Settings → Cost → Display → Sidebar or Composer → Codex quota. The controls are shared. Codex quota queries remain opt-in. Once enabled, **global reset and grant alerts are on by default**, including after upgrades. The first popup lets you keep alerts, disable them or open Settings to adjust all three options.

| Option | Default | What appears |
| --- | --- | --- |
| Global reset and grant alerts | On | Corroborated, high-confidence dated announcements, recent global resets and reliable grant reports within the past two hours. Changes to model odds alone never trigger a popup. |
| Third-party reset forecast | Off | A purple ◆ marks an announced deadline inside the current window. ▽ still marks credit expiry. Hover for details in the narrow sidebar, text-only view and composer. |
| Alert 24h before reset credit expiry | Off | A local reminder when the earliest known expiry is within 24 hours. |

**When to use a credit.** Check which allowance is likely to run out first. For example, 80% used two hours into a five-hour window leaves about half an hour at the same pace. Consider the earliest-expiring credit if you still need to work then. If a scheduled refresh or a likely global reset is close and you can wait, save the credit. With plenty of quota left, consider bringing planned work forward. Unused quota does not stack after a global reset. A grant by itself does not refill quota. Check your account for eligibility, covered allowances and delivery. See [OpenAI’s reset rules](https://help.openai.com/en/articles/20001498-how-resets-work-in-codex).

Advice uses the current windows and up to six in-memory readings per window. For sustained acceleration, the last 10–30 minutes can flag a shortfall within the next 90 minutes. Switching sources, a new window, falling usage or a long gap discards the old trend. Thin samples do not produce a depletion time. The plugin never redeems credits or changes billing.

**Reading the forecast.** [codex-reset.com](https://codex-reset.com/) is an unofficial tracker and may be late or wrong. Dated alerts require a consistent type and deadline and a signal score of at least 85. Signal scores are separate from the 24h and 48h probabilities. The tooltip shows independently validated pairs for a global reset or new credit and for a global reset alone, when available. Select ◆ or the source link to visit the site.

**Requests and privacy.** The host queries the fixed [forecast endpoint](https://codex-reset.com/api/forecast) only while a foreground view shows valid Codex quota and at least one of the first two options is enabled. Alerts check about once a minute. About every ten minutes a [feed](https://codex-reset.com/api/feed) check for grants and reported resets replaces one forecast poll. Forecasts alone refresh after ten minutes or at an earlier publisher expiry, at most once a minute. All views share requests and cache, respect rate limits and use a 12-second timeout. Data expires at the earlier of the publisher’s deadline and 30 minutes. Turn off both online options to stop requests. Alerts appear in the app only.

The site sees the request IP, plugin name, version and project URL. The request omits account details, cookies, keys, usage, sessions and ledger data and does not follow redirects. The browser stores only the type and timestamp of up to 24 recent notices for deduplication.

The default GLM Coding Plan account can use DSH's `ZAI_CODING_CN_API_KEY` for `zai-coding-cn`. The plugin sends this key only to `open.bigmodel.cn`. An existing `ZAI_API_KEY` takes priority. If all available endpoints reject it, the plugin tries the mainland credential and identifies the source on success. Additional accounts use only their own keys.

For [qoder2api-hub](https://github.com/shuishuipingan/qoder2api-hub), search for Qoder2API in Cost → Quotas and add a card. Check that the gateway URL (default `http://127.0.0.1:8790`) points to your own hub before entering the panel password and enabling checks. DSH stores the password in its credential store. The plugin uses a panel session to read cached snapshots. Refreshing the card does not request a credit refresh from the upstream provider.

The first sidebar page sums the available personal balances. Click the page number or press Enter or Space to see each full nickname, region and pool breakdown. Shared pools appear separately to avoid double counting across accounts. The card indicates when the list exceeds 128 accounts or 32 personal pools per account.

[Providers and credentials](model-and-plan-adaptation.en.md) · [Balance credentials](balance-credentials.md) · [Custom balances](custom-balance-sources.en.md) · [Gateway setup](cliproxyapi-quota.md) · [SuperGrok](supergrok-quota.md#english)

| Plan quota windows | Codex / ChatGPT sources |
| --- | --- |
| [![Plan quota windows](images/quotas.png)](images/quotas.png) | [![Codex / ChatGPT sources](images/codex-quota.png)](images/codex-quota.png) |

| Gateway account quotas | Custom balance configuration |
| --- | --- |
| [![Gateway account quotas](images/gateway.png)](images/gateway.png) | [![Custom balance configuration](images/custom-balance.png)](images/custom-balance.png) |

## Model prices and pricing alerts

The catalog groups models by provider, with automatic matching, manual mappings and custom rates. Base, peak and off-peak tiers have separate rates and multipliers; channels can set their own hours and holidays. Schedule bars show the current tier and countdown, with optional popup and system notifications before a price change. DeepSeek synchronization and OpenRouter catalog updates retain their respective price sources.

[Custom prices](custom-model-prices.md) · [Channel schedules](provider-peak-schedules.md) · [Pricing alerts](peak-alert.en.md) · [OpenRouter catalog](openrouter-prices.md)

| Model matching and prices | Peak rules and alerts |
| --- | --- |
| [![Model matching and prices](images/model-pricing.png)](images/model-pricing.png) | [![Peak rules and alerts](images/peak-pricing.png)](images/peak-pricing.png) |

## Historical usage and storage

Below the token heatmap, Usage shows today's top three models by token count. Shares include all visible models in the selected period. If today has no model data, the view defaults to the last 90 days. History shows the last three active dates, and Today's sessions lists the three busiest sessions by token count. Expand either section for a daily breakdown or the all-time session ranking. Token Plan shows up to three windows with the highest percentages used. Expand it for token and equivalent cost estimates per 1% of quota and for the full window.

Open Billing history storage to configure retention and preview cleanup. Open History data to import pre-installation conversations. JSONL and better-session SQLite backends are supported, together with read-only usage snapshots from external tools. Editing prices preserves historical amounts. Explicit repricing requires confirmation and creates a backup.

[Plan statistics](token-plan-stats.md#english) · [Retention](pricing-history-storage.md) · [Repricing](model-history-repricing.md) · [SQLite sessions](better-session.md) · [External usage](external-usage.md)

| Token heatmap and history | Plan usage estimates |
| --- | --- |
| [![Token heatmap and history](images/usage.png)](images/usage.png) | [![Plan usage estimates](images/plan-statistics.png)](images/plan-statistics.png) |

## Local-model API-equivalent costs

The optional Local savings card filters provider IDs by prefix and shows daily, weekly, monthly and retained-history amounts at a selected reference API rate. Expand it for per-model tokens and costs; choose the reference model and tier in Display settings. [Configuration](local-savings.md#english)

## Display, themes and mobile

The display page offers clickable previews for the sidebar, composer, turn costs, quota strip and corner panel. Sidebar components support drag ordering. Choose standard, merged, compact or simple layouts; control individual amount displays, currency, exchange rate and language. Light, dark and narrow mobile layouts are supported.

[Display settings](display-settings.md) · [Sidebar layouts](sidebar-simple.md) · [Exchange rates](exchange-rates.md)

| Interactive display settings | Dark overview |
| --- | --- |
| [![Interactive display settings](images/display.png)](images/display.png) | [![Dark overview](images/overview-dark.png)](images/overview-dark.png) |

| English interface |
| --- |
| [![English interface](images/overview-en.png)](images/overview-en.png) |

<p align="center">
  <img src="images/mobile-overview.png" width="260" alt="Mobile overview">
  <img src="images/mobile-details.png" width="260" alt="Mobile cost details">
</p>
