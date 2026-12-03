# Solana sampled risk candidate v8 — 2026-12-03

Foundation base 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v7 head 85b042f1978e4cc582fd0a945ac3c488daba2687 was 22 commits ahead and zero behind. Reviewed current AGENTS.md, package.json, tasks 006/011/013 (principles only), open issues #1–3, #7 and #10 and open PR list (empty). No changes to the retired Kraken demo, retained BTC/ETH research, private Capital Desk or production. v7 files remain unchanged; new versioned local entry point is `runPaperAccountTick` in `scripts/solana-paper-sampled-account.mjs`, requiring a separate fresh private directory. v7 journals are not accepted as v8; do not overwrite or migrate them.

## Frozen behavior

- Keep the existing quote model and direct pool/liquidity/fee constraints; journal the v8 rules at START before any fetch. After a successful simulated entry, schedule one full-inventory hypothetical liquidation observation at +15 seconds (intent accepted no later than +20 seconds). The mark must pass existing receipt age, exact mint/amount, pool, cost, route, impact and slippage rules, with a decision no later than +30 seconds. Separately request the exit at or after +30 seconds, within the original 120-second window. Mark is never a sale or a charge; its hypothetical exit fee reduces sampled equity only. No reuse of an admitted mark quote ID as an exit or of the buy ID within the attempt.
- Persist MARK_INTENT, observations, decision if applicable and MARK_OUTCOME. The offline v8 replay recomputes these records and terminal result. An unavailable or late mark is retained as missing; it does not fabricate a price or prevent a later independently admissible exit. No-entry attempts require no mark. Missing/invalid exit leaves open inventory and blocks new entry under the existing account rule.
- Aggregate sampled peak-to-trough drawdown across verified account journals and their mark/close samples in integer lamports and rounded-up basis points. Report expected/accepted mark counts and incomplete coverage. No accepted marks means sampled drawdown is null; continuous maximum drawdown always null. A successful scheduled mark does not establish full price-path coverage or an executable sale. Cash baseline remains unchanged SOL reserve, not fiat. At most six explicit public GETs per attempt; no scheduler or live order. The v7 local lock, history integrity assumptions, 32-attempt limit, lack of durable external commitment and manual quarantine limitations remain. No automatic recovery, global cross-attempt quote-ID uniqueness or independent provider authenticity. The new schedule is an engineering choice, not a validated strategy.

## Verification

Node 22.16.0, isolated scratch tree, built-ins only, no production bindings/secrets. Exact reconstructed source verified via git hash-object against GitHub:
- sampled runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb
- sampled replay 431fe0d15ffde24fc9eadd04e37835f35997037b
- sampled account 1dc8f3138e8f17b3f1bd6d674deece9dd93ae073
- sampled tests 598bc8309e2aec6da1a3fa05fd5d8158d957432c
- unchanged evaluator dca4788b0cf628507ab0dd438aac0f63a485ff1d
- quote evidence e140c69bc5de7d910c13b0d8c3c91440412db3df
- receipt transport d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644

`node --test tests/solana-paper-sampled-account.test.mjs`: 7/7 passed via actual account entry point, synthetic HTTP and temporary native files. Adverse intermediate mark 18,939,000 lamports versus initial 20,000,000 (531 bps rounded up), independent profitable sale ends 20,929,000; two positive fixture attempts end 21,858,000. Separate two-attempt loss fixture retains prior mark peak 23,914,000, ends 18,873,000, net -1,127,000 lamports and sampled drawdown 2,108 bps. Also tested failed and late mark, duplicate mark/exit ID, missing/forged journal records, and no-entry outcome. These are synthetic data only. Local node --check and git diff --cached --check succeeded on the new code/test files, not full repository.

Full clone is unavailable: git ls-remote https://github.com/wesseltl/opengrail.git refs/heads/agent/solana-account-tick-v7 failed with Could not resolve host. npm test (full suite), npm run typecheck, npm run build and full repository diff --check were not run. No draft PR pending separate hosted-workflow authorization per AGENTS.md; .github/workflows/contribution.yml triggers hosted execution on PR opening.

## Separate read-only public smoke

2026-12-03 18:25:52 UTC through new default account tick, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10,000,000 lamports input. DEX Screener requestedAt 1796322352444, receivedAt 1796322352534: EAI_AGAIN, HTTP status null, zero body bytes. Tick returned ATTEMPT_RECORDED / ENTRY_POOL_REJECTED, closedTrades 0. Separate keyless Jupiter GET through same transport requestedAt 1796322352542, receivedAt 1796322357542: TIMEOUT after 5 seconds, HTTP status null, zero body bytes. No quote admitted, no sale attempted, no current-market result. This smoke was separate from synthetic tests.

Next: isolated worker lifecycle with bounded cadence and explicit durable config / interruption handling (no bypass of open-position quarantine); authenticate actual provider schema and costs with public smoke before any prospective run. Actual data, frozen prospective strategy, fiat comparator, dashboard, autonomous runtime and profitability remain unverified.
