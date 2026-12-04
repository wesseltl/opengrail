# Solana no-taker network cost sensitivity candidate v22 — 2026-12-04

## Scope and evidence

Current foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; candidate parent a1dca61c801ceadcaf53662ed0f5ea4ca8d7f56c (v21, 74 ahead, zero behind foundation, only Solana files). Reviewed AGENTS.md, package.json, task index, task 006, contribution workflow, v19/v21 reports, quote inspector, evidence transport, diagnostic runner, sampled runner/replay imports and prior smoke tests. Open issues #1–3, #7 and #10 are outside this scope; open PR search returned none. Solana branch search returned candidates through v21 on its first page. No hosted CI authorization established.

Owner reported at 08:25 CET that an independent cloud environment received HTTP 200 on keyless Jupiter V2 SOL/BONK quotes in both directions, no taker/transaction, all three reported network fee fields zero; DEX Screener returned HTTP 403. These are owner-provided diagnostics, not independently retrieved or a paper fill. No attempt to circumvent the 403. No alternative authorized runtime established in this round.

Jupiter's [swap overview](https://github.com/jup-ag/docs/blob/main/swap/index.mdx) and [order documentation](https://github.com/jup-ag/docs/blob/main/swap/order-and-execute.mdx) distinguish quote-only price checks from assembled transactions and describe platform fee as already deducted in the quote. Zero fees in quote-only output do not establish executable zero-cost swaps. Preserve the v19 inspector rejection SIGNATURE_FEE_BELOW_MINIMUM unchanged; do not silently replace reported amounts at the fill boundary. Unknown network fees remain unknown there.

## New diagnostic only

Add scripts/solana-paper-fee-scenario.mjs and expose networkCostScenario separately in the v22 provider smoke journal and its summary. The model never feeds the paper bridge, account or dashboard performance. It can describe an otherwise inspected non-gasless Metis quote, including a quote rejected only by the v19 signature check; it cannot rescue other rejection reasons or missing transport. It keeps missing fields null and explicit zeros zero in reported provenance. Negative, fractional, unsafe or nonnumeric amounts are not modelled. The scenario amount is the larger of the reported amount and the declared stress assumption, NOT their sum. Each amount is in lamports. Platform fee, feeMint, price impact and slippage are not duplicated by this network-only calculation.

Assumptions fixed for this sensitivity scenario before tests (not an approved trade strategy):
- 2 signatures x 5,000 lamports = 10,000 lamports. [Solana fee structure](https://solana.com/developers/docs/core/fees/fee-structure), accessed 4 Dec 2026. Two is an assumed stress case, not a measured signature count or upper limit.
- 1,400,000 compute units x 100,000 micro-lamports/CU / 1,000,000 = 140,000 lamports. [Compute budget](https://solana.com/developers/docs/core/fees/compute-budget). The legacy/v0 max compute limit is documented; CU price is an arbitrary conservative stress assumption, not current observed priority pricing and not a bound.
- 2 standard 165-byte token accounts x (165 + 128) x 5,080 lamports = 2,976,880 lamports. [Solana rent](https://solana.com/developers/docs/core/rent) lists 5,080 lamports/byte as of October 2026. The rate and actual account count/size must be checked before using an execution model. Rent is a potentially refundable deposit, not a fee; assume no refund in the diagnostic cash requirement. This pessimistic scenario can overstate costs if accounts exist or deposits are reclaimed and understate costs for larger accounts or additional instructions.

All-zero synthetic response: 3,126,880 lamports (0.00312688 SOL) per quote under these assumptions. Not an actual transaction fee, not a guaranteed upper bound, not a net P&L estimate. No new wallet, RPC, signing, order execution, paid API, or live trading.

## Isolated verification

Node 22.16.0, reconstructed private temporary source subset, cleared execution environment, no production bindings or installed dependencies. Original adapter a50fec606e9d930f4e11d420a01a081f5564beb5, transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8, smoke 90965d242fc6ccf59d33b21d5be6810ce5d2a6a0 and prior smoke test 996b74a2a1f25eb4d705c101a269f59942588b58 matched the remote blobs. Published new model 816399a347b630d2a2d05effb34c676e68b93334, smoke fa39d0daa91702af208e5bc7849df69b40198cbe and tests 642b1aec58d829eeb7acd8bd3135c8081706bef0 match the tested files.

- node --test tests/solana-paper-fee-scenario.test.mjs tests/solana-paper-provider-smoke.test.mjs: 12/12 passed (7 new, 5 prior). Synthetic only. Includes real runProviderSmoke with injected 403 and all-zero quote; actual shared inspector still rejects it, raw response retained and separate scenario saved. Actual runEvidenceAttempt with valid pool and all-zero quote still rejects without scenario, fill or P&L. Tests exercise real read-only evidence/diagnostic entrypoints and shared inspector/transport, not the paperworker or sampled trading engine.
- node --check on new model, modified smoke and new test; scratch git diff --cached --check: passed.
- Full checkout blocked (git ls-remote exit 128, Could not resolve host: github.com). Full worker buy/mark/sell integration and journal replay, v19 sampled regressions, full npm test, npm run typecheck, npm run build, browser tests and repository-wide git diff --check not run. No draft PR; AGENTS.md requires separate maintainer agreement for hosted workflow authorization.

## Separate public smoke

Actual existing diagnostic CLI with new separate scenario field, 2026-12-04T08:19:13.414Z to 08:19:18.480Z (09:19 CET). Keyless GET, no taker, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10,000,000 lamports. DEX Screener EAI_AGAIN (63ms); Jupiter TIMEOUT (5001ms); neither HTTP status available; exit 1. No sell request because there is no position. No cost scenario generated on either failed receipt. [Exact diagnostic journal](evidence/solana-fee-scenario-v22-provider-smoke.jsonl) SHA-256 1c8b7d0511c3f18cd1117d468f82d8cdd89b89483d6bc97dd704821a534ab62c, Git blob 962b4d53eb7c2183fa7779ff792b71fe958d724d matched published bytes.

Next: obtain permitted DEX Screener access and actual route-linked observations, establish a reviewed prospective cost model with independent priority fee evidence and rent/account assumptions, then validate worker buy-to-sell and replay before any performance reporting. Scenario is deliberately not fill authority. No verified current-market P&L or proof of ongoing runtime. No changes to trading rules, production, Kraken, BTC/ETH or private Capital Desk.
