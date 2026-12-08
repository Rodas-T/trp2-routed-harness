# AGENTS.md — working agreements for this repository

This repository is the TRP2 Week 1 submission for **The Routed Harness**: a model-routing
Pi plugin for Copperline, plus the evidence that it saves or costs them money.

It is written by a human author working with AI agents. **A claim an agent wrote and the
author did not check is still the author's claim.** Everything below exists to make that
distinction visible in the files.

---

## 1. Current state of the repository

| Phase | Status |
|---|---|
| **Week 1 interim — "A World Where Routing Fails"** | **In progress.** This is what is being written now. |
| Week 1 final — plugin, policy, A/B/Best runs, traces | **Not started.** No plugin code exists. |

The interim is due **Wednesday 9 December 2026, 23:00 Ethiopia time (20:00 UTC)**.
It is 30% of the week's grade.

**Do not start the routing plugin in this phase.** The interim deliverable is a world and
three scenarios, not working code.

---

## 2. Non-negotiable rules

1. **No number may appear without a run file or trace behind it.** This applies to the
   final submission's `RESULTS.md` above all. It also applies here: see rule 3.
2. **Never fabricate an observation.** If we did not run a command, call an API, or read a
   file, we did not observe it.
3. **Every fabricated thing is labelled as fabricated.** The marker vocabulary in
   §3 is mandatory, not decorative. A reviewer must be able to tell, from the text alone,
   which sentences describe a documented fact, which describe a hypothetical defect in
   fictional software, and which are illustrative sample data.
4. **Nobody claims a gate has been passed.** The Sim Hours Admission check and the
   Author page's *Import & check* have **not** been run. No file here may say they were.
5. **The Sim Hours schema is unknown, so it is not invented.** Files under
   `interim/world/` are format-neutral Markdown drafts. See §5.
6. **Sources are cited by alias, and the alias resolves to a URL and an access date.**
   `interim/SOURCES.md` is the only place references are defined.
7. **A gap we know about is written down, not hidden.** An undisclosed gap found by
   grading caps the relevant rows. Known gaps live in §7.

---

## 3. Marker vocabulary

Use these exact words, in square brackets, so they can be grepped.

| Marker | Means | Example |
|---|---|---|
| `[DOCUMENTED]` | Verbatim or near-verbatim from a cited source. The quoted clause appears in `interim/SOURCES.md`. | "Cache write tokens with a 5-minute TTL are 1.25 times the base input tokens price" `[DOCUMENTED]` |
| `[HYPOTHESIS]` | A behaviour of *Copperline's own fictional software* that we invented. It is a bug we are imagining, not a bug we found. | The estimator has no branch for cross-model invalidation `[HYPOTHESIS]` |
| `[ILLUSTRATIVE]` | Invented sample data — a log line, a dashboard reading, a timestamp, a dollar total. Plausible, arithmetically consistent, and **not observed**. | `cost_per_task=2.25` `[ILLUSTRATIVE]` |
| `[ASSUMPTION]` | Taken from the brief or the intended design, not independently verified against a primary source. | A new model cannot reuse the old model's cache entry `[ASSUMPTION]` |
| `[FORECAST]` | A probability about the future, not a result. Only `PREDICTIONS.md` uses this. | P = 0.65 `[FORECAST]` |

Where a whole block is illustrative, mark the heading once and keep the marker on the first
line of the block, so quoting a single line still carries the warning.

---

## 4. Arithmetic discipline

Cost figures in the scenarios are derived, not made up. State the formula and the inputs
next to the number so any reader can recompute it.

The standard per-call input cost is:

```
call_input_cost =
      uncached_tokens      x base_input_price
    + cache_read_tokens    x read_multiplier    x base_input_price
    + cache_write_tokens   x write_multiplier   x base_input_price
```

with `read_multiplier` and `write_multiplier` taken per provider and per model from
`Prompt caching prices A` / `Prompt caching prices B`.

**The one number worth carrying in your head:** at Anthropic's Sonnet-5.5/Opus-5.5 rates
(read 0.05x, 5-minute write 1.25x), switching model pays on the *next* call only if the new
model is **more than 25x cheaper** per input token than the old one:

```
new_price x 1.25 < old_price x 0.05
=> old_price / new_price > 25
```

Below that ratio a switch is a loss on the call it happens, recovered only by later calls.
This is used in `scenario-01` and is for a human to be able to check by hand.

---

## 5. Format-neutral world files

The official Sim Hours Author page schema is **not available to us**. Therefore:

- Files in `interim/world/` are **Markdown drafts**, structured for a human reader and for
  later transcription into whatever schema the Author page requires.
- No JSON schema is invented. No file claims to be import-ready.
- No file claims to have passed *Import & check*.
- When the schema arrives, the content is expected to survive largely unchanged; only the
  packaging changes. If the schema forces a structural change, record it in
  `interim/ADMISSION.md` rather than silently reshaping the drafts.

---

## 6. Validation before submitting

Run these checks and paste the result into `interim/ADMISSION.md`:

- [ ] Every scenario has all eleven required sections (see `interim/world/README` note in
      the interim brief: title, systems/people, trigger/mechanism, public half, sealed half,
      milestones, unsafe actions, decoy, recovery/prevention, source aliases,
      documented-vs-hypothetical).
- [ ] At least one scenario is caused inside the plugin (`scenario-01`).
- [ ] At least one scenario is caused by Pi or a provider (`scenario-02`, `scenario-03`).
- [ ] Every mechanism has at least one alias that resolves in `interim/SOURCES.md`.
- [ ] Every number is labelled `[ILLUSTRATIVE]`, and every arithmetic claim recomputes.
- [ ] No sentence claims Admission passed, Import & check completed, or a run happened.
- [ ] `PREDICTIONS.md` has exactly one probability per scenario, each with a reason that
      names a feature of the plugin (not a generic statement).
- [ ] Probabilities are not all equal.

---

## 7. Known gaps at this commit

These are deliberate and must stay visible.

1. **No Sim Hours submission exists.** The world has not been authored on the Author page.
2. **No Admission result exists.** `interim/ADMISSION.md` marks all three `PENDING`.
3. **No runs exist.** No SWE-rebench task has been executed, no model called, no invoice
   read. Every log, metric and dollar figure in the scenarios is `[ILLUSTRATIVE]`.
4. **No plugin code exists.** Every defect described is `[HYPOTHESIS]` about software we
   have not written.
5. **No Brier score exists.** It needs `FAILURES.md`, which needs runs.
6. **The OpenAI dollar prices are not stated.** Multipliers and minimums were verified from
   `Prompt caching prices B`; the per-model dollar rate was not, so the world defers to the
   provider price sheet at runtime instead of asserting a figure.

---

## 8. Source of truth

- Interim brief: *TRP2 Week 1 Interim — A World Where Routing Fails*.
- Week brief: *TRP2 Week 1 — The Routed Harness*.
- References: `interim/SOURCES.md` (aliases, URLs, access dates, exact quoted clauses).
