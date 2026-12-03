# Solana paper quote-to-position candidate v5 — 2026-12-03

Foundation comparison against v4: exact base 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520, v4 12 commits ahead and zero behind. Reviewed current AGENTS.md, package.json, open issues and PR search (no open PRs returned), the v4 runner, v3 adapter and v2 evaluator. The v4 report retains its task-document review. No modifications to foundation, Kraken, BTC/ETH, private Capital Desk or production.

## Entry point

`runPaperAttempt` in `scripts/solana-paper-quote-bridge.mjs` composes the prior bounded read-only transport and quote inspection with the existing v2 evaluator. It freezes the rules before the first request, creates a new exclusive local JSONL journal (0600 on POSIX), synchronizes each request, raw receipt and inspection, and synchronizes the modelled decision and resulting position before the next request. It waits at least 30 seconds after the buy decision, re-screens the pool, and requests a fresh exact-input sale of the exact net inventory. No fifth fetch, automatic retry, wallet, taker, signing or execution endpoint. A rejected exit preserves the open inventory and null realized P&L. An incomplete journal is not automatically resumed; file sync does not establish parent-directory durability or tamper resistance.

The first candidate is intentionally narrow: SOL as accounting asset, Metis direct single route tied to a screened SOL/token pool, at least USD 10,000 pool liquidity, quoted input USD no more than 25 bps of that liquidity, absolute quoted price impact at most 100 bps, extra adverse slippage 50 bps subject to the quote minimum, local freshness at decision at most 10 seconds, planned window 120 seconds. These are engineering choices for a test, not optimized strategy parameters. A screen and quote are not proof of actual route capacity or execution. No strategy selection or performance qualification.

Cost model: treat quote output as already net of swap fees/impact (explicit modelling assumption, not independently established for actual V2 responses); retain feeMint, feeBps, reported platform fee and a labelled rate-derived atomic estimate in its own mint. Do not debit this estimate again. Require all three reported lamport fee fields and non-gasless quote; charge them in SOL to the simulated account, including rent conservatively without refund. Missing network fee fields reject admission, not zero. Report local receipt time separately from absent provider timestamp; reject stale-at-decision or expired quotes. Provider docs: https://developers.jup.ag/docs/api-reference/swap/order (priceImpact percentage points, feeBps total fee, lamport fee fields, quote without taker); https://developers.jup.ag/docs/guides/how-to-build-a-custom-swap-with-metis (older V1 net-output convention, not proof for V2). Model assumptions need validation against actual V2 response semantics, including actual fee payer and rent. This is not an executable transaction.

Example explicit read-only paper-model attempt in an isolated checkout with Node 22.13+ and a fresh operator-controlled path:

```js
import {runPaperAttempt} from './scripts/solana-paper-quote-bridge.mjs';
await runPaperAttempt({
  path: '/private/operator-dir/unique-paper-attempt.jsonl',
  tokenMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  entryAmount: '10000000',
  initialCash: '20000000',
});
```

All amounts are atomic units. The unchanged SOL reserve is a SOL-denominated benchmark, NOT fiat cash or a stablecoin; no EUR/USD cash comparison exists. Result retains planned and actual duration separately. With no intervening marks, max drawdown is unknown, not zero; prospective drawdown coverage and fiat cash benchmark still need implementation. A single modelled round trip cannot show profitability.

## Verified isolated validation

Node v22.16.0, no repository dependencies, production bindings or secrets. Reconstructed exact remote source blobs in a scratch directory, verified with git hash-object: v3 adapter e140c69bc5de7d910c13b0d8c3c91440412db3df; v4 transport d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644; v2 evaluator dca4788b0cf628507ab0dd438aac0f63a485ff1d. New runner df9474c479dbc5ad2f97c25e12f3de7b25d7a633 and integration test 2c8a654b90e0ffaf7834bc3374978a38b6dac5bd matched remote readback.

- `node --check scripts/solana-paper-quote-bridge.mjs` passed.
- `node --test tests/solana-paper-quote-bridge.test.mjs`: 9/9 passed, same entry point, actual temporary files and injected synthetic HTTP responses. Cases: buy, exact inventory sell, fee units and deterministic replay of ledger; missing fee; DNS rejection at exit; insufficient exit pool; reused quote ID; excessive size; slippage floor; early exit; exclusive-path retry. The artificial closed example starts with 20,000,000 lamports, pays 10,000,000 entry plus 8,000 network/rent, receives 49,750,000 token atomic units, sells that exact amount for 10,945,000 lamports after haircut minus 8,000 network/rent, and ends with 20,929,000 lamports. Net modelled result +929,000 lamports (+4.645% of starting reserve); this is synthetic data, not actual gain.
- `git diff --cached --check` passed for the two newly staged code/test files in a scratch Git repository only.
- Full foundation clone blocked by GitHub DNS failure. Full `npm test`, `npm run typecheck`, `npm run build`, repository-wide `git diff --check` not run. No draft PR opened pending separate hosted workflow authorization under AGENTS.md.

## Separate read-only public smoke

2026-12-03 15:24 UTC, same default entry point and real public mint. DEX Screener GET requestedAt 1796311453107, receivedAt 1796311453197, EAI_AGAIN, HTTP status null, empty body. Terminal ENTRY_POOL_REJECTED, NO_ENTRY, 0 closed trades, null realized P&L, unchanged reserve. No sale attempted.

Independent keyless Jupiter GET through the same fetchReceipt transport, with SOL input, the same mint output, amount 10000000, requestedAt 1796311453201, receivedAt 1796311458208: EAI_AGAIN, HTTP status null, empty body. This is not an admitted buy. Keyless HTTP reachability and actual response semantics remain unverified. The current order API reference marks x-api-key required; the pricing page https://developers.jup.ag/pricing describes a free tier. No keys or paid services provisioned.

Next: validate provider response/fee semantics in an authorized network-enabled environment; add sampled interim liquidation marks, an actual fiat/stable cash benchmark, and durable interrupted-attempt/replay verification before a scheduled paper worker. Do not claim autonomous operation or profitability. No production changes.
