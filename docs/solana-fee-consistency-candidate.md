# Solana paper candidate v18 — contradictory platform fees (2026-12-04)

## Scope and defect

Reviewed current foundation 20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520, AGENTS.md, package.json, task index, contribution workflow, open issues #1–3, #7 and #10 and dedicated open PR search (none). V17 4ea0000e48e7931f99f480ce9512bb0f621a4482 was 61 commits ahead and zero behind foundation, with only Solana-related changes. No duplicate fee-consistency branch found. The existing contribution workflow runs on PR events; no hosted workflow authorization established.

The shared observation inspector admitted positive platform fees with zero declared platform fee rate, and input-mint platform fees greater than the total rate-derived fee bound (even an entire input amount). The sampled runner and offline replay accepted the same contradictory observations as valid paper fills or marks.

The inspector now rejects such explicit contradictions with PLATFORM_FEE_CONTRADICTION, retaining the original receipt and reason. Jupiter's [Order and Execute documentation](https://github.com/jup-ag/docs/blob/main/swap/order-and-execute.mdx) distinguishes the included platform fee from the total fee rate and defines input-side fees as part of the total input. For input-mint fees with matching denominations, the guard compares the reported amount to ceil(exact input * total fee BPS / 10000), and requires less than the entire input. No extra fee is subtracted; the existing net-output assumption and modelled network fees remain unchanged.

This is a conservative consistency check, not an independently proven fee-calculation algorithm. It does not derive an output-side gross amount, enforce an exact platform-specific fee formula, verify fee rounding against actual provider responses, or establish that a quote is executable. Absent explicit platformFee remains absent, not a verified zero. Prior historical journals with newly rejected observations may fail current replay; retain originals unmodified. No tuning of trading parameters.

## Local verification

Node 22.16.0, private temporary reconstructed source subset, cleared environment, synthetic Responses and clocks; no dependencies installed or production bindings. Original Git blob identities checked: inspector ad854a14d68cbe45bb27fe4e1ce74c2cfcee8128, transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8, roundtrip dca4788b0cf628507ab0dd438aac0f63a485ff1d, sampled runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb, sampled replay cf552e7782ec8248dfc631b9d100fbe8b22fa05a and smoke CLI 90965d242fc6ccf59d33b21d5be6810ce5d2a6a0.

- `node --test tests/solana-paper-fee-consistency.test.mjs`: original v17 2 passed / 3 failed, exit 1; corrected 5/5 passed, exit 0.
- `node --check scripts/solana-public-quote-evidence.mjs`, `node --check tests/solana-paper-fee-consistency.test.mjs` and scratch `git diff --cached --check` passed. Published inspector blob 9644055ac6172a865864ab0341e34470b3ece24b and test blob e923a873d504c64f54c8818add1b057bb8dd68bd match tested bytes.

All five tests call the actual sampled runPaperAttempt used by the paper worker account tick and replayPaperJournal reconstructs each resulting journal. Valid explicit fees and legacy quotes without the platformFee object retain the unchanged synthetic +929000 lamports net result. The contradictory buy produces no entry and leaves 20000000 lamports; the contradictory sale retains 49750000 token atomic units, zero closed trades and unknown realized P&L. A contradictory mark cannot establish an equity sample, while a later valid sale can close. The requested exit amount is checked against the exact net inventory; all injected requests are GET without taker. These are synthetic data, not market returns.

Full worker/account integration, browser tests, earlier regression suites, npm test, npm run typecheck, npm run build and repository-wide git diff --check not run: full checkout unavailable (git ls-remote: Could not resolve host github.com). No alternate authorized runtime established. No draft PR because AGENTS.md and contribution workflow require separate hosted workflow approval.

## Separate read-only smoke

2026-12-04 04:24:44–04:24:49 UTC (05:24 CET), unchanged diagnostic CLI using patched inspector, keyless GET, no taker. BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263, amount 10000000 lamports. DEX Screener EAI_AGAIN (74 ms), Jupiter TIMEOUT (5001 ms); HTTP status null for both. Exit 1. Independent curl checks also returned exit 6 (could not resolve both hosts). Six-record [journal](evidence/solana-fee-consistency-v18-provider-smoke.jsonl) SHA-256 7078e6736a0bfabb3a1fa8a3fdfaa7e558f21949e9691c29ad8d215b30f38334; matching Git blob 77cd0051b65b1677a7914c7e2fe65520ceaa9de7 verified. Zero actual market quotes, trades or realized market P&L.

The next milestone remains a full quote-based paper roundtrip in an approved isolated checkout with provider access, including confirmation of fee assumptions, exact net output and supported route compatibility. Benchmark remains SOL reserve, not fiat cash. No production, Kraken, BTC/ETH or Capital Desk changes, no merge, deployment, paid service, permissions, signing or live execution.
