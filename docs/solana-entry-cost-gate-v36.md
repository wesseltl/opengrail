# Solana entry-point cost admission stop v36 — 5 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v35 parent 1d8e2f3a19f4eb97e257ee079af3d64612c6a68b (122 ahead, zero behind). Reviewed AGENTS.md, CONTRIBUTING.md, COPYRIGHT.md, contribution workflow, package.json, task 006, v31/v34/v35 evidence and current worker, both attempt/account paths and replayers. Open issues #1–3, #7 and #10 are outside this scope; no open PRs. AI-generated candidate for maintainer review; no third-party material added.

## Behavior

V35 stops the default worker transport, but direct sampled and older Solana model entry points could still start an attempt without complete execution-cost evidence. Extend the same temporary fail-closed PUBLIC_COST_EVIDENCE_INCOMPLETE refusal to runPaperAttempt in the sampled runner and older quote bridge, and runPaperAccountTick in both account modules, before any provider I/O, journal creation or lock acquisition. An existing journal and quarantine lock remain untouched. Existing explicit injected fixture/transport mode, frozen model rules, arithmetic, inspector (including v19 signature minimum), offline replayers, dashboard and read-only provider/RPC diagnostics are unchanged. Function identity is an operator-use guard, not a security sandbox: intentionally injecting a real network transport is not authorized by this change. Historical model results are not newly certified. No numerical assumptions or alternative provider have been introduced; the blocker is not solved. Older Solana model entry points are guarded only to prevent accidental default-transport use; no Kraken work.

## Verified local checks

Private scratch source trees, Node 22.16.0, cleared process environment, built-in modules only. Reconstructed exact Git blobs by reading the connected repository and manually copying/deriving files, checking the hashes before execution. Ten source modules and three test files matched candidate or unchanged baseline blob identities. Changed source/test blobs:

| Path | Git blob |
|---|---|
| scripts/solana-paper-sampled-runner.mjs | 54d669f36a0ec7531b315e815d6262ad3ebc5d12 |
| scripts/solana-paper-sampled-account.mjs | 72390a6d59471f99171028c80956f637ec3cca4f |
| scripts/solana-paper-quote-bridge.mjs | 47498705a6b422fa05911482acf4fb6189431cc3 |
| scripts/solana-paper-account-tick.mjs | 50dd3e91c7b4e4fd2da4dc20b59b6ebb08d7a14b |
| tests/solana-paper-entry-cost-gate.test.mjs | 763990661df418bea7ad66e17f0451bc0c1e0a5a |

The unchanged inspector matches a5725b25e3ca06dcde86bcd7bcc9299ed559ff88; worker 025d95caafe257907857702ef3a8140dd7624c91; existing worker test 422ca9a0bd0957d6a97abbde95e797f6f277c294; v35 gate test 6f3a840b2a0a07c0dcf421e8419e029cb1c493a5. In a separate scratch tree the four unmodified parent files matched b08ec0d587a4fe3e22684a330c7f7e9445e80d48, a92e901802000477be73485bb612340a2ebd3bd4, 355c4aedaae5f2396356f25b53d38386423eb5ea and 9e305cec16175ddcc53479cb503c653489fff3ee respectively.

- New suite on candidate: 6/6 passed. Same new suite on exact v35 parent files: exit 1, 1 passed/5 failed (Missing expected rejection); the injected worker control passed. All responses are synthetic, including the HTTP 403 responses; no provider was contacted by these tests.
- Final targeted command: `node --test tests/solana-paper-entry-cost-gate.test.mjs tests/solana-paper-worker.test.mjs tests/solana-paper-worker-cost-gate.test.mjs` — 18/18 passed. Covers the four direct refusal paths with default/custom timing, existing lock/journal preservation, actual worker CLI refusal, real worker/account/replay entry points with injected synthetic buy-to-sell and exact reverse amount, unavailable exit remaining unvalued, interruption, cadence and exclusive admission. The synthetic closed trades are not market results.
- `node --check` on four changed modules and new test, scratch `git diff --cached --check` for the four modules/new test: passed. Code/test commits preceded local verification; tested blobs are identical.
- Full checkout unavailable: `git ls-remote https://github.com/wesseltl/opengrail.git refs/heads/agent/solana-entry-cost-gate-v36` exit 128 (Could not resolve host: github.com). `npm test`, `npm run typecheck`, `npm run build`, repository-wide diff check, remaining regression suites and dashboard/browser checks not run. No draft PR: opening triggers hosted CI and AGENTS.md requires separate maintainer agreement.

## Remaining actual-market gate

Fresh DNS-only checks: github.com, api.dexscreener.com and api.jup.ag exit 2; api.mainnet-beta.solana.com timeout exit 124. No new HTTP status, current quote or authorized alternate runtime established. No attempt to circumvent the earlier DEX Screener 403. Use existing permitted isolated network only, when available, for read-only provider/RPC diagnostics to retain pool liquidity, separate no-taker Jupiter quotes and route-specific fee/tip/payer/amount semantics. Do not lift the stop until complete costs or separately reviewed conservative assumptions and amount semantics are established. No actual-market buy-to-sell, net P&L, maximum drawdown or same-period cash comparison established; SOL reserve is not fiat cash. No production, Kraken, BTC/ETH or Capital Desk changes, merges, deployments, wallet, signing or live orders.
