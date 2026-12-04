# Solana provider contract review v29 — 4 December 2026

## Scope and pinned source

Foundation `20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520`, candidate `7619d25fce22dde5521bed0df7111399fa91b2c1` (104 ahead, zero behind). Reviewed current foundation AGENTS.md, package.json, contribution workflow, task index, task 006 (local journal principles only), open issues #1–3, #7 and #10 and open PR search (none returned); reviewed actual worker/account, sampled runner, inspector, evaluator, fee-scenario module, dashboard and relevant fee fixtures. All existing candidate changes are Solana-specific. This round is a source review and provider acceptance handoff, not a change to the trading model.

## Additional unresolved provider contract: gross input versus route input

The current `bridgeQuote` in [scripts/solana-paper-sampled-runner.mjs](../scripts/solana-paper-sampled-runner.mjs) requires `swapInfo.inAmount === inspection.inAmount` on a direct route (otherwise UNMATCHED_DIRECT_ROUTE). The inspector already requires the top-level inAmount to equal the requested atomic amount. The evaluator debits that full input once, and treats the rate-derived tradeFeeIn as included in the quote. These checks are deliberately conservative.

[Jupiter Order & Execute documentation](https://github.com/jup-ag/docs/blob/main/swap/order-and-execute.mdx), reviewed 4 December 2026, distinguishes the wallet's total input from input actually swapped after an input-mint fee, and distinguishes route output from wallet net output. It also documents SOL as the highest-priority fee mint, with platform fees already reflected in quotes. The execute response description is **not proof** of the precise semantics of the no-taker order response's routePlan. The currently retained owner diagnostic summary from 08:25 CET does not contain the raw route amounts/fee fields needed to settle this.

The current [fee consistency fixtures](../tests/solana-paper-fee-consistency.test.mjs) construct swapInfo.inAmount identical to top-level inAmount even when feeMint is the input mint and a positive platform fee is present. Passing those fixtures does not establish support for a real Jupiter quote that distinguishes gross wallet input and net route input. This is a new, conditional compatibility finding; no real response has been shown to violate the equality. Do not silently relax the route guard or deduct the fee again.

For review, a synthetic arithmetic example (not a provider response or executed test): requested SOL input 10,000,000 lamports, 10 bps total input-mint fee of 10,000 lamports, route input 9,990,000 lamports. If that is the actual provider representation, the current direct-route predicate refuses it. The correct future accounting must debit the full 10,000,000 plus separately supported network fees, not the full input plus the already-included 10,000 again. If the real order contract instead reports gross input at both levels, retain the present equality. On the sell side, inspect whether the route's gross SOL output differs from top-level net output by the output-mint fee, without changing the exact simulated token inventory sent as input.

## Required next evidence (ordered, not a prospective trial)

1. Permitted DEX Screener access: use the existing exact token-pairs/v1/solana/{mint} request, one GET, retaining status, local request/receipt timestamps, bounded raw JSON and exact pair address/liquidity. No retries to circumvent a known 401/403; no proxy, alternate credentials, or replacement provider. Existing v27/v28 denial stop stays unchanged.
2. On the already approved isolated network environment if available, retain Jupiter's two raw no-taker quote responses (no transaction), with exact input/output mints, atomic amounts, request IDs, routePlan swapInfo amounts and pool ID, feeMint, feeBps, platformFee, fee-payer fields, signature/priority/rent lamports, gasless/router, expiry and times. Respect keyless cadence. Use existing diagnostic CLI with --reverse-diagnostic for a quote-only reverse of raw forward output; this is not the eventual sale of slippage-adjusted inventory. Do not request further data after explicit refusal from that provider. No wallet, signing or execute endpoint.
3. Review the fee evidence independently of quote reachability. If no-taker fees remain zero/missing, v19 continues to reject below-minimum signatures. v22 cost sensitivity stays diagnostic-only, not an actual cost estimate or fill authority. For any future approved prospective model freeze signature count, priority fee source/assumptions, account/deposit/refund treatment and route eligibility before seeing the outcome. Keep reported and modelled costs separate, and never assume missing costs are zero.
4. Only after the raw contract is established, extend the real worker fixtures to cover a provider-consistent input-denominated fee with gross/net route amounts, a fee-inconsistent rejection, a valid output-denominated fee with net output, the v19 zero-signature rejection and an unsellable exit. Assert exact debit, exact inventory sold, no double deduction, rejection reasons, and complete independent journal replay. Do not change historic replay semantics without an explicit method version and preserved historical tests.
5. The first actual-market paper roundtrip must use the existing worker entrypoint with a new private local directory and frozen rules, independently inspect its original journals and report net result only when admitted costs and both fills are supported. A successful model roundtrip is not evidence of profitable trading. The unchanged SOL reserve is not fiat cash; continuous drawdown and same-period fiat benchmark remain unproven.

## Commands and checks

Only an existing permitted isolated local checkout with Node >=22.13 and no private credentials or production bindings is suitable. The candidate already supplies these entry points; the commands below were NOT executed in this round (paths are placeholders, not an instruction to start production):

```sh
node --test tests/solana-paper-worker.test.mjs tests/solana-paper-fee-consistency.test.mjs tests/solana-paper-signature-fee.test.mjs tests/solana-paper-account-access-stop.test.mjs
node scripts/solana-paper-provider-smoke.mjs NEW_PRIVATE_JOURNAL MINT ENTRY_LAMPORTS --reverse-diagnostic
npm test
npm run typecheck
npm run build
git diff --check
```

Actual local checkout attempt: Node 22.16.0 available; git ls-remote https://github.com/wesseltl/opengrail.git refs/heads/source/opengrail-foundation exited 128, Could not resolve host: github.com. No complete source checkout or suitable alternate authorized isolated runtime established. No new code/test execution, worker run, replay, dashboard/browser check, full repository tests/typecheck/build/diff check in this documentation-only round. Prior v28 test outcomes are retained, not transferred into a new executed claim. No draft PR or hosted CI because AGENTS.md requires separate maintainer agreement on hosted workflow authorization.

Separate direct Node fetch connectivity check (not the shared adapter/worker and not a market-data verification), cleared environment, no taker/credentials, one GET per provider, 5-second timeout, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10,000,000 lamports:
- DEX Screener: 2026-12-04T15:19:22.225Z to 15:19:22.320Z, EAI_AGAIN, HTTP status null.
- Jupiter Swap V2: 2026-12-04T15:19:22.321Z to 15:19:27.321Z, TimeoutError, HTTP status null.
No response body, reverse quote, simulated fill or closed actual-market trade. No new network route or access bypass attempted. Owner's separate 08:25 CET results remain supplied evidence, not reproduced here.

Decision: prioritize obtaining permitted raw provider evidence over another speculative implementation change. Current-market P&L, maximum drawdown and fiat-cash comparison remain unknown. No production, Kraken, BTC/ETH or Capital Desk changes, no live trading, paid services, permission changes, merges or deployments.
