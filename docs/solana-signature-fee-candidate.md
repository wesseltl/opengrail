# Solana paper candidate v19 — minimum signature fee (2026-12-04)

## Scope and finding

Reviewed current foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520, AGENTS.md, package.json, task index, contribution workflow and open issues #1–3, #7 and #10. The PR-filtered connector search returned the same issue records, so the absence of open PRs is not independently established by that search. V18 e5467fd3437407ee35673218d11678bee5c43958 was verified identical to its named branch, 65 commits ahead and zero behind foundation, only Solana files. No competing signature-fee branch was found in the returned branch list. Existing hosted workflow authorization is not established.

The shared observation inspector previously admitted explicit zero or subminimum signature fees for the only supported paper route (non-gasless Metis). Solana's [fee structure](https://solana.com/developers/docs/core/fees/fee-structure) currently specifies 5000 lamports per signature; Jupiter's [gasless documentation](https://github.com/jup-ag/docs/blob/main/swap/advanced/gasless.mdx) distinguishes signature fees from priority and rent fees. A low quote-only estimate is not proof of an executable zero-cost swap.

The inspector rejects explicit nonnegative integer signature fees below 5000 on that supported path with SIGNATURE_FEE_BELOW_MINIMUM. The original observation and reason are retained. Missing, negative or otherwise invalid fees remain unknown under the existing schema and block the bridge. Zero priority and rent fees remain permitted when explicitly reported. No fee is invented, added twice or silently substituted. This is a conservative current protocol minimum, not a verified fee estimate for an unsigned route. If a valid quote-only response lacks a usable signature estimate, the paperbot still refuses the fill. Future protocol fee changes require review. Historical journals with newly rejected observations can fail replay and are not rewritten. Frozen strategy parameters remain unchanged.

## Local verification

Node 22.16.0, private temporary reconstructed source subset, cleared execution environment, synthetic Responses and clock; no production bindings or dependencies installed. Original Git blob identities matched: inspector 9644055ac6172a865864ab0341e34470b3ece24b, transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8, roundtrip dca4788b0cf628507ab0dd438aac0f63a485ff1d, sampled runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb, sampled replay cf552e7782ec8248dfc631b9d100fbe8b22fa05a and smoke CLI 90965d242fc6ccf59d33b21d5be6810ce5d2a6a0.

- `node --test tests/solana-paper-signature-fee.test.mjs`: original v18 2 passed / 3 failed, exit 1; corrected 5/5 passed, exit 0.
- `node --check scripts/solana-public-quote-evidence.mjs`, `node --check tests/solana-paper-signature-fee.test.mjs`, scratch `git diff --cached --check`: passed.
- Tested changed inspector blob a50fec606e9d930f4e11d420a01a081f5564beb5 and test blob 99f5f0f4715328bba7fdf9add456aa184a323bbe.

Every test uses the sampled runPaperAttempt imported by the worker account tick and checks offline replayPaperJournal. All injected requests are GET without taker, and the mark and exit use exactly 49750000 token atomic units. In the valid case with zero priority and rent, exactly 10000 lamports are charged across buy and sell, and net synthetic P&L is +935000 lamports. A zero signature fee prevents entry; a 4999-lamport sale estimate leaves the position open without realized P&L; a zero-cost mark is rejected without fictitious equity, and a valid later sale can close. The missing-fee case retains null and blocks entry.

Full worker/account integration, browser tests, earlier regressions, npm test, npm run typecheck, npm run build and repository-wide git diff --check not run: git ls-remote failed to resolve github.com; complete checkout unavailable. No alternative authorized runtime established. No draft PR because AGENTS.md and contribution workflow require hosted workflow approval separately.

## Separate read-only smoke

2026-12-04 05:19:56–05:20:01 UTC (06:19–06:20 CET), original diagnostic CLI and patched inspector, keyless GET, no taker. BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, 10000000 lamports. DEX Screener EAI_AGAIN (67 ms), Jupiter TIMEOUT (5000 ms); HTTP status null for both. Exit 1. Independent DNS lookups failed for both hosts. [Six-record smoke journal](evidence/solana-signature-fee-v19-provider-smoke.jsonl) SHA-256 40a698c610bb29cc49a3fd12c79e5d97b6e640643192d1e8343ad444168d291e, local Git blob 1dab1efa524688c729b67875722872b2bc79d1f4. No current market quotes, closed trades or realized market P&L.

The next milestone remains a full quote-based paper roundtrip in an approved isolated checkout with provider access, including confirmation of the provider fee assumptions and supported routes. Benchmark remains SOL reserve, not fiat cash. No production, Kraken, BTC/ETH or Capital Desk changes, no merge, deployment, paid service, permission change, signing or live order.
