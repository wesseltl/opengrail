# Solana provider smoke candidate v13 — 2026-12-04

Reviewed current foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520, v12 (42 ahead, zero behind), AGENTS.md, package.json, task index, contribution workflow, current worker/account/runner and provider adapters. Open issues #1–3, #7 and #10 reviewed; no open PR returned. No duplicate smoke branch found before creation.

The new independent, read-only smoke CLI uses exactly the existing paper runner's publicRequest, fetchReceipt and inspectObservation modules. It sends at most two GETs, one per provider, including Jupiter even when DEX Screener fails. This is diagnostic only: no position, sell request, market admission, simulated fill or transaction. The new private journal retains both exact requests and receipts, local timestamps, HTTP status, inspection results and explicit missing network fee fields. Missing values are not zero. Exclusive creation refuses overwrite before network activity. No change to existing worker, trading rules, replay or accounts. The diagnostic has a separate entry point; a positive result only establishes preliminary schema/connectivity evidence, not route capacity, executable fees or a complete buy-to-sell.

Example from a reviewed isolated checkout, in an operator-controlled private temporary directory:

```sh
node scripts/solana-paper-provider-smoke.mjs NEW_PRIVATE_JOURNAL MINT ENTRY_LAMPORTS
```

Exit 1 on rejected evidence or missing network fees; exit 0 does not imply trade readiness. Defaults: five-second request timeout, existing screen threshold $10,000, maximum age 10 seconds, impact 100 bps. Parent directory must be private. No automatic retries or new dependency. Source-mode label distinguishes injected test transport from native fetch, not independent attestation.

## Executed checks

Node 22.16.0, isolated scratch tree, cleared environment, built-ins only. Reconstructed exact existing adapter blobs d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644 and e140c69bc5de7d910c13b0d8c3c91440412db3df. `node --test tests/solana-paper-provider-smoke.test.mjs`: 5/5 passed, actual diagnostic entry point and paperbot shared transport/inspection, synthetic HTTP and clock. DNS failure + separate HTTP 401, missing fee versus explicit zero, transaction-bearing response rejection, exclusive journal and invalid-input refusal. New source/test blobs match local tested bytes: 90965d242fc6ccf59d33b21d5be6810ce5d2a6a0 and 996b74a2a1f25eb4d705c101a269f59942588b58. Both node --check commands and scratch git diff --cached --check passed. Full worker regression not rerun this round, nor full repository npm test, npm run typecheck, npm run build or full-repository diff check: full checkout unavailable (git ls-remote failed Could not resolve host github.com). No draft PR: separate hosted workflow authorization required by AGENTS.md; opening a draft triggers contribution CI.

## Actual independent smoke, separate from fixtures

2026-12-03 23:21:57–23:22:02 UTC (2026-12-04 00:21–00:22 CET), BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, exact SOL input 10,000,000 lamports, no taker. DEX Screener requestedAt 1796340117038, receivedAt 1796340117140: EAI_AGAIN, HTTP status null, zero body bytes. Jupiter requestedAt 1796340117143, receivedAt 1796340122145: TIMEOUT, HTTP status null, zero body bytes. CLI exit 1, complete six-record local journal (2402 bytes, SHA-256 b8ce8fb907a093d64a56d2dbf537082113e405707f1f4a29d6161779ebb1d459). No alternate authorized isolated runtime established. No actual quote, trade or P&L. Next action: run this diagnostic from an existing approved network-enabled isolated checkout, then separately use the paper worker if actual pool and quote semantics pass validation.

No production, Kraken, BTC/ETH or Capital Desk changes, no live orders, merge, deployment, paid service or permissions changes.
