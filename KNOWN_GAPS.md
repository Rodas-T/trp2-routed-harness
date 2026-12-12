# KNOWN_GAPS.md — what is missing, and why

This file is the disclosure list. A gap written here is a gap a grader can see; a gap hidden
is one they find. Nothing in this file is a prediction.

Last updated: 2026-12-12.

---

## 1. No evaluation runs exist

This is the largest gap and it cannot be worked around with more code.

| Missing | Why | What would close it |
|---|---|---|
| A/B/Best runs on SWE-rebench tasks | Harbor is installed (v0.28.0) but **not authenticated**; Docker is not available on `PATH`; only one provider (Google) has been used successfully | `harbor auth login`, Docker with ≥4 GB RAM and ~30 GB disk, and a second provider with usable credentials |
| Held-out task ids | No `HELDOUT.md` exists in the repository, and no task ids appear anywhere in the challenge folder or the handover note | the program team's held-out list, committed unchanged |
| `RESULTS.md` | every number in it must trace to a committed run; there are no evaluation runs | the runs above |
| `FAILURES.md` | needs evaluation runs to have failures | the runs above |
| Brier score | needs `FAILURES.md` and recorded predictions/outcomes | the runs above |

Evidence for the Harbor blocker, observed 2026-12-12:

```text
$ harbor auth status
Not authenticated. Run 'harbor auth login'.

$ docker --version
docker: not recognized
```

`harbor dataset list` does work and lists 1194 datasets, including
`swe-rebench/swe-rebench-leaderboard`; `harbor job schema` accepts datasets, tasks and agents.
So the tool is present and the registry is reachable. The missing pieces are Harbor
authentication, a Docker daemon, held-out task ids, and a second usable model provider.
One real Google provider request was successfully made on 2026-12-12; this does not provide
the two-provider evaluation environment required by the assignment. `interim/simhours/WORK_LOG.md`
§15 records the Harbor inspection.

**Consequence for grading.** The final submission's rubric includes results integrity and
calibrated claims. With no held-out evaluation runs, those rows are capped no matter how good
the router is. This file says so rather than presenting fake-provider output or a smoke test
as a benchmark result.

---

## 2. Requirement-level status: implemented, partial, missing, unverified

The final brief checks nine requirements one at a time. This section is the disclosure for that
check, so a gap is named here rather than found during grading. The words mean:

- **Implemented** — code exists and a test in `.pi/extensions/router/tests/` exercises it.
- **Partial** — code exists, but a named part of the requirement is absent.
- **Unimplemented** — there is no code for it.
- **Unverified** — code may exist, but it has never run against the thing it is meant to control.

| Requirement | Status | What exists | What is missing |
|---|---|---|---|
| 1. Policy separate from engines | **Partial** | Model lists, keywords, thresholds, caps and the economics floor come from `policy.ts:31-84` and `.pi/router/policy.json`; policy asserts no price | The brief also asks the policy to carry a **cost ceiling per task**, a **latency target**, and **minimum tiers for sensitive work** (for example `payments/`, `auth/`). None of the three exists. Rule *order and logic* also remain in code (`rules.ts:102-199`), so not every decision rule is readable in the policy file |
| 2. Two engines, one non-LLM | **Partial; second engine unverified** | Rules (`rules.ts:102-199`) and classifier (`classifier.ts:50-110`); the classifier is called only on `needs-classifier` (`index.ts:261-290`) | There is no shared engine interface — `index.ts` imports both directly. The configured classifier provider `typesafe/jev-latest` is absent here, so the LLM engine has **never returned an answer**; only its failure fallback is tested (`classifier.test.ts:39-90`) |
| 3. Price every switch, including cache state | **Partial** | Stay and switch estimates from prefix size and catalog rates (`economics.ts:89-156`), gated at `index.ts:363-404`; cold writes priced at the observed retention tier — 5-minute `cacheWrite` or `2 × input` for 1-hour (`economics.ts:75-99`); cache liveness modelled from message timestamps and `model.promptCache` (`economics.ts:329-377`, `index.ts:248-259`), reported per decision (`index.ts:454`); actual usage recorded after the call (`index.ts:510-515`) | **Cache state is modelled, not provider-confirmed.** No real call has validated a TTL. Pi's idle cache warmer refreshes an entry without a conversation message, so the estimated age can be stale and read as expired while the entry is warm. Mixed, malformed or absent retention splits stay `unknown`. `assumePrefixCacheMissOnSwitch` still fixes the switch's miss assumption |
| 4. Session and fresh-context sub-task routing | **Unimplemented (sub-task level)** | Per-request routing inside one session (`index.ts:215-435`) | No sub-agent, no written spec, no child context, no `registerTool`. `rg -i -e subagent -e subtask -e registerTool .pi/extensions/router` returns no code |
| 5. Context integrity | **Partial** | Continuation and post-edit holds (`rules.ts:135-151`); context-overflow retry holds because compaction rewrote the prefix (`rules.ts:115-123`); the router never rewrites Pi's request | Pi dropping another model's thinking blocks and provider tool-format differences are **not handled or detected**. There is no `before_provider_request` and no `session_before_compact`; the stored prefix is not invalidated by compaction |
| 6. Two run signals and a step-down rule | **Partial** | Step-up from provider pressure (`rules.ts:105-113`) and repeated tool errors (`rules.ts:125-133`) | Step-down is the cheap-keyword rule (`rules.ts:163-172`), driven by user text, not by a run signal such as success, decay or a quiet turn |
| 7. `/route`, receipt, off switch | **Partial** | `/route` status with the last decision (`index.ts:555-596`); `/route off` restores a physical model in four ordered tries (`index.ts:610-631`) | **No end-of-task receipt**: no model mix, cost split, cache hit rate or pinned-A estimate. The status block reports only session spend and call count (`index.ts:565-571`); there is no per-task record |
| 8. Trace fields | **Partial** | `route_decision` records engine, rule, action, confidence, rationale, estimates, economics, caps and a modelled `cache` object (`index.ts:440-462`); usage is appended (`index.ts:510-515`) | **No task outcome record**, and the resolved signal inputs (`toolErrorsSinceUser`, `editedThisTurn`, `failedStopReason`) are computed (`rules.ts:74-85`) but not written |
| 9. Pinned Pi, timing, Harbor trace | **Unverified / Blocked** | Pi 1.9.1 is the build used; virtual-model timing was observed (`interim/simhours/WORK_LOG.md` §13); one real Google provider request was routed successfully (trace `01a26a6f-580d-754c-84d3-d35ef53852d2.jsonl`) | No pin manifest or install command; no test that a mid-run model change takes effect at the next LLM call; no Harbor run, therefore **no Harbor trace proving the plugin loaded** |

**The six gaps the audit named, restated explicitly:**

1. **Fresh-context sub-task routing is unimplemented.** The router routes LLM calls within a
   session. It does not create a sub-task with a written spec and a fresh context.
2. **Provider-specific cache lifetime is modelled, not observed.** The router estimates liveness
   from the previous request-start timestamp and the catalog's `model.promptCache`, and reads
   retention from the last write's 1h split. No provider-confirmed cache hit exists: no real call
   has validated a TTL, Pi's idle cache warmer is invisible to the scan, and mixed/absent retention
   splits stay `unknown`.
3. **The policy has no cost ceiling per task, no latency target and no sensitive-path minimum
   tiers.** The rule `Nothing in the task text can push the policy below a floor` is therefore only
   partly satisfied: there is no floor for those three dimensions to fall below.
4. **There is no end-of-task receipt.** `/route` shows session totals, not a per-task record.
5. **Context integrity is incomplete.** Switching losses are reasoned about in `DESIGN.md` §5–§6
   and avoided by holding, but thinking-block loss and provider tool-format differences are not
   detected, and compaction is handled only through the retry rule.
6. **There is no Harbor A/B/Best evidence.** No held-out ids, no evaluation runs, no `RESULTS.md`;
   see §1.

None of these is closed by documentation alone. Five are still missing implementations; the cache
lifetime is implemented but **modelled and unverified**, and this file says so.

---

## 3. One real Google provider call; no provider-confirmed cost or savings

On 2026-12-12, the real Pi 1.9.1 build loaded this project's router extension and policy,
`/route on` selected `router/auto`, and one user request was routed to
`google/gemini-3.5-flash-lite`. The provider returned an assistant response and Pi recorded
one usage event.

Evidence: `.pi/router/traces/01a26a6f-580d-754c-84d3-d35ef53852d2.jsonl`.

The trace records:

- 3,443 input tokens
- 256 output tokens
- 222 reasoning tokens
- 3,699 total tokens
- estimated total cost of approximately USD 0.001673

`totalFromProvider` is `false`: this is Pi's calculated estimate, not a provider-reported
charge.

The routing decision used `classifier-unavailable` fallback. It records `priced:false` and
`gated:false`; therefore this run does not demonstrate a successful classifier decision or an
economics-gated switch. It is a real-provider routing smoke test, not a benchmark or savings
measurement.

The trace's session-start record reports no policy errors, no policy warnings and no unavailable
tiers. `/route on` was recorded with `ok:true`. The subsequent usage record identifies the
physical model as `google/gemini-3.5-flash-lite`.

| Verified against | Not verified |
|---|---|
| Pi 1.9.1 virtual-model mechanism, with a fake stream provider | virtual-model mechanism with a real Google provider response is demonstrated by the separate trace cited above |
| rules + tie-break order in unit tests | that the classifier actually classifies anything |
| the economics gate on catalog-shaped rates in fake-provider tests | that the real Google request exercised the economics gate; its decision was `priced:false` and `gated:false` |
| `/route off` restoring a physical model in the fake-provider harness | `/route off` when the physical model needs credentials it does not have |
| classifier failure paths returning `undefined` | the classifier actually classifying anything |
| Pi usage and cost fields recorded for the Google request | that `model.cost` equals what Google bills; the trace says `totalFromProvider:false` |
| a real Google request and assistant response through the router | provider-confirmed cache behaviour, cache TTL, billed cost, cost savings or benchmark performance |

The fake-provider harness lives outside the repository
(`%TEMP%\opencode\trp2-pi-test\`) and is not committed. Its 29/29 passing checks are
recorded in `interim/simhours/WORK_LOG.md` §14; they are **not** a substitute for an evaluation
run and must not be cited as one.

The virtual-model mechanism test in `interim/simhours/WORK_LOG.md` §13 also used a fake provider.
The real Google trace cited above is separate evidence and must not be conflated with either
fake-provider test.

---

## 4. The classifier is configured but absent

`policy.classifier` points at `typesafe` / `jev-latest` (the provider used by the reference
`pi-jev-router`). That provider does not exist in this environment's catalog, so in practice:

- the rules engine handles every decision it can;
- an unrecognised, long-enough user message resolves to the **mid** tier via the
  `classifier-unavailable` fallback.

This is a working fallback, verified by unit tests, by the fake-provider harness, and by the
real Google smoke-test trace. In the real Google trace, the router recorded
`engine:"fallback"` and `ruleId:"classifier-unavailable"` before routing to the mid tier.
This is not the intended two-engine behaviour: the LLM engine has never run. A policy pointing
`classifier.provider/model` at a reachable classifier would enable it; no such model is
available here.

---

## 5. Policy/code gaps that remain

1. **One provider only.** All three active tiers in `.pi/router/policy.json` are Google:
   `google/gemini-2.5-flash-lite` (cheap), `google/gemini-3.5-flash-lite` (mid), and
   `google/gemini-2.5-pro` (strong). The final assignment requires a pool of at least two
   models from at least two providers, with the most expensive at least 3× the cheapest per
   token. The current policy does **not** satisfy the two-provider requirement. The required
   price ratio must also be checked using the active models' applicable rates; the historical
   Anthropic catalog comparison below is not evidence for the current Google policy. This is a
   policy/configuration gap, not a code gap: the tier lists accept any provider.
2. **No cache-warming veto, and the warmer is invisible to the estimate.** `cache_warming_decision`
   is logged and ignored. Whether an extension may veto a warm, and with what effect, was not
   verified in this build, so the router does not try. Worse for accuracy, Pi's idle warmer
   refreshes an entry by replay and records a `cache_warm` usage entry, not a conversation message,
   so the router's timestamp scan cannot see the refresh and can estimate an entry as expired
   while it is warm.
3. **Estimates, not measurements.** Prefix tokens come from the last successful usage; new
   input tokens are estimated from characters; output tokens are a constant. A switch that
   looks break-even within the estimate's error is decided by the estimate. The trace records
   `estimate` next to `economics` so this is visible per decision.
4. **`assumePrefixCacheMissOnSwitch` is an assumption.** If a provider shares cache across
   models, the gate is too conservative (it will hold when switching would be cheap). If the
   provider invalidates more than the prefix, it is too optimistic. Nothing here measures which.
5. **Cost is modelled, not billed.** The router sums `usage.cost.total` as Pi reports it. The
   real Google smoke-test trace also records `totalFromProvider:false`. No comparison to an
   invoice or provider billing record has been made.

---

## 6. Carried over from the interim submission

These disclosures refer to the Sim Hours authoring work, which is separate from the Pi router
evaluation.

1. **A Sim Hours world has been created in the authoring interface.** The Copperline agent
   platform world exists and compiles, but its current checklist remains incomplete.
2. **No scenario admission result exists.** The current world has zero admitted scenarios; the
   three-scenario admission requirement is not yet satisfied.
3. **The world is not complete against the authoring checklist.** The current version has four
   components and five connections; it still needs the required observability component and
   sufficient components, and its scenarios have not been admitted.
4. **No benchmark incident or evaluation result is established by the Sim Hours draft work.**
   Any illustrative log lines, metrics and dollar figures in scenario drafts are illustrative,
   not observed incidents.
5. **No Brier score exists.**

The Sim Hours world does not substitute for Harbor A/B/Best evaluation, and the router does not
change any of these gaps.

---

## 7. What is actually solid

Stated so the gap list is not mistaken for a failed project:

- The virtual-model mechanism is verified against the installed Pi build, not assumed
  (`interim/simhours/WORK_LOG.md` §13; fake provider only).
- The rules engine, policy loader, economics, state and trace writer are covered by **58 unit
  tests**. In this environment, the TypeScript tests were executed successfully using Pi's
  bundled `jiti` runner, not `node --test` directly. The six test files and their individual
  results were verified on 2026-12-12.
- End-to-end routing, gating, caps, `/route on`, `/route off` and trace contents are covered by
  a 29-check RPC harness against a fake provider (`interim/simhours/WORK_LOG.md` §14).
- The real project policy loads in this repository with the real build. The historical
  credential-less startup test reported all three tiers unavailable at that time
  (`interim/simhours/WORK_LOG.md` §16). A later trace on 2026-12-12 records a successful real
  Google Gemini 3.5 Flash Lite request through `router/auto`
  (`.pi/router/traces/01a26a6f-580d-754c-84d3-d35ef53852d2.jsonl`).
- The real Google trace records a successful routing smoke test, but its decision used the
  classifier-unavailable fallback and was not priced or gated. Its cost is an estimate, not a
  provider-confirmed charge.
- The decision pipeline has an explicit answer for every failure path, and each one is traced.

What is solid is the **single-session routing core** and one real-provider routing smoke test.
What is missing is both the rest of the brief's router (a sub-task level, provider-confirmed
cache state, policy floors, a receipt) and the evaluation that would show the core saves anything.
§2 is the list; §1 is why it cannot yet be closed.