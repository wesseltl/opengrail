# Solana fee-cap diagnostic series v39 — 6 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v38 parent 312f5a3fe48741ddc22cc350977411705419ba7e (132 ahead, zero behind). Reviewed foundation AGENTS.md, task 006, package.json, all 38 Solana branch names, open issues #1–3, #7 and #10 and open PR search (none); reviewed v36–v38 and the current quote/evidence adapter and worker. No unrelated trading or research changes.

## Delivered

- Reuse the existing bounded read-only GET transport with an explicitly separate canonical fee-cap request contract. The legacy canonical check is unchanged. No arbitrary URL, taker or execute call. Default fetch is explicitly disabled for fee-cap requests; only injected fixture/transport mode exists. This is an operator-use guard, not a network sandbox.
- New diagnostic entry function `runFeeCapSeries`: private exclusive JSONL journal, fsync per record, DEX pool screening first, then A/B/C forward and reverse observations at the fixed 10,000,000 lamport input. The synthetic reverse amount is the exact raw output of the corresponding case, not simulated inventory. At least 2100 ms between previous receipt and next request; stop on denial/rate limit, failed baseline, invalid quote, duplicate request ID, expiry or early cadence. The new journal is separate from the trading journal. No public trial or CLI enabled.
- Record request, raw receipt, inspection, and route/mode comparison against A separately per direction. Changed or unverified route identity is not a controlled comparison. Same identity is not proof of causal fee impact. No comparison of asynchronous prices; no duplicate tip arithmetic. All results remain unqualified with no fill, no closed trade and null P&L. Preserve the v19 signature check and v36 public cost gate.

## Verified checks

Private scratch directory, Node.js 22.16.0, cleared process environment, built-in modules only. Reconstructed exact unchanged and changed Git blobs from connected repository and verified hashes before/after testing. Changed blobs:

| Path | Git blob |
|---|---|
| scripts/solana-paper-evidence-runner.mjs | b2ce6a270b38c69f00ad1e77326abf208e7572be |
| scripts/solana-paper-fee-cap-series.mjs | 4bf2f16153d1519dc476ebd585763fc2086b9780 |
| tests/solana-paper-fee-cap-series.test.mjs | 366e4913ad716ff6cc82111374e98eb4e5065953 |

Unchanged inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88; fee-cap contract 486de47b3a9876defc6dcd42c240e99288a2a775; existing evidence-runner test 17be0c33d51c790b4754fba252fab42322f81cd3; existing request test ae0b392fe04286883faba0532852bca9e7016dce.

- `node --test tests/solana-paper-fee-cap-series.test.mjs`: 6/6 passed through the new diagnostic start function.
- `node --test tests/solana-paper-fee-cap-series.test.mjs tests/solana-paper-evidence-runner.test.mjs tests/solana-paper-fee-cap-request.test.mjs`: 19/19 passed. Every market response, HTTP status and fee in these tests is synthetic; no provider contacted.
- `node --check` on all three changed/new code and test files and scratch `git diff --cached --check`: passed. Remote source/test blobs match local tested hashes.
- Full checkout/dependencies unavailable; no `npm test`, `npm run typecheck`, `npm run build`, repository-wide diff check, paperworker integration/regression, dashboard/browser check or live smoke. No draft PR or hosted CI because AGENTS.md requires separate maintainer agreement.

## Remaining gate

Bounded DNS-only preflight: github.com and api.jup.ag exit 2; api.dexscreener.com and api.mainnet-beta.solana.com timeout exit 124. No new HTTP evidence, no alternative authorized network runtime established. No attempt to circumvent DEX Screener refusal. The next step is obtaining the plain baseline and route-specific RPC/cost evidence in an existing permitted isolated network environment using scripts/solana-paper-provider-smoke.mjs and scripts/solana-paper-rpc-cost-collector.mjs, then reviewing public read-only series admission (including the shared keyless quota and fixed BONK mint). This fixture-only series does not enforce a cross-process quota or prove provider response semantics. No independent journal replay for the new diagnostic format yet. Missing payer, signature count, rent/refund and route-specific tips prevent complete execution costs. No public paper trial, market P&L, maximum drawdown or same-period cash comparison established. No production, Kraken, BTC/ETH or Capital Desk changes, wallet, signing, order, paid service, permissions, merge or deployment.
