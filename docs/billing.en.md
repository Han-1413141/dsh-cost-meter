# Billing rules and storage

[简体中文](billing.md) · [Home](../README.en.md)

## Cost sources

The plugin calculates costs from host-reported usage and configured rates. Input, cached input, cache writes, output and reasoning tokens use their respective rates. Separate search or web-fetch request charges are recorded separately.

- **API cost** covers metered channels and contributes to the default budget and totals.
- **Plan equivalent** values subscription calls at model rates and is recorded separately.
- **Balances and quotas** come from account or plan endpoints; locally estimated plan usage is labeled in the card.

Choose Automatic, Plan or API at channel or model level; model overrides take priority. “Include Plan totals” adds Plan equivalents to displayed sums. Subagent costs retain their own session ownership and can be included in parent views. External tools can provide [read-only usage snapshots](external-usage.md).

See [statistics and call scope](billing-statistics.md#english), [Search / Fetch charges](web-request-fees.md#english) and [Billion Context billing](billion-context-billing.md).

### Today's blended rate and credit conversion

The daily summary at the top of **Conversation** and unfiltered **Today** in **Billing** covers the host’s local day. The daily summary and conversation charts choose their cost bases independently. Plan-only usage shows the Plan equivalent, metered usage shows API cost, and mixed usage defaults to the category with more tokens. Ties use the higher amount, then API.

The daily summary, sidebar and overview use the cost and tokens from the same category. The rate divides the selected amount by its token count and multiplies by one million. Count input, cache reads, cache writes and output once. Reasoning is already included in output. API costs include per-request fees such as search and fetch. Plan equivalents use model prices and exclude subscription fees.

The sidebar shows API spending and total tokens by default. On days with Plan usage, it also shows the Plan equivalent to two decimal places. On Plan-only days, this is the only amount. Under **Display → Sidebar → Today’s usage**, select which amounts to display, toggle token usage and the rate, and choose the token units.

On mixed days, choose API, Plan or both in the daily summary above the conversation. The conversation's cost filter remembers manual choices. Select **Auto** to restore automatic selection. **Include plan totals** shows combined amounts in the overview. Changing the daily summary does not change budgets or ledger data.

If known costs and token usage are both positive, the rate remains visible even when some calls lack receipts or prices. The **≈** symbol marks rates affected by gaps the ledger can identify. Recorded tokens without a price still count in the denominator, so the rate may be too low. Missing receipts add no estimated costs or tokens. A gap traced to one category affects only that category and the combined rate.

Where the ledger has separate amounts but only a combined token count, the summary uses the larger amount and shows a dash for the separate token count and rate. Select the combined view for total usage. No rate is calculated without a positive cost and token count. After a failed refresh, the original date remains visible and credit conversion is suspended.

The daily summary offers credit conversion only for an identifiable credit plan used today and included in the selected cost basis. API usage, subscriptions without credits, unrelated accounts and past usage alone do not trigger it. When available, the value per credit appears directly in the summary. Select it to estimate amounts and tokens, change the reference or enter values manually. A known credit count needs no further input.

![Daily summary with a five-hour credit rate](screenshots/billing-unit-en.png)

- Z.ai Lite and OpenDesign can pair reported credit usage with local usage for the same five-hour or weekly window on a single account. The label identifies the period used for the rate. A window’s credit count is never reported as today’s total. Activity on other devices, hourly boundaries and the refresh interval can affect estimates.
- When every model has a credit rate, Qwen Individual, configured Qwen credit plans and SCNet credit plans support local estimates. The daily summary marks local estimates with **Est.** Hover over a rate for its source and credit count.
- For a credit count that only covers the account, select it and supply the Plan equivalent for the same period. The token count is optional. Percentages, balances, request counts, stale readings and zero usage do not trigger credit conversion.

For example, 320 credits corresponding to $12.80 and 4 million tokens imply that 1,000 credits are worth about $40 and 12.5 million tokens at the same usage mix. You can reverse the calculation. Without a reference token count the monetary estimate is still available. Reopen the dialog to update the reference. Calculations never redeem credits or change the ledger.

### Installing during a turn

Turn cost estimates the entire turn from logged calls, including those recorded before installation. New installations and the first upgrade enable **Include subagents in session cost**. You can turn it off afterward, and the setting persists across restarts. Background tasks always appear separately.

Today uses the host’s local calendar day. If live charges already exist for the same session during the first import, the plugin checks the models, call counts, token categories and amounts against the log. It backs up the ledger before adding verified earlier usage. An upgrade also checks existing sessions from the first automatic import day once.

For example, a ¥0.20 call before installation and a ¥0.50 call afterward contribute ¥0.70 to Today when both are verified and started on the same day. A request started before midnight belongs to the previous day. Turn cost can still exceed Today if the turn crosses midnight or if missing logs, ambiguous retries or inconsistent totals prevent verification. After restoring logs, run **Import pre-install history** again.

## Rates, multipliers and pricing windows

Rates are configured per million tokens in their stated currency. Base, peak and off-peak fields have individual multipliers; the effective rate is rate × multiplier. A uniform multiplier applies to all fields in the same tier.

Peak-enabled models select the tier at request start. Default peak windows are 01:00–04:00 and 06:00–10:00 UTC; weekends and configured holidays use off-peak rates. Channel settings can override hours, calendar rules and holidays; model settings take priority. Historical calls use recorded price versions and their applicable schedules.

See [custom rates](custom-model-prices.md), [channel schedules](provider-peak-schedules.md) and [alerts](peak-alert.en.md). Budget thresholds display warnings while calls remain available.

## Currency, synchronization and history

The sidebar, overview, statistics and billing pages show cost summaries to two decimal places after conversion. A positive total that rounds to zero appears as `<¥0.01` in CNY. Line items, unit rates and exports retain their precision. Totals use the original amounts, so they can differ slightly from the sum of displayed values.

The ledger stores USD costs and the CNY/EUR amounts recorded at call time. Updating today’s exchange rate preserves historical amounts. See [daily exchange rates and historical amounts](exchange-rates.md). A new installation uses the corresponding bundled DeepSeek table when a balance clearly identifies a USD or CNY wallet. The display currency stays unchanged. When the account and active rates differ, open **Cost → Overview → Check billing** to confirm a sync or keep the current rates. See [currency and settlement](billing-currency.md#english).

DeepSeek prices are parsed from official pages; OpenRouter uses its public catalog. Parsing failures retain existing rates. Synchronization is rejected when a currency change would use an incomplete official table. Custom models and channel rules follow the [synchronization rules](official-price-sync-safety.md#english).

Rate, multiplier and mapping changes apply to subsequent calls. [Explicit historical repricing](model-history-repricing.md) requires confirmation and retains a backup, original amounts and price versions; records with incomplete logs are skipped.

## Storage and credentials

- The ledger lives at `$DSH_HOME/storages/cost-meter/ledger.json`, using atomic writes and batched saves. See [retention and cleanup](pricing-history-storage.md).
- Credentials are stored through DSH credentials, excluded from ledger files and browser state, and never echoed back by the input fields. See [credential sources](balance-credentials.md).
- Configuration saves automatically. Balance and quota requests follow each source’s enable switch and refresh interval.
- Tokens and equivalent costs per 1% of quota and for the full quota window are estimated from quota readings and local usage. Usage from other tools on the same account affects the ratio. See [estimation details](token-plan-stats.md#english).
- After a monthly fee and its currency are saved in a plan card’s settings, the card divides the window’s equivalent cost by that fee and shows the payback so far and the full-quota payback. Cards without a fee are unchanged. See [monthly fee payback](token-plan-stats.md#monthly-fee-payback).

## Price references

[Models and plans](model-and-plan-adaptation.en.md) · [OpenRouter pricing](openrouter-pricing.md) · [Price research prompt](AI-PRICE-SYNC-PROMPT.en.md)
