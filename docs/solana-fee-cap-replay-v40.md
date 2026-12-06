# Solana fee-cap diagnostic replay v40 — 7 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v39 parent 6a7a933ffe0f2ca21d6ab017885c605dbe4398f7 (136 ahead, zero behind). Reviewed foundation AGENTS.md, task 006, package.json, 39 Solana branch names, five open issues and no open PRs, and v39 implementation. The new isolated branch adds an offline verifier and integration fixture; no worker, provider or admission policy change.

## Behavior

Replay the exact 22-record completed v39 diagnostic journal, independently walking its order and recomputing inspections via the existing quote contract. Check policy, canonical requests, SOL/token directions, raw forward output as reverse input (not inventory), receipt timestamps, cadence, expiry, unique quote IDs, route and mode comparison, cost diagnostics and terminal claims. Reject inconsistent, noncanonical, incomplete, stopped or oversized journals; never repair or overwrite. The 24 MiB input cap may reject unusually large otherwise valid journals. Stopped journals are retained as failure evidence, not replayed successes. The verifier takes JSONL text, not an arbitrary filesystem path, and performs no network or file I/O.

This is computational consistency, not cryptographic authentication, independent provider verification or a trading result. A coherently rewritten synthetic journal could still pass. The original inspector and fee-cap contract are shared with the writer; this does not independently validate those semantics. No fill, complete execution cost, closed trade or P&L is established. V19 and V36 gates remain intact.

## Local checks

Private scratch directory, Node.js 22.16.0, cleared process environment for test, built-in modules only. Reconstructed four unchanged source files and verified Git blob identities: evidence runner b2ce6a270b38c69f00ad1e77326abf208e7572be; quote inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88; fee-cap request 486de47b3a9876defc6dcd42c240e99288a2a775; series 4bf2f16153d1519dc476ebd585763fc2086b9780. New verifier 2d2a31736c8b479b6743e101251d776a614a068c and test 747fab4ad6aae41ba2b45efd8c252a16c0994d9f; both remote blob identities verified against tested files.

- node --test tests/solana-paper-fee-cap-replay.test.mjs: 3/3 passed. The fixture generates a journal through the actual v39 runFeeCapSeries diagnostic start function and replays it offline, including changed/unknown routes. Negative cases include eight targeted mutations, stopped/partial/appended/duplicate-key and oversized input. All market data is synthetic. No provider contacted.
- node --check on both new files and scratch git diff --cached --check: passed.
- Full checkout/dependencies absent; npm test, npm run typecheck, npm run build, full repository diff check, existing regression suite, paperworker start/integration, dashboard and actual provider smoke not run. No draft PR or hosted CI: AGENTS.md requires separate maintainer agreement.

## Remaining gate

Bounded DNS-only check: github.com, api.jup.ag and api.dexscreener.com exit 2; api.mainnet-beta.solana.com timeout exit 124. GitHub connector reads/writes work independently but do not supply a provider runtime. No alternate authorized network environment established. No attempt to circumvent provider denial. Next required evidence remains actual DEX screening, two plain no-taker Jupiter quotes and route-specific RPC/cost evidence via scripts/solana-paper-provider-smoke.mjs and scripts/solana-paper-rpc-cost-collector.mjs, before public fee-cap diagnostics admission. Actual signature count, payer, rent/refund, route tips and complete costs remain unverified. No production, Kraken, BTC/ETH or Capital Desk changes, wallet, signing, order, paid service, permissions, merge or deployment.
