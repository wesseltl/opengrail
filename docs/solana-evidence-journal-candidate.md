# Solana evidence transport and journal candidate v4

Foundation checked on 2026-12-03: 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520. v3 was nine commits ahead, zero behind; no open pull requests were found by the PR-specific search. Reviewed AGENTS.md and tasks 006, 011, 044 for temporal separation, bounded provider requests and adverse retention; their full acceptance is not established by this candidate. No Kraken, BTC/ETH or Capital Desk changes.

## Entry point and evidence

`runEvidenceAttempt` in `scripts/solana-paper-evidence-runner.mjs` first uses the existing v3 pool screen and only then requests an exact SOL-to-token buy quote. The production/default transport is Node fetch: GET only, fixed provider URLs, no credentials or taker, redirects rejected, finite abort timeout, streamed 512 KiB body ceiling, strict UTF-8. A single attempt permits at most two explicit fetch invocations. An independent one-off quote transport smoke check is not an admitted buy or evidence of an executable exit. Provider terms and shared-IP limits need review before a repeated worker.

A new private local JSONL file is created exclusively (mode 0600 on POSIX); each START, REQUEST, OBSERVATION and END record is file-synchronized in order. The request is retained before fetch and the raw completed response plus receipt timestamps/status and inspection before the terminal result. Failed transport retains a bounded error classification and nullable HTTP status rather than manufacturing a response. Existing paths are refused. Partial bodies are discarded, not used as evidence. This is a new-attempt journal, not a resume/recovery protocol, tamper-proof ledger or guarantee of parent directory durability. Use a private operator-controlled temporary directory; no production bindings. A process interrupted without END is not a successful attempt. Raw provider text is untrusted data.

Example call from an isolated checkout with Node 22.13+ (public read-only; opt in deliberately; path must not exist):

```js
import {runEvidenceAttempt} from './scripts/solana-paper-evidence-runner.mjs';
await runEvidenceAttempt({
  path: '/private/operator-dir/unique-attempt.jsonl',
  tokenMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  entryAmount: '10000000',
  policy: {maxAgeMs: 10000, minPoolUsd: 10000, maxImpactBps: 100},
});
```

The example is a transport probe, not a frozen investment strategy. It cannot authorize or calculate a fill. A screened pool is not an executable quote, and even a v3-admitted quote is only evidence. No sell request is made because no token position has been admitted. Costs, output fee denomination, route depth, provider timestamp/expiry and prospective fill rules still need a separately reviewed bridge to the v2 simulator. A cash-only benchmark, no trades and unknown P&L cannot establish performance.

## Validation

Node v22.16.0, isolated scratch directory with no repository dependencies or production bindings:
- `node --test tests/solana-paper-evidence-runner.test.mjs`: 7/7 passed, actual default runner and real temporary files, injected synthetic HTTP responses. Cases: screen/quote request binding and persisted ordering, empty pool, HTTP 401, DNS failure, oversized response, existing journal conflict and foreign URL. The three exact tested source blob identities matched remote readback: runner d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644, test 17be0c33d51c790b4754fba252fab42322f81cd3, v3 adapter e140c69bc5de7d910c13b0d8c3c91440412db3df.
- `git diff --cached --check` passed for the two newly staged code/test files in a scratch Git repository only.
- Full foundation checkout was blocked: git ls-remote returned Could not resolve host: github.com. Full `npm test`, `npm run typecheck`, `npm run build` and repository-wide `git diff --check` not run. No PR opened because AGENTS.md requires separate hosted workflow authorization.

## Separate public smoke attempts, 2026-12-03 UTC

The first runner invocation rejected the previous v3 report's malformed BONK mint before any I/O (MINT). Keep that historical report intact: its curl DNS errors did not validate the mint. Corrected public test mint verified against https://solanacompass.com/projects/bonk and https://app.blockworks.com/projects/bonk/disclosures: DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263.

Using the same runner entry point and corrected mint:
- DEX Screener GET token-pairs/v1/solana/<mint>: requestedAt 1796307674538, receivedAt 1796307674635, EAI_AGAIN, HTTP status null, empty body. Journal contained START, REQUEST, OBSERVATION, END; terminal POOL_REJECTED, closedTrades 0, netRealizedPnl null, fillAllowed false.
- Independent Jupiter GET https://api.jup.ag/swap/v2/order?inputMint=So11111111111111111111111111111111111111112&outputMint=DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263&amount=10000000 via the identical fetchReceipt transport, requestedAt 1796307674639, receivedAt 1796307679646, EAI_AGAIN, HTTP status null, empty body. Not a runner-admitted quote. No taker, API key, wallet or order execution. Keyless reachability remains unverified despite current https://developers.jup.ag/ describing keyless access.

Next: connect a conservative quote-to-simulator adapter with explicit fee semantics and a frozen cost/size policy; persist simulated position before requesting a later full-inventory sell quote; verify deterministic replay and interrupted writes. External market-data smoke needs an allowed network-enabled runtime. No real-data paper trade, autonomous worker or profitability evidence exists yet.
