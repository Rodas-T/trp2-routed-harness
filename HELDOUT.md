# Held-out Evaluation Record

## Status

The official shared held-out task IDs have now been received from the
Week 1 program announcement. All participants must use the same five
SWE-rebench tasks listed below, unchanged.

The A/B/Best evaluation has NOT YET BEEN RUN.

Harbor execution remains blocked pending verification of authentication
and the execution environment. No completed Harbor benchmark run is
currently recorded.

## Official shared held-out tasks

Source: Week 1 Final held-out task announcement.
Dataset: SWE-rebench leaderboard dataset on Harbor.

| # | Task ID | Harbor task |
|---|---|---|
| 1 | `nesquena__hermes-webui-330_interface` | https://hub.harborframework.com/tasks/swe-rebench/nesquena__hermes-webui-330_interface |
| 2 | `pyinfra-dev__pyinfra-1679_interface` | https://hub.harborframework.com/tasks/swe-rebench/pyinfra-dev__pyinfra-1679_interface |
| 3 | `copier-org__copier-2646` | https://hub.harborframework.com/tasks/swe-rebench/copier-org__copier-2646 |
| 4 | `olofk__fusesoc-776_interface` | https://hub.harborframework.com/tasks/swe-rebench/olofk__fusesoc-776_interface |
| 5 | `sigma67__ytmusicapi-909_interface` | https://hub.harborframework.com/tasks/swe-rebench/sigma67__ytmusicapi-909_interface |

These five IDs must remain unchanged across A, B, and Best.

## Evaluation matrix

A complete evaluation requires 15 task runs: five tasks under each configuration.

| Evaluation | Required runs | Status |
|---|---:|---|
| A: pinned strongest-model baseline | 5 | NOT RUN |
| B: pinned cheapest-model baseline | 5 | NOT RUN |
| Best: routed harness | 5 | NOT RUN |
| Harbor execution evidence | All runs | BLOCKED / NOT VERIFIED |

## Evaluation integrity

No A/B/Best results, benchmark pass counts, savings, or performance
comparisons are claimed at this stage.

Previous evidence:
- Router unit tests: 58/58 passed using Pi's bundled `jiti`.
- Real-provider smoke test: one Google response; trace recorded under
  `.pi/router/traces/`.

These tests do not constitute held-out benchmark execution.

## Remaining work

1. Verify Harbor authentication and Docker availability.
2. Verify the Harbor task definitions and execution requirements for all
   five official task IDs.
3. Establish and document the exact A and B pinned-model configurations.
4. Run A, B, and Best against the same five tasks.
5. Preserve raw Harbor run artifacts, provider usage, and router traces.
6. Calculate and report the required metrics in `RESULTS.md`.

## Important limitation

The official task IDs are now known, but task execution and benchmark
results remain outstanding. No results should be reported until supported
by actual run artifacts.
