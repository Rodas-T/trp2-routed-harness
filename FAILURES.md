# Failures and Blockers

## Evaluation blockers

### Harbor execution
- Harbor was not successfully run for this submission.
- The available installation was unauthenticated.
- Docker was not available on PATH.
- No completed Harbor evaluation artifact was produced.

### Held-out evaluation
- No verified shared held-out task IDs and payloads were available in the evidence used.
- Baseline A, routed B, and Best comparisons were not completed.
- No benchmark scores or comparative savings are claimed.

## Router limitations

### Classifier unavailable
- The configured `typesafe/jev-latest` classifier was unavailable.
- The real-provider smoke test therefore used the router's fallback decision.
- Successful classifier-driven routing remains unverified.

### Provider coverage
- The active policy configures Google models only.
- A second independently verified provider is not demonstrated.

### Economics evidence
- The smoke-test trace records estimated cost, not provider-confirmed billed cost.
- Cache behavior and actual savings have not been established.
- The recorded smoke-test decision was not economics-gated.

## Test execution issue

Plain `node --test` did not execute the TypeScript test files in this environment. The six test files were instead run individually using Pi's bundled `jiti`, with 58/58 passing.

## Scope of claims

These blockers do not invalidate the passing unit tests or the one successful real-provider smoke test. They do limit claims about multi-provider operation, classifier behavior, benchmark performance, and cost savings.

See `CLAIMS.md`, `KNOWN_GAPS.md`, `HELDOUT.md`, and `RESULTS.md` for the supporting evidence and current limitations.
