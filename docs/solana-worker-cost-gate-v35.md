# Solana worker public cost admission stop v35 — 5 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; parent v34 25c2840d28e523a590f4b9153dc68c5d6ab98145, 121 ahead, zero behind. Reviewed AGENTS.md, package.json, CONTRIBUTING.md, COPYRIGHT.md, contribution workflow, task index and task 006, v29/v31/v34 evidence, worker, sampled account/runner/replay and dashboard. Open issues #1–3, #7 and #10 are unrelated; no open PRs. AI-generated narrow candidate for owner review; no third-party source added.

## Behavior

The v19 signature minimum does not establish route-specific priority/tip/rent or gross/net fee semantics. The v31/v34 diagnostics explicitly cannot establish complete execution cost or admit fills. Until this evidence is available, the actual worker start function and its CLI reject the default fetch transport after existing configuration validation, before touching the directory, with PUBLIC_COST_EVIDENCE_INCOMPLETE. Changing only scheduler/clock cannot bypass this stop. No new journal, simulated position, quote or P&L is produced. This is intentionally a fail-closed temporary engineering decision; no numerical fee assumption was added. Explicit injected fixture/transport mode remains unchanged and is not qualified evidence. Function identity is an operator-use guard, not a security boundary: injecting a real transport is not authorized by this change.

This is a worker entry-point stop only. The standalone sampled/legacy runners are unchanged model-only paths and must not be used to claim a prospective trade. Read-only provider smoke/RPC collector remain unchanged and separate. Existing journals, replay algorithms, dashboard and v19 inspector are unchanged. Historical model results are not newly certified. No Kraken, BTC/ETH, production or Capital Desk changes.

## Checks

Private scratch directory, Node 22.16.0, cleared environment, built-in modules only. Reconstructed exact Git blobs for original worker fcc461c29c71984dac6f932196075697899219a7, inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88 and existing preflight test 7cb55f71a26855dde2ce953f576529eb0e03cb06. New worker and test locally hash to 025d95caafe257907857702ef3a8140dd7624c91 and 6f3a840b2a0a07c0dcf421e8419e029cb1c493a5. Before change new suite 1 passed/2 failed: missing expected rejection in actual worker function; CLI reached the missing sampled-account module in this partial checkout, so that negative control does not demonstrate a full pre-change run. After change:

    node --test tests/solana-paper-worker-cost-gate.test.mjs tests/solana-paper-worker-preflight.test.mjs

7/7 passed, including default worker refusal with injected timing, CLI refusal with a synthetic no-network preload, unchanged injected fixture preflight, exact-input limits. No account tick or fill was run. node --check on the changed worker/new test and scratch git diff --cached --check passed. No provider request was made by the tests. Full checkout, npm test, npm run typecheck, npm run build, repository-wide diff check, full worker/account/round-trip and dashboard regressions not executed.

DNS-only preflight: github.com, api.dexscreener.com and api.jup.ag exit 2; api.mainnet-beta.solana.com timeout exit 124. No new HTTP result or other authorized isolated network identified. No attempt to circumvent the earlier DEX 403. No draft PR: contribution.yml triggers hosted CI on opening and separate maintainer agreement is required.

## Next gate

Use the already authorized isolated runtime when available to retain permitted DEX liquidity, separate current Jupiter quotes and route-specific execution cost evidence via existing read-only diagnostics. Resolve both sides' amount semantics and fees, and review a versioned admission rule before lifting this worker stop. Do not treat generic RPC samples or a modeled stress scenario as verified route cost. No completed actual-market paper trade, net P&L, maximum drawdown or same-period cash comparison established.
