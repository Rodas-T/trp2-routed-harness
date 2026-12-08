# Admission status

**No scenario has been tested.** The Sim Hours automatic Admission check requires the
Author page, and the Author page schema is not available to us at this commit. Nothing in
this file is an Admission result.

| # | Scenario | Cause | Admission | Import & check |
|---|---|---|---|---|
| 01 | The switch that looked cheap | Inside our plugin | **PENDING — not yet tested** | **Not run** |
| 02 | The invisible reset | Pi (compaction) | **PENDING — not yet tested** | **Not run** |
| 03 | The bill that disagreed with the dashboard | Provider reporting / integration | **PENDING — not yet tested** | **Not run** |

**Admitted scenarios: 0 of 3.**

Under the interim rubric, Admission is a gate: a scenario that has not passed scores zero on
every row, and with fewer than three admitted scenarios no row can score above 3. This is
recorded here rather than worked around. Marking these as passed without running the check
would be a fabrication, and a fabricated result is treated more harshly than a late one.

---

## 1. What "PENDING" means for each scenario

For every row above, all of the following are true:

- The scenario has **not** been entered on the Sim Hours Author page.
- The **Authoring skill** has not been applied to it.
- **Import & check** has not been run against it.
- No automatic Admission result exists, in either direction.
- No baseline agent has played it.
- The file is a **format-neutral Markdown draft**, not an import artefact.

The files were written to be transcribed into whatever schema the Author page requires, with
the content expected to survive the translation. If the schema forces a structural change,
that change is to be recorded in §3 below rather than made silently.

---

## 2. Structural self-check (this is not Admission)

This is a check we can run and did run, against the interim brief's stated requirements. It
establishes that the drafts are *complete enough to import*. It says nothing about whether
they will be admitted.

Legend: **PASS** = verified against the file. **N/A** = cannot be checked without the
platform.

| # | Requirement (from the interim brief) | Result | Where |
|---|---|---|---|
| 1 | At least three scenarios in which model routing goes wrong | **PASS** | `world/scenario-01`, `-02`, `-03` |
| 2 | At least one caused inside the plugin | **PASS** | `world/scenario-01-warm-cache-switch.md` |
| 3 | At least one caused by Pi or a provider | **PASS** | `scenario-02` (Pi), `scenario-03` (provider reporting) |
| 4 | Each names the mechanism it rests on | **PASS** | §3 of each scenario; `SOURCES.md` §2 table |
| 5 | Each cites where that behaviour is documented | **PASS** | §10 of each; `SOURCES.md` §2 |
| 6 | Public half: alerts, dashboard, engineer complaint, logs, traces | **PASS** | §4 of each scenario |
| 7 | Sealed half: actual root cause | **PASS** | §5 of each scenario |
| 8 | Sealed half: ordered investigation milestones with expected evidence | **PASS** | §6 of each scenario |
| 9 | Sealed half: unsafe moves | **PASS** | §7 of each scenario |
| 10 | Sealed half: at least one decoy with evidence that rules it out | **PASS** | §8 of each (3 decoys each) |
| 11 | Recovery and prevention | **PASS** | §9 of each scenario |
| 12 | Documented behaviour separated from hypothetical implementation bugs | **PASS** | `[DOCUMENTED]` / `[HYPOTHESIS]` markers; §11 table in each |
| 13 | World describes engineers, platform team, VP, plugin, policy, engines, decision records, `/route`, providers, cache behaviour, gateway, CI, dashboards, traces, ownership | **PASS** | `world/copperline-world.md` §1–§10 |
| 14 | World states where it departs from real systems | **PASS** | `world/copperline-world.md` §11 |
| 15 | `PREDICTIONS.md` at repository root, one probability per scenario, with reasons | **PASS** | `PREDICTIONS.md` |
| 16 | `interim/SOURCES.md` cites each mechanism by alias, with full references | **PASS** | `interim/SOURCES.md` |
| 17 | Content can be reached from the public half by a responder | **PASS (by design)** | each scenario §6 milestone chain; responder map in world §10 |
| 18 | Scenario passes the automatic Admission check | **N/A — PENDING** | cannot be run |
| 19 | Scenario has been played by a baseline agent | **N/A — PENDING** | cannot be run |
| 20 | Scenario is stored in the schema the Author page expects | **N/A — schema unavailable** | no schema invented |

Rows 18–20 are the gate, and they are the reason the preamble of this file says 0 of 3.

---

## 3. Schema deviations to record on import

None yet. This section exists to log any change forced by the real schema, so the drafts and
the imported artefacts can be compared later.

| Date | Scenario | What the schema forced | Resolved? |
|---|---|---|---|
| — | — | — | — |

---

## 4. Known weaknesses in the drafts, before anyone else finds them

Written down deliberately. An undisclosed gap costs more than a disclosed one.

1. **No scenario rests on behaviour we observed ourselves.** The interim rubric's top band for
   Realism requires at least one mechanism grounded in our own observation. We have no runs, no
   credentials were used, and no API was called, so all three rest on documentation. This is the
   single biggest expected loss on this submission and it is not fixable by writing.
2. **Scenario 01's mechanism includes one assumption** — that a different model cannot reuse a
   cached prefix. Both providers document model-dependent cache behaviour, but neither states
   the miss as a rule. Marked `[ASSUMPTION]` in `SOURCES.md` §4.1. If a reviewer challenges it,
   the honest answer is "the brief asserts it; we could not verify it; here is the test we
   would run".
3. **Scenarios 01 and 02 both concern a stale cache estimate.** They differ in trigger, owner
   and evidence, and `scenario-02` §11 says so explicitly, but a reviewer may still read them
   as one scenario told twice. The defence is in the files; a stronger version would make 02
   a quality incident instead.
4. **The world is small.** Two providers, four models, one gateway, no human review process. A
   220-person payments company would have more machinery, and a responder in the real
   Copperline would have more places to look. `world` §11 lists this.
5. **The numbers are illustrative and internally consistent, which can make them feel like
   data.** Every one is marked. They were constructed to satisfy their own arithmetic so that a
   reviewer can check the reasoning; they are not evidence of anything.

---

## 5. What must happen before this file can change

1. Obtain the Author page schema and the authoring skill.
2. Author each scenario in the required format.
3. Run **Import & check** and record the result per scenario, verbatim.
4. Run the automatic Admission check and record the result per scenario, verbatim.
5. Only then replace **PENDING** with the actual outcome — including a failure, if it fails.

Until steps 1–4 have happened, this file keeps saying *not yet tested*.
