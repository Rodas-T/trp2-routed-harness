# Results

## Summary

The router implementation has passing unit tests and one successful real-provider smoke test. A formal benchmark comparison was not completed.

## Verified results

| Check | Result | Evidence |
|---|---:|---|
| Policy tests | 6/6 passed | `.pi/extensions/router/tests/policy.test.ts` |
| Classifier tests | 7/7 passed | `.pi/extensions/router/tests/classifier.test.ts` |
| Rules tests | 12/12 passed | `.pi/extensions/router/tests/rules.test.ts` |
| State tests | 3/3 passed | `.pi/extensions/router/tests/state.test.ts` |
| Trace tests | 3/3 passed | `.pi/extensions/router/tests/trace.test.ts` |
| Economics tests | 27/27 passed | `.pi/extensions/router/tests/economics.test.ts` |
| Total unit tests | **58/58 passed** | Executed using Pi's bundled `jiti` |
| Real-provider smoke test | **1 response** | `.pi/router/traces/01a26a6f-580d-754c-84d3-d35ef53852d2.jsonl` |

## Real-provider smoke test details

A request was successfully routed through `router/auto` to `google/gemini-3.5-flash-lite`, and a response was returned.

The trace records:
- Router session initialization without policy errors or warnings.
- `/route on` successfully enabled routing.
- A fallback decision because the configured classifier was unavailable.
- One Google provider response.
- 3,443 input tokens and 256 output tokens.
- Estimated cost of approximately $0.001673.

The trace marks `totalFromProvider:false`. Therefore, the cost is a modelled estimate, not confirmed provider-billed usage. The decision was not economics-gated and does not demonstrate measured savings.

## Not evaluated

| Evaluation | Status |
|---|---|
| Baseline A/B comparison | NOT RUN |
| Routed A/B comparison | NOT RUN |
| Best-of comparison | NOT RUN |
| Shared held-out tasks | NOT RUN |
| Second provider in active policy | NOT CONFIGURED |
| Successful classifier-driven routing | NOT DEMONSTRATED |
| Provider-confirmed cost and cache behavior | NOT VERIFIED |
| Benchmark savings or quality improvement | NOT ESTABLISHED |

See `HELDOUT.md`, `FAILURES.md`, and `KNOWN_GAPS.md` for limitations and blockers.

## Test execution note

The six TypeScript test files were run individually with Pi's bundled `jiti`. Do not interpret this as a successful plain `node --test` run.
