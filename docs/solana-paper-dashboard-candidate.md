# Solana paper dashboard projection v10 — 2026-12-03

Foundation head `20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520`; v9 parent `adc2a7b9969f42cbe8c11dfcfc68571f389ae7ce` (31 ahead, zero behind). Reviewed AGENTS.md, package.json, tasks index and tasks 006/044 for local evidence principles, open issues #1–3, #7 and #10 and empty open PR list. Checked existing Solana candidate branches, v9 worker, account, replay, runner, transport and evaluator. No edits to previous source, Kraken, BTC/ETH research, private Capital Desk or production. Only additive isolated-branch files.

## Local read-only projection

```sh
node scripts/solana-paper-dashboard.mjs PRIVATE_WORKER_DIR
```

This JSON view is a local dashboard data source, not a browser page, hosted service or live monitor. It never writes, starts a worker, calls a provider or resumes an attempt. It reads a v9 terminal worker journal, checks the frozen configuration, correlates sequential intents/results with original v8 attempt journals, invokes the actual attempt replay and independently recomputes account cash, inventory, closed trades, network fees, sampled risk and P&L. Stored worker summaries and terminal results must match. It retains adverse attempt reasons, per-attempt P&L and sample timestamps. Whole-run elapsed time is measured from worker START to END; the existing account attempt elapsed time is separately correlated.

A complete reconciled terminal journal has status RECONCILED_TERMINAL_MODEL; liveness is always UNKNOWN. A failed exit keeps inventory and null whole-account net P&L. A verified no-entry attempt has zero closed trades and no realized cash change, not a successful trade. Partial/nonterminal worker evidence gets INCOMPLETE_OR_ACTIVE with null metrics; unreadable, inconsistent, unsafe or unsupported terminal evidence gets UNVERIFIED_EVIDENCE with null metrics. For example, a BLOCKED account tick without a matching verified attempt file is not yet a supported terminal projection. CLI returns nonzero for both unavailable states.

Reads are limited to private local directories and regular single-link files with bounded sizes (8 MiB each, at most 32 attempts), final-component symlinks rejected. The reader checks file size and timestamps across each read and rechecks the worker bytes and account names. It assumes an operator-controlled stable parent and stopped immutable run; it is not an atomic multi-file snapshot, hostile same-user filesystem sandbox, authenticated provenance, independent witness or complete worker lifecycle proof. Stop reason is a correlated record, not evidence that the process is currently dead. Coherent replacement of all source evidence is not detectable by this local projection. Do not mount it as a public arbitrary-path API. No browser UI or real-time partial balance yet.

SOL lamports and atomic token inventory are never mixed. The benchmark remains the unchanged SOL reserve, not fiat cash. Full continuous drawdown and profitability are unestablished. Sampled drawdown and coverage are labelled. The projection deliberately does not infer a price for an unsellable position. Fee and provider schema assumptions are unchanged.

## Verification

Node.js 22.16.0, isolated scratch tree, built-ins only, synthetic HTTP and clock. Seven reconstructed dependency files match the v9 GitHub blobs: worker 4ed126dab70c544c1dde7ea381da01866856f0bb, account 1dc8f3138e8f17b3f1bd6d674deece9dd93ae073, runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb, replay 431fe0d15ffde24fc9eadd04e37835f35997037b, evaluator dca4788b0cf628507ab0dd438aac0f63a485ff1d, quote evidence e140c69bc5de7d910c13b0d8c3c91440412db3df, transport d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644. New dashboard blob e6f6ddde7ecfe7dcdf51a247262cc55bc1d1425d and test blob 849be2a47a1907ace7dd8842b5d9b2e69a66ee21 were independently read back from GitHub and matched local tested bytes.

`node --test tests/solana-paper-dashboard.test.mjs`: 6/6 passed. The same runPaperWorker function used by the CLI produces actual local files through the original account/runner/replay. New CLI projection matches the function. Two closed fixture trades (one gain, one loss) produce -1,127,000 lamports net (-5.635% of initial 20,000,000), total 32,000 modelled network/rent lamports and 12 synthetic GET requests. Tested coherent worker summary tampering, failed exit, transport no-entry, interrupted worker, changed raw evidence and a symlink substitution. Fixture results are not actual market performance.

`node --check scripts/solana-paper-dashboard.mjs`, `node --check tests/solana-paper-dashboard.test.mjs`, and scratch `git diff --cached --check` on new code/test passed. Full clone remained blocked: `git ls-remote https://github.com/wesseltl/opengrail.git HEAD` returned Could not resolve host. Full repository `npm test`, `npm run typecheck`, `npm run build` and repository-wide `git diff --check` not run. No browser UI tests (no UI exists yet). No draft PR: the only workflow contribution.yml triggers hosted execution when a PR is opened, including draft; AGENTS.md requires separate maintainer authorization for hosted workflows.

## Separate public smoke

2026-12-03 20:21:23 UTC: actual read-only GETs through existing fetchReceipt transport, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, Jupiter exact input 10,000,000 lamports, no taker. DEX Screener requestedAt 1796329283038, receivedAt 1796329283135: EAI_AGAIN, HTTP status null, zero body bytes. Jupiter requestedAt 1796329283136, receivedAt 1796329288137: TIMEOUT after 5 seconds, HTTP status null, zero body bytes. No quote admitted, no purchase or sale. No suitable alternate authorized isolated runtime with provider access was established. No permanent worker, actual-market trade or prospective trial established.

Next: local browser dashboard using only reconciled projections, explicit incomplete/unverified states, no automatic public publication; independent public provider access and fee schema validation remain gates before prospective testing.
