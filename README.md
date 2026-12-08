# trp2-routed-harness

A model router for the [Pi](https://github.com/earendil-works/pi) coding agent, built for
**Copperline**, a fictional Toronto payments company. The router decides, call by call and
sub-task by sub-task, which model and how much reasoning effort handles the next piece of
work — and it prices every switch before it makes it.

> **Scope of this commit: the Week 1 interim submission only.**
> There is no plugin code in this repository yet. What is here is the interim deliverable:
> a world, three scenarios in which model routing goes wrong, and our forecasts for which
> of them will happen in our own runs this week. The plugin, the evaluation and the
> A/B/Best results land in the final submission.

---

## Interim submission — "A World Where Routing Fails"

Due **Wednesday 9 December 2026, 23:00 Ethiopia time (20:00 UTC)**. 30% of the week's grade.

| Path | What it is |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Working agreements. Marker vocabulary (`[DOCUMENTED]`, `[HYPOTHESIS]`, `[ILLUSTRATIVE]`, `[ASSUMPTION]`, `[FORECAST]`), arithmetic discipline, known gaps. Read this first. |
| [`PREDICTIONS.md`](PREDICTIONS.md) | One probability per scenario that it occurs in our own runs this week, with reasons. Forecasts, not results. |
| [`interim/world/copperline-world.md`](interim/world/copperline-world.md) | The world: Copperline's agent platform as the people who run it see it. |
| [`interim/world/scenario-01-warm-cache-switch.md`](interim/world/scenario-01-warm-cache-switch.md) | Scenario 1 — caused **inside our plugin**. |
| [`interim/world/scenario-02-compaction-reset.md`](interim/world/scenario-02-compaction-reset.md) | Scenario 2 — caused by **Pi**. |
| [`interim/world/scenario-03-usage-accounting.md`](interim/world/scenario-03-usage-accounting.md) | Scenario 3 — caused by **provider reporting / integration**. |
| [`interim/SOURCES.md`](interim/SOURCES.md) | Every mechanism's citation, by alias, with URL, access date and the exact clause quoted. |
| [`interim/ADMISSION.md`](interim/ADMISSION.md) | Admission status per scenario. **All three are PENDING — not yet tested.** |

---

## Status, stated plainly

- **No scenario has been admitted.** The automatic Admission check has not been run.
- **No scenario has been imported.** The Sim Hours Author page schema is not available to
  us, so the world files are format-neutral Markdown drafts. Nothing here claims to be
  import-ready.
- **No incident has happened.** The three scenarios describe things that could go wrong.
  Every log line, metric, timestamp and dollar figure in them is illustrative sample data,
  labelled as such. There is no run behind any of them.
- **No plugin exists yet.** Every defect described is a hypothesis about software we have
  not written.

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

No third-party code is vendored in this commit. When the plugin lands it will credit
`pi-jev-router` (MIT) and any other package we read or fork, with our own parts marked.
