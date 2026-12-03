# Solana paper journal replay candidate v6 — 2026-12-03

Foundation comparison: base 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v5 was 15 commits ahead and zero behind. Reviewed current AGENTS.md, package.json, open issues and PR-specific search (none returned), existing Solana candidate branches, v5 runner and tests, v2 evaluator, v3 adapter and v4 transport and task-review report. No changes to the foundation branch, Kraken, BTC/ETH research, private Capital Desk or production.

## Behavior

The v5 runner had no explicit decision timestamp for a bridge rejection and no recorded exit-intent timestamp. v6 retains both; the new journal method is deliberately incompatible with the v5 replay parser. The existing v5 journal data is not rewritten. Frozen trade parameters, cost assumptions and request budget are unchanged; there are still at most four explicit requests per attempt. The entry point remains runPaperAttempt in scripts/solana-paper-quote-bridge.mjs.

The offline replayPaperJournal(text) in scripts/solana-paper-journal-replay.mjs takes a bounded JSONL string (maximum 8 MiB). For a v6 attempt it reconstructs the expected requests, raw-response inspection, decision, position and terminal reason using the same fixed rules and evaluator. It checks sequence, method, policy, timestamps, exact inventory, request binding, retained inspection, modelled decisions and final result. It cannot perform network requests, change an existing file or restart a trade.

- VERIFIED_MODEL_RESULT: the complete recorded sequence and result reproduce computationally; this can be a rejected entry, an open position or a closed simulation, not necessarily a gain.
- INCOMPLETE: only a valid complete-line prefix was verified, with optional unverified torn tail and last verified position; no terminal result and no automatic resume. A missing END must not qualify as a completed attempt even if a prior decision indicated closure.
- INVALID: mismatched data, unsupported schema, non-monotonic clock, bounds violation or malformed complete line. No terminal result.

Use the verifier only on a private operator-controlled retained journal. Its input is already-loaded text, so callers must bound file reads too. This is computational consistency, not independent validation, cryptographic authenticity, proof of network delivery, or a crash-durable storage protocol. A coherently rewritten or fabricated entire journal may replay. Source-mode labels and local timestamps are not independently authenticated. A process kill or power loss was not exercised; tests use journal prefixes and a torn-tail fixture. No worker lease, aggregate account, safe resumption, or automatic exit recovery has been implemented. Do not start a fresh trade to conceal an unresolved position.

## Isolated verification

Node 22.16.0. No repository dependencies, production bindings or secrets used. Reconstructed the exact reviewed v2/v3/v4 source blobs in a scratch directory; git hash-object matched dca4788b0cf628507ab0dd438aac0f63a485ff1d, e140c69bc5de7d910c13b0d8c3c91440412db3df and d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644. Original v5 runner matched df9474c479dbc5ad2f97c25e12f3de7b25d7a633. New runner, replay and tests matched remote blob identities 355c4aedaae5f2396356f25b53d38386423eb5ea, 2021eee0d8bdc13d9bc38e52eb8dd08e508b27aa and 5d7886b0203ec1b4c8628d9fb7dd36703984ff5a.

- node --check scripts/solana-paper-quote-bridge.mjs and node --check scripts/solana-paper-journal-replay.mjs passed.
- node --test tests/solana-paper-journal-replay.test.mjs: 8/8 passed. Real temporary journals via the exact runner entry point with synthetic responses; closed result recalculated, all proper prefixes and torn tail, raw quote alteration, forged result, append/reorder, decision timestamp/exit timing, failed exit, early exit/missing fee/reused ID, malformed/oversize/old format. The existing synthetic 929000 lamport gain is a test vector, not market performance.
- git diff --cached --check passed for the three staged changed code/test files in the scratch repository only.
- git ls-remote to github.com failed: Could not resolve host. Full repository clone, previous test suites, npm test, npm run typecheck, npm run build and repository-wide git diff --check were not performed. No draft PR pending separate hosted workflow authorization under AGENTS.md.

## Read-only public smoke

2026-12-03 16:21:32 UTC using the same default v6 runner and known BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10000000 lamports input. DEX Screener requestedAt 1796314892185, receivedAt 1796314892338, EAI_AGAIN, HTTP status null and empty body. Terminal ENTRY_POOL_REJECTED, zero closed trades. The failure journal replayed as VERIFIED_MODEL_RESULT (only computational confirmation of a rejected entry). Separate keyless Jupiter GET through the same bounded read-only transport requestedAt 1796314892346, receivedAt 1796314897354, EAI_AGAIN, HTTP status null, zero body bytes. No quote admitted, no sell attempted, no current-market return evidence. No new services, credentials or paid requests authorized or provisioned.

Next: introduce a frozen interim liquidation-mark schedule and explicit missing-mark coverage through the actual runner, then a single-account worker boundary that quarantines incomplete/open attempts and prevents competing attempts from starting. A fiat/stable cash benchmark and real provider response/cost verification remain outstanding. No claim of autonomous runtime, full drawdown coverage or profitability.
