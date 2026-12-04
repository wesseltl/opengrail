# Solana bidirectional quote-only cost diagnostics v23 — 2026-12-04

## Scope

Foundation head 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v22 parent e8c519e1f2239704510d1c477b6431571e14951b (79 ahead, zero behind, Solana-only files). Reviewed AGENTS.md, package.json, task index, task 006, contribution workflow, current provider/fee model, sampled runner/replay, account and worker. Open issues #1–3, #7 and #10 are outside this scope; dedicated open PR search returned none. Solana branch search showed existing v1–v22 candidates. No separate hosted CI authorization established.

Owner-reported 08:25 CET cloud diagnostics remain external claims: Jupiter HTTP 200 on SOL/BONK in both directions, no taker/transaction, all three network fee fields zero; DEX Screener HTTP 403. No circumvention or alternate DEX provider. This increment makes that two-direction diagnostic reproducible and retainable in the existing separate CLI, not a paper trade.

## Behavior

Opt in with --reverse-diagnostic on scripts/solana-paper-provider-smoke.mjs. The original default v22 journal shape is preserved. v23 uses the same publicRequest, fetchReceipt and inspectObservation used by the paper engine. Probe DEX once, then Jupiter independently. The reverse query is allowed only for a forward response eligible for the existing non-gasless Metis fee sensitivity diagnostic, including the specific v19 signature fee refusal. The v19 check, cost assumptions, admission bridge, worker and account are unchanged.

The reverse request uses the exact raw forward outAmount and reversed mints, explicitly RAW_FORWARD_QUOTE_OUTPUT_NOT_INVENTORY. This is intentionally not the haircut-adjusted quantity of a simulated position; it is a separate diagnostic and never creates a fill. Actual paper sell sizing remains based on the simulated inventory in the existing engine. Preserve both raw receipts, request IDs, timestamps, separate network cost scenarios and a reverse intent/outcome. Wait 2.1 seconds after forward receipt (Jupiter documents 0.5 keyless requests/s: https://github.com/jup-ag/docs/blob/main/swap/index.mdx , accessed 4 Dec 2026). Check forward expiry, age and cadence; reject reversed input mismatch, duplicate quote ID, stale or invalid responses. No retries on HTTP 403 or 429; no wallet, signing or order execution. Even if both quote observations are available, result is not a liquidation estimate, P&L or proof of trade execution. Scenario amounts are not measured costs or guaranteed bounds.

## Reproduction in a permitted isolated runtime

Use a fresh dedicated private directory and a NEW file path, no secrets, and only the documented public endpoints. From the candidate checkout:

    node scripts/solana-paper-provider-smoke.mjs NEW_PRIVATE_JOURNAL DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 10000000 --reverse-diagnostic

BONK is a diagnostic mint, not a strategy recommendation. Retain the output journal even on nonzero exit. The CLI intentionally exits 1 if any inspection is rejected, fees are missing or reverse diagnostic not observed. If DEX returns 403, stop that provider, do not change IP/identity or use a workaround; resolve permitted access before any paper trade. Do not copy diagnostic cost assumptions into a fill. To advance: obtain a valid pool screen and route-linked observations in a permitted environment; separately review fee/rent/account/priority evidence; then exercise actual worker buy/mark/sell with exact inventory and independent replay before reporting performance.

## Isolated verification

Node 22.16.0, private scratch tree with no dependencies or production bindings, cleared environment. Original adapter a50fec606e9d930f4e11d420a01a081f5564beb5, transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8, model 816399a347b630d2a05effb34c676e68b93334, smoke fa39d0daa91702af208e5bc7849df69b40198cbe and regression test 996b74a2a1f25eb4d705c101a269f59942588b58 matched the remote blobs. New published smoke c574dbcb5850ab8866399221b93830dd738e140b and test 36203ff1564e7155f98d7c04c455aed4dd04f584 match the tested files.

- node --test tests/solana-paper-provider-smoke.test.mjs tests/solana-paper-reverse-diagnostic.test.mjs: 10/10 passed (5 new, 5 prior), synthetic HTTP and clock. Covered DEX 403 with independently observed forward and reverse zero-fee quotes, exact reversed raw amount, distinct IDs, 2.1s cadence, expired/stale/invalid forward refusal, mismatched amount, reused ID, rate-limit refusal, no P&L. Existing runEvidenceAttempt continues stopping on 403 or the all-zero quote; the same shared inspector and transport are used by the paper engine. This is not a test of the actual sampled trading entrypoint or worker.
- node --check on modified smoke and scratch git diff --check passed.
- Full checkout blocked (git ls-remote exit 128, Could not resolve host: github.com). Full sampled runner/worker, buy-to-sell journal replay, v19 sampled regressions, full npm test, npm run typecheck, npm run build, browser tests and repository-wide git diff --check not run. No draft PR: separate maintainer agreement for hosted workflow authorization required by AGENTS.md.

## Separate public smoke

2026-12-04 09:19:04–09:19:09 UTC (10:19 CET) using the exact new CLI and no credentials. DEX Screener EAI_AGAIN (58ms), Jupiter TIMEOUT (5001ms); neither HTTP status available; reverse skipped FORWARD_NOT_ELIGIBLE_FOR_COST_DIAGNOSTIC, exit 1. No fresh quote or cost scenario, no closed trade, P&L null. Journal: [exact retained output](evidence/solana-reverse-diagnostic-v23-provider-smoke.jsonl), SHA-256 769fba0e949a0c7a67ff57919482cff5cb52205a78e3bdf3a474fa3cbcd5ec2e, published Git blob 3869185f20383c643cac3768156528ff27549d41 verified. No other permitted network environment established. No claim of running paperbot, profitability, production change or modification of retired Kraken, BTC/ETH research or private Capital Desk.
