# Solana paper account access refusal persistence v28 — 4 December 2026

## Scope and baseline

Reviewed current source/opengrail-foundation head 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520, AGENTS.md, package.json, contribution workflow, task 011 (read-only principles only; no Kraken work), open issues #1–3, #7 and #10 and open PR search (none returned). Parent v27 576247f050c84c17b436dcd1f3611d6a549ef942 is 100 commits ahead and zero behind foundation, only Solana candidate files in comparison. Read the actual worker, account, inspector, runner, replay, dashboard and cost-scenario source. No v28 branch existed before creation.

The v27 worker stops the current attempt at an explicit 401/403. However, the separately callable account entry point previously accepted a verified NO_ENTRY journal and allowed a fresh tick after an entry denial. This defeated the access stop without an open position. An older replay-verifiable v8 journal with a denial followed by a simulated close was also eligible for new account ticks.

## Change

In scripts/solana-paper-sampled-account.mjs, after full journal replay, account-chain checks and unresolved-position checks, inspect verified OBSERVATION records using the existing v27 accessDenied predicate. If a 401/403 was recorded, return BLOCKED / PROVIDER_ACCESS_DENIED before opening a new attempt journal or making a provider request. HTTP status remains decisive even if response body is unreadable. Historical journals are not rewritten; the earlier model results remain independently replayable. Unresolved open inventory retains its existing higher-priority stop. Explicit ordinary transient errors such as 503 are not treated as authorization refusal. The finite worker still stops on no entry.

Conservative policy choice: denial remains a stop for this account history; no automatic recovery, reset, override or bypass is introduced. This is not a permanent global provider ban and does not authorize using a fresh account to avoid a refusal. A separately reviewed, permitted environment and evidence of access are still required. No strategy, fee, slippage, liquidity or timing rule is changed; v19 signature minimum and v22 diagnostic-only fee model remain intact. No dashboard schema change; the worker's existing terminal journal format is unchanged.

## Isolated verification

Full checkout failed with git ls-remote exit 128 (Could not resolve host: github.com). Reconstructed the seven actual dependency-free source modules from GitHub in a private temporary directory; git hash-object matched each original blob: worker fcc461c29c71984dac6f932196075697899219a7, account 1dc8f3138e8f17b3f1bd6d674deece9dd93ae073, runner b08ec0d587a4fe3e22684a330c7f7e9445e80d48, replay 07d22b4bd253d87bda40674500f387d47e92ca97, inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88, transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8, evaluator dca4788b0cf628507ab0dd438aac0f63a485ff1d. Existing worker test blob 422ca9a0bd0957d6a97abbde95e797f6f277c294 also matched.

Node 22.16.0, environment cleared except PATH and temporary HOME, no production bindings or credentials. All test HTTP responses and times are synthetic. Initial and refined before-change test runs both failed 4 of 7 tests: three entry refusals and a historical closed denial allowed another tick. After the change:

- node --test tests/solana-paper-account-access-stop.test.mjs tests/solana-paper-worker.test.mjs: exit 0, 16/16 passed (7 new, 9 existing). Actual runPaperWorker -> account -> sampled runner -> provider transport/inspector -> evaluator -> journal/replay boundary. Tests prove no extra fetch or journal after entry refusal, including 401 without body; correct distinction from transient 503; open inventory remains quarantined; legacy v8 refusal replays but blocks next tick; all-zero fees rejected. Existing two-tick synthetic roundtrip, exact reverse amount, stop, interruption, concurrent admission, horizon and configuration regressions passed. Synthetic 503 recovery example net +929000 lamports, no performance claim.
- node --check scripts/solana-paper-sampled-account.mjs and node --check tests/solana-paper-account-access-stop.test.mjs: exit 0. Scratch git diff --cached --check: exit 0.
- Published changed account blob a92e901802000477be73485bb612340a2ebd3bd4 and test blob d42705336d4ba01423f6d1d80ddd01cf47415c2f match locally tested bytes.
- Not run: full checkout, other repository regressions including dashboard/browser and worker CLI invocation, full npm test, npm run typecheck, npm run build, repository-wide git diff --check. No draft PR or hosted CI: AGENTS.md requires separate maintainer agreement for hosted workflow authorization.

## Separate public read-only smoke

4 December 2026, 14:24:58–14:25:03 UTC (15:24–15:25 CET), exact publicRequest/fetchReceipt shared transport, one GET per provider, 5000ms timeout, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10000000 lamports input. No taker, payer, credentials, signing, wallet, order execution or fallback. See [retained receipts](evidence/solana-account-access-stop-v28-provider-smoke.jsonl), blob bb52a100594ca002dcec7d4be9be2762ac1fdfe6 matches local file SHA-256 f7849ab4f579838bf5ffb816ce63b924bd4dc4cbdcd0a702371578ff81230920.

DEX Screener: EAI_AGAIN, HTTP status null, zero body bytes. Jupiter: TIMEOUT, HTTP status null, zero body bytes. No reverse quote; no current market paper fill or closed trade, P&L unknown. Owner's 08:25 CET diagnostic (DEX 403; Jupiter 200 both directions with zero network fees) remains supplied evidence only; not re-executed in that environment. No alternate approved isolated network environment established. No access restriction bypass attempted.

Next: resolve permitted DEX access and obtain route-linked Jupiter quotes with complete verified or explicitly reviewed prospective cost assumptions. No actual current-market roundtrip, complete drawdown or fiat-cash comparison proven. No production, Kraken, BTC/ETH or Capital Desk changes, no merge, deployment, paid service, permissions change or live execution.
