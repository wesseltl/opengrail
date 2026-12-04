# Solana quote-only network cost coverage v31 — 4 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520, v30 parent bae08d8ce888c6c3e05943d8878c517a06dcca58 (107 ahead, zero behind). Reviewed the foundation AGENTS.md, package.json, contribution workflow, task index and task 006 (local journal principles only), the v22/v29/v30 reports, current worker/account, sampled runner, roundtrip evaluator, dashboard, inspector and diagnostic source. Open issues #1–3, #7 and #10 are outside this scope; open PR search returned none. No hosted CI authorization established.

## Cost coverage gap and bounded change

The existing v22 diagnostic calculates a compute-price stress scenario and compares it with Jupiter's reported priority amount. The [Jupiter Swap V2 order reference](https://developers.jup.ag/docs/api-reference/swap/order) explicitly describes the latter as including both priority fees and tips. It does not expose a verified breakdown in our no-taker receipts. The old diagnostic had no separate coverage flag for this difference. A reported zero or missing combined amount does not establish zero tips. The [Solana RPC reference](https://solana.com/developers/docs/rpc/http/getrecentprioritizationfees) gives samples in micro-lamports per compute unit, not total lamports per order. The [rent documentation](https://solana.com/developers/docs/core/rent) describes a refundable account deposit with a network-dependent minimum. All reviewed 4 December 2026.

The diagnostic scenario is now version solana-no-taker-network-stress-v2. Each eligible quote's original reported amounts, scenario amounts, method, and receipt times remain in the journal. New coverage metadata distinguishes:
- MODELLED_COMPUTE_FEE_ONLY_TIPS_UNKNOWN when the compute scenario replaces a missing/low combined amount.
- REPORTED_COMBINED_UNVERIFIED when the reported aggregate meets/exceeds the compute scenario.
- separateTipLamports:null in either case. No extra tip is added to a reported aggregate.
- rent:DEPOSIT_ASSUMED_NOT_REFUNDED, completeExecutionCost:false.

The arithmetic and assumptions remain unchanged, including the 140,000-lamport compute-only stress assumption and the 3,126,880-lamport all-zero diagnostic scenario; neither is actual execution cost or a guaranteed bound. No performance report or fill bridge consumes this diagnostic. The v19 signature minimum and original raw inspector remain byte-identical. No historical journals are modified. The new nested version explicitly distinguishes the added schema; the enclosing provider diagnostic method stays unchanged.

## Tests

Private temporary isolated source tree, Node 22.16.0, cleared process environment, built-in modules only. Reconstructed original model 816399a347b630d2a2d05effb34c676e68b93334, smoke c574dbcb5850ab8866399221b93830dd738e140b, transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8, inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88 and existing test 642b1aec58d829eeb7acd8bd3135c8081706bef0 all matched GitHub. One manual transport transcription initially differed by whitespace and was corrected before tests. New model cfc48be5bec468c9e54693cf790859c9305c9c61 and new test be90df80579e4d3389d5ad4e743e26d14aca74db match the published blobs.

- Before modification: node --test tests/solana-paper-cost-coverage.test.mjs — 2 passed, 4 failed on missing versioned coverage.
- After modification: node --test tests/solana-paper-cost-coverage.test.mjs tests/solana-paper-fee-scenario.test.mjs — 13/13 passed (6 new, 7 existing). Both quote directions through actual runProviderSmoke, exact raw reverse amount, explicit zero/missing/sub-floor/above-floor combined amounts, no double deduction in scenario arithmetic, raw journal consistency, malformed rejection, and no simulated fill/P&L. Shared inspector through actual runEvidenceAttempt still rejects a zero signature fee with valid synthetic pool; prior regression also retains DEX HTTP 403. These are diagnostic/evidence entrypoints, not the full paperworker, and all fixtures are synthetic.
- node --check on the changed module and new test, scratch git diff --cached --check on these two files: passed.
- Full git ls-remote failed: exit 128, Could not resolve host: github.com. No complete source checkout; full paperworker, sampled trading/replay, dashboard/browser checks, remaining regressions, npm test, npm run typecheck, npm run build, repository-wide git diff --check were not run. No draft PR; the contribution workflow starts on PR opened and requires separate maintainer agreement.

## Separate public smoke

Actual existing diagnostic CLI, not an injected fixture:
node scripts/solana-paper-provider-smoke.mjs NEW_PRIVATE_JOURNAL DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 10000000 --reverse-diagnostic
Exit 1, 2026-12-04T17:18:27.611Z–17:18:32.689Z (18:18 CET). DEX Screener EAI_AGAIN (75 ms), Jupiter TIMEOUT (5001 ms); both HTTP statuses unavailable and bodies empty. No reverse request, no cost scenario on failed receipts, no position or net P&L. Initial DNS-only check returned EAI_AGAIN for both providers; no new network path, proxy or attempt to circumvent the owner-supplied earlier 403. [Retained diagnostic journal](evidence/solana-cost-coverage-v31-smoke.jsonl) is byte-identical to the local original (Git blob 61f06fb44cea677ed9a39ce6196513ed2988be2b, SHA256 815171a120903760f628b9503bb5b952d24d91d477a5f29654cc6d05a38ffa10).

## Next evidence gate

Use the existing authorized isolated runtime only if available, retain a permitted DEX response and two raw no-taker Jupiter quotes, and resolve v29 gross/net route semantics. If an already authorized public Solana RPC is available, a future *read-only* cost investigation can retain slot-stamped recent priority samples and the current rent-exempt minimum for the relevant account size; no new service or RPC request was introduced here. Freeze a conservative compute limit and price rule before any prospective test, convert micro-lamports/CU with ceil(limit × price / 1,000,000), separately establish or conservatively model any tips, and do not add them twice to Jupiter's aggregate. A pool address alone does not establish the full set of writable accounts. Deposit requirements/refunds depend on account lifecycle; keep that separate from irreversible fees. If the needed evidence or assumptions cannot be established, leave cost completeness false and preserve the v19 refusal. Do not start a prospective trial or claim current market P&L, maximum drawdown or fiat-cash comparison on this evidence.

No changes to production, existing trading rules, Kraken, BTC/ETH or Capital Desk; no live orders, wallet, signing, paid service, privilege change, merge or deployment.
