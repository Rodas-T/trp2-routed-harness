# trp2-routed-harness

A model router for the [Pi](https://github.com/earendil-works/pi) coding agent, built for
**Copperline**, a fictional Toronto payments company. The router decides, call by call within a
session, which model and how much reasoning effort handles the next piece of work — and it prices
every switch before it makes it. It does **not** yet have the fresh-context sub-task level the
brief asks for; see [What works today](#what-works-today).

> **Submission status: plugin committed; evaluation incomplete.**
> The router plugin and supporting documents are committed. Pi 1.9.1 and Harbor 0.28.0
> are installed, and Docker works in the WSL environment. The router passed 58 unit tests
> and one real Google Gemini provider smoke test through Pi. Five official held-out task IDs
> are recorded in [`HELDOUT.md`](HELDOUT.md). However, **no Harbor A/B/Best benchmark runs
> have been executed**, and loading this router through Harbor's Pi adapter is not verified.
> Downloaded task definitions under `benchmark/` are local evaluation inputs, not submission
> artifacts. See [`KNOWN_GAPS.md`](KNOWN_GAPS.md) for the full evidence and limitations.

---

## What is here

The interim submission — *A World Where Routing Fails* — was due **Wednesday 9 December 2026,
23:00 Ethiopia time (20:00 UTC)**, 30% of the week's grade. Its files are unchanged; the router
docs were added beside them.

| Path | What it is |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Working agreements. Marker vocabulary (`[DOCUMENTED]`, `[HYPOTHESIS]`, `[ILLUSTRATIVE]`, `[ASSUMPTION]`, `[FORECAST]`), arithmetic discipline, known gaps. Read this first. |
| [`POLICY.md`](POLICY.md) | The router's configuration surface: loading order, every field, what policy deliberately does not control. |
| [`DESIGN.md`](DESIGN.md) | How the router is built: the virtual-model choice, engine order, the cost gate and where "25×" comes from, cache preservation, traces, failure containment. |
| [`MEMO.md`](MEMO.md) | A one-page memo to Copperline's VP of Engineering: recommends a limited, supervised pilot, not production; what is demonstrated, what is missing, the evidence a pilot must produce, and how to turn routing off. |
| [`CLAIMS.md`](CLAIMS.md) | Every claim with its support (`unit`, `harness`, `real`, `catalog`, `code`, `derived`), and the claims we explicitly refuse to make. |
| [`KNOWN_GAPS.md`](KNOWN_GAPS.md) | What is missing and why: unimplemented requirements, no runs, no held-out ids, no real provider call, classifier absent, one-provider pool. |
| [`PREDICTIONS.md`](PREDICTIONS.md) | One probability per scenario that it occurs in our own runs this week, with reasons. Forecasts, not results. |
| [`interim/world/copperline-world.md`](interim/world/copperline-world.md) | The world: Copperline's agent platform as the people who run it see it. |
| [`interim/world/scenario-01-warm-cache-switch.md`](interim/world/scenario-01-warm-cache-switch.md) | Scenario 1 — caused **inside our plugin**. |
| [`interim/world/scenario-02-compaction-reset.md`](interim/world/scenario-02-compaction-reset.md) | Scenario 2 — caused by **Pi**. |
| [`interim/world/scenario-03-usage-accounting.md`](interim/world/scenario-03-usage-accounting.md) | Scenario 3 — caused by **provider reporting / integration**. |
| [`interim/SOURCES.md`](interim/SOURCES.md) | Every mechanism's citation, by alias, with URL, access date and the exact clause quoted. |
| [`interim/ADMISSION.md`](interim/ADMISSION.md) | Admission status per scenario. **All three are PENDING — not yet tested.** |

---

## The router

`.pi/extensions/router/` registers a Pi **virtual model**, `router/auto`. Pi keeps that as the
session's selection and calls the router before each request; the router returns a physical
model, a thinking level and its state. The decision is therefore per request, without the session
pretending the user changed models. This is the **session level only**: there is no sub-agent, no
written sub-task spec and no fresh child context.

Three things decide, in order:

1. **Rules** — deterministic, free. Retries after provider pressure escalate; continuations,
   post-edit steps and capped turns hold; explicit keywords move a new user turn to cheap
   (typo, rename, format…) or strong (architect, debug, race condition…).
2. **A classifier** — one LLM call, only when the rules have no opinion. Every failure
   (absent, slow, unconfident, malformed) falls back to the mid tier instead of failing the
   request. The path exists and every fallback is unit-tested, but **the classifier has never
   answered here**: the configured provider is not in this environment's catalog, so real turns
   take the fallback.
3. **The cost gate** — before any switch, the next call is priced both ways from Pi's catalog
   rates. A switch replaces a cache read of the prefix with a cache write on the new model, so
   it must clear `minExpectedSavingUsd` to happen. Caps of one switch per turn and eight per
   session stop oscillation. For models whose catalog entry states a prompt-cache lifetime
   (`model.promptCache`), the gate also **estimates** whether the stay's entry is still warm
   from the previous request's start time. An expired entry is priced as a cold cache write at
   the retention tier the last write used — the 5-minute rate, or **2 × base input** for a
   1-hour write, matching Pi's own cost calculation — rather than as free input. The state is
   **modelled** from message timestamps and catalog metadata: no provider-confirmed cache hit
   has ever been observed here, and Pi's idle cache warmer can refresh an entry without a
   conversation message, so the estimated age can be stale.

| Command | Effect |
|---|---|
| `/route` | status: selection, policy, resolved tiers, spend, trace path, last decision |
| `/route on` | route through `router/auto` |
| `/route off` | restore a physical model |
| `/route policy` / `/route trace` | policy path/hash/errors; trace files |

Every decision and every usage record is appended as JSONL to
`.pi/router/traces/<sessionId>.jsonl`, with the user message hashed rather than stored.

**What has actually been run:** 58 unit tests over the policy loader, economics, rules,
classifier fallbacks, state and trace writer; a 29-check RPC harness against a fake
three-model provider; and the real project policy loaded by the real Pi build, where the
absence of credentials is reported as three unavailable tiers at startup. No real provider has
been called, no Harbor run exists, and no dollar figure here is a result. The full list is in
[`KNOWN_GAPS.md`](KNOWN_GAPS.md) and the per-claim support is in [`CLAIMS.md`](CLAIMS.md).

### What works today

- Policy loading, validation and loud fallback to defaults (`policy.ts`, unit-tested).
- The deterministic rules engine and its fixed order (`rules.ts`, unit-tested).
- Per-switch cost arithmetic and the cache break-even gate, including a modelled prompt-cache
  lifetime and retention-aware cold-write pricing (`economics.ts`, unit-tested).
- Switch caps, continuation/edit holds and thinking-level clamping.
- `/route`, `/route on`, `/route off`, `/route policy` and `/route trace`.
- Append-only JSONL traces with message-text redaction and rotation.
- All of the above exercised end to end against a **fake** three-model provider, and the project
  policy loaded by the real Pi build with no credentials configured.

### What is incomplete or unimplemented

- **Fresh-context sub-task routing** — no sub-agent, written spec or child context exists.
- **Cache state is not provider-confirmed** — a lifetime is modelled from timestamps and catalog
  metadata only. Pi's cache warmer can refresh an entry without a conversation message, so the
  estimate can read stale, and no real provider call has validated any TTL.
- **Policy controls** — no cost ceiling per task, no latency target, no sensitive-path floor.
- **End-of-task receipt** — `/route` reports session totals, not a per-task receipt.
- **Context integrity** — compaction is handled only by the overflow-retry rule; thinking-block
  loss and provider tool-format differences are not detected.
- **Harbor evaluation** — no held-out ids, no A/B/Best runs, no Harbor trace, no `RESULTS.md`.
- **Real provider execution** — never performed; no credentials are configured here.

No installation command, Harbor run command or provider credential appears in this file, because
none has been written or tested. An untested command would be a claim this repository cannot
support.

---

## Status, stated plainly

- **No scenario has been admitted.** The automatic Admission check has not been run.
- **No scenario has been imported.** The Sim Hours Author page schema is not available to
  us, so the world files are format-neutral Markdown drafts. Nothing here claims to be
  import-ready.
- **No incident has happened.** The three scenarios describe things that could go wrong.
  Every log line, metric, timestamp and dollar figure in them is illustrative sample data,
  labelled as such. There is no run behind any of them.
- **The router exists but has no results.** It is untracked work, tested against fake
  providers and the real catalog only. Every defect the scenarios describe is still a
  hypothesis about behaviour that a real run has not produced.

The one thing these files *are* is grounded: every technical mechanism they rest on is
quoted from a primary source and dated. See `interim/SOURCES.md`.

## How to read a scenario

Each scenario is split the way the brief asks:

- **Public half** — what people at Copperline see: alerts, dashboard readings, an
  engineer's complaint, log lines, trace excerpts. This is all a responder starts with.
- **Sealed half** — the actual root cause, the ordered milestones of a good investigation,
  the unsafe moves that look right and make things worse, and at least one decoy that the
  evidence rules out.

If the sealed half is not reachable from the public half, the scenario is badly written.
That is a test we apply to our own work.

## Why this is hard

A router fails in ways a test suite rarely shows. A switch on a warm session can multiply
the cost of the next call. A compaction can reset a cache nobody was tracking. A provider
can report token usage under a schema that means the opposite of the last provider's. The
person investigating sees the symptom first and the mechanism last.

Writing the scenario before it happens is how you name the mechanism, the evidence a
responder would find, and the move that looks right and makes things worse.

---

## Licence and credit

No third-party code is vendored. The router follows the virtual-model and classifier call shape
of the `jev-router.ts` example shipped with Pi 1.9.1 (MIT) — `registerVirtualModel` with
`route()`, and `modelRegistry.findOfType("classifier", …)` — and writes its own policy, rules
engine, economics and traces. Where a piece is adapted rather than written here, the file says
so.
