# Exact OHLC admission candidate (3 December 2026)

Review against foundation commit `20869c270b7dd478b4d4e9ac4f7d40a2bc7a8520`, task [011](tasks/011-read-only-market-data.md).

The existing normalizer checks price ordering after converting decimal strings to binary floating-point numbers. Two distinct raw prices can round to the same number. In invented provider-shaped fixtures this allows a high below the open or close, or a low above the close, including at a small token-like price.

The isolated candidate in `scripts/kraken-market-data-strict-ohlc.mjs` delegates existing shape, timestamp, decimal and resource admission, then compares the validated raw decimal strings exactly, including the omitted current candle. Valid normalized output is unchanged. This is not exact-decimal accounting, an authenticated feed, a Solana DEX connection or evidence that Kraken has returned these malformed values.

Do not replace the pinned `sampled-kraken-rest-v1` parser: its existing observations may need legacy behavior for reconstruction. The candidate is not wired to the producer, receiver, replay verifier or website. A separately reviewed method identity, capture/replay integration, compatibility tests and full repository validation are needed before adoption. Keep prior observations and failures intact.

## Local checks

- Node 22.16.0, isolated directory containing only the reviewed first-party core module and the two candidate/test files; no installed dependencies or network. Core blob matched Git SHA `30d069469622ce8571af7cbe22e88cca41b625ea`.
- `node --test tests/kraken-strict-ohlc-candidate.test.mjs`: 4 passed, exit 0.
- `node --check` on both new JavaScript files: exit 0.
- Full `npm test`, `npm run typecheck`, `npm run build` and repository-root `git diff --check`: NOT RUN. The full repository could not be cloned in the isolated runtime (GitHub DNS unavailable).
- No external market requests, hosted workflow, merges or deployments authorized or performed by these checks.

No PR is opened until hosted workflow authorization is established: the existing contribution workflow triggers even on opening a draft PR. Review this candidate branch separately.
