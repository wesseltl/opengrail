# Solana paper worker candidate v9 — 2026-12-03

Foundation head `20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520`, v8 parent `231b40d69a8ad8dc58d7fbb980a1330327520749` (28 ahead, zero behind). Reviewed AGENTS.md, package.json, tasks 006 and 033 (isolation and durable session principles only), v8 account/runner/replay and provider modules, open issues #1–3, #7 and #10 and empty open PR list. Additive local worker only. No changes to retired Kraken demo, retained BTC/ETH research, private Capital Desk or production. Existing v8 sources remain unchanged.

## Local worker lifecycle

The new `scripts/solana-paper-worker.mjs` wraps the actual v8 account tick with one finite operator-started sequential loop. It requires an existing empty private directory under an operator-controlled local parent, on a filesystem that supports directory fsync. It creates a separate account subdirectory and an exclusive worker.jsonl admission journal. START binds the explicit mint, initial lamports, entry lamports, interval, attempt limit, duration and source mode before any market request. File and directory synchronization precede admission. Each tick intent is written before the account call, and the account directory is synced before recording its result. The original account journals are the financial evidence, not the worker summary alone. No externally signed commitment, worker-level replay verification or hostile same-user filesystem isolation is established.

Example explicit local invocation, **not an instruction to start production or a prospective trial**:

```sh
node scripts/solana-paper-worker.mjs PRIVATE_EMPTY_DIR MINT ENTRY_LAMPORTS INITIAL_LAMPORTS 60000 2 600000
```

- Minimum 60 seconds between completion and next admission, at most 32 attempts, configured duration between 3 minutes and 24 hours, with 180 seconds reserved before admitting an attempt. No catch-up, no retry after a failed/no-entry attempt, and no new entry after a quarantined or blocked account. At most six public GETs per attempt. These are engineering limits, not optimized strategy parameters. The worker deliberately stops even on a valid no-entry outcome. Single fixed mint only; no broad discovery scanner yet.
- SIGINT/SIGTERM ask for cooperative stop: an admitted tick finishes normally before stopping; inter-tick waits are cancellable. The duration is an admission horizon, not a hard watchdog; a stalled filesystem or process can outlast it. An error/uncertain operation retains the partial worker and account journals; a nonempty root is refused on restart, including after normal completion. No automatic recovery or reopening a quarantined position, no lock stealing, no host service, no cross-root singleton. Do not discard old roots to bypass unresolved positions.
- No changes to the existing quote/cost/risk model, SOL reserve benchmark, 32-attempt account cap or replay method. Continuous drawdown, fiat cash comparison, provider fee/schema validation and strategy profitability remain unverified. No frozen actual-market trial has begun.

## Verification

Node.js 22.16.0, isolated scratch tree, built-ins only, no production bindings or secrets. Reconstructed dependency blobs matched GitHub exactly: account 1dc8f3138e8f17b3f1bd6d674deece9dd93ae073, runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb, replay 431fe0d15ffde24fc9eadd04e37835f35997037b, evaluator dca4788b0cf628507ab0dd438aac0f63a485ff1d, quote evidence e140c69bc5de7d910c13b0d8c3c91440412db3df, transport d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644. New worker blob 4ed126dab70c544c1dde7ea381da01866856f0bb and test blob 422ca9a0bd0957d6a97abbde95e797f6f277c294 verified against published branch.

`node --test tests/solana-paper-worker.test.mjs`: 9/9 passed through the same actual worker function invoked by CLI, real filesystem/account/replay, synthetic HTTP and clock. Two sequential closed fixture trades produce 21,858,000 lamports from 20,000,000, 12 GETs, sampled drawdown 531 bps and at least 60 seconds inter-tick simulated time. Checked independent replay, config retention, no-entry transport stop, unsellable position stop, cooperative stop, thrown interruption after entry and refused reuse, concurrent admission in one process, horizon stop, invalid cadence and early scheduler wake. These numbers are synthetic only. Actual OS kill/power-loss and separate process concurrency were not tested.

`node --check` on new worker and test and scratch `git diff --cached --check` on those files passed. `git ls-remote https://github.com/wesseltl/opengrail.git HEAD` failed with Could not resolve host. Full repository clone, `npm test`, `npm run typecheck`, `npm run build` and full-repository diff check were not performed. No draft PR: .github/workflows/contribution.yml starts hosted execution even on opening a draft; separate maintainer hosted-workflow approval required by AGENTS.md.

## Separate public smoke

2026-12-03 19:19:10 UTC: invoked the new CLI with one attempt, 300,000 ms duration, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10,000,000 lamports input and 20,000,000 initial. DEX Screener requestedAt 1796325550323, receivedAt 1796325550417: EAI_AGAIN, HTTP status null, zero body bytes. Worker stopped after one recorded NO_CLOSED_TRADE, no purchase or sale. Separate keyless Jupiter GET through existing transport requestedAt 1796325550459, receivedAt 1796325555463: TIMEOUT after 5 seconds, HTTP status null, zero body bytes. No quote admitted. No provider connection, current-market fill, continuous worker hosting or actual profitability established.

Next: read-only worker journal/account reconciliation and dashboard projection, retaining unverified/interrupted states; independent current public provider smoke remains a gate before prospective trials. No production changes.
