# Solana single-account tick candidate v7 — 2026-12-03

Foundation base 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520; v6 was 19 commits ahead and zero behind. Reviewed current AGENTS.md, package.json, tasks 006/011/013 (principles only, no Kraken maintenance), open issues, open PR search (none), Solana candidate branches and exact v6 runner/replay/transport/evaluator sources. No change to existing research, Kraken, private Capital Desk or production.

## Behavior

The v6 runner accepted a new independent initial balance every time. Its individual journal replay did not prevent simultaneous attempts or a new entry while a previous inventory remained open. The new `runPaperAccountTick` in `scripts/solana-paper-account-tick.mjs` wraps the unchanged `runPaperAttempt` and verifies the retained journals using the actual v6 replay before admitting another attempt.

- Use one dedicated, operator-controlled private POSIX directory (mode 0700, no unrelated contents). Numbered journals are exclusively created by the existing runner, bounded to 32 attempts; no rollover or deletion. Each tick reconstructs balance, mint, fixed entry amount, source mode and chronological account continuity from all retained journals. One explicit tick invokes at most four public GETs; this is not a scheduler or a rate-limit policy for shared infrastructure.
- Acquire a local exclusive directory lock before replay or fetch. Competing callers using that same directory return LOCK_PRESENT without provider calls. No timeout or lock stealing. A thrown/uncertain attempt retains the lock. A verified but open position returns POSITION_QUARANTINED; later calls refuse entry without attempting an invented sale. An incomplete, invalid, unreadable or layout-mismatched journal also blocks entry.
- Return aggregate closed-trade count, elapsed time from first attempt, virtual cash and net realized P&L when fully resolved. The baseline is the original SOL reserve, not fiat cash. Open positions have null aggregate net result and maxDrawdown is null (v6 has no interim mark schedule). ATTEMPT_RECORDED means a verified terminal journal, including a rejected entry; it does not imply a fill or a gain.
- Existing v6 rules are unchanged. This is only an explicit one-attempt primitive, no automatic loop, recovery sale, scanning strategy, deployment or dashboard.

Locking assumes a stable trusted local directory, cooperating callers using this entry point, intact history, no concurrent manual changes and a POSIX filesystem. The lock is not a distributed lease or a power-loss durability guarantee; directory metadata is not fsynced. Deleting the tail/all journals, replacing the account directory or bypassing the tick via the lower-level runner can defeat the boundary. The original account inputs must be retained by the operator. This is not a secure boundary against an adversarial filesystem or host. There is no automatic unlock, recovery after interruption, independently authenticated provider evidence, cross-attempt global quote uniqueness, or durable external commitment to the retained history. Do not remove locks or journals to force another entry.

## Isolated verification

Node 22.16.0. No project dependencies, production bindings or secrets. Reconstructed exact v6 modules from GitHub source; git hash-object matched:
- public quote evidence e140c69bc5de7d910c13b0d8c3c91440412db3df
- evidence runner d3d7b8ea54477d4a9aa2fd78c1acdea4d2e47644
- roundtrip dca4788b0cf628507ab0dd438aac0f63a485ff1d
- quote bridge 355c4aedaae5f2396356f25b53d38386423eb5ea
- journal replay 2021eee0d8bdc13d9bc38e52eb8dd08e508b27aa

New tick and test blobs matched remote 9e305cec16175ddcc53479cb503c653489fff3ee and ccf7a48eb96305b46906463d5209cffd600a5aef.

`node --test tests/solana-paper-account-tick.test.mjs`: 8/8 passed through the exact new entry point and v6 implementation with synthetic HTTP responses and temporary private directories. Two complete trades retain 20,000,000 -> 20,929,000 -> 21,858,000 lamports (synthetic only), unavailable exit retains inventory, simultaneous tick gets no provider calls, thrown wait retains lock and incomplete journal, rejected entry remains in chain, changed config/mode/time/tamper block, attempt limit preserves all records, and symlink/unrelated layout is rejected. Interruption simulated by thrown wait; no OS process-kill, multi-process or power-loss test. `git diff --cached --check` passed for the two new staged files in scratch repository only.

Git clone/read of full repository unavailable: `git ls-remote https://github.com/wesseltl/opengrail.git refs/heads/agent/solana-journal-replay-v6` failed with Could not resolve host. Prior complete suites, npm test, npm run typecheck, npm run build and repository-wide git diff --check not executed. No PR pending separate hosted-workflow authorization.

## Read-only public smoke

2026-12-03 17:52:29 UTC through the new default tick, BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 and 10,000,000 lamports input. DEX Screener requestedAt 1796320349164, receivedAt 1796320349255: EAI_AGAIN, HTTP status null, zero body bytes. The rejected entry journal replayed and tick returned ATTEMPT_RECORDED, closedTrades 0. Separate keyless Jupiter GET through the same bounded transport requestedAt 1796320349262, receivedAt 1796320354263: TIMEOUT after 5 seconds, HTTP status null, zero body bytes. No quote admitted, no sale attempted, no current-market P&L. Public smoke was not a fixture test.

Next: frozen interim mark schedule integrated into runner and replay, explicit missing-mark coverage, then process lifecycle/recovery design and durable account configuration; actual provider schema/cost evidence and a fiat/stable cash comparator still missing. No autonomous runtime or profitability demonstrated.
