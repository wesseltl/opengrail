# Solana quote evidence candidate v3

Scope: independent read-only evidence parsing ahead of the prospective paper round-trip; no network worker, fill, production changes, or live execution. Foundation comparison on 2026-12-03: 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v2 was six commits ahead, zero behind. Relevant tasks 006, 011 and 044 were inspected for temporal separation, bounded observations and adverse retention. This does not maintain or modify the Kraken or BTC/ETH code.

The module builds fixed DEX Screener token-pairs and Jupiter Swap V2 order quote URLs for SOL and one exact mint, in atomic units. It admits a direct SOL pool as a screening observation only; USD liquidity is not proof of executable depth. A quote must bind exact input amount and mints, have a positive output and minimum, a nonempty route array, no transaction/taker, a receipt within the stated request latency budget, and no known expiry. The modern priceImpact field is a percentage; the deprecated decimal-ratio field is not substituted. Network fees stay as separately denominated lamport strings (unknown or invalid values stay null); feeMint and feeBps stay distinct and are not deducted. No missing fee is assumed zero. Source publication time is unknown; local request/receipt timestamps do not establish quote age upstream. Raw bounded response text and receipt context are returned for journaling, not yet persisted. The module does not establish that each route leg is executable, disambiguate gasless fee recoupment/rent or prove the response is authentic. All results, including accepted evidence, explicitly prohibit fills.

Official reference reviewed on 2026-12-03:
- https://docs.dexscreener.com/api/reference
- https://developers.jup.ag/docs/api-reference/swap/order (without taker: quote only; API documentation lists x-api-key as required).

Validation: 15/15 synthetic predicate cases actually executed in a fresh V8 JavaScript isolate, before writing the exact function sources and Node test wrapper. No network used by these fixtures. Remote readback blobs: module e140c69bc5de7d910c13b0d8c3c91440412db3df; test 4de7828997b457d90e3ebcd643e7b483aee6923f. The Node test wrapper itself was not executed in this round.

Separate local read-only smoke attempts on 2026-12-03 (UTC), curl without proxy, credentials, taker or redirects, 10-second limit; chosen BONK mint used only as a public test case:
- 13:15:30Z GET https://api.dexscreener.com/token-pairs/v1/solana/DezXAZ8z7PnrnRJjz3wXBoRgixCa6XrgHnN3pPB263 — curl exit 6, could not resolve host api.dexscreener.com, HTTP 000 (no HTTP response).
- 13:15:35Z GET https://api.jup.ag/swap/v2/order?inputMint=So11111111111111111111111111111111111111112&outputMint=DezXAZ8z7PnrnRJjz3wXBoRgixCa6XrgHnN3pPB263&amount=10000000 — curl exit 6, could not resolve host api.jup.ag, HTTP 000. No sell request because there is no admitted buy inventory. Keyless reachability remains unknown; documentation alone does not establish its runtime behavior.

Node v22.16.0 was available locally but git ls-remote failed DNS for github.com. Full checkout, npm test, npm run typecheck, npm run build, git diff --check and Node wrapper execution were NOT RUN. No PR opened because AGENTS.md requires separate hosted workflow authorization. No production or research data touched.

Next gate: bounded GET transport with raw append-only records, explicit network-fee model and exact fee denomination handling, quote/route and liquidity-cap admission, then feed the v2 simulator and use exactly the net purchased atomic amount for a later independent sell quote. A public-data network-enabled isolated runtime must actually complete the smoke check. No real-data fills, P&L, prospective test or profitability claim exists in this increment.
