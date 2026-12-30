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

The top row of **Billing** covers the host's local day across DSH conversations. The charts below cover the selected conversation. Copying the daily summary leaves out account details, balances and conversation titles. The overview and sidebar share the same rate. The tokens-only sidebar hides amounts.

The rate is the recorded amount, including per-request charges, divided by total tokens and multiplied by one million. Count input, cache reads, cache writes and output once. Reasoning is already included in output. With Plan totals off, **API share** spreads API costs across all tokens, including Plan usage. Enabling Plan totals adds the API equivalent of subscription usage. When there is Plan usage, the checkbox in the daily summary lets you preview this total without changing the sidebar or global settings. Neither view includes subscription fees. A dash means no tokens, no positive cost or a known gap in the receipts. A zero-cost model with tokens may be free or unpriced, so the rate is withheld. The ledger may not identify unpriced calls mixed into the same model. If a refresh fails, the original date remains visible and copying and daily or monthly references are suspended.

Open **Credit conversion** and enter credits used for the same plan and period as the reference amount. Choose a provider and plan for today, this month or Plan calls visible in the conversation. Enter a manual amount for a separate account or billing window. For example, 1,600 credits with an API equivalent of $64 gives $0.04 per credit. Convert 1,000 credits to $40 or reverse the calculation. The estimate depends on your usage mix. Reopen the dialog to load an updated reference. Calculations never redeem credits or change the ledger.

### Installing during a turn

Turn cost estimates the entire turn from this session’s log, including calls recorded before installation. Today uses the host’s local calendar day. If live charges already exist for the same session during the first import, the plugin checks the models, call counts, token categories and amounts against the log. It backs up the ledger before adding verified earlier usage. An upgrade also checks existing sessions from the first automatic import day once.

For example, a ¥0.20 call before installation and a ¥0.50 call afterward contribute ¥0.70 to Today when both are verified and started on the same day. A request started before midnight belongs to the previous day. Turn cost can still exceed Today if the turn crosses midnight or if missing logs, ambiguous retries or inconsistent totals prevent verification. After restoring logs, run **Import pre-install history** again.

## Rates, multipliers and pricing windows

Rates are configured per million tokens in their stated currency. Base, peak and off-peak fields have individual multipliers; the effective rate is rate × multiplier. A uniform multiplier applies to all fields in the same tier.

Peak-enabled models select the tier at request start. Default peak windows are 01:00–04:00 and 06:00–10:00 UTC; weekends and configured holidays use off-peak rates. Channel settings can override hours, calendar rules and holidays; model settings take priority. Historical calls use recorded price versions and their applicable schedules.

See [custom rates](custom-model-prices.md), [channel schedules](provider-peak-schedules.md) and [alerts](peak-alert.en.md). Budget thresholds display warnings while calls remain available.

## Currency, synchronization and history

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
