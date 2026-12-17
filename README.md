# Magpie Route Pulse

A small, local-only Magpie gateway plugin that summarizes real traffic by **provider + served model**. It separates waiting for the first token, total duration, approximate output throughput, and HTTP 429s. It consumes existing usage rows; it does not send probe requests or change routing.

## Install

Download the source and extract it, then run this from its parent directory:

```sh
magpie plugin add ./magpie-route-pulse
```

In Magpie's Plugins screen, make sure the **Gateway middleware** support and this plugin are both enabled. Use a Magpie build that supports the [onUsage gateway plugin API](https://usemagpie.ai/docs/plugins#routings-and-usage-rows). This is a community project, not an official Magpie plugin.

After traffic has flowed for two minutes, look for `[magpie-route-pulse]` in the local Magpie gateway log. No traffic means no report. Disable the plugin from Plugins to stop collecting new summaries.

Optional plugin JSON settings:

```json
{"windowMinutes":60,"emitSeconds":120,"minSamples":5}
```

## Read a report

- `firstMsP50/P95`: first token latency reported by Magpie, successful timed requests only. P95 requires at least 20 observations. `totalMsP50` is separate.
- `approxOutputTokensPerSecP50`: output token count divided by total duration minus first-token latency; uses rows with both timings and at least 100 ms after the first token. This is an estimate, not a direct measurement of generation speed.
- `rateLimited`: final HTTP 429 rows. `multiTry`: rows for which Magpie reports more than one try. This does not count every upstream attempt or identify a proxy route. It cannot prove that Clash or a provider caused a slowdown.
- `n` and the metric-specific sample counts tell you how much evidence the summary has. `null` means missing or too few samples, not zero. Compare like-for-like model, workload and time window.
- At most 32 provider/model groups and 512 rows per group are held in memory; the log shows the eight busiest groups. `cappedInWindow`, `omittedRoutes`, and `evictedGroupsSinceLoad` flag incomplete coverage. History starts when the plugin loads and resets on reload. Magpie can drop observer rows under load.

Only aggregate metrics, provider/model labels and sample counts are written to the local Magpie log. Keep those logs private if the labels disclose your setup. The plugin does not read request/response bodies, record prompts, access credentials, open files, call the network, add dependencies, or register a routing strategy.

## Develop

Use Node.js 20 or newer: `npm test`. Tests exercise the actual exported hook with synthetic usage rows; they do not perform model calls. Licensed under MIT.
