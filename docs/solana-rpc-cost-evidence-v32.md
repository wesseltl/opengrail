# Solana RPC cost evidence v32 — 4 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; parent v31 8bb4c895e42cd11c098d258b7fb7d625b451b2dd (111 commits ahead, zero behind foundation at review). Reviewed current foundation AGENTS.md, task index, task 006 (local journal principles), contribution workflow, package.json, v31 report, the existing cost sensitivity, quote inspector, shared transport and paper quote bridge. Open issues #1–3, #7 and #10 are outside this scope; dedicated open PR search returned zero.

## Purpose

Prepare a bounded offline reader for independently supplied Solana RPC receipts, without weakening the v19 zero-signature-fee refusal or consuming estimates in the paper trading engine. No network collector, endpoint substitution, wallet, signing or execution introduced. The new module defines a fixed four-request read-only plan (mainnet public RPC): getSlot, getRecentPrioritizationFees without account filtering, getMinimumBalanceForRentExemption for 165 bytes at finalized commitment, getSlot. The official references were reviewed on 4 December 2026:

- https://solana.com/developers/docs/rpc/http/getrecentprioritizationfees — fee samples in micro-lamports per compute unit, up to 150 blocks; without writable account filtering these are not route-specific.
- https://solana.com/developers/docs/rpc/http/getminimumbalanceforrentexemption — current minimum balance in lamports for a specified data size.
- https://solana.com/developers/docs/core/fees/fee-structure — ceil(CU price × CU limit / 1,000,000) for legacy/v0; version-one transactions may instead set an absolute fee. No transaction format is verified here.
- https://solana.com/developers/docs/core/rent — refundable storage deposit, rate can change, original Token Program account size example 165 bytes.

## Diagnostic contract

The reader binds request IDs, methods and parameters, rejects non-200, transport errors, cached responses, malformed/missing values, unsafe JS integers, duplicate/future/stale slots and invalid timing. It retains the supplied raw receipts on acceptance. The 10-second receipt window, 32-slot span/latest lag, and 300-slot history limit are conservative review choices, not protocol guarantees. Slot bracketing is only a local plausibility check; the rent response does not itself carry a slot, and neither clocks nor the endpoint identity are independently authenticated.

The scenario retains the v31 assumptions: two signatures, 5,000 lamports each; 1,400,000 CU limit; a price floor of 100,000 micro-lamports/CU; two original Token Program accounts, with a prior per-account reserve floor of 1,488,440 lamports. Use the maximum of the supplied peak and the price floor, exact integer ceiling conversion, and the maximum of the supplied per-account rent minimum and the prior floor. The static assumptions duplicate v31 intentionally in the isolated diagnostic version; reconcile the policies before any later integration. No separate tip is invented or added to a Jupiter aggregate. Deposit reserve is kept separate from irreversible fees, no refund is assumed, and Token-2022 extensions/account lifecycle and actual route/account locks remain unknown. No bound on actual execution costs is claimed.

The output is SUPPLIED_RPC_DIAGNOSTIC_ONLY, SUPPLIED_UNAUTHENTICATED, completeExecutionCost:false, fillAllowed:false, qualification:NONE and netRealizedPnl:null. No live evidence or paper fill is created. The arithmetic is illustrative, not investment performance. In one synthetic example 100,001 micro-lamports/CU yields 140,002 lamports at the assumed CU limit; a supplied 1,600,000-lamport account minimum gives a 3,200,000-lamport two-account reserve. Neither is measured market cost.

## Isolated checks

Node 22.16.0, new private scratch directory, cleared environment, built-in modules only. node --test tests/solana-paper-rpc-cost-evidence.test.mjs: 5/5 passed. node --check on both new files and scratch git diff --cached --check: passed. Initial DNS command with a cleared PATH could not find node (exit 127); repeated using the absolute Node binary. Local Git blob hashes match the published code 1ba6d1e567e8c29f39bb29975d227bc577b1087e and tests 117ce69ab26edd7c1e29313e8b3f7ee437e4f2b7. The unchanged quote inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88 and v31 model cfc48be5bec468c9e54693cf790859c9305c9c61 were fetched again and match the parent.

The tests exercise the new offline reader, not the paperworker or shared HTTP adapter. Full checkout failed with git ls-remote exit 128 (Could not resolve host: github.com). Existing engine and adapter regressions, live CLI smoke, worker, trading journal replay, dashboard/browser checks, npm test, npm run typecheck, npm run build and repository-wide git diff --check were not run. No draft PR: hosted workflow authorization remains a separate maintainer requirement under AGENTS.md.

## Connectivity and next evidence gate

On 4 December 2026 at approximately 19:17 CET, DNS lookups in the same isolated runtime returned EAI_AGAIN for api.dexscreener.com, api.jup.ag and api.mainnet-beta.solana.com. No HTTP request was made to any of these in this round; there is no new HTTP status. No existing alternative authorized execution environment established; no circumvention of the previously supplied DEX 403. No active market evidence, closed trade or current net P&L established.

Next: if authorized connectivity is available, collect the four actual RPC receipts in a bounded read-only diagnostic, keep original bytes and independently verify freshness/provenance; separately retain DEX and two no-taker Jupiter quotes via the existing adapter. Resolve gross/net route semantics, actual transaction format, writable account coverage, required account sizes/refunds and tip provenance. Until then keep the model diagnostic-only, no change to fill admission, no prospective trial or return claim. No production data, Kraken, BTC/ETH research, private Capital Desk, trading rules, privileges or deployment touched.
