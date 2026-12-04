# Solana provider adapter verification v30 — 4 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; tested candidate be2c6f74d7d6ddadd3f451eaffdf4c42751daf57 (105 ahead, zero behind). Read foundation AGENTS.md, package.json, task index, contribution workflow, open issues #1–3, #7 and #10 and open PR list (empty). No new scope in those issues. Reviewed the current worker, account, dashboard, sampled runner, inspector, fee scenario and diagnostic tests. No production changes or changes to trading rules.

## New evidence relative to v29

The full git checkout still fails (exit 128: Could not resolve host: github.com). Instead, retrieved the exact diagnostic dependency closure and test through the GitHub connector, copied into a new private local directory, verified Git blob identities with git hash-object, and ran Node 22.16.0 with a cleared environment, no installed dependencies or credentials. All five final blob identities matched:

| Path | Git blob SHA |
|---|---|
| scripts/solana-public-quote-evidence.mjs | a5725b25e3ca06dcde86bcd7bcc9299ed559ff88 |
| scripts/solana-paper-evidence-runner.mjs | 19b3c4c26bcc8010f96d3892ded345da85a3e9a8 |
| scripts/solana-paper-fee-scenario.mjs | 816399a347b630d2a2d05effb34c676e68b93334 |
| scripts/solana-paper-provider-smoke.mjs | c574dbcb5850ab8866399221b93830dd738e140b |
| tests/solana-paper-reverse-diagnostic.test.mjs | 36203ff1564e7155f98d7c04c455aed4dd04f584 |

The initial manual test copy missed one assertion and did not match its blob; it was not run. Corrected the copy and verified its hash before execution.

- `node --test tests/solana-paper-reverse-diagnostic.test.mjs`: 5/5 existing synthetic tests passed (0 failed); verifies denied pool, zero-signature-fee rejection, raw reverse quantity and journal, stale/expired quotes, request cadence, wrong amount/reused ID/rate limiting, and the same admission inspector through the existing evidence runner.
- `node scripts/solana-paper-provider-smoke.mjs NEW_PRIVATE_JOURNAL DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 10000000 --reverse-diagnostic`: exit 1. This time the actual diagnostic CLI and the exact shared provider adapter were executed, rather than a standalone fetch. This was separate from the fixtures. Original seven-record journal transcribed to [provider evidence](evidence/solana-provider-adapter-v30-smoke.jsonl).

| Provider | Requested UTC | Received UTC | HTTP | Failure |
|---|---|---|---|---|
| DEX Screener | 2026-12-04 16:20:47.434 | 16:20:47.499 | unavailable | EAI_AGAIN |
| Jupiter Swap V2 | 2026-12-04 16:20:47.501 | 16:20:52.502 | unavailable | TIMEOUT |

No response bodies or fee estimates, no reverse request, no simulated position or closed trade. No retry, proxy or access workaround. This is stronger evidence of the existing network blocker at the exact adapter boundary, not a new successful market observation. Owner-supplied 08:25 CET results remain separate. Official Jupiter reference confirms percentage-point impact and no-taker quote-only behavior (https://developers.jup.ag/docs/api-reference/swap/order); the developer platform still advertises keyless 0.5 requests/s (https://developers.jup.ag/). Neither establishes current provider reachability or the unresolved gross/net route amount contract.

## Remaining checks and decisions

No new trading code: avoid speculative relaxation of admission rules, preserve v19 signature check and diagnostic-only cost sensitivity. No complete source checkout or alternative authorized network runtime was established. Full worker/position integration, replay, dashboard, other regression tests, npm test, npm run typecheck, npm run build and repository git diff --check were not run. This branch is evidence-only. Existing contribution workflow triggers on PR opened/synchronize/reopened/ready_for_review; no PR or hosted CI without separate maintainer agreement.

Next action: obtain permitted DEX response and two raw no-taker Jupiter responses in an existing approved isolated environment. Verify route amounts and cost semantics before changing the model or starting any prospective trial. No current-market P&L, maximum drawdown or fiat-cash comparison established. No production, Kraken, BTC/ETH or Capital Desk changes, no live orders, wallet, signing, paid services, privilege changes, merges or deployments.
