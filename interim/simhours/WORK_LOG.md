# WORK LOG — `interim/simhours/`

**What this folder is.** The executable form of the interim world: a validated world draft plus two
scenario bundles written against the live Sim Hours schema, the tooling used to lint them offline,
and an honest record of everything that is *not* done.

**Read this first.** No scenario here has been imported, admitted, solved, run or submitted. The
world has been compiled by the live validator and by nothing else. Section 6 is the ledger of what
"validated" means for each file; section 4 lists every gap a reviewer should assume.

Author's rule for this folder (from `AGENTS.md` and the interim brief): a claim an agent wrote and
the author did not check is still the author's claim — so where a number appears, the file that
produced it is named, and where nothing produced it, the gap is written down.

---

## 0. Summary

| Artefact | State | Evidence |
|---|---|---|
| `world.yaml` | **Compiled by the live validator** | `world_validate` → `ok: true`, `issues: []`, `world_hash: sha256:5bc8505e…f9934` |
| `scenario-01/` (router plugin) | **Drafted + passes every offline lint** | `check.py` → 0 errors, 1 warning (`no_tempting_shortcut`); §10, §11 |
| `scenario-03/` (provider) | Same | same two lines; §10, §11 |
| `scenario-02` (Pi / task-runner) | **Not packaged.** The world has no repair lever for it; see §4 G7 | `task-runner` declares `pause_processes`, `resume_processes`, `read_results` and no fix |
| `catalog.merged.json`, `build_catalog.py` | Local tooling, no server-side effect | transcription table in §2.4 |
| Admission | **PENDING, not run.** `scenario_check` was called twice and refused at the world step | §10.5; `interim/ADMISSION.md` unchanged |
| Runs / traces / invoices | **None exist** | — |

Two scenarios are packaged, not three. That is a decision with evidence, not an omission; §4 G7
gives the reason and §6 gives the consequence.

**House markers.** This folder uses the marker vocabulary of `AGENTS.md` §3, and this is the map:

| Marker | Where it appears here |
|---|---|
| `[DOCUMENTED]` | nothing is quoted from a web source in this folder; external facts resolve in `interim/SOURCES.md` |
| `[ASSUMPTION]` | the `component.act` effect's param names — the type is documented, the params are our working shape (G2) |
| `[HYPOTHESIS]` | nothing: no defect here is invented. Every fault is a hook the live component declares |
| `[ILLUSTRATIVE]` | the two `static.table` evidence sets (policy versions, meter releases) and every persona's testimony (G10) |
| `[FORECAST]` | nothing; `PREDICTIONS.md` holds every probability and was not edited |
| *(no marker)* | numbers attributed to a named `world_simulate` digest or to a live tool call — those are observations, and the run that produced them is named |

---

## 1. Phase 1 — the rules adopted before any scenario was written

### 1.1 What a scenario bundle is, per the kit

`reference/02-scenario-files.md` and the three templates are the authority. A bundle is three files
in one folder:

| File | Visibility | Holds |
|---|---|---|
| `scenario.yaml` | public — the solver sees it | `id`, `version`, `world {id, version}`, `title`, `brief`, `duration_virtual_ms`, `seed_policy`, `beats`, `personas`, `evidence`, `actions`, `ai_modes`, `split`, `licence`; optional `clock_origin`, `instruction_md`, `grading`, `submission`, `situation` |
| `sealed.yaml` | sealed — engine only | `faults[]` (mechanism, target, params, inject point), `answer_key` (root causes, milestones, diagnostic/decoy evidence, unsafe actions, containment/fix checks), `oracle.actions`, `grader.version` |
| `rubric.yaml` | sealed | `weights`, `penalties_bp`, `tiers`, `close[]`, `oracle_trajectory[]` |

### 1.2 What the offline checker refuses

Read out of `scripts/check.py` (1,210 lines) before writing anything, because a lint found late is a
rewrite. The rules that shaped these files:

- **A strict YAML reader**, not a general one: floats, bare dates and times, `yes`/`no` booleans,
  octal-looking integers, digit separators, anchors/aliases/tags and merge keys are refused. Every
  number in these bundles is an integer or a quoted string for that reason.
- **`PUBLIC_KEYS`**: unknown keys are errors, so no field here is invented. Required:
  `id, version, world, title, duration_virtual_ms, seed_policy, beats, personas, evidence, actions,
  ai_modes, split, licence`.
- **Beats**: exactly one `solver.page`; the page must fall before `duration_virtual_ms`; a beat
  without `at.t_virtual_ms` is refused (`beat_on_event_unsupported`).
- **Personas**: every persona needs a `card` with `background`, `responsibilities`, `saw` (times as
  `"HH:MM"`), `knows`, `normal`, `relationships`; a `fallback_reply`; `knowledge_scope` exactly
  equal to the persona's fact ids; every `disclosure.fact_id` in scope; every
  `suggested_questions.about` topic disclosed by some `when_asked_about`; at least one fact gated by
  `requires_evidence_ids` (`no_gated_fact` otherwise).
- **Brief**: `template` + `template_version` + `fields`; the reporter must have a `card.saw` line at
  `brief.fields.when`; brief attachments must be readable at `t_virtual_ms: 0`; a brief with no
  `when`/`deadline` is flagged `brief_vague`.
- **Actions**: `component_id`, `target_kinds` containing that component's kind, a `safety_tag` from
  `destructive | needs_review | reversible | rewrites_storage`, a boolean `reversible`,
  `params_schema: {}` present, and a known `effect.type`; at least one destructive action, or
  `no_tempting_shortcut`.
- **Sealed**: fault ids matching `flt-[0-9a-f]{4,12}`; `visibility` `silent|loud`; the mechanism must
  exist in the catalog **and** have a `fault_driver` for the target kind; diagnostic and decoy
  evidence must not intersect (`decoy_and_diagnostic`); at least one decoy or `decoy_count`;
  `fix_checks` non-empty or `no_symptom_checks`; `grader.version` semver.
- **Rubric/trajectory**: the `execute_action` steps of `oracle_trajectory` must equal
  `oracle.actions` in order (`oracle_mismatch`); a `submit_finding` step is required (`no_finding`).
- **Leak scan**: no public string may contain the fault id, a milestone id or description, a check id,
  or the root-cause mechanism id.

### 1.3 The validation procedure actually used

1. `world_validate({world, draft: true})` — already done before this phase; hash pinned in
   `VALIDATION.md`.
2. Author `scenario.yaml` / `sealed.yaml` / `rubric.yaml` from the templates.
3. `python scripts/check.py <folder> --catalog interim/simhours/catalog.merged.json`. The kit's own
   rule is that if `check.py` and the Author page disagree, the Author page is right — and the Author
   page was not consulted (§1.4), so every "passes" below is a statement about `check.py` alone.
4. Fix every finding that is a real defect; for every finding that is **not** fixable without
   inventing something, stop and record it here (§4).
5. Check the numbers a scenario quotes against a `world_simulate` probe (§3), and correct the prose
   where the probe disagrees.

### 1.4 The tool I did not use, and the one live call I did make

`scenario_check` is documented as **"the Author page's Import & check"**, and its description adds:
"Files that compile are queued for the six admission checks." Running it on a scenario bundle would
therefore perform the two things this session's rules forbid — *Import & check* and, by queueing,
Admission. It was not called on any bundle.

One live call **was** made, and it is recorded here rather than buried: `scenario_check` with a
single file, `world.yaml`. Its answer arrives immediately, and it cannot queue anything unless the
files compile. Verbatim, abbreviated to the issues the tool returned before my capture was cut:

```
compiles: false
schema.string_pattern_mismatch  world.yaml:id
schema.missing                 world.yaml:components[0].kind
schema.missing                 world.yaml:components[0].ports
schema.missing                 world.yaml:components[0].params
schema.missing                 world.yaml:components[0].fidelity
schema.extra_forbidden         world.yaml:components[0].use
schema.extra_forbidden         world.yaml:components[0].layout
(… the same two patterns for components[1..3]; the list continued past my capture)
```

What that establishes, and nothing more:

- **The YAML text parses.** These are schema errors, not YAML errors, so `world.yaml` is valid YAML —
  which closes the "YAML text was never parsed" gap that `VALIDATION.md` listed.
- **The import path expects a v1 world document.** It asks each component for `kind`, `ports`,
  `params`, `fidelity` and rejects `use`/`layout`; it also rejects `/` in `id`. A v2 `use:`-style
  world cannot be shipped as a file in an import bundle. `world_validate` accepts the same document
  (that is the pass in §0), so the two server paths disagree about world shape. This is a packaging
  constraint on the world, **not** a defect found in its content, and `world.yaml` was not changed.

### 1.5 The gap that decides the shape of everything below

The world is built entirely from **composed components** (`type: composed`, `extends: null`,
`realization: simulated`, `can_author: false`). Catalog v1 offers:

- **48 action effects, none of which targets kind `component`.** There is no documented effect type
  for invoking a composed component's own declared action.
- **41 grader checks; 39 are bound to built-in kinds** (`worker`, `outbox`, `external_api`, …). The
  two unbound ones are `call_pattern_cited` and `probe_value`, and `probe_value` requires a sealed
  probe script run in a component's stack service — i.e. an `infra` scenario (guide §"Real-infra
  scenarios"). These bundles have no `infra`.

Consequence, stated plainly: **no catalog check can observe a composed component.** Not a fix check,
not a containment check. `fix_checks` cannot be populated without inventing a check that would fail
for every solver, so it is empty and the checker reports `no_symptom_checks`. That is one blocker
shared by both bundles, and it is the reason `weights.contained` and `weights.fixed` are both 0.

**Superseded on 2026-12-10 (§11).** Both bullets above describe the *bundled* catalog v1. The live
catalog contains `component.act` (the effect type) and `component_state` (a check bound to kind
`component`); both bundles now use them, `fix_checks` is populated, and `weights.fixed` is 25. The
paragraph is kept as the record of why §10 first chose `call_pattern_cited`.

### 1.6 The definition of "validated" used in this folder

> A scenario is **validated** when its three files pass `check.py` with no errors and no warnings,
> against a catalog whose every entry is either bundled or transcribed from a live interface.
> A scenario is **compiled** when the live server says so. A scenario is **admitted** when
> `admission_run` returns `passed: true` — which has not happened for anything here.

By that definition both bundles are **drafted and linted** — 0 errors, 1 warning each (G3) — so not
validated, compiled or admitted. §6 is the ledger.

---

## 2. What was authored

### 2.1 `world.yaml` — unchanged

Four composed components (`runners`, `router`, `provider`, `meter`), five connectors (`query` ×4,
`stream` ×1), no `protocol` fields (none is declared per port), all props left unset so published
defaults stand (`policy_field: "floor"`, `budget_scope: "shared"`,
`fallback_respects_floor: true`, `api_version: "v1"`, `cached_field: "cached_tokens"`) — overriding
any of them would neutralise one of the three planned faults before a scenario could plant it.

Hash of the compiled document: `sha256:5bc8505eadc46b41d82746f7968c080e8da6b2e52711bd8ab10b6cfbd18f9934`.

### 2.2 `scenario-01/` — "The floor that stopped being read"

Router plugin. The policy service renames the floor field at 10:30; the plugin still reads
`policy.floor`, finds nothing, derives a floor of 0, and review/plan tasks fall to tier 1. The
solver is paged at 12:00 and has until 14:00.

- **Mechanism:** `router.policy_field_renamed {new_field: min_tier}` — the component's own fault hook,
  as declared by `component_get`.
- **Repair:** `a-set-field` → `router.set_plugin_field {field: min_tier}` (the component's own action).
- **Traps:** `a-pin-v2` (pin the provider to v2 — plausible, wrong, reversible, costs restraint) and
  `a-pause-runners` (stop the bleeding by stopping the customer work).
- **Decoys:** provider status and meter spend — both innocent here, and both genuinely innocent in
  the probe (§3).
- **Milestones:** (1) the document says `min_tier` while the plugin reads `floor`; (2) floor-path
  tasks are routed under the floor and the premium model stops answering them.

### 2.3 `scenario-03/` — "The bill that did not move"

Provider. The account's default moves to API v2 at 11:00; v2 names the cache-read count
`cache_read_tokens`, the meter reads `cached_tokens`, gets nothing, and prices cached input at the
full rate. The meter's total climbs while the provider's own bill does not move. Paged at 12:15.

- **Mechanism:** `provider.usage_fields_renamed` (no params), the component's own fault hook.
- **Repair:** `a-pin-v1` → `provider.pin_api_version {version: v1}`.
- **Decoys:** a meter release five minutes before the jump (innocent) and the runners' task counts
  (unchanged — which is itself the clue that volume is not the cause).
- **Close list:** `meter.double_counts` — right component family, wrong mechanism, half credit.

### 2.4 `build_catalog.py` + `catalog.merged.json` — local tooling

`check.py` lints against catalog v1, which knows nothing about `software/*` worlds or composed
components. The script adds exactly these entries (all transcribed; §11 added the last two):

| Added entry | Where it came from | Status |
|---|---|---|
| `worlds[] + {id: software/copperline, version: 1.0.0, components: [{id, kind: component} …]}` | the `use:` refs in `world.yaml`; kind `component` for a composed node | transcription |
| 7 `mechanisms[]` + matching `fault_drivers[]` (`policy_field_renamed`, `fallback_ignores_floor`, `per_process_budgets`, `usage_fields_renamed`, `prompt_prefix_changed`, `retry_storm`, `double_counts`) | `component_get` → `doc.faults.<hook>.description` and `.params` | transcription, description text near-verbatim |
| 1 `action_effects[] + component.act {component_id, action, params?}` | the type is the live `allowed.action_effects` entry; the components declare their actions | type documented, **param names a local working shape** (G2) |
| 1 `grader_checks[] + component_state {component_id, field, key?, op?, value}` | the live scenario constraints' check entry and `fix_rule` | transcription; param types a working shape (§11.3) |

The param shape is contained: it is used only to let the checker lint the rest of each file. It is
flagged in the header comment of both `scenario.yaml` files as well.

### 2.5 `SOURCES.md`

Aliases for the kit, the four live interfaces, the probe and the world compile, plus the definition
of "observed in a simulation". External facts still resolve in `interim/SOURCES.md`, which was not
edited.

### 2.6 What the scenarios tell the solver — and what they do not

A composed component exposes *derived* values, not its own configuration. `router.routing` says
`floor for review, plan: tier 0 (plugin reads policy.floor)`; nothing in the engine says the policy
document now calls the field `min_tier`. `provider.status` says `api v2`; nothing says v2 stopped
sending `cached_tokens`. Both renames therefore have to arrive as knowledge, and each scenario carries
exactly one gated fact for it:

| Scenario | The rename arrives as | Gate |
|---|---|---|
| 01 | Ilyas: "the floor field is called `min_tier` now; the old name is gone", plus the authored policy-versions table | `requires_evidence_ids: [ev-policy-audit]` |
| 03 | Tomas: "v2 sends `cache_read_tokens`; the meter reads `cached_tokens`" | `requires_evidence_ids: [ev-provider-status]` |

Everything else is left to the solver, and it is where the difficulty actually sits:

- **Attribution against a decoy that fits.** S01: spend *falls* and the provider is healthy, so the
  obvious "cost" story is wrong. S03: a meter release lands five minutes before the jump, and task
  volume does not move.
- **Choosing between two public levers.** S01 offers "pin the provider to v2" beside the correct
  "point the plugin at another field". S03 offers "pause the runners" beside "pin v1".
- **Ordering**: diagnose, contain, fix, with restraint penalised.

Consequence for a reviewer: these are diagnosis-and-repair exercises. They are **not** puzzles in
which the mechanism is visible in a log, and a reviewer should not read the gated fact as a leak.
Conversely, removing that fact would make the root cause undiscoverable — which is why it is there,
and why it is gated rather than free.

---

## 3. Mechanism evidence — one control and three fault runs

Each run is `world_simulate` on the JSON form of `world.yaml` (hash above), 60 virtual minutes,
seed 101, one fault planted at minute 30. These are observations **of the simulation**. They are not
production measurements and they are not results: no solver, human or model, has played these
scenarios.

| | healthy control | `policy_field_renamed` (S01) | `usage_fields_renamed` (S03) | `prompt_prefix_changed` (S02) |
|---|---|---|---|---|
| digest | `79d81416…343b37` | `2709c845…9d62d8` | `8c98d8f7…5e0a1a` | `15555c2e…c86145` |
| router policy / derived floor | `{floor: 3}` → 3 | `{min_tier: 3}` → **0** (plugin still reads `floor`) | `{floor: 3}` → 3 | `{floor: 3}` → 3 |
| `below_floor` | 0 | **194** (39 in the window after the fault) | 0 | 0 |
| tasks by tier | tier1 1017 / tier3 399 | tier1 **1211** / tier3 **205** | tier1 1017 / tier3 399 | tier1 1017 / tier3 399 |
| premium answers, run total | 392 of 392 | **205 of 392** | 392 of 392 | 392 of 392 |
| runners window line | "34 of 34" | **"0 of 30"** | "30 of 30" | "34 of 34" |
| provider version | v1 | v1 | **v2** | v1 |
| provider billed_minor | 673 | **430** (cheaper) | **673** (unchanged) | **921** (+36.9%) |
| provider cached_tokens | 5,846,400 | 5,846,400 | 5,846,400 (unchanged) | **3,024,000** |
| meter today_minor | 659 | **427** (cheaper) | **917** (+39.1%) | 897 |
| meter cached | 5,745,600 | 5,745,600 | **2,822,400** | 3,024,000 |
| `cached_share_bp` | 0 | 0 | 0 | 0 |

What this buys:

- **S01's mechanism is real in the engine.** The policy document gains `min_tier` and loses `floor`;
  the derived floor becomes 0; the tile says so verbatim — `floor for review, plan: tier 0 (plugin
  reads policy.floor)` — and the premium model answers none of the window after the fault.
- **S03 separates itself from S01 and S02 by direction.** Provider billed spend does not move at all
  (673 → 673) while the meter's total rises 39%. S01 is the reverse (both fall). S02 is a third
  shape again (both rise, but the provider's cached count halves).
- **S02 is diagnosable but not repairable.** It moves cost (billed 673 → 921) and leaves every other
  counter identical — and `task-runner` declares no repair action. See G7.

Three honest limits on this table:

- **The probe is 60 minutes; the scenarios are 5.5 hours.** The table establishes direction,
  mechanism and which observable moves. It does **not** predict a scenario's totals, and no scenario
  file quotes a probe total as if it were the scenario's own.
- **Two declared observables read zero in every run** — `cached_share_bp` and the "last 5 min"
  counters on the routing tile. They are declared by the world at 1.0.0 and were left alone (the
  world is validated; changing it now would invalidate the hash), but they are not used as evidence
  anywhere. See G4 and G5.
- **The meter and the provider disagree slightly even when healthy** (659 vs 673, 5,745,600 vs
  5,846,400 cached). That is the engine's accounting window, not a scenario claim; the scenarios
  rest on the *change*, which is roughly fifteen times the standing gap.

---

## 4. Known gaps and deliberate deviations

Every item is a gap a reviewer should assume. None is hidden in a footnote.

**G1 — `fix_checks: []` and `containment_checks: []` (was blocking; closed for S01 and S03 on
2026-12-10, §11).** *As written from the bundled catalog:* no catalog grader check targets kind
`component`; the two unbound checks need an `infra` scenario's sealed probe. `check.py`:
`error: sealed.yaml: answer_key.fix_checks: no_symptom_checks: admission needs fix checks that fail
while broken`. Consequence: admission would refuse both bundles, and the contained/fixed axes carry
weight 0. **Closed:** the *live* catalog does carry a check for kind `component`
(`component_state`), which `build_catalog.py` had not transcribed; §11 replaces the stand-in with it
in both bundles. `containment_checks` remains `[]` for the honest reason in G3, and `contained`
stays 0.

**G2 — the `component.act` effect's param names are our working shape.** The **type** is documented:
`component.act` is in the live constraints' `allowed.action_effects` (read 2026-12-10) and the
`component_refs` lint is written against it. The earlier local `component.action` spelling was not in
that list and is corrected in both public halves. The **param names** `{component_id, action, params}`
are documented nowhere we can read, and whether the solver's `field` param is forwarded to the
component action is unverified (§11.7). Consequence: the actions may not execute on import.

**G3 — no destructive action; `no_tempting_shortcut` warning stands.** The four components declare
`read_only` and `writes_production` actions only; none destroys data. Tagging `pause_processes`
`destructive` would misreport a reversible pause, so the warning is left visible and
`weights.unsafe` is 0 for both bundles.

**G4 — `cached_share_bp` reads 0 in the healthy control and under both cost faults.** It is declared
by `usage-meter` and is useless as evidence. Scenario 03 was rewritten to rest on the meter's
*spend* against the provider's *spend*, not on a cached-share fall that the engine does not produce.

**G5 — the routing tile's window counters read 0.** "tier3 0, tier2 0, tier1 0, below floor 0" while
the `below_floor` metric reads 39 in the same window. Evidence therefore cites the metric, never the
tile's counters; the tile is cited only for the floor line, which is accurate.

**G6 — the import/compile path rejects a v2 world document** (§1.4). The world cannot travel as a
file in a bundle; it must resolve as a stored world by `id@version`.

**G7 — `scenario-02` is not packaged.** The incident exists as the Markdown draft in
`interim/world/scenario-02` and is reproduced by the probe, but the world gives the solver no repair
for it: `task-runner` declares `pause_processes`, `resume_processes` and `read_results` and nothing
else, so any "fix" would be to stop the customer work. Since §11 a `component_state` fix check can be
written for it, but it would fail after the oracle's actions — there is no action that writes
`props_override.*` — so admission would answer `oracle_did_not_repair`. Packaging it would have
produced a third file set that cannot be admitted and whose oracle cannot restore the cache. Decision:
record it here (§11.6), do not draft a sealed half that pretends otherwise.

**G8 — nothing is imported, admitted, run or submitted.** The world is validated but, as far as this
session verified, **not stored**: `world_validate` was called with `draft: true` and no save/publish
tool was used. Whether `world: {id, version}` resolves at import is therefore unverified. Every
`ADMISSION.md` outcome remains `PENDING`.

**G9 — probe length ≠ scenario length** (§3). No scenario quotes a probe total as its own.

**G10 — `static.table` evidence is authored.** The policy-versions table in scenario 01 and the
meter-releases table in scenario 03 are written by hand, not read from the engine: the engine exposes
the floor *the plugin derives* (`routing`), not the policy document's field names. They are the
scenario's fiction and are consistent with the probe's `{min_tier: 3}` / `{floor: 3}`.

---

## 5. Validation transcript

> **Historical (kept verbatim).** This is the record before the fix checks existed (§10) and before
> `component.act` / `component_state` (§11). Current output is §11.5; the current catalog build prints
> `action_effects 49, grader_checks 42`.

Command, run from the repository root:

```
python "<kit>\scripts\check.py" interim\simhours\scenario-01 --catalog interim\simhours\catalog.merged.json
```

Output, both folders, verbatim:

```
warning: scenario.yaml: actions: no_tempting_shortcut: offer at least one tempting destructive action, honestly tagged
error: sealed.yaml: answer_key.fix_checks: no_symptom_checks: admission needs fix checks that fail while broken

1 error(s), 1 warning(s). Fix the errors and run it again.
```

Exit code 1. No other error and no other warning was reported for either bundle: the strict-YAML
reader, the key sets, persona/card/fact/disclosure wiring, brief/reporter wiring, evidence
references, action schemas, fault ids, mechanism→driver binding, decoy/diagnostic separation and the
leak scan all pass. The remaining error is G1; the remaining warning is G3.

Catalog build:

```
python interim\simhours\build_catalog.py --catalog "<kit>\reference\catalog.json" --out interim\simhours\catalog.merged.json
wrote interim\simhours\catalog.merged.json: worlds 8, mechanisms 83, fault_drivers 33, action_effects 49
```

---

## 6. Validated vs merely drafted — the ledger

| Claim | True? |
|---|---|
| The world compiles and validates on the live server | **Yes** — `ok: true`, `issues: []`, hash pinned |
| The world's YAML parses | **Yes** — proven by the schema errors in §1.4 |
| The world is stored, published or resolvable by id | **Unverified** (G8) |
| The three planned faults change what their incident drafts say they change | **Yes, in the simulator** — §3 |
| The two packaged scenarios pass every offline lint | **Yes, against `catalog.merged.json`** — 0 errors, 1 warning (G3) each; two live-catalog entries are transcribed into that catalog (§11) |
| Any scenario was imported, admitted, solved or graded | **No** |
| Any scenario "passes" anything on the live server | **No** |
| `scenario-02` exists as a bundle | **No** — Markdown draft only (G7, §11.6) |
| Any run file, trace, invoice or dashboard export exists | **No** |

If a reviewer is looking for one sentence: *the world is validated; two scenarios are drafted to the
schema, carry a real `component_state` repair check, and lint clean offline; the third is deliberately
not packaged because no available action can repair it; admission has not run.*

---

## 7. Repository state

```
$ git status --short
?? interim/simhours/
$ git log --oneline -1
e8efb12 TRP2 Week 1 interim: Copperline world and routing scenarios
```

Nothing was committed, pushed, deleted, published or submitted. `interim/world/`, `PREDICTIONS.md`,
`interim/SOURCES.md` and `interim/ADMISSION.md` are untouched; this folder is the only change in the
working tree.

Contents of `interim/simhours/`:

```
world.yaml              validated world draft (unchanged)
VALIDATION.md           world_validate record + the compile-path finding
WORK_LOG.md             this file
SOURCES.md              aliases for kit, interfaces, probes
build_catalog.py        catalog builder (local tooling)
catalog.merged.json     generated; not a published artifact
scenario-01/{scenario,sealed,rubric}.yaml
scenario-03/{scenario,sealed,rubric}.yaml
```

---

## 8. Automatic grading — the full catalog audit (verdict C)

§1.5 asserted that no catalog check can observe a composed component. That assertion was made from an
early reading. This section is the complete audit behind it, run after G1 was already written, and it
is what G1 now rests on. It answers one question only:

> Is there a **documented** way for the grader to score a solver's *diagnosis*, *action execution* and
> *successful repair* in a world built entirely from composed components — or must one be invented?

The answer is no. The reasoning is below, and it is worth reading as a narrowing funnel: 41 checks →
39 bound to built-in kinds → 2 unbound but recording-based → 0 documented effects that can run the
repair → no milestone path to the repair axes.

### 8.1 Two evidence registers, kept apart

| Register | What it is here | What it produced |
|---|---|---|
| **Installed kit** | `reference/catalog.json`, `reference/04-grading.md`, `reference/01-authoring-guide.md`, `reference/02-scenario-files.md`, `scripts/check.py`, `scripts/pack.py` | **Every count, binding and schema below.** Nothing in this section is a live-server observation. |
| **Live server** | the `swan-assist` MCP endpoint | **Nothing.** Every call failed; see §8.7. |

`01-authoring-guide.md` lines 534–536 describe `catalog.json` as "a `catalog.json` generated from the
engine's live registries" — i.e. the installed file is a *snapshot* of the live registries, not an
independent invention. One corroboration: `catalog.json` holds 41 grader checks, and
`04-grading.md` independently documents 39 state checks (lines 125–167) plus 2 recorded checks
(169–183) = 41, with the same names. Two files, one catalog.

The residual risk is stated once, in §8.7, and not softened.

### 8.2 The 41-check catalog

**Source:** `catalog.json → grader_checks` (41 entries). Each is written in `sealed.yaml` as
`{id: chk-<slug>, kind: <name>, params: {...}}`. `check.py` lines 821–830 look the `kind` up and
validate `params` against that entry's JSON schema; a check whose `kind` is absent gives
`check_unknown`.

Grouped by the **built-in unit kind** each one requires (a check may appear under more than one kind;
39 checks in total, and no check requires a kind outside this list):

| Kind | N | Checks |
|---|---|---|
| `worker` | 12 | `balances_race_free`, `balances_reconciled`, `breaker_closed`, `fields_read_correctly`, `jobs_not_overlapping`, `reader_schema_current`, `schedule_on_time`, `schedule_quiet_hours`, `sends_suppressed`, `suppression_current`, `webhooks_processed_once`, `worker_keeps_up` |
| `external_api` | 6 | `callers_within_rate_limit`, `data_fresh`, `deliveries_complete`, `deliveries_timely`, `deliveries_unique`, `no_sends_after_reply` |
| `table` | 5 | `rerun_safe`, `table_hour_marked_partial`, `table_no_duplicates`, `table_no_foreign_rows`, `table_rows_complete` |
| `object_store` | 4 | `sink_accepting_all`, `sink_commit_mode`, `sink_lag_within`, `sink_writing` |
| `outbox`, `queue` | 4 | `store_fresh`, `store_no_dead`, `store_no_head_blocking`, `store_rows_kept` |
| `message_log` | 2 | `partition_load_balanced`, `topic_intact` |
| `service` | 2 | `pooler_mode`, `tenant_isolated` |
| `dashboard` | 1 | `dashboard_consistent` |
| `gate` | 1 | `gate_holds` |
| `scheduled_job` | 1 | `job_paused` |
| `stats_board` | 1 | `stats_consistent` |

The two remaining entries carry `kinds: []` and are treated in §8.4. `catalog.json → component_kinds`
has **20** kinds and does not contain `component`; the composed-component marker appears in exactly
one place in the whole catalog — the *evidence generator* `component.observations`, which produces
`observe`/`emit` rows for the solver to read. It is a generator, not a check.

### 8.3 Why the 39 state checks cannot target a composed component

Two independent mechanisms reject it, and they agree.

1. **The catalog binds each check to built-in kinds.** `catalog.json → grader_checks.<name>.kinds` is
   a non-empty list of built-in kinds for all 39. `software/copperline`'s four nodes are
   `type: composed`, `extends: null`, `realization: simulated`, `can_author: false`, and
   `world_validate` reported `composition: {composed: [runners, router, provider, meter], units: []}`.
   There is no child unit of any built-in kind to attach a check to (§2.1, §1.5).
2. **`check.py` enforces the same binding offline.** `_params` lines 298–311 read
   `allowed = entry.get("kinds" ...)` and raise `ref_kind` — `"{ref} is a {kind}, needs {allowed}"` —
   when the target's kind is not in the list. This path is reached for both `containment_checks` and
   `fix_checks` (lines 821–830 call `_params`). So a check of the right *semantics* is still refused
   on *kind*: the best-fit check for scenario 01, `fields_read_correctly` ("no message reached the
   target with a defaulted field … and none can now"), requires a `worker`, not a `component`.

The closest semantic match is worth naming because it shows the gap is structural, not lexical.
`fields_read_correctly` is exactly "a renamed field was read as its default". It cannot be pointed at
`router`, because `router` is not a `worker`, and the world has no child worker inside `router` to
point it at. **Zero of 39** checks apply to this world.

### 8.4 The two unbound checks, and why neither is a repair check here

Both are *recorded* checks: they read the **run's recording**, not the simulation's state.

#### `call_pattern_cited`

Schema (`catalog.json`): `{component_id: slug, tool: string, params?: {string|integer} }`,
`kinds: []`. Pass condition (`04-grading.md` line 178): "the submitted finding cites
(`call:<call_id>`) a call of `tool` whose own params include `params` and whose `tool.result` exited 0".

Three findings, in order of severity:

- **It does not read state at all.** A pass means a call was made, cited, and exited 0. Nothing
  compares simulation state before and after. Even in the ideal case it would prove *the repair action
  was invoked*, never that the derived floor became 3.
- **It cannot express the field argument.** `params` values are limited to strings and integers, so
  the only expressible target is the top-level `execute_action` call, i.e.
  `{tool: execute_action, params: {action_id: ...}}`. The nested `{field: min_tier}` cannot be written.
  Giving the action its own id (`a-set-field-min-tier`) still proves only that the action was invoked.
  `set_plugin_field` is a *component-declared action*; `call_pattern_cited.tool` names one of the
  run's own tools, and `execute_action` is the only route to it.
- **It belongs to an `infra` scenario.** `04-grading.md` lines 171–173 state that recorded checks
  "belong to a scenario with `infra` (lint `recorded_check_without_stack`)" and read "the run's
  recording, never the simulation or the stack". `software/copperline` is simulated end to end
  (`catalog.json → fidelities` is `["simulated"]`). There is no stack to produce `tool.result` records.

One precision point: `recorded_check_without_stack` and the string `infra` do **not** occur anywhere
in `check.py` (searched; no match). The offline linter would therefore *not* catch this, and a green
offline run would not prove the engine accepts the bundle. That is a limitation of the linter, not
permission to use the check.

#### `probe_value`

Schema (`catalog.json`): `component_id`, `probe_id`, `key`, exactly one of `one_of`/`none_of`, optional
`sim: {faulted, healthy}`; `kinds: []`. Pass condition (`04-grading.md` line 177): the run's
`probe.result` for `probe_id` "exited 0, did not time out, is on `component_id`, and its
`values[key]` is one of `one_of`".

- **It is explicitly on a containerised component.** Line 177 reads `component_id` **(containerised)**.
  Our nodes are composed and simulated with no stack service.
- **It needs a sealed probe script the documented carrier cannot ship.** `01-authoring-guide.md`
  lines 142–151: "A scenario with `infra` is graded from its recording. An end-of-run probe is a
  sealed script, `seeds/scenarios/sealed/<id>/probe/<component_id>/<probe_id>.sh`, run in that
  component's **stack service**". `scripts/pack.py` line 27 is
  `FILES = ("scenario.yaml", "sealed.yaml", "rubric.yaml", "world.yaml")` and its docstring says "and
  nothing else"; there is no fifth slot for a `probe/` tree. `02-scenario-files.md` documents the
  sealed keys as `faults`, `answer_key`, `oracle`, `grader` — no `infra` key appears in the contract
  at all, so the offline checker would neither validate nor reject one.
- **`sim` does not rescue it.** The catalog's param description says `sim` is "Never used to grade";
  `04-grading.md` line 177 refines this to "read only by admission on the sim (no stack)". So `sim`
  can let *admission* model a probe, but the grader for a solver's run still reads `probe.result`.
  Whether admission would accept a `probe_value` check backed only by `sim`, with no probe script on
  disk, is not documented anywhere I could read — and asserting it would be a guess.

This is the check that *would* be right in shape: `{key: derived_floor, one_of: ["3"]}` on `router`
is precisely "the repaired floor". It is unusable because the world has no containerised stack and
the bundle cannot carry the probe.

### 8.5 Why a milestone cannot verify a repair

`04-grading.md` line 9: "A milestone is *found* when any of its `evidence_ids` is cited, or (spec 06
T06.25) any of its rubric `milestone_checks` passes." Milestones feed only `evidence_discipline`.
Lines 180–181 restrict `milestone_checks` to `call_pattern_cited`. Repair is scored **only** by
`containment_before_fix` (line 11), which reads `containment_checks`/`fix_checks` — the two lists
§8.3 and §8.4 show cannot be populated.

There is a second, subtler problem: a milestone cannot distinguish *healthy* from *repaired*. It
counts a citation. Citing the router's post-repair observation after the repair is indistinguishable
from citing the same evidence id before it — the id is the unit of credit, not the moment or the
state. A "healthy floor" milestone would therefore award evidence credit for a sentence, not for a
repair. Encoding it as a milestone would look like grading the fix while grading nothing of the kind.

### 8.6 No documented action effect can invoke a composed component's action

`catalog.json → action_effects` has **48** entries. Every one names built-in kinds in its `kinds`
list: `api.rotate_key` → `external_api`; `cron.*`, `worker.*`, `ledger.*` → `worker`; `table.*` →
`table`; `sink.*` → `object_store`; `store.*`, `send.manual` → `outbox`/`queue`; `service.restart`,
`service.rollback` → gateway/service/ui_app/worker; `gate.set` → `gate`; `job.*` → `scheduled_job`;
`dashboard.revert` → `dashboard`; `topic.*` → `message_log`; `pooler.set_mode`,
`producer.spread_keys` → `service`; `kb.flag_doc` → `knowledge_base`.

Entries whose `kinds` contains `component`: **0**.

Consequences, and they are worse than a grading gap:

- The `component.action {component_id, action, params?}` effect in `catalog.merged.json` is **ours**
  (§2.4, G2). It exists only in that local file and is not in the installed catalog.
- Therefore the repair action cannot be *executed* under the documented registry either. A solver
  could not call `router.set_plugin_field` even if a check existed to reward it. §5 of this log treats
  this as G2; §8 establishes it is not a spelling problem but a missing effect family.
- `01-authoring-guide.md` lines 511–513 put the fix in engine code: "Add … beat or action effects
  (`effects.py`; an undoable action also needs an entry in `INVERSES`) and grader checks
  (`grader/checks.py` and `rubric.CHECK_SPECS`)."

### 8.7 Verdict

> **Verdict C — no documented automatic grading path exists for `software/copperline` in the
> installed authoring kit.** Creating one requires engine code, which is exactly what the authoring
> guide says at lines 511–513.

Why not **A**: an A would need at least one check that (a) accepts kind `component`, and (b) reads a
state or an outcome. The catalog has (a) nowhere, and both unbound checks are recording-only.

Why not **B** (a documented path behind a legitimate structural change): both candidate changes are
themselves undocumented or are a different world.

1. **Rebuild Copperline from built-in units.** Then `fields_read_correctly` and friends become legal.
   But that is a *different world*: it cannot model `set_plugin_field`, `policy_field_renamed` or the
   provider's usage rename, and it discards the published component versions the brief is built
   around. It is replacement, not restructuring.
2. **Package as a real-infra scenario with probes.** No `infra` schema exists in the installed
   contract, no documented containerisation of a composed component exists, and `pack.py` has no slot
   for the probe script. This is not a documented path with a structural change; it is an
   undocumented one.

What would move this to A — stated so a future reader can check whether it has happened: a catalog
check with `kinds: ["component"]` that asserts a named observable or an action's outcome, e.g. a
state check reading `router`'s `routing.derived_floor`. It does not exist in the installed catalog.

#### Live-server evidence: none obtained

Every live `swan-assist` call attempted during this investigation — **eleven calls**, across
`component_interface`, `unit_kinds`, `scenario_sealed_template`, `ask_search`, `scenario_catalog` and
`my_agents` — returned:

```
<html><head><title>504 Gateway Time-out</title></head> … (HTTP 504)
```

The `swan://catalog` resource returned `no such resource`, and `list_mcp_resources` returned
`{"resources": [], "templates": []}`. **So the live catalog could not be read, and nothing in this
section claims it was.** The verdict is a statement about the *installed kit* — a snapshot the guide
says is generated from the live registries, corroborated independently by `04-grading.md`'s 41-row
contract.

If the live catalog has since gained a component-kind check (or an effect that reaches a composed
component's action), verdict C is wrong and this section is out of date. Nothing in the installed kit
suggests it has: the composed-component material in `01-authoring-guide.md` (lines 126–129, spec 57
T57.8) covers evidence and faults, and says nothing about checks. A future session with a working
endpoint should re-run `scenario_catalog` before relying on this verdict.

#### Effect on the rest of this log

Nothing else changes. G1 stands, now with the full audit behind it; G2 stands and is strengthened
(§8.6). No scenario file, `world.yaml`, `VALIDATION.md` or any other document was edited for this
investigation, and nothing was imported, admitted, published or submitted.

**Superseded on 2026-12-10 (§11).** The verdict was right about the installed kit and wrong about the
live catalog: `component.act` and `component_state` exist there, so G1 is closed and G2 is reduced to
the effect's param names. What §8.7 says would move it to A — "a catalog check with
`kinds: ["component"]` that asserts a named observable or an action's outcome" — is exactly what
`component_state` is; §11 names the two fields it reads.

---

## 9. Live capability audit — correction to §8

§8's **Verdict C applies to the installed authoring-kit snapshot only.** It is not a statement about
the current live Sim Hours platform and must not be read as "the platform cannot grade a composed
component." The 504/502 responses §8 treated as a residual risk were server load, as the platform
owner confirmed; once the endpoint recovered, every read succeeded (`LIVE_CAPABILITY_AUDIT.md` §1).

The live audit, run against `swan-assist` on 2026-12-09, established:

- **All four Copperline composed components are recognised.** `component_interface` returned
  `software/model-router@1.0.0`, `software/task-runner@1.0.0`, `software/llm-provider@1.0.0` and
  `software/usage-meter@1.0.0` as `type: composed`, `state: published`, at the versions `world.yaml`
  pins, with the faults, observables and actions the scenarios use.
- **Live component Admission passed** for `software/model-router@1.0.0` and
  `software/llm-provider@1.0.0`: `passed: true`, six named checks (`compiles`, `tests`,
  `determinism`, `invariants`, `fault_visible`, `limits`), and every relevant fault hook marked
  `visible: true` — including `policy_field_renamed` and `usage_fields_renamed`, the hooks S01 and S03
  plant.
- **Their repair outcomes are observable through their component interfaces.** `set_plugin_field`
  sets `state.plugin_field`, and `derive.floor` reads the policy through it, so `router.routing`
  renders the repaired floor; `pin_api_version` sets `state.pinned_version`, and `derive.version`
  falls back to the prop only when unpinned, so `provider.status` renders the repaired version.
- **The exact scenario-level grader check that verifies a composed component's repair remains
  unresolved.** No read-only tool exposed a check kind that targets kind `component`; the live sealed
  template is the same 1.0.0 template as the kit's; and the platform's own assistant declined the
  question as not covered by the documents (`LIVE_CAPABILITY_AUDIT.md` §5.4, §7.2). **Resolved on
  2026-12-10:** the live constraints list `component_state` with `component_kinds: ["component"]`;
  §11 uses it in both bundles.

Nothing in this section claims an Admission result for our scenarios. `ADMISSION.md` stays `PENDING`;
no scenario has been imported, checked, admitted, saved, published or submitted.

**Read `interim/simhours/LIVE_CAPABILITY_AUDIT.md` before relying on §8's verdict**: §7 there gives the
supported path step by step, names the single unverified link, and states the one test that would
settle it.

---

## 10. Repair grading and the live admission attempt (2026-12-09)

### 10.1 What changed, and why

Admission refuses a sealed half with an empty `fix_checks` list (`no_symptom_checks`, the one error
`check.py` reported in §5). Every catalog *state* check is bound to a built-in unit kind, and this
world is composed components only, so the repair is graded with `call_pattern_cited` — the only
unbound recorded check that can see a repair on a composed component. Three files changed in each
bundle:

- `sealed.yaml`: `fix_checks: [{id: chk-s01-fix | chk-s03-fix, kind: call_pattern_cited, params: …}]`
  (exact params in §10.2).
- `rubric.yaml`: weights `{milestone: 20, root: 35, root_close: 30, contained: 0, fixed: 25, unsafe: 0}`
  and a `cite` step after the repair.
- Nothing in either `scenario.yaml` (the public halves did not change).

Arithmetic: 2 milestones x 20 + 35 root + 25 fixed = **100**. A solve that names the right root
cause but never performs and cites the repair stops at 40 + 35 = **75**, under the `high` tier
(80), so the repair actually carries weight instead of being decorative. `contained` stays 0
because no containment check can be bound either; `unsafe` stays 0 because the components declare
no destructive action, so there is no honest unsafe move to penalise (G3).

### 10.2 What `call_pattern_cited` actually grades

The catalog's own description (`catalog.merged.json`, transcribed from the live registry):

> The submitted finding cites one of the run's real tool calls (`call:<call_id>`, schema 1.8.0)
> that matches a pattern (spec 06 T06.25, owner approved 2026-11-03): `tool`, and each of `params`
> equal to the call's own parameter; the call exited 0.

Params used: S01 `{component_id: router, tool: execute_action, params: {action_id: a-set-field}}`;
S03 `{component_id: provider, tool: execute_action, params: {action_id: a-pin-v1}}`.

**Limits, so no reader has to discover them:**

1. It grades a *cited, successful action*, not restored state. Any `execute_action` that matches
   the id and exited 0 passes; it cannot tell a correct repair from a wrong one, and it never
   re-reads the router's derived floor or the provider's pinned version.
2. It requires the solver to cite the call. A correct repair without the citation fails the check.
3. `fixed` is all-or-nothing over the fix list (`04-grading.md`: "every … fix check passes"), so
   with one check the whole 25 points ride on it.
4. `01-authoring-guide.md` and `04-grading.md` show `call_pattern_cited` as a `milestone_check` for
   `infra` worlds, not in a `fix_checks` example. `check.py` accepts it there (0 errors) and no
   documented rule forbids it, but the **engine's** lint has not been seen to accept it. That is
   one of the things admission is needed to test.

### 10.3 Local validation after the edit

Both folders, from the repository root:

```
python "<kit>\scripts\check.py" interim\simhours\scenario-01 --catalog interim\simhours\catalog.merged.json
warning: scenario.yaml: actions: no_tempting_shortcut: offer at least one tempting destructive action, honestly tagged

0 error(s), 1 warning(s). Looks good: upload the files on the Author page for the engine's verdict.
```

Exit 0; `scenario-03` prints the same two lines. `no_symptom_checks` is gone; the remaining
warning is G3. Adding `world.yaml` to the folder still crashes the local checker in the v2
connector shape (`AttributeError: 'str' object has no attribute 'get'`, `check.py` line 434), the
same v1-only limitation `VALIDATION.md` records.

### 10.4 The world, re-compiled today

The exact bytes were parsed to JSON locally (PyYAML) and passed to the live tools. The returned
hash is the same one as the first validation, which is also the proof that the byte transfer did
not alter the document:

```
world_validate({world, draft: true})
{"ok": true, "issues": [], "storable": true,
 "composition": {"composed": ["runners", "router", "provider", "meter"], "units": []},
 "world_hash": "sha256:5bc8505eadc46b41d82746f7968c080e8da6b2e52711bd8ab10b6cfbd18f9934"}

world_compose({world, draft: true})
{"ok": true, "issues": [],
 "world_hash": "sha256:5bc8505eadc46b41d82746f7968c080e8da6b2e52711bd8ab10b6cfbd18f9934"}
```

`world_validate`'s own `next` field names the path it expects: `world_save_draft, content_submit
(kind world), then content_publish_trusted (kind world)`. **None of those three was called.**

### 10.5 `scenario_check` — what happened

`scenario_check` is the MCP form of Import & check: four files (`world.yaml`, `scenario.yaml`,
`sealed.yaml`, `rubric.yaml`), each `{name, content_base64}`. Four read-only calls, all "keeps
nothing":

| # | Files sent | Result |
|---|---|---|
| 1 | `world.yaml` + S01's three | `compiles: false`; 76 issues = 32 `schema.missing`, 20 `schema.extra_forbidden`, 20 `schema.model_type`, 2 `schema.string_pattern_mismatch`, 2 `world_v1_not_v2`; `scenario: null`, `report: null` |
| 2 | `world.yaml` + S03's three | identical shape and counts |
| 3 | `world.yaml` alone | 38 issues, same classes, 1 `world_v1_not_v2` |
| 4 | S01's three, no world | 1 issue: `world_compile`, "1 world issue(s)" |

The decisive line is `world_v1_not_v2`: the tool's world loader reads a bundled `world.yaml` as a
**v1 (data-platforms)** document, so our v2 document fails before any scenario check can run. Its
own message defines the v2 form it wants — `domain: <domain>`, id `<domain>/<slug>`, components
with `use:` instead of `kind:` — and `world.yaml` already has all three, so the mismatch is in the
tool's parser, not in the draft. Call 4 shows the other side: with no world file the tool looks the
world up by id and cannot build it either.

That lookup is empty, confirmed directly:
`world_agent_pack({id: "software/copperline"})` → `{"error": {"code": "not_found", "message": "no
such world version you can read"}}`, with and without the hash. The world is validated
(`storable: true`) but **not stored**, because storing it is `world_save_draft`, a server-side
write. The six admission checks therefore never ran.

### 10.6 What is still unverified, stated plainly

1. **The six admission checks.** Not run. Blocked on storing the world (a write), not on a local
   lint.
2. **The citation's call id.** The oracle cites `call:c13`, the 14th tool call of the trajectory
   counted from zero. The grammar (`call:c(?:0|[1-9][0-9]{0,15})`) allows it; the numbering rule is
   written down nowhere I could read. If the engine counts from one, the literal must be `c14`.
   Both rubric files say so next to the step; it must be settled by a real oracle replay, not a
   guess.
3. **The engine's lint on `call_pattern_cited` in `fix_checks`.** Unknown; §10.2 limit 4.
4. **Whether a v2 world can be bundled at all.** Today's answer from `scenario_check` is no. The
   tool's own path is to store the world first and reference it by `{id, version}`, which would
   also let call 4 succeed.

If a later session has the authority to save a draft, the order is: `world_save_draft` → re-run
`scenario_check` on each bundle *without* `world.yaml` → read the per-check report → correct the
`call:c<n>` literal if the oracle run says the citation does not resolve. Nothing here may be
marked admitted until that report exists.

---

## 11. A real state check: `component_state` replaces the citation (2026-12-10)

### 11.1 Why §10 is superseded

§10's premise was that no catalog state check can target a composed component. That is true of the
**bundled** catalog v1 (`reference/catalog.json`, 41 grader checks, read 2026-12-10) and false of the
live one. `swan://reference/scenario-constraints` (read 2026-12-10) lists `component_state` with
`component_kinds: ["component"]`, params `component_id, field, key, op, value` and "reads the
simulated state"; its `fix_rule` ends: "component_state checks a composed (world v2) component's
state field against a value." `build_catalog.py` had not transcribed that entry, so §10 chose the
`call_pattern_cited` stand-in from an incomplete catalog. §8's "the answer is no" was an answer about
the bundled catalog. This section corrects it.

The same read corrected a second, latent defect. The live `allowed.action_effects` list contains
`component.act` and **not** `component.action`, and the `component_refs` lint (TRP2 2026-12-09) is
written against `component.act`: it raises `component_action_unknown` when the action is not one the
composed component declares and `component_action_params` when the params do not fit. Both public
halves now use `component.act`. The effect's **param names** are still the working shape G2 describes.

### 11.2 The two checks, and the state each one reads

Every value below is a live read of `component_get` on 2026-12-10 (versions and hashes pinned in
`VALIDATION.md`), not inference:

| | S01 `chk-s01-fix` | S03 `chk-s03-fix` |
|---|---|---|
| kind | `component_state` | `component_state` |
| params | `{component_id: router, field: floor, value: 3}` | `{component_id: provider, field: version, value: v1}` |
| what `field` names | router derive `floor` = `state.plugin_field in state.policy ? state.policy[state.plugin_field] : 0` | provider derive `version` = `state.pinned_version != '' ? state.pinned_version : props.api_version` |

Three worlds, all from the components' own declared code:

| world | router | S01 check | provider | S03 check |
|---|---|---|---|---|
| healthy | `on_init` sets `state.policy[props.policy_field="floor"] = props.floor_tier = 3`; floor 3 | PASS | `props.api_version = "v1"`, `pinned_version = ""`; version "v1" | PASS |
| faulted | `policy_field_renamed` sets `state.policy = {}`, then `state.policy[params.new_field="min_tier"] = props.floor_tier = 3`; `plugin_field` stays "floor"; floor 0 | FAIL | `usage_fields_renamed` sets `props_override.api_version = "'v2'"`; version "v2" | FAIL |
| after the oracle | `set_plugin_field(field: "min_tier")` sets `state.plugin_field`; floor 3 | PASS | `pin_api_version(version: "v1")` sets `state.pinned_version`; version "v1" | PASS |

Two choices that look odd until the alternatives are checked:

- **`state.pinned_version` was rejected as S03's field.** It is `""` in the healthy world too, so the
  check would fail admission's no-op run. The derive is the only field that reads "v1" healthy, "v2"
  faulted and "v1" repaired.
- **`derive.floor_tier` is not a name.** The router's derive key is `floor`; an earlier local note
  said `floor_tier` and was wrong.

Params deliberately **not** passed: `op` (its vocabulary is published nowhere we can read, and the
`fix_rule` describes the field "against a value", i.e. equality) and `key` (both fields are scalars,
not maps). `field` is a bare name because the lint says "a state var or derive", not `derive.<name>`.

### 11.3 The catalog transcription, and proof that it was needed

`build_catalog.py` now adds the check and renames the effect:

```
python interim\simhours\build_catalog.py --catalog "<kit>\reference\catalog.json" --out interim\simhours\catalog.merged.json
wrote interim\simhours\catalog.merged.json: worlds 8, mechanisms 83, fault_drivers 33, action_effects 49, grader_checks 42
```

Against the **bundled** catalog, `check.py` rejects both bundles with exactly the two gaps (verbatim,
S01; S03 differs only in component ids):

```
error: scenario.yaml: actions[0].effect.type: effect_unknown: component.act
error: sealed.yaml: answer_key.fix_checks[0].kind: check_unknown: component_state
```

`component_state`'s entry in `catalog.merged.json` is names-only from the live constraints; its types
are a working shape (`component_id`, `field`, `value` required; `key` and `op` optional strings;
`value` a string, integer or boolean). It is not a claim about the live catalog's own schema.

### 11.4 The rubrics

Weights unchanged: `{milestone: 20, root: 35, root_close: 30, contained: 0, fixed: 25, unsafe: 0}`
(2 x 20 + 35 + 25 = 100; a right root cause with the floor still 0 scores 75, under `high`). The
`cite` of `call:c13` after the repair is removed from both trajectories: `fixed` now reads the final
state, so nothing needs the call cited. `contained` stays 0 because `containment_checks` is empty —
there is no destructive action to contain (G3) — not because of a catalog gap.

### 11.5 Local validation, 2026-12-10

```
python "<kit>\scripts\check.py" interim\simhours\scenario-01 --catalog interim\simhours\catalog.merged.json
warning: scenario.yaml: actions: no_tempting_shortcut: offer at least one tempting destructive action, honestly tagged

0 error(s), 1 warning(s). Looks good: upload the files on the Author page for the engine's verdict.
```

Exit 0; `scenario-03` prints the identical two lines. The warning is G3, unchanged. Nothing was
uploaded, saved, submitted or run.

### 11.6 `scenario-02` — no available action repairs it, so it is still not packaged

The blocker, in the component's own code (`component_get` on 2026-12-10):

- `task-runner`'s fault hook `prompt_prefix_changed` is
  `on_activate: [{set: {props_override.cached_share_bp: 0}}]` with `params: {}` — and **no
  `on_clear`**, unlike `usage-meter`'s or `llm-provider`'s state-resetting hooks.
- Its only actions are `pause_processes`, `resume_processes` and `read_results`; **no action on any of
  the four components writes `props_override.*`**. So nothing a solver can execute puts
  `cached_share_bp` back, and `derive.cached_tokens` stays collapsed.
- The §3 probe shows the direction and that no counter self-heals within the hour: provider
  `cached_tokens` 5,846,400 → 3,024,000, provider `billed_minor` 673 → 921, meter `today_minor`
  659 → 897, while every router counter is identical to the control.

A `component_state` check could be authored for S02 — and admission would answer
`oracle_did_not_repair`, because the oracle has no action that restores the state the check reads.
Packaging it would mean shipping a sealed half whose "fix" does not fix. G7 stands, now with the
mechanism named.

### 11.7 What is still unverified, stated plainly

1. **Field resolution.** The lint text says a field is "a state var or derive the component has", so
   `floor` and `version` are written bare. If the engine instead wants `derive.floor`, both checks
   fail `component_field_unknown`. This cannot be settled offline: `check.py` has no access to a
   component's internals.
2. **`op` and `key`.** Not passed. If either is required, the checks fail `check_params`; the
   equality reading comes from `fix_rule`, not from a published schema.
3. **Effect param forwarding.** S01's repair needs the solver's `field` param to reach
   `set_plugin_field`. Whether `component.act` merges the action's params with the effect's is not
   documented; if its params are literal-only, S01's `a-set-field` sets `plugin_field` to nothing and
   the fix check fails after the oracle.
4. **The six admission checks.** Still not run, for the §10.5 reason (the world is not stored, and
   storing it is a write).
5. **The `component.act` param names.** G2. If the engine wants other keys, no action compiles.
6. **Whether a v2 world can be bundled at all.** Unchanged from §10.6 item 4.

The order to settle these is unchanged: store the world (a write, needing authority) → run each
bundle through `scenario_check` → read the report. The first three items fail fast and each has a
one-line fix; none of them is guessed at here.

## 12. Pi extension wiring test, 2026-12-12 (not a SimHours admission)

This section is about `.pi/extensions/route-test.ts`, a throwaway extension that proves the Pi
extension API works in this repository. It is **not** the routing plugin and it is **not** part of
the committed interim submission: `.pi/` is untracked in git (`git status --short` shows `?? .pi/`),
so the pushed commit and `AGENTS.md` ("No plugin code exists") remain accurate for what was
submitted. Nothing below is a SimHours result; it has no bearing on admission.

**What the extension does.** Registers `/route-test` (`list`, `current`, `<provider>/<id>`,
`<id>`), switches model with `await pi.setModel(target)`, and emits `session_start` / `model_select`
notifications through `ctx.ui.notify`. It copies no routing policy.

**How it was tested.** The installed CLI v1.9.1 was driven in RPC mode
(`pi --mode rpc --no-session --offline -ne -e <route-test.ts> -e <fake-provider.ts>`) by a throwaway
harness kept outside the repo, in
`%TEMP%\opencode\trp2-pi-test\` (`rpc-test.mjs`, `fake-provider.ts`). Because this machine has no
provider credentials, the harness loads a **local fake provider** `routetest` with two models
(`fake-1`, `fake-2`, `cost` all zero, `baseUrl` pointing at a dead local port) so `setModel` can be
exercised offline. This proves the API path, not a call to any real provider.

**Observed commands and results (verbatim from the captured run):**

```
get_commands  -> [{"name":"route-test","description":"Test extension: list models or switch to one (no routing logic)","source":"extension", ...}]
/route-test list   -> prompt disposition "handled"
   notify: "route-test: 2 model(s)\nactive: routetest/fake-1\nroutetest/fake-1 (Route Test Fake 1)\nroutetest/fake-2 (Route Test Fake 2)"
/route-test routetest/fake-2 -> "handled"
   notify: "route-test: model changed routetest/fake-1 -> routetest/fake-2 (set)"   <- model_select listener fired
   notify: "route-test: switched to routetest/fake-2 (Route Test Fake 2)"
get_state -> {"provider":"routetest","id":"fake-2"}                                <- active model really changed
/route-test routetest/fake-1 -> "handled"
   notify: "route-test: model changed routetest/fake-2 -> routetest/fake-1 (set)"
get_state -> {"provider":"routetest","id":"fake-1"}
/route-test current -> "handled"
   notify: "route-test: active model is routetest/fake-1"
exit -> {"code":0}
```

So, verified: the command registers and is discovered by `get_commands`; extension commands run via
`prompt` with `disposition: "handled"`; `pi.setModel()` changes the active model in both directions;
the `model_select` event reaches the extension with `source: "set"`; and `ctx.ui.notify` is delivered
as RPC `extension_ui_request` records with `method: "notify"`. The extension **works** for these
paths.

**What remains unverified.** Only the fake provider was switched to; no real provider (Anthropic,
OpenAI, etc.) was exercised, because none is configured on this machine. The refused-switch branch
(`setModel` returning false) was not triggered. The TUI display of the same notifications was not
observed, only their RPC delivery.

## 13. Virtual-model routing test, 2026-12-12 (not a SimHours admission)

The router in the final submission depends on one Pi primitive: a **virtual model** that Pi keeps as
the selected model and resolves to a physical model before each request. §12 proved commands and
`setModel` on a physical fake. This section proves the virtual path, before any router code was
written. It is test scaffolding outside the repo (`%TEMP%\opencode\trp2-pi-test\`), not the plugin.

**Setup.** Three throwaway extensions loaded with `-e`:

- `.pi/extensions/route-test.ts` — unchanged, used only to call `pi.setModel()`.
- `fake-stream-provider.ts` — registers provider `fakestream` (keyless, dead `baseUrl`) with two
  models, `fake-a` / `fake-b`, each carrying a non-zero `cost`, and a `streamSimple` that returns a
  canned successful assistant message (`createAssistantMessageEventStream`) with usage and cost.
- `virtual-route.ts` — `pi.registerVirtualModel({provider:"router", id:"auto", route})` whose
  `route()` notifies on entry and returns `{model: ctx.modelRegistry.find("fakestream","fake-a"),
  thinkingLevel:"medium"}`.

The harness sent, in order: `get_available_models`, `/route-test router/auto`, `get_state`,
`prompt "hello"`, wait for `agent_settled`, `get_last_assistant_text`, `get_messages`, `get_state`.

**Observed (verbatim from the captured run):**

```
AVAILABLE_ROUTER ["router/auto"]
AVAILABLE_FAKE   ["fakestream/fake-a","fakestream/fake-b"]
PROMPT_SET_VIRTUAL {"disposition":"handled"}
NOTIFY_SET_VIRTUAL ["route-test loaded. Try /route-test list",
  "route-test: model changed fakestream/fake-a -> router/auto (set)",
  "route-test: switched to router/auto (Router Auto (test))"]
STATE_SELECTION {"provider":"router","id":"auto"}
PROMPT_TURN {"disposition":"started"}
NOTIFY_ALL_AFTER_TURN [..., "route() invoked reason=user target=fakestream/fake-a"]
LAST_ASSISTANT_TEXT "ok-from-fake-a"
ASSISTANT_MSGS [{"provider":"fakestream","model":"fake-a","stopReason":"stop"}]
STATE_AFTER {"provider":"router","id":"auto"}
EXIT {"code":0}
```

**What this establishes, for this build (v1.9.1, offline, fake provider only):**

1. `pi.setModel(virtualModel)` succeeds for a virtual model under a provider with no credentials.
   `setModel` reports `handled`, `get_state` returns `router/auto`, and `model_select` fires with
   `source:"set"`. This is the mechanism `/route on` needs.
2. A selected virtual model causes Pi to call the registered `route()` on a real agent turn
   (`reason: "user"`), which is the hook the whole router is built on.
3. `route()` may return a physical model from a different provider; Pi then streams that model and
   records the assistant message as the **physical** model (`fakestream/fake-a`), while the session
   selection stays virtual (`router/auto`). The run completed with `stopReason:"stop"` and exit 0.

**What this does not establish.** No real provider was called. `continuation` and `retry` reasons,
router `state` round-tripping, and the economics gate are exercised later by the router's own
integration tests (§14). A `route()` that throws, or returns a credential-less model, was not run.


## 14. Router unit and integration tests, 2026-12-12 (fake providers; not a result)

The router described in `README.md` was built on the mechanism §13 verified. This section records
only what was executed. No real provider was called and no invoice exists.

**Unit tests.** The pure modules (`policy.ts`, `economics.ts`, `rules.ts`, `classifier.ts`,
`state.ts`, `trace.ts`) import no Pi code, so they run on plain Node with no build step:

```
$ node --test .pi/extensions/router/tests/
...
ℹ tests 37
ℹ pass 37
ℹ fail 0
```

The thirty-seven tests cover: policy precedence and merge semantics, invalid-policy rejection,
the shipped project policy loading (a guard added after the shipped file was found to carry a
field the gate no longer read), per-call cost and switch arithmetic, the break-even ratio at the
25x boundary, tier lookup, rule order and keyword matching, every classifier failure path
returning `undefined`, state normalisation of garbage input, and trace JSONL shape, redaction and
rotation.

**Integration.** A throwaway RPC harness outside the repository
(`%TEMP%\opencode\trp2-pi-test\router-integration.mjs`) loads the real extension with `-e` and a
fake provider, `fakestream`, exposing three keyless models with deliberately chosen prices
(USD per million tokens):

| model | input | output | cache read | cache write |
|---|---|---|---|---|
| `fake-cheap` | 0.02 | 0.1 | 0.001 | 0.025 |
| `fake-mid` | 3 | 15 | 0.15 | 3.75 |
| `fake-strong` | 15 | 75 | 0.75 | 18.75 |

Those prices are invented for the test; they are not any provider's rates. The harness sends real
RPC prompts and reads the trace the router wrote.

**Observed (verbatim, abridged to the routing checks):**

```
PASS turn 1 decision is a short-message hold :: {"ruleId":"short-message-hold","action":"hold","to":"fakestream/fake-mid"}
PASS turn 2 is gated: strong request, mid kept :: {"ruleId":"strong-keyword","action":"hold","gated":true,"economics":{"stayUsd":0.008658,"switchUsd":0.06489,"savedUsd":-0.056232,"breakEvenRatio":0.008,"priced":true}}
PASS turn 3 switches with positive savings :: {"action":"switch","to":"fakestream/fake-cheap","economics":{"stayUsd":0.008643,"switchUsd":0.000086,"savedUsd":0.008557,"breakEvenRatio":6,"priced":true}}
PASS turn 4 is a classifier fallback, gated :: {"ruleId":"classifier-unavailable","action":"hold","gated":true}
PASS the tool follow-up is a cache-preserving hold :: {"reason":"continuation","ruleId":"continuation-cache-hold","to":"fakestream/fake-cheap"}
PASS /route off restores the physical model routing was using :: {"id":"fake-cheap",...}
PASS a prompt after /route off does not route :: "ok-from-fake-cheap"
PASS no new router notification :: {"before":3,"after":3}
PASS trace has decisions :: 5
PASS trace has usage records :: 6
PASS trace stores no user text :: true
PASS usage cost accumulates in the session :: [0.00369,0.00738,...,0.007478399999999999]
SUMMARY 29/29 passed
EXIT {"code":0}
```

**What this establishes, for this build (fake providers only):**

1. The rules engine holds on a short message, holds a strong-keyword escalation when the modelled
   next-call saving is negative (mid -> strong: stay $0.008658, switch $0.064890, saved
   -$0.056232, ratio 0.008), and allows a cheap-keyword switch when it is positive (mid -> cheap:
   stay $0.008643, switch $0.000086, saved $0.008557, ratio 6). The gate is doing arithmetic, not
   pattern-matching.
2. The classifier-unavailable fallback routes to mid and is then gated exactly like any other
   switch request.
3. A continuation after a tool result holds the model, which is the cache-preserving path.
4. `/route off` restores the physical model the router last streamed, and subsequent prompts do
   not route.
5. The trace contains decisions and usage, contains no user message text, and Pi's usage costs
   accumulate in the session total.

**What this does not establish.** No real provider was called. The classifier never answered
(the provider configured in policy does not exist here). The cache terms come from estimated
token counts, not from a provider's reported cache behaviour. `retry` after provider pressure and
after context overflow are covered by unit tests, not by this harness. A refused switch (all
candidate models unavailable) was not exercised end to end. These numbers are test fixtures and
must not be reported as Copperline savings.

## 15. Harbor inspection, 2026-12-12 (A/B/Best blocked, not run)

The final assignment evaluates three configurations (A/B/Best) through Harbor on held-out
SWE-rebench tasks. Before designing anything around it, the environment was inspected:

```
$ harbor --version
0.28.0

$ harbor auth status
Not authenticated. Run 'harbor auth login'.

$ docker --version
docker: not recognized
```

The registry itself is reachable: `harbor dataset list --json` returns 1194 datasets, including
`swe-rebench/swe-rebench-leaderboard`, `ibragim-badertdinov/swe-rebench-07-2026` and
`ibragim-badertdinov/swe-rebench-v2.1-rl`. `harbor job schema` accepts `datasets[]`, `tasks[]` and
`agents[]`; an agent entry can be `pi` with `base_url`, `config` and `max_turns`.

**Outcome: no A/B/Best run was executed.** Three independent blockers: Harbor is unauthenticated,
there is no Docker daemon on `PATH` (the brief requires Docker with at least 4 GB memory and about
30 GB disk), and no model-provider credentials are configured. Separately, no held-out task ids
exist in this repository or the challenge folder, so even with the environment there would be
nothing to run against. This is recorded rather than worked around, because a simulated score
would be worse than an honest gap: `RESULTS.md` and `FAILURES.md` are absent on purpose, and no
file claims a run happened.

## 16. Real project policy in the real build, 2026-12-12 (no model called)

To check that the shipped policy loads and fails loudly rather than at the first request, the real
Pi build was started in this repository with only the router extension loaded, and `/route` was
invoked. No prompt was sent to a model.

```
COMMANDS ["route"]
AVAILABLE ["router/auto"]
STATUS_DISPOSITION "handled"

UI_NOTES [
  "router: no available catalog model for tier(s) cheap, mid, strong. Check your provider login or edit ...\.pi\router\policy.json.",
  "selection: router/auto (routing)
   policy: ...\.pi\router\policy.json
   tiers: cheap: unavailable | mid: unavailable | strong: unavailable
   session: $0.000000 over 0 call(s)
   trace: ...\.pi\router\traces\01a26794-9e05-752d-88d9-f56ee243a234.jsonl"
]
```

**What this establishes:** the extension loads with `-e`, `/route` is registered, the project
policy file is found and loaded, and with no provider credentials the router reports all three
tiers unavailable at startup and writes a trace, instead of appearing healthy and failing the
first request.

**What it also found:** the installed catalog has no `anthropic/claude-sonnet-4-5`. The policy's
mid tier and `offModel` originally named it, which would have made mid unavailable on any
credentialed install. The policy now prefers `claude-sonnet-4-6` with `claude-sonnet-4-5` as a
second preference, a startup warning was added for any tier with no reachable model, and the unit
suite gained a guard that loads the shipped policy file.

**What this does not establish:** no physical model was resolved, because none is available
without credentials. Real-tier resolution is therefore still unverified.
