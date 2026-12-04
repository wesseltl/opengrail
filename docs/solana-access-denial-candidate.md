# Solana paper access refusal stop v27 — 4 December 2026

## Scope and evidence

Read current foundation `20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520`, AGENTS.md, package.json, task 011 (read-only market data principles only, no Kraken work), contribution workflow, current sampled runner, replay, account, worker, fee scenario and v26 report. Parent `6d67f6592eb740dafd411d743c92356af0b43160` is 94 commits ahead and zero behind foundation, with only Solana candidate files in comparison. Open issues #1–3, #7 and #10 are outside this round; open PR search returned no entries. No existing v27 branch before creation.

The official [DEX Screener API reference](https://docs.dexscreener.com/api/reference) confirms the already-used token-pairs/v1 endpoint and its 300/minute documented rate limit. A documented public route does not establish access from any particular environment. The owner-supplied HTTP 403 is not a request to evade access controls. Jupiter [quote-only documentation](https://github.com/jup-ag/docs/blob/main/swap/order-and-execute.mdx) confirms the no-taker mode; its [gasless documentation](https://github.com/jup-ag/docs/blob/main/swap/advanced/gasless.mdx) confirms multiple possible cost payers, so the v19 and v26 fee guards and diagnostic-only v22 cost estimate remain unchanged. No new cost estimate is introduced.

## Change and safety behavior

Previously the sampled runner treated a mid-position provider 401/403 like an ordinary missing mark, then sent more requests at the planned exit. A synthetic counterexample closed the position after an explicit refusal. The new path stops the attempt immediately after durably recording the refusal and MARK_OUTCOME. The HTTP status itself determines this stop, including a refusal with an unreadable or empty body. Both DEX Screener and Jupiter are covered. No additional exit request, no alternate host, no access bypass, no fabricated closing fill or mark. A verified open position remains OPEN_UNVALUED; the existing account quarantines it and blocks subsequent ticks without a new fetch. An ordinary transient failure (e.g. 503) is still a missing mark, not an access refusal; a separate later valid exit can close under unchanged economic rules.

New sampled journals use the explicit method solana-paper-sampled-v27. Offline replay implements the new terminal path and retains the prior v8 control flow for historical journals. A reconstructed synthetic legacy 403 journal verifies as v8; it is rejected if mislabelled as v27. Existing files are not changed. This does not imply every earlier journal is compatible with all the stricter inspectors introduced in earlier candidates. No change to strategy thresholds, slippage, fee amounts, position math, provider URLs, or stored results. Conservative choice: stop the entire current attempt on 401/403 at the mark rather than retry either provider. This is not a global network authorization or permanent provider ban. Separate manually authorized diagnostics remain distinct from the paper attempt.

## Isolated verification

Node 22.16.0, scratch directory with cleared environment, no production bindings, dependencies or credentials. Full checkout failed: git ls-remote exit 128, Could not resolve host: github.com. Reconstructed exact remote source blobs (git hash-object matched):

- original runner 4b0b7181fb8d28cd6ceebf148da7d8ad0c9aa5eb; original replay cf552e7782ec8248dfc631b9d100fbe8b22fa05a
- inspector a5725b25e3ca06dcde86bcd7bcc9299ed559ff88; transport 19b3c4c26bcc8010f96d3892ded345da85a3e9a8; evaluator dca4788b0cf628507ab0dd438aac0f63a485ff1d
- account 1dc8f3138e8f17b3f1bd6d674deece9dd93ae073; existing account regression tests 598bc8309e2aec6da1a3fa05fd5d8158d957432c.

Initial six new tests against the previous source: three failed, three passed; all three denial scenarios wrongly proceeded to close a synthetic trade. After correction and addition of the seventh account-boundary test:

`node --test tests/solana-paper-access-denial.test.mjs tests/solana-paper-sampled-account.test.mjs`: 14/14 passed (7 new, 7 existing regressions). Tests use actual runner, account entry point, synced temporary journals, injected synthetic HTTP and clocks, independent replay, retained open inventory and blocked next account tick. Normal synthetic net P&L +929000 lamports, 16000 lamports network fees, unchanged; a denied position retains 49750000 token atomic units, 9992000 lamports free cash, 8000 lamports paid network fees, null P&L and null drawdown. Artificial examples only, no performance claim.

`node --check` passed for both changed scripts and new test file. Scratch `git diff --cached --check` passed. Published blobs match tested bytes: runner b08ec0d587a4fe3e22684a330c7f7e9445e80d48; replay 07d22b4bd253d87bda40674500f387d47e92ca97; test 94fbe9f99c7d4d0e2d6ba351a67e20d1b90b1eba. Full background worker/CLI and dashboard/browser tests, remaining repository regressions, full npm test, npm run typecheck, npm run build and repository-wide git diff --check not run. No draft PR or hosted CI: AGENTS.md requires separate maintainer workflow authorization and contribution.yml triggers on opened PRs.

## Separate public read-only smoke

4 December 2026, 13:24:01–13:24:06 UTC (14:24 CET), through exact publicRequest/fetchReceipt shared transport, one GET per provider, 5-second timeout, no taker/payer, credentials, signing, order execution or fallback. See [retained receipts](evidence/solana-access-denial-v27-provider-smoke.jsonl). BONK mint DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263; forward requested amount 10000000 SOL lamports.

- DEX: EAI_AGAIN, HTTP status null, zero body bytes.
- Jupiter: TIMEOUT, HTTP status null, zero body bytes.
- No reverse request, no fresh usable quotes, no paper fill, 0 closed trades in this diagnostic, net P&L unknown.
- The owner-supplied separate 08:25 CET diagnostic reported DEX 403 and Jupiter 200 both directions with all three network fees zero. Not independently re-executed in that environment, and no bypass or alternative host attempted. No other approved isolated runtime established here.

Next action: permitted DEX response and two separate Jupiter observations with verified or explicitly conservatively modelled complete costs; do not admit an unverified zero-fee quote. The v22 diagnostic scenario is not a guaranteed bound or an admitted fill. Full public-data buy-to-sell, maximum drawdown and fiat cash comparison remain unproven. No production, Kraken, BTC/ETH or Capital Desk changes, no merge, deployment, paid service, permissions change or live execution.
