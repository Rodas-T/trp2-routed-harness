# CLAIMS.md — every claim, its support, and what we refuse to claim

AGENTS.md rule: a claim an agent wrote and the author did not check is still the author's claim. This file is the check. Each claim names the strongest support that exists today, the confidence that support justifies, and the file and lines where it can be checked.

| Tag | Means |
|---|---|
| `unit` | Asserted by a test in `.pi/extensions/router/tests/` (58/58 passing, 2026-12-12) |
| `harness` | Observed in the fake-provider RPC harness (29/29 checks, 2026-12-12, outside the repo) |
| `real` | Observed by running the installed Pi 1.9.1 build |
| `catalog` | Read from the catalog data installed with `@earendil-works/pi-ai` 1.9.1 |
| `code` | True by inspection of this repository's code; not separately exercised |
| `derived` | Arithmetic anyone can redo from stated inputs |

Confidence is **high** when a test or a real run reproduces the claim, **medium** when it rests on code inspection or on a fake provider, and **low** when it is an assumption or a forecast.

---

## 1. What the router does

| Claim | Confidence | Support | Where |
|---|---|---|---|
| Policy supplies the model lists, keywords, thresholds, caps and the economics floor; policy asserts no price | high | `unit`, `code` | `policy.ts:31-84` (types), `policy.ts:85-142` (defaults), `.pi/router/policy.json`, `policy.test.ts:10` |
| Policy is loaded `$PI_ROUTER_POLICY` → project → global → defaults, first hit wins | high | `unit` | `policy.ts:254-262` (candidate paths), `policy.ts:265-306` (load), `policy.test.ts:15` |
| A partial policy merges over defaults; arrays replace rather than concatenate | high | `unit` | `policy.ts:161-172` (merge), `policy.ts:299`, `policy.test.ts:15` |
| An invalid policy is rejected whole, defaults are used, and the errors are surfaced | high | `unit` | `policy.ts:299-303`, `policy.test.ts:35`, `policy.test.ts:46` |
| The shipped `.pi/router/policy.json` validates and is the file that loads | high | `unit`, `real` | `policy.test.ts:65`, `/route` output in `interim/simhours/WORK_LOG.md` §16 |
| Rules run first and cost no tokens; the classifier runs only on `needs-classifier` | high | `unit`, `code` | `rules.ts:194-199`, `index.ts:257-290`, `rules.test.ts:80` |
| Rules are ordered, first match wins: retry-pressure → retry-overflow → tool-error escalation → edit hold → continuation hold → direct utility → cheap keyword → strong keyword → short hold → classifier | high | `unit` | `rules.ts:105-199`, `rules.test.ts:18-90` |
| Keyword matching is anchored at the start of a word (`(^\|[^a-z0-9])`), not an arbitrary substring, so `format` matches `formatting` but not `reformat` inside a word | high | `unit`, `code` | `rules.ts:93-100`, `rules.test.ts:85` |
| A user message has no field that sets `action` or `tier` directly; text selects among policy-configured rules. Whether text can sway a reachable classifier is untested because no classifier is reachable here | medium | `code` | `rules.ts:34-38` (fixed decision vocabulary), `rules.ts:93-100` (keyword match), `classifier.ts:50-110` (model answer path, not successfully exercised) |
| Every classifier failure path returns `undefined`; the router then uses mid and records `engine: "fallback"` | high | `unit`, `harness`, `real` | `classifier.ts:56,62,64,91,95,107`, `classifier.test.ts:39-90`, `index.ts:267-290`, harness turn 4, real trace cited in §2A |
| Switching is gated on modelled cost at catalog rates, with `minExpectedSavingUsd` as the floor | high | `unit`, `harness` | `economics.ts:89-156`, `index.ts:363-404`, `economics.test.ts:24-95`, harness turn 2 |
| The cache break-even ratio is computed from the pricing modes actually used: `stayPrefixRate / switchPrefixRate`. For a warm stay against a 5-minute switch write that is `cacheRead_old / cacheWrite_new`; for a cold stay it uses the write rate, and a 1-hour write uses `2 × input` | high | `unit`, `derived` | `economics.ts:75-87,168-171`, `economics.test.ts:566-586`, `DESIGN.md` §4.3 |
| At read 0.05× / write 1.25×, ratio greater than 1 is exactly the interim's "more than 25× cheaper per input token" rule | high | `derived` | `DESIGN.md` §4.3, `DESIGN.md:59-64`, `economics.test.ts:63` |
| Switches are capped per turn and per session; a capped switch becomes a hold marked `gated: true` | high | `unit`, `harness` | `index.ts:337-343`, `state.ts:31-33`, harness turn 2 |
| Continuations hold the current model to keep the prefix cache warm | high | `unit`, `harness` | `rules.ts:144-151`, `rules.test.ts:18`, harness `continuation-cache-hold` |
| After an edit, the model that made it stays for the rest of the turn | high | `unit` | `rules.ts:135-142`, `rules.test.ts:24` |
| Repeated tool errors raise the thinking level on the same model instead of paying a cache-miss switch | high | `unit` | `rules.ts:125-133`, `rules.test.ts:51` |
| Thinking level is clamped to what the target model supports; non-reasoning models get `off` | high | `code`, `harness` | `index.ts:115-126`, harness thinking-level check |
| `/route on` selects the virtual model | high | `harness`, `real` | `index.ts:598-607`, harness `/route on`, real-provider trace in §2A |
| `/route off` restores the last physical model and later prompts do not route | high | `harness` | `index.ts:610-631`, harness `/route off` |
| `/route` status prints the last decision (action, target, engine, rule, reason, modelled saving) | high | `code`, `harness` | `index.ts:555-596` |
| Tier resolution filters by the models Pi reports as available, so a credential-less model is not chosen | medium | `code` | `index.ts:82-104`. Observed with an empty available set; partial-credential behavior was not separately tested |
| A tier with no reachable model is warned about at startup and recorded in the trace | high | `real` | `index.ts:442-466`, `interim/simhours/WORK_LOG.md` §16 (historical startup run when all three tiers were unavailable) |
| Trace records are one JSON line with `v`, `ts`, `type` and `session`; appends are synchronous | high | `unit` | `trace.ts:31-72`, `trace.ts:87-89`, `trace.test.ts:16` |
| Trace redaction stores a 12-character hash instead of user text by default | high | `unit` | `trace.ts:18-20`, `trace.test.ts:30` |
| Rotation starts a new file and loses no record; a blocked rename keeps appending | high | `unit` | `trace.ts:74-86`, `trace.test.ts:40` |
| Usage is recorded from Pi's assistant message; the classifier's own usage is appended separately | high | `code`, `harness` | `index.ts:468-484`, `index.ts:279-290`, harness usage records |

## 2. What was verified about Pi itself

These observations were made by driving the installed Pi 1.9.1 in RPC mode. The first three used a fake provider and demonstrate Pi's virtual-model extension mechanism, not real-provider routing.

| Claim | Confidence | Support | Where |
|---|---|---|---|
| `pi.setModel()` accepts a virtual model under a provider with no credentials | high | `real` (throwaway test) | `interim/simhours/WORK_LOG.md` §13 |
| A selected virtual model causes `route(request, ctx)` to run on an agent turn | high | `real` (throwaway test) | `interim/simhours/WORK_LOG.md` §13 |
| `route()` may return a physical model from another provider; Pi streams it and keeps the session selection virtual | high | `real` (fake-provider test) | `interim/simhours/WORK_LOG.md` §13 |
| An extension passed with `-e` is loaded and its command registered in RPC mode | high | `real` | `index.ts:574`, `interim/simhours/WORK_LOG.md` §16 (`COMMANDS ["route"]`) |
| In the historical startup test, when no provider credentials were available, Pi reported no available physical models and `/route` reported that condition | high | `real` | `interim/simhours/WORK_LOG.md` §16 |

## 2A. Real-provider routing smoke test

On 2026-12-12, Pi 1.9.1 was run from this repository with `/route on`. One real Google provider response was successfully returned through the virtual model `router/auto`.

The trace records:

- Physical model: `google/gemini-3.5-flash-lite`
- Input tokens: 3,443
- Output tokens: 256
- Reasoning tokens: 222
- Total tokens: 3,699
- Modelled cost estimate: $0.0016729
- `totalFromProvider: false`
- Decision engine: `fallback`
- Rule: `classifier-unavailable`
- `priced: false`
- `gated: false`

This is evidence of one successful real-provider routing smoke test. The route used the fallback because the classifier was unavailable. The decision was not priced or economics-gated.

It is **not** evidence of classifier success, economics-gated switching, verified cache hits, provider-billed cost, cost savings, or benchmark performance.

Evidence: `.pi/router/traces/01a26a6f-580d-754c-84d3-d35ef53852d2.jsonl`.

## 3. Numerical claims

| Claim | Confidence | Support | Where |
|---|---|---|---|
| Historical Anthropic catalog rates (USD/Mtok input, output, cache read, cache write): Haiku 4.5 1 / 5 / 0.1 / 1.25; Sonnet 4.6 3 / 15 / 0.3 / 3.75; Opus 4.7 5 / 25 / 0.5 / 6.25 | high | `catalog` | npm global `@earendil-works/pi-ai/dist/providers/data/anthropic.json` |
| The installed catalog has no `claude-sonnet-4-5` under `anthropic`; it has `claude-sonnet-4-6` | high | `catalog` | same file, and the historical startup warning in `interim/simhours/WORK_LOG.md` §16 |
| In that historical Anthropic catalog comparison, Opus 4.7 costs 5× Haiku 4.5 per input token (5 vs 1) | high | `catalog`, `derived` | the catalog rows above |
| Fake-provider run: mid→strong switch at 0.008658 stay vs 0.064890 switch, saved −0.056232, held | medium | `harness` | harness turn 2 (**fake prices, not a real result**) |
| Fake-provider run: mid→cheap switch at 0.008643 stay vs 0.000086 switch, saved 0.008557, ratio 6, allowed | medium | `harness` | harness turn 3 (**fake prices, not a real result**) |

The Anthropic figures above are historical catalog observations from the installed Pi AI catalog. They are **not** the active model pool or pricing configuration in `.pi/router/policy.json`, which currently specifies Google models.

The two harness rows are observations of a simulated run with invented prices. They demonstrate that the arithmetic and the gate work under the harness inputs; they are not Copperline savings and must not be reported as such.

The real-provider trace contains a modelled cost estimate of $0.0016729, but `totalFromProvider` is false. No provider-confirmed billed cost or invoice amount has been established.

## 4. Limits, stated as limits

These are not claims about what works. They are the parts of the brief the code does not yet implement, recorded here so no claim above is read as covering them.

| Limit | Status | Evidence of absence | What would close it |
|---|---|---|---|
| Fresh-context sub-task routing | unimplemented | No `subagent`, `subtask`, `registerTool` or spec assembly anywhere under `.pi/extensions/router/`; only `route()` per request at `index.ts:215-435` | A sub-agent using the Pi example, a written spec, and a trace record per sub-task |
| Cache lifetime and time-since-last-call | **Partial; modelled, unverified** | `assessCache` estimates liveness from the previous request-start timestamp and `model.promptCache` (`economics.ts:329-361`), reports `state`/`ageMs`/`ttlMs`/`retention`/`modelled` in the trace (`economics.ts:368-377`, `index.ts:454`), and prices an expired stay as a cold write at the retention tier (`index.ts:372-393`) | No provider-confirmed hit: no real call has validated a TTL. Pi's idle cache warmer refreshes without a conversation message, so the age can be stale. Retention is read only from the last write's 1h split; mixed or absent splits stay `unknown`. The policy still has no TTL field |
| Cost ceiling per task, latency target, sensitive-path minimum tier | unimplemented | `policy.ts:31-84` has no such fields; `rg -i -e ceiling -e latency -e 'payments/' -e 'auth/' POLICY.md .pi/router/policy.json` returns no control | Policy fields, a post-engine floor in `index.ts`, and tests that a high tier cannot be pushed below them |
| End-of-task receipt | unimplemented | No task-end event; subscribed events are `session_start`, `message_end`, `model_select`, `cache_warming_decision` (`index.ts:442,468,486,495`). `/route` prints session totals at `index.ts:565-571` | A task boundary, a receipt record, and a `/route receipt` output |
| Context integrity | partial | Continuation/edit holds exist (`rules.ts:135-151`); compaction is handled only inside the overflow retry (`rules.ts:115-123`); no `before_provider_request` or `session_before_compact` | Handle thinking-block loss and tool-format differences, and clear the prefix estimate on compaction |
| Harbor A/B/Best evidence | missing | No `HELDOUT.md`, `runs/`, root `traces/` or `RESULTS.md` were present in the audited repository inventory; Harbor was unauthenticated and Docker was absent (`KNOWN_GAPS.md` §1) | Credentials, Docker, the shared held-out IDs, and an actual Harbor run |

## 5. Assumptions, stated as assumptions

| Assumption | Why it matters | Confidence | Support |
|---|---|---|---|
| A model change pays a full cache write for the prefix on the new model | the gate's central cost term | low | `[ASSUMPTION]`; configured at `policy.ts:85-142`, applied at `economics.ts:89-156`, discussed in `DESIGN.md` §6. The write rate follows the observed retention: catalog `cacheWrite` for short, `2 × input` for long |
| The catalog price is the price actually billed | modelled cost vs invoice | low | none — untested and disclosed |
| Character-count token estimation is within the gate's error tolerance | can make a switch look better than it is | low | `economics.ts:123-127`; deliberately rounded up |
| Prompt caches are not shared across models | conservative if false | low | no evidence either way |

## 6. What we do **not** claim

- **We do not claim the router saves Copperline money.** No benchmark run, invoice, or measured baseline establishes savings.
- **We do not claim any A/B/Best comparison exists.** No Harbor run was executed.
- **We do not claim the held-out tasks were run.** No held-out task list or completed held-out run is present in the audited repository.
- **We do not claim the classifier works.** It has not successfully returned a classification in the verified runs; the fallback ran instead.
- **We do not claim sub-task routing or an end-of-task receipt exists.** Neither is implemented; see §4.
- **We do not claim any cache hit or cache lifetime is provider-confirmed.** The router models liveness from message timestamps and catalog metadata and marks the trace `modelled: true`; no real provider call has validated a TTL, and Pi's cache warmer is invisible to the estimate.
- **We do not claim the policy has a cost ceiling, latency target or sensitive-path floor.** It does not.
- **We do not claim Admission or Import & check passed.** Neither was run; the three scenarios remain `PENDING` in the current recorded evidence.
- **We do not claim the model pool meets the two-provider assignment requirement.** The active policy specifies Google models only; a second provider has not been verified as available and working in the routed pool.
- **We do not claim the fake-provider harness is a benchmark result.** It is a test outside the repository.
- **We do not claim the estimates are correct.** They are modelled estimates, and the trace records that status.
- **We do not claim a cache_warming veto is possible.** The event is logged and ignored.
- **We do not claim a commit exists for the current router work.** Check `git status` and `git log` before submission; do not describe uncommitted work as committed.

## 7. Corrections made in this revision

Recorded so an earlier version of this file cannot be quoted against the code:

1. **Keyword matching was described as a literal substring.** It is a word-prefix match anchored at a non-alphanumeric boundary (`rules.ts:93-100`); the unit test at `rules.test.ts:85` asserts the difference.
2. **"A numeric or boolean-looking message cannot inject a decision" was too broad.** The narrower claim in §1 is that text cannot set `action` or `tier` fields directly, but text can still influence a reachable classifier.
3. **"Policy is separate from engines" was too broad.** Policy owns the values; the rule order and logic remain in `rules.ts:102-199`, and that distinction is documented in `KNOWN_GAPS.md` §2.
4. **The absence of a real provider call became outdated.** One real Google provider response was subsequently returned through `router/auto`; §2A records the trace and its limits.
5. **The old test command was inaccurate.** The TypeScript tests were run using Pi's bundled `jiti`, not plain `node --test` on the directory.
6. **Work-log references were corrected.** The work log is located at `interim/simhours/WORK_LOG.md`, not at the repository root.

## 8. How to check this file

From the repository root, the following loop runs the six TypeScript test files using Pi's bundled `jiti`:

```sh
JITI="/mnt/c/Users/msig/AppData/Roaming/npm/node_modules/@earendil-works/pi-coding-agent/node_modules/.bin/jiti"
for test in .pi/extensions/router/tests/*.test.ts; do
  "$JITI" "$test" || exit 1
done

git status --short
git ls-files HELDOUT.md runs traces RESULTS.md
```

The six TypeScript test files were run using Pi's bundled `jiti`: **58/58 passed on 2026-12-12**. The loop above is a reproducible way to run them. Plain `node --test .pi/extensions/router/tests/` is not the command used and does not work in this environment.

The fake-provider harness is not in the repository and cannot be run from it; `interim/simhours/WORK_LOG.md` §14 records its output, including the exit code. `interim/simhours/WORK_LOG.md` §16 records the historical real-build startup and `/route` registration test. The separate real Google provider smoke-test trace is at `.pi/router/traces/01a26a6f-580d-754c-84d3-d35ef53852d2.jsonl`.