<h1 align="center">dsh-cost-meter · DeepSeek Harness costs and quotas</h1>

<p align="center">
  <strong>English</strong> | <a href="README.md">简体中文</a><br>
  A DSH plugin for tracking costs, checking official account balances and viewing usage limits for nearly every plan type.
</p>

<p align="center">
  <img src="docs/promo.en.png" alt="dsh-cost-meter costs, balances and subscription quotas at a glance" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Han-1413141/dsh-cost-meter/releases/latest"><img src="https://img.shields.io/badge/version-1.9.156-4176E6?style=flat-square" alt="version"></a>
  <a href="https://www.npmjs.com/package/dsh-cost-meter"><img src="https://img.shields.io/npm/dm/dsh-cost-meter?label=downloads&style=flat-square&color=4176E6" alt="npm monthly downloads"></a>
  <a href="https://github.com/Han-1413141/dsh-cost-meter/stargazers"><img src="https://img.shields.io/github/stars/Han-1413141/dsh-cost-meter?label=stars&style=flat-square&color=D9A400" alt="GitHub stars"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT license"></a>
  <a href="https://github.com/Han-1413141/dsh-cost-meter/actions/workflows/dshq.yml"><img src="https://github.com/Han-1413141/dsh-cost-meter/actions/workflows/dshq.yml/badge.svg?branch=master" alt="dshq" height="20"></a><br>
  <strong>Track costs and tokens by conversation, model and call</strong><br>
  <em>Quotas for nearly every plan type in DSH · Account&nbsp;balances</em><br>
  <em>Billing statistics · Spending history · Cost treemap · Usage heatmaps · Peak pricing alerts · Budgets</em><br>
  <a href="#screenshots--walkthrough">Screenshots</a> · <a href="#installation">Install</a> · <a href="#feature-overview">Features</a> · <a href="#documentation">Docs</a> · <a href="#community">Community</a> · <a href="#contributors">Contributors</a>
</p>

## Sponsor

[<img src="docs/sponsors/modelgo.webp" alt="Project sponsor ModelGo offers 50% off DeepSeek V4.1 Flash 1214" width="100%">][modelgo-sponsor]

[ModelGo][modelgo-sponsor] is a multi-model API gateway compatible with the OpenAI and Anthropic APIs. Use one API key to access DeepSeek, Claude, GPT and Gemini in tools such as Claude Code, Codex and Cursor. The dashboard shows costs per request and lets you set workspace budgets and spending limits for individual keys.

**[Sign up][modelgo-sponsor] · Get 50% off DeepSeek V4.1 Flash 1214**

[modelgo-sponsor]: https://modelgo.ai/zh?utm_source=dsh-cost-meter&utm_medium=sponsorship&utm_campaign=github&utm_adgroup=readme

---

## Screenshots & walkthrough

[![DeepSeek Harness desktop showing the account balance, turn cost and Codex quotas](docs/images/conversation-light.png)](docs/images/conversation-light.png)

<p align="center"><sub>The sidebar and composer show the remaining five-hour and weekly Codex quotas. This screenshot uses sample data.</sub></p>

### Main views

| Cost trends and model ranking | Conversation cost distribution |
|---|---|
| [![Cost trends](docs/images/statistics.png)](docs/images/statistics.png) | [![Conversation treemap](docs/images/treemap.png)](docs/images/treemap.png) |

| Subscription quotas and balances | Display settings and interactive preview |
|---|---|
| [![Quotas and balances](docs/images/quotas.png)](docs/images/quotas.png) | [![Display settings](docs/images/display.png)](docs/images/display.png) |

Select an image for full resolution. [More views: call details, prices, history, dark themes and mobile](docs/features.en.md).

### Sidebar layouts

Switch layouts under **Settings → Cost → Display → Sidebar → Sidebar layout**. Each screenshot uses the same example balance, quota and usage.

| Standard | Compact |
|:---:|:---:|
| <a href="docs/images/sidebar-standard-en.png"><img src="docs/images/sidebar-standard-en.png" width="200" alt="Standard sidebar with stacked quota rows"></a> | <a href="docs/images/sidebar-compact-en.png"><img src="docs/images/sidebar-compact-en.png" width="200" alt="Compact sidebar with two-column quota rows"></a> |

| Simple | Combined card |
|:---:|:---:|
| <a href="docs/images/sidebar-simple-en.png"><img src="docs/images/sidebar-simple-en.png" width="200" alt="Simple sidebar with shorter rows"></a> | <a href="docs/images/sidebar-summary-en.png"><img src="docs/images/sidebar-summary-en.png" width="200" alt="Combined sidebar card with usage, balance and pricing period"></a> |

### Icons layout

The DeepSeek icon shows the balance and the current pricing period. Select it to open the details.

| Off-peak | Peak | Open during peak |
|:---:|:---:|:---:|
| [![DeepSeek icon with a blue ring during off-peak hours](docs/images/sidebar-icons-deepseek-off-peak.png)](docs/images/sidebar-icons-deepseek-off-peak.png) | [![DeepSeek icon with an orange ring during peak hours](docs/images/sidebar-icons-deepseek-peak.png)](docs/images/sidebar-icons-deepseek-peak.png) | [![DeepSeek icon open, showing the balance and the next pricing change](docs/images/sidebar-icons-deepseek-open.png)](docs/images/sidebar-icons-deepseek-open.png) |

Thanks to [@chanyuenpang](https://github.com/chanyuenpang) for proposing and implementing the Icons sidebar layout.

## Installation

If the enabled plugin shows “Not running” with a version warning, [update the affected profile](docs/install.en.md#repair-an-incompatible-installation). Desktop and Web have separate installations.

The plugin requires **Node.js ≥ 20** and pnpm available to DSH. The plugin sets no DSH version restrictions. The tested 0.3 builds (0.3.0-alpha.1, 0.3.0-rc.1, 0.3.0-rc.2, 0.3.0-rc.3, 0.3.0-rc.4 and 0.3.0-rc.5) require Node.js `^24.22.3 || >=26.13.1`. DSH 0.4.0-alpha.2, 0.4.0-rc.1, 0.4.0-rc.2, 0.4.1-alpha.1 and 0.4.1-alpha.2 have the same Node.js requirement. See the [DSH 0.4 compatibility notes](docs/host-compatibility.md).

Search for `Kimi K3.2Flash` under **Pricing → Price tables** to see USD and CNY rates. Search for TokenRiver to review retail rates or select a negotiated discount. See the [December model coverage and pricing notes](docs/provider-pricing-2026-12.md) for sources and billing units.

```sh
dsh plugin --profile web add dsh-cost-meter
```

Restart `dsh web` after installation or updates. **Desktop** uses its bundled CLI and the `desktop` profile; follow the [Desktop guide](docs/install-troubleshooting.md#desktop-安装与更新).

<details>
<summary>Windows installer / pinned version</summary>

The PowerShell installer resolves the current stable npm release and defaults to the `web` profile. Use it if installing by name selects an older version:

```powershell
irm https://raw.githubusercontent.com/Han-1413141/dsh-cost-meter/v1.9.156/install.ps1 | iex
```

Install a pinned Git tag:

```sh
dsh plugin --profile web add github:Han-1413141/dsh-cost-meter#v1.9.156
```

See [installation and updates](docs/install.en.md) for uninstalling or installing without Git.

</details>

Current release **v1.9.156**: [release notes](docs/release-notes/v1.9.156.md) · [troubleshooting](docs/install-troubleshooting.md)

The Cost interface now offers [30 languages](docs/display-settings.md#界面语言--interface-language). Open **Settings → Cost → Display** and expand **General · appearance, currency and language**. Under **Language**, choose **Follow DSH (auto)** or select a language manually.

Thank you to [@VallCrouge](https://github.com/VallCrouge) for proposing Russian support in [Discussion #768](https://github.com/Han-1413141/dsh-cost-meter/discussions/768) and supplying Russian translations for 568 main UI strings, 1,591 inline strings, the plugin title and description, and the package and registry descriptions. The project prepared the other new languages separately.

In **Cost → Overview**, select **Local DSH** and expand **All time** to see the cost of failed calls and successful retries. Both are included in the local total. Failures without usage receipts show a count only. [Check older ledgers](docs/billing-statistics.md#failed-requests-and-retries)

After you enable Codex quota in **Settings → Cost → Display → Sidebar or Composer → Codex quota**, global reset and grant alerts are on by default. You can turn them off there or in the popup settings. Hover over your quota for credit advice. [Alerts and third-party requests](docs/features.en.md#codex-reset-alerts-and-credit-advice)

[OpenCode Go setup](docs/opencode-go-credentials.md) · [CommandCode provider and accounts](docs/commandcode-provider.md)

Under **Settings → Cost → Quotas**, enable **OpenKodo** and enter its API key or set `OPENKODO_API_KEY`. The quota card shows five-hour, seven-day and monthly usage, each with its own reset time. [OpenKodo API](https://openkodo.dev/docs/api#subscription-usage-for-quota-plugins)

Enable **Ollama Cloud** under **Settings → Cost → Quotas** and enter your API key or set OLLAMA_API_KEY in the host environment. Current plans show monthly credits and purchased balances. Legacy plans show session and weekly limits. Select **Hide** on any channel card to move it into **Hidden quotas** at the bottom of the page. Restore it there at any time. Queries and sidebar placement keep their existing settings. [Ollama balance API](https://docs.ollama.com/api/balance)

Enable SCNet under Quota and choose **Sign in to SCNet to check usage**. Sign in on the website in the dedicated window to see credits used and the limit across devices. No other DSH plugin is required. [Sign-in and fallback options](docs/scnet-official-snapshot.md#english)

The Magpie gateway can group credits by provider across accounts and show only the total remaining credits.

## Feature overview

- **[Add a quota provider](docs/custom-balance-sources.en.md)** — Find a plan in Quotas, click its icon and follow the sign-in or setup prompt. Existing credentials can be reused. Use **Add API** or **Record manually** for unlisted providers.
- **[Quick model setup](docs/quota-models.en.md)** — After a successful check, eligible accounts can select a model and click **Add selected model**. Codex supports DSH’s native pi-ai sign-in. For other routes use **Add models** to choose a region and enter an inference key, or use the standalone [dsh-model-connect](https://www.npmjs.com/package/dsh-model-connect) plugin.

- **Conversation and call costs**: Cost entries in the composer, header and each turn. Inspect rates, tokens, recorded inputs and tool results, including parent/subagent cost attribution.
- **Statistics and exports**: Filter by date, provider and model; inspect trends, rankings, cache hit rates and token heatmaps. Export one or all retained conversations, and view local-model API-equivalent costs separately.
- **Quotas and balances**: Codex / ChatGPT, OpenCode Go, MiniMax, Claude, GLM, Kimi, Qianwen, MiMo, OpenDesign and other plans, plus CLIProxyAPI multi-account quotas, Qoder2API personal and shared credits, and custom HTTP balance sources.
- **Multi-provider pricing**: Automatic model matching, editable rates and multipliers, and peak/off-peak tiers. Sync DeepSeek official prices and the OpenRouter catalog; separate API charges from Plan equivalents.
- **Budgets and pricing alerts**: Daily, monthly, cumulative or custom-date budgets. Peak/off-peak schedules and countdowns, with popup and system notifications before a change.
- **Display and history**: Configure sidebar cards, composer entries, quota strips and turn costs. Choose from 30 interface languages and use dark themes or mobile layouts. Import history and manage retention and storage.

See [features and screenshots](docs/features.en.md) for entry points and [model and plan support](docs/model-and-plan-adaptation.en.md) for providers and credentials.

## Documentation

| Topic | Guides |
|---|---|
| Setup and use | [Install, update and uninstall](docs/install.en.md) · [Troubleshooting](docs/install-troubleshooting.md) · [Display settings](docs/display-settings.md) |
| Statistics and billing | [Billing rules](docs/billing.en.md) · [Statistics and details](docs/billing-statistics.md#english) · [Models and plans](docs/model-and-plan-adaptation.en.md) · [Peak schedules](docs/provider-peak-schedules.md) |
| Balances and quotas | [Credentials](docs/balance-credentials.md) · [Custom balances](docs/custom-balance-sources.en.md) · [Gateway quotas](docs/cliproxyapi-quota.md) · [SuperGrok](docs/supergrok-quota.md#english) · [Plan estimates](docs/token-plan-stats.md#english) |
| History and storage | [Retention and cleanup](docs/pricing-history-storage.md) · [Repricing](docs/model-history-repricing.md) · [External usage](docs/external-usage.md) · [Ledger recovery](docs/ledger-lock-recovery.md#english) |
| Development | [Architecture and development](docs/architecture.en.md) · [Contributing](CONTRIBUTING.md) · [Host compatibility](docs/host-compatibility.md) |
| Releases | [Update history](docs/UPDATE-HISTORY.md) · [CHANGELOG](CHANGELOG.md) |

## Community

[Open an issue](https://github.com/Han-1413141/dsh-cost-meter/issues) with plugin and host versions, reproduction steps and relevant logs. The WeChat group is available for usage questions and feature discussions.

<p align="center">
  <a href="docs/community-wechat.png"><img src="docs/community-wechat.png" alt="WeChat QR code for dsh-cost-meter 插件交流 6 群" width="280"></a>
</p>

## Contributors

Thanks to everyone who contributes reports, ideas, documentation and code. [View contributions on GitHub](https://github.com/Han-1413141/dsh-cost-meter/graphs/contributors).

<!-- contributors:start -->
<p>
<a href="https://github.com/Han-1413141" title="@Han-1413141"><img src="https://avatars.githubusercontent.com/u/209751045?s=96" alt="@Han-1413141" width="48" height="48"></a>
<a href="https://github.com/UNscientific-9" title="@UNscientific-9"><img src="https://avatars.githubusercontent.com/u/128057826?s=96" alt="@UNscientific-9" width="48" height="48"></a>
<a href="https://github.com/Oct1AtJoe" title="@Oct1AtJoe"><img src="https://avatars.githubusercontent.com/u/140482860?s=96" alt="@Oct1AtJoe" width="48" height="48"></a>
<a href="https://github.com/chanyuenpang" title="@chanyuenpang"><img src="https://avatars.githubusercontent.com/u/700662?s=96" alt="@chanyuenpang" width="48" height="48"></a>
<a href="https://github.com/yyc001" title="@yyc001"><img src="https://avatars.githubusercontent.com/u/37399792?s=96" alt="@yyc001" width="48" height="48"></a>
<a href="https://github.com/kongxiangyiren" title="@kongxiangyiren"><img src="https://avatars.githubusercontent.com/u/72970235?s=96" alt="@kongxiangyiren" width="48" height="48"></a>
<a href="https://github.com/kevindawn11-hash" title="@kevindawn11-hash"><img src="https://avatars.githubusercontent.com/u/230747029?s=96" alt="@kevindawn11-hash" width="48" height="48"></a>
<a href="https://github.com/abworks-dev" title="@abworks-dev"><img src="https://avatars.githubusercontent.com/u/100452806?s=96" alt="@abworks-dev" width="48" height="48"></a>
<a href="https://github.com/WinterXMQ" title="@WinterXMQ"><img src="https://avatars.githubusercontent.com/u/3694982?s=96" alt="@WinterXMQ" width="48" height="48"></a>
<a href="https://github.com/LetterXbox" title="@LetterXbox"><img src="https://avatars.githubusercontent.com/u/82464405?s=96" alt="@LetterXbox" width="48" height="48"></a>
<a href="https://github.com/OMSociety" title="@OMSociety"><img src="https://avatars.githubusercontent.com/u/85862362?s=96" alt="@OMSociety" width="48" height="48"></a>
<a href="https://github.com/YiHui-Liu" title="@YiHui-Liu"><img src="https://avatars.githubusercontent.com/u/30190271?s=96" alt="@YiHui-Liu" width="48" height="48"></a>
<a href="https://github.com/gongfpp" title="@gongfpp"><img src="https://avatars.githubusercontent.com/u/22683417?s=96" alt="@gongfpp" width="48" height="48"></a>
<a href="https://github.com/SternChiri" title="@SternChiri"><img src="https://avatars.githubusercontent.com/u/103919801?s=96" alt="@SternChiri" width="48" height="48"></a>
<a href="https://github.com/yanzhaohui1999" title="@yanzhaohui1999"><img src="https://avatars.githubusercontent.com/u/64406210?s=96" alt="@yanzhaohui1999" width="48" height="48"></a>
<a href="https://github.com/ideascf" title="@ideascf"><img src="https://avatars.githubusercontent.com/u/5330706?s=96" alt="@ideascf" width="48" height="48"></a>
<a href="https://github.com/Rutarosha" title="@Rutarosha"><img src="https://avatars.githubusercontent.com/u/156592805?s=96" alt="@Rutarosha" width="48" height="48"></a>
<a href="https://github.com/Naposonic" title="@Naposonic"><img src="https://avatars.githubusercontent.com/u/28785442?s=96" alt="@Naposonic" width="48" height="48"></a>
<a href="https://github.com/GnaneshKunal" title="@GnaneshKunal"><img src="https://avatars.githubusercontent.com/u/20211167?s=96" alt="@GnaneshKunal" width="48" height="48"></a>
<a href="https://github.com/CDeZT" title="@CDeZT"><img src="https://avatars.githubusercontent.com/u/219222753?s=96" alt="@CDeZT" width="48" height="48"></a>
<a href="https://github.com/zqcing678" title="@zqcing678"><img src="https://avatars.githubusercontent.com/u/62373482?s=96" alt="@zqcing678" width="48" height="48"></a>
<a href="https://github.com/liooil" title="@liooil"><img src="https://avatars.githubusercontent.com/u/11557619?s=96" alt="@liooil" width="48" height="48"></a>
<a href="https://github.com/hi-wenw" title="@hi-wenw"><img src="https://avatars.githubusercontent.com/u/136070013?s=96" alt="@hi-wenw" width="48" height="48"></a>
<a href="https://github.com/wegret" title="@wegret"><img src="https://avatars.githubusercontent.com/u/72203526?s=96" alt="@wegret" width="48" height="48"></a>
<a href="https://github.com/ZhanRuiXin" title="@ZhanRuiXin"><img src="https://avatars.githubusercontent.com/u/274984484?s=96" alt="@ZhanRuiXin" width="48" height="48"></a>
<a href="https://github.com/aaronlei" title="@aaronlei"><img src="https://avatars.githubusercontent.com/u/16218247?s=96" alt="@aaronlei" width="48" height="48"></a>
<a href="https://github.com/abworks" title="@abworks"><img src="https://avatars.githubusercontent.com/u/7550337?s=96" alt="@abworks" width="48" height="48"></a>
<a href="https://github.com/baisebaoma" title="@baisebaoma"><img src="https://avatars.githubusercontent.com/u/55008707?s=96" alt="@baisebaoma" width="48" height="48"></a>
<a href="https://github.com/cftest120241104-lang" title="@cftest120241104-lang"><img src="https://avatars.githubusercontent.com/u/265484364?s=96" alt="@cftest120241104-lang" width="48" height="48"></a>
<a href="https://github.com/korion3" title="@korion3"><img src="https://avatars.githubusercontent.com/u/166224934?s=96" alt="@korion3" width="48" height="48"></a>
<a href="https://github.com/lewispumpkin" title="@lewispumpkin"><img src="https://avatars.githubusercontent.com/u/48039629?s=96" alt="@lewispumpkin" width="48" height="48"></a>
<a href="https://github.com/monlex13" title="@monlex13"><img src="https://avatars.githubusercontent.com/u/136154954?s=96" alt="@monlex13" width="48" height="48"></a>
<a href="https://github.com/orshih6" title="@orshih6"><img src="https://avatars.githubusercontent.com/u/34618353?s=96" alt="@orshih6" width="48" height="48"></a>
<a href="https://github.com/ruijiaang-lab" title="@ruijiaang-lab"><img src="https://avatars.githubusercontent.com/u/239600606?s=96" alt="@ruijiaang-lab" width="48" height="48"></a>
<a href="https://github.com/windybirth" title="@windybirth"><img src="https://avatars.githubusercontent.com/u/3445793?s=96" alt="@windybirth" width="48" height="48"></a>
<a href="https://github.com/xchrix" title="@xchrix"><img src="https://avatars.githubusercontent.com/u/26772408?s=96" alt="@xchrix" width="48" height="48"></a>
<a href="https://github.com/xu-mengnan" title="@xu-mengnan"><img src="https://avatars.githubusercontent.com/u/36294047?s=96" alt="@xu-mengnan" width="48" height="48"></a>
<a href="https://github.com/zhanghao3693" title="@zhanghao3693"><img src="https://avatars.githubusercontent.com/u/293223713?s=96" alt="@zhanghao3693" width="48" height="48"></a>
<a href="https://github.com/zhtx2024" title="@zhtx2024"><img src="https://avatars.githubusercontent.com/u/161483297?s=96" alt="@zhtx2024" width="48" height="48"></a>
<a href="https://github.com/YiShanZe" title="@YiShanZe"><img src="https://avatars.githubusercontent.com/u/320973021?s=96" alt="@YiShanZe" width="48" height="48"></a>
<a href="https://github.com/Z-Only" title="@Z-Only"><img src="https://avatars.githubusercontent.com/u/45382865?s=96" alt="@Z-Only" width="48" height="48"></a>
<a href="https://github.com/ykoneee" title="@ykoneee"><img src="https://avatars.githubusercontent.com/u/32426528?s=96" alt="@ykoneee" width="48" height="48"></a>
<a href="https://github.com/Luckyre" title="@Luckyre"><img src="https://avatars.githubusercontent.com/u/28688081?s=96" alt="@Luckyre" width="48" height="48"></a>
<a href="https://github.com/TLEWA" title="@TLEWA"><img src="https://avatars.githubusercontent.com/u/151437512?s=96" alt="@TLEWA" width="48" height="48"></a>
<a href="https://github.com/imssurya" title="@imssurya"><img src="https://avatars.githubusercontent.com/u/31724055?s=96" alt="@imssurya" width="48" height="48"></a>
<a href="https://github.com/Strunus" title="@Strunus"><img src="https://avatars.githubusercontent.com/u/121219810?s=96" alt="@Strunus" width="48" height="48"></a>
<a href="https://github.com/SomJsA" title="@SomJsA"><img src="https://avatars.githubusercontent.com/u/127103197?s=96" alt="@SomJsA" width="48" height="48"></a>
<a href="https://github.com/Seramys" title="@Seramys"><img src="https://avatars.githubusercontent.com/u/358601929?s=96" alt="@Seramys" width="48" height="48"></a>
<a href="https://github.com/RikkaCode" title="@RikkaCode"><img src="https://avatars.githubusercontent.com/u/95519293?s=96" alt="@RikkaCode" width="48" height="48"></a>
<a href="https://github.com/Unical-NB" title="@Unical-NB"><img src="https://avatars.githubusercontent.com/u/138775738?s=96" alt="@Unical-NB" width="48" height="48"></a>
<a href="https://github.com/Lu2O3GaN" title="@Lu2O3GaN"><img src="https://avatars.githubusercontent.com/u/289401225?s=96" alt="@Lu2O3GaN" width="48" height="48"></a>
<a href="https://github.com/JhanSu" title="@JhanSu"><img src="https://avatars.githubusercontent.com/u/90711835?s=96" alt="@JhanSu" width="48" height="48"></a>
<a href="https://github.com/Jerryyyyy1" title="@Jerryyyyy1"><img src="https://avatars.githubusercontent.com/u/323065163?s=96" alt="@Jerryyyyy1" width="48" height="48"></a>
<a href="https://github.com/JanEickholt" title="@JanEickholt"><img src="https://avatars.githubusercontent.com/u/98643940?s=96" alt="@JanEickholt" width="48" height="48"></a>
<a href="https://github.com/CNO335" title="@CNO335"><img src="https://avatars.githubusercontent.com/u/158484502?s=96" alt="@CNO335" width="48" height="48"></a>
<a href="https://github.com/Aaryan-Thakur" title="@Aaryan-Thakur"><img src="https://avatars.githubusercontent.com/u/49814390?s=96" alt="@Aaryan-Thakur" width="48" height="48"></a>
<a href="https://github.com/yzxq1" title="@yzxq1"><img src="https://avatars.githubusercontent.com/u/106797409?s=96" alt="@yzxq1" width="48" height="48"></a>
</p>

**Automation bots**

<p>
<a href="https://github.com/apps/dependabot" title="@dependabot[bot]"><img src="https://avatars.githubusercontent.com/in/29110?s=96" alt="@dependabot[bot]" width="32" height="32" align="middle"> dependabot[bot]</a><br>
<a href="https://github.com/apps/usehoplite" title="@usehoplite[bot]"><img src="https://avatars.githubusercontent.com/in/3873669?s=96" alt="@usehoplite[bot]" width="32" height="32" align="middle"> usehoplite[bot]</a>
</p>
<!-- contributors:end -->

## Star History

<a href="https://www.star-history.com/?repos=han-1413141%2Fdsh-cost-meter&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=han-1413141/dsh-cost-meter&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=han-1413141/dsh-cost-meter&type=timeline&legend=bottom-right" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=han-1413141/dsh-cost-meter&type=timeline&legend=bottom-right" />
 </picture>
</a>

## License

[MIT](LICENSE) © 2026 dsh-cost-meter contributors
