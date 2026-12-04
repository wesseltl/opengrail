# Solana paper candidate v17 — unique screened pool identity (2026-12-04)

## Scope and reproduced defect

Reviewed current foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520, AGENTS.md, package.json, task index, contribution workflow, open issues #1–3, #7 and #10 and dedicated open PR search (none). V16 e2e2602a8c41dc91c4e4f186cad3201dd6059e34 was 57 commits ahead and zero behind foundation. No duplicate pool-specific branch found in branch search.

The v16 inspector filtered out below-threshold liquidity or wrong-mint rows before matching the Jupiter route by pool address. The same Solana pair address could consequently be represented by contradictory rows and still admit a simulated fill or mark. Synthetic examples include $20,000 versus $100 liquidity and the same pool address assigned to another mint. The shared inspector now counts the occurrences of each valid Solana pair address across the bounded raw response before admitting eligible pools. If any eligible pool address is not unique, it rejects the response as AMBIGUOUS_POOL_ID. Both the unmodified raw response and reason are retained. The same inspector is called by the trading engine and offline replay; no new execution path or strategy tuning. Duplicates of unrelated, ineligible addresses are not rejected by this rule.

This conservative rule also rejects identical duplicates of an eligible address, and rejects the whole response even if another eligible pool is unique. It does not authenticate pool identity on-chain, establish available execution depth or prove that DEX Screener will actually send contradictory rows. Historical journals with newly rejected observations may no longer verify and must remain unchanged.

## Local verification

Node 22.16.0, private temporary reconstructed source tree, cleared environment, synthetic Response objects and clocks, no dependencies installed or production bindings. Original Git blob identities checked: inspector 01020d0ffd63ebd18df864cd0d978f4e0bdd46fd, transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8, roundtrip dca4788b0cf628507ab0dd438aac0f63a485ff1d, sampled runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb, sampled replay cf552e7782ec8248dfc631b9d100fbe8b22fa05a and smoke CLI 90965d242fc6ccf59d33b21d5be6810ce5d2a6a0.

- Initial attempt with /usr/bin/node returned 127 (binary not there); corrected to the installed absolute Node 22.16.0 path.
- `node --test tests/solana-paper-pool-identity.test.mjs`: original v16 2 passed / 3 failed, actual exit 1; corrected 5/5 passed, actual exit 0.
- `node --check scripts/solana-public-quote-evidence.mjs`, `node --check tests/solana-paper-pool-identity.test.mjs` and scratch `git diff --cached --check` passed. Published inspector blob ad854a14d68cbe45bb27fe4e1ce74c2cfcee8128 and regression blob 1fbdad226db1dd11d31622cac54db80b6e21af12 match tested bytes.

All five tests call the actual sampled runPaperAttempt used by the paper worker account tick, and replayPaperJournal reconstructs each resulting journal. Entry rejection preserves 20000000 lamports and makes no Jupiter request. Exit rejection retains 49750000 token atomic units, zero closed trades and unknown realized P&L. Ambiguous mark creates no equity sample, while a later uniquely identified exit can close. The unchanged valid synthetic roundtrip still yields +929000 lamports, not market performance.

Full worker/account integration, browser tests, existing regression suites, npm test, npm run typecheck, npm run build and repository-wide git diff --check not run: full checkout unavailable (git ls-remote: Could not resolve host github.com). No alternate authorized runtime established. No draft PR: separate hosted workflow approval required by AGENTS.md and contribution workflow.

## Separate read-only smoke

2026-12-04 03:25:01–03:25:06 UTC (04:25 CET), unchanged diagnostic CLI using patched inspector, keyless GET, no taker. BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, amount 10000000 lamports. DEX Screener EAI_AGAIN, Jupiter TIMEOUT after 5001 ms; HTTP status null for both. Exit 1. Six-record, 2402-byte [journal](evidence/solana-pool-identity-v17-provider-smoke.jsonl) SHA-256 7bd88e2f8dda4c798eb4f82bc3caabf5367e840287bdfdd8461fff27b77418e8; verified matching Git blob b3317d92a31f17faa2aa19bb926c9cfbbfa93925. Zero actual market quotes, trades or realized market P&L. Current [Jupiter Swap V2 documentation](https://github.com/jup-ag/docs/blob/main/swap/index.mdx) confirms keyless quotes (0.5 requests per second) without a taker; documentation is not provider connectivity evidence.

The next milestone remains a full quote-based paper roundtrip in an approved isolated checkout with provider access, including confirmation of fee assumptions, exact net output and supported route compatibility. Benchmark remains SOL reserve, not fiat cash. No production, Kraken, BTC/ETH or Capital Desk changes, no merge, deployment, paid service, permissions, signing or live execution.
