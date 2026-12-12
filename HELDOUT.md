# Held-out Evaluation Record

## Status

Held-out evaluation was not completed for this submission.

No verified shared held-out task IDs or task payloads were available in the project evidence used for this evaluation. Harbor execution was also blocked: the available Harbor installation was not authenticated, Docker was not available on PATH, and no completed Harbor run was recorded.

## Evaluation integrity

No A/B/Best results are claimed.

| Evaluation | Status | Evidence |
|---|---|---|
| A: baseline | NOT RUN | No verified held-out task run |
| B: routed harness | NOT RUN | No verified held-out task run |
| Best comparison | NOT RUN | No comparable A/B run pair |
| Harbor execution | BLOCKED | See `interim/simhours/WORK_LOG.md`, §15 |
| Router unit tests | PASSED | 58/58 tests, executed using Pi's bundled `jiti` |
| Real-provider smoke test | PASSED | One Google response; trace recorded under `.pi/router/traces/` |

## What is needed to complete this evaluation

1. Obtain the official shared held-out task IDs and task payloads.
2. Make Harbor runnable with the required authentication and execution environment.
3. Run the baseline and routed harness against the same held-out tasks.
4. Preserve raw run artifacts and decision traces.
5. Report A/B/Best results for every shared held-out task.

## Important limitation

The unit tests and single real-provider smoke test demonstrate limited implementation behavior. They are not a substitute for held-out evaluation and do not establish benchmark performance, savings, or superiority over a baseline.
