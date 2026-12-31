# Add models from Quotas

[简体中文](quota-models.md) · [Features](features.en.md)

Open **Settings → Cost → Quotas** in DSH, search for a plan and click its icon. Enable checks with an existing credential, or follow the prompt to sign in or enter the missing fields. Account, fee and refresh settings are available on the card.

After a successful check, eligible accounts show a model selector. Choose a model and click **Add selected model**. This adds a missing model to the current route and leaves your default model unchanged. Skip this step if you only want to see quota.

- **Shared keys.** The dedicated DeepSeek balance key, personal OpenCode Go key, Kimi Code China subscription key, SiliconFlow China, Ollama Cloud, OpenKodo and ClinePass can reuse the selected account’s API key. Wallet sign-in, Go CLI login and Moonshot pay-as-you-go balances are excluded.
- **Codex subscriptions.** Choose **DSH pi-ai login** or let auto-detection find it. Once DSH reads your quota with a valid login, choose a model from the installed DSH catalog. The native `openai-codex` route uses the host’s login. Click **Refresh quota** after changing accounts. Manage other subscription logins in their respective connectors. The OpenAI API is billed separately.
- **Separate model keys.** A plan with one preset route can offer a compatible model key already saved for that route. Management tokens, cloud access key pairs, cookies and passwords are only used to query quota. For providers with several regions or plans, including Z.ai, MiniMax, Qwen and MiMo, use **Add models** and select the right route.

## Choose a route and models

Use **Add models** on a card to fetch a list, enter additional IDs or set up models without enabling quota checks. Selecting a different provider closes the previous setup panel. The **Add models** button at the top opens all built-in API routes. Use [Add API](custom-balance-sources.en.md) for a custom balance endpoint.

1. Select the provider and check the region, plan, endpoint and account. You can search by name, model ID or region.
2. Enter the provider’s model API key if needed. You can paste a key, a Bearer token, a single authorization or API key header, or a matching single-line API_KEY assignment. Avoid pasting an entire request script.
3. Keep the preselected model or choose others. Add more model IDs separated by spaces, commas or semicolons. Select up to 100 new models at a time, then confirm the selection.
4. Open the model picker in chat to use the added route. Reopen the picker if it was already open.

Entering a key or selecting a saved key can fetch models from the provider’s fixed HTTPS endpoint. Redirects are blocked. Fetching the list does not save the key or send an inference request. **Refresh list** retries the lookup. If discovery is unavailable, use the presets or enter model IDs. OpenCode Go uses the host catalog for protocol compatibility. Listed models may require additional permissions. Access and charges depend on the account, region and plan.

## Credentials and existing settings

**Save key only** writes to the current DSH credential store. The input clears after saving. Model settings contain the credential reference and public model parameters. Keys are never returned to the panel or written to the cost ledger.

- The [provider catalog](quota-model-catalog.md) identifies shared keys. Switching quota accounts clears unsaved input. Replace shared keys on the corresponding quota card. Removing the credential or account may require setting up the key again.
- To replace a separate model key, confirm its removal and enter a new one. Removing a quota account keeps separate model keys and DSH model settings.
- Compatible explicit model lists can be extended. For different configurations, the plugin preserves the existing route and uses a separate Quick route when possible. If the credential points to a different endpoint, a name conflicts or the host lacks support, check **Models** in DSH. Existing keys are never overwritten.
- If the key was saved but adding models failed, check again and retry. Check write access for a read-only credential store, or the key type and region if discovery fails.
- For model setup alone, install `dsh-model-connect` and use its default account in Settings. Both entry points share the same configuration within a DSH profile.
