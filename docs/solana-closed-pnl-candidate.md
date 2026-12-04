# Solana paper candidate v20 — closed-trade subtotal and open cost basis (2026-12-04)

## Scope and finding

Current foundation: 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520. Reviewed AGENTS.md, package.json, task index, contribution workflow, current Solana worker, account tick, sampled runner, replay, provider adapter, dashboard and HTML. GitHub open issues endpoint returned #1–3, #7 and #10 (none for the Solana dashboard); the open pulls endpoint returned an empty list. V19 was verified at 2d014f3f3a125dc6fee6f4dcf3230e119cf94197, 69 ahead and zero behind foundation, only Solana files. No competing closed-pnl branch found. The contribution workflow triggers on pull_request opened, including draft openings; separate hosted workflow approval is not established, so no PR is opened.

The v19 dashboard correctly refuses to give a complete account result when a final position cannot be sold, but it does not aggregate independently replayed closed-trade results in that case. The individual attempt table still retains those results. In the new synthetic counterexample, the first trade loses 2,056,000 lamports and the second cannot obtain a sell quote. The overall P&L is unknown, but the prior loss and the capital already debited for the open position are known.

The read-only projection now sums netRealizedPnl from replay-verified CLOSED attempts into closedTradeNetRealizedPnl and computes openPositionCostBasisLamports from the cash debit of the OPEN_UNVALUED attempt. This debit includes entry amount and entry network/rent fees; it is not liquidation value or unrealized P&L. A new reconciliation requires initial cash + closed subtotal - open cost basis = remaining cash. Zero closed subtotal means no closed trades or a net-zero closed subtotal, never that the open position has no loss. The previous netRealizedPnl stays null with open inventory; network fees are not deducted again. HTML explicitly distinguishes the subtotal, cost basis and unknown complete result. Existing journal formats, frozen trade rules, worker and account code are unchanged. Dashboard JSON consumers must tolerate two additive metrics; incomplete/unverified snapshots still return no financial metrics.

## Local verification

Node 22.16.0, private temporary reconstructed source subset with cleared execution environment, no production bindings or dependency installation. Git blob identities of the copied v19 sources matched:
- worker 4ed126dab70c544c1dde7ea381da01866856f0bb
- sampled account 1dc8f3138e8f17b3f1bd6d674deece9dd93ae073
- sampled runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb
- sampled replay cf552e7782ec8248dfc631b9d100fbe8b22fa05a
- roundtrip dca4788b0cf628507ab0dd438aac0f63a485ff1d
- transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8
- inspector a50fec606e9d930f4e11d420a01a081f5564beb5
- dashboard 740d3fae391dcd89f36643ae3994e6f91ae99b3f
- HTML e379caed8ce4a7b8860a5edc0dbbe89ed0b85054
- smoke 90965d242fc6ccf59d33b21d5be6810ce5d2a6a0
- previous HTML integration test b1fcf81f2bec6ae8e529b5b1088ef8b2d52e60ff
- previous worker test 422ca9a0bd0957d6a97abbde95e797f6f277c294

Commands (executed with cleared environment):
- node --test tests/solana-paper-closed-pnl.test.mjs: original v19 1 pass / 5 fail, exit 1; corrected 6/6 pass, exit 0.
- node --test tests/solana-paper-closed-pnl.test.mjs tests/solana-paper-dashboard-html-integration.test.mjs tests/solana-paper-worker.test.mjs: 18/18 pass, exit 0.
- node --check scripts/solana-paper-dashboard.mjs; node --check scripts/solana-paper-dashboard-html.mjs; node --check tests/solana-paper-closed-pnl.test.mjs: all pass. Scratch subset git diff --check and git diff --cached --check pass.
- Changed dashboard blob 49d35b875e7953044b6da7b2dee9b4088271073d; HTML 0f1daf5e069372000aa5fa255bf05ff6265f2a8f; new test 5ccc2a9761ec6588c64effc9ff2e1b46d3ba2276.

All new scenarios start at runPaperWorker, use synthetic GET Responses, verify exact net token amount 49,750,000 for marks/exits, exercise the actual account and replay, compare the JSON/HTML CLIs to their library entry points and verify journal bytes are unchanged by reading. The six cases cover closed loss then unresolved position, closed gain then unresolved position, flat account with loss, no closed trades (open or no entry), cash exhaustion and forged worker summary. In the loss/open example: starting reserve 20,000,000 lamports; closed-trade P&L -2,056,000; open cost basis 10,008,000; remaining cash 7,936,000; total charged network/rent 24,000; one closed trade; inventory 49,750,000 atomic token units; complete account result unknown. These are synthetic data only.

npm test, npm run typecheck, npm run build, repository-wide git diff --check, other regression suites and visual browser checks were not run. git ls-remote failed: Could not resolve host: github.com. The repository archive could not be retrieved either. The complete checkout is unavailable, no authorized alternative runtime established. No installation or hosted CI attempted.

## Separate read-only smoke

2026-12-04 06:23:36–06:23:41 UTC (07:23 CET), original provider diagnostic CLI, keyless GET, no taker. BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10,000,000 lamports. DEX Screener EAI_AGAIN (74 ms), Jupiter TIMEOUT (5000 ms); both HTTP statuses null, exit 1. Independent DNS lookups failed for both hosts. [Six-record smoke journal](evidence/solana-closed-pnl-v20-provider-smoke.jsonl) SHA-256 63c2d0d07eb496e8d055a21668d362bba217861b9b5ed03e35128411edea9b25, blob d26658c4db06aa93dad2c179ba3eef1f2d419513. No market quotes, current closed trades, or realized market P&L were observed.

Next milestone: complete an actual quote-based paper roundtrip with the same worker in an approved isolated checkout with provider access, verify fee semantics and supported routes, then freeze and evaluate prospective rules. Benchmark remains SOL reserve rather than fiat cash. No production, Kraken, BTC/ETH or Capital Desk changes, no merge, deployment, paid service, permissions change, wallet, signing or live orders.
