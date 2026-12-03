# Solana paper evidence browser report v11 — 2026-12-03

Foundation head `20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520`; v10 parent `36eb9058f7a2227ac4c6e0389118b211e746235a` (34 ahead, zero behind). Reviewed current AGENTS.md, package.json, tasks 006 and 044, contribution.yml, open issues #1–3, #7 and #10 and empty open PR list. Checked candidate branches; no duplicate HTML candidate. Only new files on a dedicated branch.

## Local visual report

Run from the repository root in an isolated operator-controlled local environment, after a worker session. Keep the report outside the dedicated worker directory (the projection expects an exact directory layout). Use a new private destination; do not overwrite existing reports:

```sh
umask 077
set -C
node scripts/solana-paper-dashboard-html.mjs PRIVATE_WORKER_DIR > NEW_PRIVATE_REPORT.html
```

Open the file locally in a browser. This is a static offline HTML snapshot with responsive metric cards, attempt outcomes and timestamped equity observations. It uses the actual v10 readPaperDashboard reconciliation, never starts the worker, fetches data, writes journals, publishes anything, or accepts browser-supplied paths. The CLI writes to stdout only. The caller is responsible for a private destination and preserving previous exports. Incomplete/active or inconsistent evidence produces an explicit unavailable report and exit code 1, not financial totals or zero values. Invalid usage exits 2. Open inventory retains an unknown complete net result. Worker liveness is unknown even for a terminal record. Dynamic labels are escaped, SOL conversion is exact using BigInt, and the HTML has no script, external assets or forms, with a restrictive CSP. It does not expose raw quote bodies. It is not a live web service, authenticated provenance or automatic publication. No worker, provider, position logic or research data changes.

The SOL-reserve benchmark is not fiat cash. Sampled maximum drawdown is not continuous maximum drawdown. Synthetic and public-quote-model modes are explicitly distinct, but a public source label is not independently authenticated evidence. Modelled fees and quote assumptions are unchanged. Static report only; no polling or automatic recovery.

## Checks

Node.js 22.16.0 in an isolated scratch tree, built-ins only; eight dependency files reconstructed and their Git blob hashes checked against the exact v10 branch: worker 4ed126dab70c544c1dde7ea381da01866856f0bb, sampled account 1dc8f3138e8f17b3f1bd6d674deece9dd93ae073, sampled runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb, sampled replay 431fe0d15ffde24fc9eadd04e37835f35997037b, roundtrip dca4788b0cf628507ab0dd438aac0f63a485ff1d, quote evidence e140c69bc5de7d910c13b0d8c3c91440412db3df, transport d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644, dashboard e6f6ddde7ecfe7dcdf51a247262cc55bc1d1425d. New files were read back from GitHub and match the tested local blobs: HTML 944a793d20d1055a0a7e723d365fd11977e0a310, renderer tests ab971f29c068ddb80ef62315e0e4c8b15352deb2, integration tests b1fcf81f2bec6ae8e529b5b1088ef8b2d52e60ff.

`node --test tests/solana-paper-dashboard-html.test.mjs tests/solana-paper-dashboard-html-integration.test.mjs`: 8/8 passed (5 renderer, 3 integration). Integration generates real local journals through the same runPaperWorker function used by the CLI with synthetic HTTP/clock, then invokes the actual HTML CLI. Two closed trades including a loss give -1,127,000 lamports net (-5.635% of initial reserve), 32,000 modelled fee lamports; 12 synthetic GET requests, no taker. All worker and account journal bytes remain unchanged on report generation. Tested open inventory, no-entry, interrupted worker, coherent tampered summary, escaped HTML, exact large integer conversion and unavailable dates. This is not market performance.

Offline headless Chromium 144.0.7559.96 via Playwright: actual fixture-worker HTML CLI output rendered at 390px and 1280px; correct loss, both tables, no whole-document horizontal overflow, no network requests or page errors. This was a scratch smoke check, not a committed browser suite or comprehensive accessibility audit.

`node --check scripts/solana-paper-dashboard-html.mjs`, `node --check tests/solana-paper-dashboard-html.test.mjs`, `node --check tests/solana-paper-dashboard-html-integration.test.mjs` and scratch `git diff --cached --check` passed. `git ls-remote https://github.com/wesseltl/opengrail.git HEAD` failed with Could not resolve host. Full repository `npm test`, `npm run typecheck`, `npm run build` and repository-wide `git diff --check` not run. No draft PR: contribution.yml triggers hosted execution when a PR is opened (including draft); AGENTS.md requires separate maintainer authorization for hosted workflows.

## Separate public smoke

2026-12-03 21:24:11–21:24:16 UTC: existing fetchReceipt transport, public GET only, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263; Jupiter exact input 10,000,000 lamports, no taker. DEX Screener requestedAt 1796333051206, receivedAt 1796333051278: EAI_AGAIN, HTTP status null, zero body bytes. Jupiter requestedAt 1796333051279, receivedAt 1796333056280: TIMEOUT after 5 seconds, HTTP status null, zero body bytes. No quote admitted, no purchase or sale. No suitable alternate authorized isolated runtime with provider access established.

Next: public market connectivity and actual quote schema/cost validation, then a first market-data buy-to-sell before any prospective strategy trial. Local report exists, but permanent worker operation and profitability remain unestablished. No production, Kraken, BTC/ETH or Capital Desk changes.
