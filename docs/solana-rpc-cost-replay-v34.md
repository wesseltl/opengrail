# Solana RPC cost journal replay v34 — 4 December 2026

Foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v33 parent 90aace8ef8395e63b9355c0f52ddfa93a9ab8acb (118 ahead, zero behind). Reviewed AGENTS.md, package.json, tasks 006/011 (only isolation and evidence principles, no Kraken work), contribution workflow, current collector/inspector, market smoke and worker. Open issues #1–3, #7 and #10 are unrelated; open PR search returned none. New isolated candidate branch. No edits to existing trading code, cost admission (including v19), Kraken, BTC/ETH or Capital Desk.

## Reviewable increment

The v33 collector writes a diagnostic journal, but its test reconstructs only the filtered receipts. Add a separate offline replay entry point that checks the exact collector record sequence, request identities and terminal calculation against the original inspector. The CLI reads a bounded regular file, does not modify it, makes no network request and never admits a fill. A matching rejected outcome remains rejected (exit 1). Missing END or a torn last record stays incomplete; sequence/request mismatch, altered recomputed result or extra material after END is invalid.

Run on a retained journal in an isolated environment:

    node scripts/solana-paper-rpc-cost-replay.mjs JOURNAL

This is structural replay, not an authenticated provider receipt or tamper-proof log. Consistent rewrites of both inputs and results can match, and some rejected outcomes do not bind the exact raw body in their terminal summary. The declared source mode is not proof of actual collection. This verifier intentionally follows the collector's canonical record encoding; it does not repair malformed or incomplete logs, establish current freshness at replay time or authorize any trade. The 4 MiB read cap is an engineering choice, not a provider limit. Only the complete valid receipt set reaches the unchanged cost inspector.

## Verification

Node.js 22.16.0, private scratch tree, built-ins only, cleared environment. Original collector and inspector copied and verified against Git blobs b48e97da9809f851d590257c022745f15b960ac5 and 1ba6d1e567e8c29f39bb29975d227bc577b1087e. Initial env-cleared command could not find node (PATH); rerun with the actual Node binary directory. node --test tests/solana-paper-rpc-cost-replay.test.mjs: 5/5 passed, using the actual collector and inspector with synthetic responses and a real private temporary file. Covers matching diagnostic, HTTP 403 stop, modified raw successful receipt/terminal amount/fill flag, interrupted journal, invalid request/sequence/duplicate key/trailing material/size. node --check on both new files and scratch git diff --cached --check passed. GitHub fetched blobs match locally tested 5bba2bdf1fffd74df089dd5ecfd34f5f6e97f80c and 7f2f37a83d8b1b6cb1028a30ef20fa20e2c7bfb1.

Separately replayed the retained v33 public smoke journal (not a synthetic test or new request); local blob exactly 99c02296b53f836ec1a1b846eafbd92a23a1987a. Output at 20:17 UTC: REPLAY_MATCH, one receipt, inspection REJECTED/EAI_AGAIN, providerAuthenticated:false, fillAllowed:false, closedTrades:0, netRealizedPnl:null; exit 1. This preserves the failed observation, not successful connectivity.

Fresh runtime preflight this round: getent ahostsv4 github.com, api.dexscreener.com and api.jup.ag exit 2; api.mainnet-beta.solana.com timed out after 3s (exit 124). git ls-remote exit 128 (Could not resolve host: github.com). No new provider HTTP request, no alternate authorized runtime established. No circumvention of the prior DEX 403. No fresh market observation or completed papertrade.

Full checkout, npm test, npm run typecheck, npm run build, full-repository diff, existing regression suites, actual paperworker/trading journal integration and dashboard checks not executed. Tests cover the collector entry function, not the paperworker. No draft PR: current contribution.yml triggers hosted execution upon opening; AGENTS.md requires separate maintainer agreement.

Next gate: collect permitted DEX liquidity, no-taker Jupiter quotes and the four public RPC receipts from an already approved isolated network; replay the retained diagnostics and establish route-specific fee/tip/payer/amount semantics before changing admission or prospectively freezing a trial. No actual P&L, drawdown or same-period cash comparison established. Avoid further synthetic changes without a concrete evidence gap.
