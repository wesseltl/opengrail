# Solana fee-cap stopped outcome replay v42 — 7 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v41 parent a462149a95ed37038ebab3be8c7254c40fff2810 (142 ahead, zero behind). Reviewed foundation AGENTS.md, package.json, task 006, five open issues, no open PRs, v37–v41, worker and existing provider/RPC diagnostics. No v42 branch before creation.

The original replay accepted only completed 22-record v39 series. This left the recorded provider denial, unavailable cost or duplicate ID without computational reconstruction. The new opt-in replayFeeCapOutcome function reconstructs the exact canonical request sequence, each retained inspection, accepted case prefix and the actual terminal result. A recorded refusal returns REPLAYED_STOP_ONLY, never a successful diagnostic, complete execution cost, fill or P&L. Provider transport error labels are retained as declared receipt metadata, not independently authenticated network events. The legacy replayFeeCapSeries function and v41 success-only report contract remain intact. Missing receipts (including cadence/clock stops without retained timing evidence), truncation, changed terminal outcomes and appended records are refused, not repaired. No original journal is modified.

## Verified checks

Private scratch directory with Node.js 22.16.0, cleared process environment, built-in modules, synthetic responses only. Reconstructed exact Git blobs for inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88, transport b2ce6a270b38c69f00ad1e77326abf208e7572be, request 486de47b3a9876defc6dcd42c240e99288a2a775, series 4bf2f16153d1519dc476ebd585763fc2086b9780 and original replay 2d2a31736c8b479b6743e101251d776a614a068c. New replay b295ecf74ab206085e0e5f8cd6230832552ace67 and test b6413f5d6731275e863742ebaff15e15ae0554fd match the remote blobs.

- node --test tests/solana-paper-fee-cap-outcome.test.mjs: first run 4 passed/1 failed because the tampering test addressed a diagnostic rather than an observation record. Corrected the test index; final run 5/5 passed. Real runFeeCapSeries entry with injected fixtures, including denial/rate limit, DNS/cache errors, below-exact fees, duplicate IDs, forged/truncated records, unrecorded cadence stops and successful legacy outcome equivalence.
- node --check on both changed files and scratch git diff --cached --check passed.
- Full checkout/dependencies absent. npm test, npm run typecheck, npm run build, repository-wide diff check, other regression suites, actual paperworker/account buy-to-sell and public provider smoke not run. No draft PR or hosted CI: AGENTS.md requires separate maintainer agreement.

## Remaining gate

Bounded DNS preflight on 7 December: github.com, api.dexscreener.com and api.jup.ag exit 2; api.mainnet-beta.solana.com timeout exit 124. No new HTTP evidence, no alternate authorized network runtime established. No attempt to circumvent DEX refusal. Next external steps are the existing scripts/solana-paper-provider-smoke.mjs and scripts/solana-paper-rpc-cost-collector.mjs in a permitted isolated runtime. Need DEX liquidity, separate actual no-taker quotes and route-specific signature/payer, compute, tip, rent/refund and fee amount semantics. V19 and V36 unchanged. No production, Kraken, BTC/ETH or Capital Desk changes, live orders, wallet, signing, paid service, permissions, merge or deployment.
