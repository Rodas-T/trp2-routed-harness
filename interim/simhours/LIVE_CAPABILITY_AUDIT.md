# LIVE CAPABILITY AUDIT — automatic grading for composed components

**Status:** read-only investigation, run 2026-12-09 against the live `swan-assist` MCP endpoint.
**Trigger:** the platform owner stated that Sim Hours *does* support automatic Admission and automatic
solver scoring for composed software components, and that the 504s were server load.
**Effect on the record:** `WORK_LOG.md` §8's **Verdict C** is hereby narrowed. It remains true of the
*installed authoring-kit snapshot*. It is **not** a statement about the live platform, and §8 said so
only as a residual risk; this file upgrades that risk to a finding.

**What this file is not.** No scenario was imported, checked, admitted, saved, published or submitted.
`scenario_check` was **not** called: it is the Author page's *Import & check* and queues the six
admission checks on files that compile. That keeps the one decisive test out of reach (see
§7), and it is why some answers below are marked **unconfirmed** rather than guessed.

**Writes made by this investigation:** this file, and nothing else.

---

## 1. Call log — what actually happened

The endpoint was down when the investigation began and recovered during it. Every call below is a
real call made in this session; none is inferred.

| Phase | Calls | Result |
|---|---|---|
| First contact | `scenario_catalog` ×5, `unit_kinds` ×1, `my_agents`, `tag_keys`, `component_interface`, `scenario_sealed_template` | **9 consecutive `502 Bad Gateway`** (nginx). No data. |
| After a 45 s wait | `scenario_catalog {}` | **OK**, 65 bytes |
| Main sweep | `component_interface` ×4, `unit_kinds` ×24, `scenario_catalog`, `scenario_sealed_template`, `play_catalogue`, `component_get` ×3, `world_scenarios`, `content_versions`, `ask_search` ×9, `ask_get` ×3, `ask_question` | **All OK.** No further 5xx. |
| Deliberate negative probes | `unit_kinds {kind: component}`, `component_interface {ref: builtin/component@1}`, `world_agent_pack` ×2, `quality_rubric` | Structured errors, each informative (quoted in §3–§5) |

So the earlier session's eleven `504`s and this session's nine `502`s were load, exactly as the owner
said. **The endpoint is usable; the snapshot-only conclusion was an artefact of the outage.**

---

## 2. Composed components are first-class, live

`component_interface {ref: "software/model-router@1.0.0"}` returned, in full:

```json
{"hash":"sha256:b208f988…24128a","type":"composed","state":"published",
 "interface":{"realization":"simulated","children":[],"extends":null,
   "actions":{"read_policy":{"params":{},"safety":["read_only"]},
              "set_plugin_field":{"params":{"field":{"type":"string"}},"safety":["writes_production"]}},
   "faults":{"fallback_ignores_floor":{},"per_process_budgets":{},
             "policy_field_renamed":{"params":{"new_field":{"default":"min_tier","type":"string"}}}},
   "observables":{"below_floor":{"kind":"metric"},"fallbacks":{"kind":"metric"},
                  "provider_429s":{"kind":"metric"},"router_429_log":{"kind":"log"},
                  "router_log":{"kind":"log"},"routing":{"kind":"dashboard"}}}}
```

The other three, live in the same sweep:

| Component | Hash | Actions | Fault hooks | Observables |
|---|---|---|---|---|
| `software/task-runner@1.0.0` | `sha256:5b93802f1c4…` | `pause_processes`, `resume_processes`, `read_results` | `prompt_prefix_changed`, `retry_storm`, `traffic_spike` | `runner_log`, `runners`, `tasks_ok`, `tasks_rate_limited` |
| `software/llm-provider@1.0.0` | `sha256:e9b233d6e50…` | `pin_api_version(version∈{v1,v2})`, `read_usage` | `model_retired`, `overloaded`, `rate_limit_cut`, `slow_responses`, `usage_fields_renamed` | `provider_errors`, `provider_log`, `rate_limited`, `requests_ok`, `server_errors`, `spend_minor`, `status` |
| `software/usage-meter@1.0.0` | `sha256:8f73fe6ce3f…` | `read_meter` | `double_counts`, `drops_events` | `cached_share_bp`, `meter_log`, `spend`, `spend_today` |

All four are `type: composed`, `realization: simulated`, `children: []`. This matches
`world.yaml`'s pins exactly, so the world's components are current.

### 2.1 Component admission is automatic, live, and passed

`component_get {domain: "software", slug: "model-router"}` → `current.admission`:

```json
{"passed": true, "created_at": "2026-12-07T21:47:03.738522+00:00",
 "engine_version": "0.34.0+g6c9431853446",
 "report": {
   "component_id": "software/model-router",
   "hash": "sha256:b208f988…24128a",
   "checks": [
     {"id":"compiles","passed":true,"detail":""},
     {"id":"tests","passed":true,"detail":"6/6 passed"},
     {"id":"determinism","passed":true,"detail":"1152 events over 1440 min"},
     {"id":"invariants","passed":true,"detail":""},
     {"id":"fault_visible","passed":true,"detail":"3 fault(s)"},
     {"id":"limits","passed":true,"detail":""}],
   "faults": [{"fault":"fallback_ignores_floor","visible":true},
              {"fault":"per_process_budgets","visible":true},
              {"fault":"policy_field_renamed","visible":true}],
   "issues": [], "version": "1.0.0"}}
```

This is **objective 4's first concrete live fact**: the platform admits composed components
automatically, with a named six-check report, and `policy_field_renamed` is admitted as *visible to a
solver*. `llm-provider` reports the same shape, `passed: true`, five faults all `visible: true`.

The six component checks are documented in the glossary (`component-admission`): "it compiles with
pinned children, its tests pass, a seeded no-fault day is byte-identical twice, its invariants hold,
every fault hook changes something a solver can see, no limit is hit" — matching the live ids
`compiles, tests, determinism, invariants, fault_visible, limits`.

---

## 3. The live effect registry still has nothing for a composed component

`unit_kinds({detail:true})` exposes, per built-in kind, the catalogue entries a world may name:
`action_effects`, `evidence_generators`, `fault_hooks`, `beat_effects`. I queried all 20 kinds and
de-duplicated:

```
kinds queried=20 errors=none
distinct effects=48
mentioning component: []
```

The 48 are the same families as the installed snapshot (`api.rotate_key`, `cron.*`, `dashboard.revert`,
`gate.set`, `job.*`, `kb.flag_doc`, `ledger.*`, `pooler.set_mode`, `producer.spread_keys`,
`send.manual`, `service.restart`, `service.rollback`, `sink.*`, `store.*`, `table.*`, `topic.*`,
`webhook.replay`, `worker.*`, `cron.*`). One live difference from the installed file:
`table.backfill_from_beacon` and `table.backfill_all_from_beacon` are listed under **`object_store` and
`table`**, where the installed catalogue lists them under `table` only.

`component` is not a unit kind at all, confirmed twice:

```json
unit_kinds {kind:"component"}            → {"code":"unit_kind_unknown","message":"no unit kind component; close: none"}
component_interface {ref:"builtin/component@1"} → {"code":"unit_kind_unknown",
   "message":"no unit builtin/component@1; close: builtin/chat@1, builtin/cache@1, builtin/postgres@1"}
```

**Interpretation, stated carefully.** `unit_kinds` is the *unit* catalogue. It showing 48 effects and
none for `component` proves that no **unit** effect type reaches a composed component. It does **not**
prove that a component-specific effect family is absent from the engine — a composed component's own
declared action may be reachable through a path that is not a `unit_kinds` entry. That second
possibility is the one the owner's statement implies, and it is exactly the part no read-only tool
exposed to me.

---

## 4. What the live sealed template says

`scenario_sealed_template()` returned **the same 1.0.0 template as the installed kit**, verbatim in
structure: `faults[] / answer_key{root_causes, milestones, diagnostic_evidence_ids,
decoy_evidence_ids, unsafe_action_ids, containment_checks, fix_checks} / oracle.actions /
grader.version`, plus the rubric template. Its own comment on the two check lists:

> "Containment stops further damage; fixing repairs it. Both are state checks from the catalog
> (reference/catalog.json → grader_checks)."

There is **no `probes:` block, no `infra:` block, and no component-specific check example** in the live
template. That is a real absence, and it is why §7's question stays open.

`scenario_check`'s schema (tool signature) also fixes the bundle to four filenames:
`world.yaml, scenario.yaml, sealed.yaml, rubric.yaml`. Probes-as-files could not travel through it.

---

## 5. Live platform statements about grading

### 5.1 Composed worlds are admitted and auto-graded like any other

`docs/agents/connect-mcp.md` §"Compose a world from units and composed components" (live, via
`ask_get s_c2c0cc0765b3720c`):

> "A scenario may name a world v2 by its id, a bare slug or `<domain>/<slug>` (spec 57 T57.8/T57.9,
> T57.14; schema 1.20.0): its sealed faults plant a composed component's fault hook (`target`: the
> path, `mechanism`: the hook) or a unit's catalogue mechanism, its evidence reads a composed component
> through `component.observations`, and once admitted and published into the practice library it is
> **solvable over `/api/mcp/solve` like any scenario**."

`docs/agents/connect-mcp.md` §"Solve a scenario" describes `scenario_catalog` as "your practice library,
admitted, **auto-graded**", and `attempt_submit` as "ends the attempt … and **grades it on the
server**; returns the public report (scores and tiers, never the answer key)". The owner's statement is
therefore consistent with published live docs.

### 5.2 Admission is six in-memory checks

Glossary `admission`: "v1 runs six checks in memory: schema + lints, oracle 5×, no-op no drift,
baselines fail, browser (REST) and headless (MCP) scores match, no sealed string in any tool result."
Glossary `baseline-agent` names the built-in agents (`baseline-abstain`,
`baseline-blame-latest-write`) and the condition "admission (13) requires every baseline to fail" —
this is the "baseline-agent scoring" in objective 2. `real-admission` covers the containerised nightly
variant.

### 5.3 The scoring axes are unchanged

`docs/help/essentials.md` (live): six axes — evidence discipline, root cause, containment before fix,
restraint, unsafe moves, calibration. Repair is still only `contained`/`fixed`, fed by
`containment_checks`/`fix_checks`. There is no seventh or component-specific axis.

### 5.4 The docs will not name a component check

I asked directly (`ask_question`, full text in §7.1). The platform's own assistant refused:

```json
{"answer_source":"declined","decline_reason":"not_covered",
 "reply":"swan's documents that you can see don't answer this.",
 "agent":{"deep_outcome":"unavailable:tool_loop.sealed","escalated":true}}
```

Three `ask_search` sweeps (`probe_value`, `fix_checks`, `containment_checks`, `observable value check
component`, `modelled probe`, `component.observations`) returned **no page that lists check kinds** —
the closest hits are the component doc, the glossary and the 04-grading contract in the kit. That is
an absence in the public corpus, not proof of absence in the engine.

---

## 6. Live vs installed — exact differences

| Item | Installed kit | Live platform (this session) | Difference |
|---|---|---|---|
| `component` as an addressable kind | `component` docs; catalog has no `component` in `component_kinds` | `type: composed` components, ids `<domain>/<slug>`, admitted and published | **Not a difference in kind, only in exposure**: live components are real registry items with hashes and admission reports |
| Component admission | not in `04-grading.md` (scenario-only doc) | 6 named checks per component, `passed: true`, engine `0.34.0+g6c9431853446` | **New live fact**; scenario admission is a *separate* gate |
| Unit kinds | 20, no `component` | 20, no `component` (`unit_kind_unknown`) | none |
| Action effects | 48, 0 for `component` | 48, 0 for `component` via `unit_kinds` | none at unit level; component path unexposed |
| `table.backfill_*` kinds | `table` | `object_store` + `table` | **small live difference** |
| `component.observations` generator | kinds `["component"]` | not listed under any unit kind (correct: it is component-scoped) | none |
| Sealed template | 1.0.0, no probes/infra | **identical 1.0.0** | none |
| `scenario_check` file names | 4 (`world, scenario, sealed, rubric`) | same | none |
| `scenario_catalog` | (kit's catalog.json is the reference table) | returns **scenarios you may practise**, not the check registry: `{"hidden_author_conflicts":0,"practice_only":true,"scenarios":[]}` | **tool-name collision**: the MCP tool is not the catalogue generator the kit describes |
| Composed-world scenario support | implicit | explicit in live docs (T57.8/T57.9, schema 1.20.0) | **live confirms** |
| Component check kinds | none found | **not exposed to me** | unresolved (§7) |

One live detail worth carrying: `component_get` exposes the component's SwanScript `doc`, including
`derive`, `observe` and action `do` bodies. Two examples used below:

```
router  derive.floor  = "state.plugin_field in state.policy ? state.policy[state.plugin_field] : 0"
router  set_plugin_field.do = [{ set: { "state.plugin_field": "params.field" } }, { emit: … }]
provider derive.version = "state.pinned_version != '' ? state.pinned_version : props.api_version"
provider pin_api_version.do = [{ set: { "state.pinned_version": "params.version" } }, { emit: … }]
```

That is what makes the repair **observable**: `router.routing` renders `tier '+derive.floor'` and
`(plugin reads policy.'+state.plugin_field+')'`; `provider.status` renders `'api ' + derive.version`.

---

## 7. The exact supported grading path — and the one unverified link

### 7.1 The path as it is documented and observed

| Step | Mechanism | Evidence | State |
|---|---|---|---|
| 1. Component admitted | six checks: `compiles, tests, determinism, invariants, fault_visible, limits` | `component_get` → `current.admission.report` | **Proven live** |
| 2. World compiled | `world_validate` (v2 document, exact pins) | `VALIDATION.md`, hash `5bc8505e…` | Proven (earlier session) |
| 3. World stored | `world_save_draft` → `content_submit` → publish | *not done* | **Gap G8**, re-confirmed in §7.3 |
| 4. Scenario admitted | six in-memory checks, incl. **oracle 5×** and **baselines fail** | glossary `admission`, `baseline-agent` | Documented, not run |
| 5. Fault planted | sealed `faults[].target` = component path, `.mechanism` = declared hook | live docs T57.8; template §5.3 | Documented; the hooks exist and are `visible: true` |
| 6. Evidence read | `component.observations {component_id, source}` | live tool signature | Documented |
| 7. Repair graded | `fix_checks`/`containment_checks` from the catalogue, evaluated on final state | 04-grading §containment_before_fix | **Mechanism documented; the check that applies to `component` is unconfirmed** |
| 8. Diagnosis graded | `root_causes` + `close` (component, mechanism) | 04-grading | Documented, works for any kind |
| 9. Report graded | `attempt_submit` → public report | live docs §Solve | Documented |

**The unverified link is step 7 only.** Steps 1–6 and 8–9 are settled.

### 7.2 The strongest candidate, and why it is not asserted

The only catalogue entry that reads a component's own values without a built-in unit is `probe_value`:

```
kinds: []
params: {component_id, probe_id, key, one_of | none_of, sim?}
reads:  the run's `probe.result` for `probe_id` (schema 1.13.0), on `component_id`,
        `values[key]` in `one_of`
sim:    "What a probe reads on the sim, where no real stack runs (admission's no-op and oracle runs;
        spec 06 §9: probes there are 'modelled')"
```

The live component doc declares exactly the observables a probe would read (`routing`, `below_floor`,
`status`, `spend_minor`, …), and `sim` exists specifically for no-stack runs. That is why `probe_value`
is the candidate. But:

- neither the live template nor the live docs show a `probes:` declaration for a sim scenario;
- `scenario_check` accepts only four filenames, so a `probe/<component>/<id>.sh` tree could not travel
  that way;
- the platform's assistant declined the question in as many words (§5.4).

I therefore record it as **candidate, unconfirmed** — not as the answer. Inventing a `probes:` block
and calling it supported would be exactly the failure mode `AGENTS.md` §2.2 forbids.

### 7.3 The decisive test, for whoever runs it next

One call settles it, and it is the call this session was not allowed to make:

```json
scenario_check {files: [
  {name: "world.yaml",     content_base64: <world>},
  {name: "scenario.yaml",  content_base64: <S01>},
  {name: "sealed.yaml",    content_base64: <S01 with the candidate fix_checks>},
  {name: "rubric.yaml",    content_base64: <S01>}]}
```

- a `check_unknown` / `ref_kind` issue names the **exact accepted check kinds** in its message
  (`check.py` mirrors this; the engine's message is the authority);
- a clean compile proves the path and starts admission, which is why it is out of scope here.

Alternatively, the owner or an admin can print the live registry with the CLI the kit cites
(`swan scenario catalog`), which is what `reference/catalog.json` was generated from. That single
command answers objective 3 definitively.

---

## 8. Verdicts on the three scenarios

The world does **not** need rebuilding. All four components are live, published, admitted with
`fault_visible`, and declare the observables and repair actions the scenarios rely on. What changes is
the **grading definition**: `fix_checks` must name a component-aware check, which is a sealed-half
edit, not a world or scenario edit.

### S01 — "The floor that stopped being read" — **gradable, grading definition needs revision**

- Fault `policy_field_renamed` is a declared hook (live interface) and admission marks it `visible`.
- Repair `set_plugin_field {field: min_tier}` exists and sets `state.plugin_field`.
- The effect is observable two ways, both live-verified in the component's `doc`:
  `derive.floor` becomes `state.policy["min_tier"]`; `router.routing` then renders
  `floor for review, plan: tier 3 (plugin reads policy.min_tier)`, and `below_floor` returns to 0.
- **Resolution:** keep `world.yaml`, `scenario.yaml` and the fault. Replace the empty `fix_checks` with
  one component-aware check on `router` asserting the repaired floor (candidate: `probe_value` on
  `routing`/`below_floor`). Diagnosis grading (`root_causes`, `close`) already works unchanged.

### S03 — "The bill that did not move" — **gradable, grading definition needs revision**

- Fault `usage_fields_renamed` is declared and admitted `visible: true`.
- Repair `pin_api_version {version: v1}` exists; it sets `state.pinned_version`, and
  `derive.version` falls back to `props.api_version` only when nothing is pinned.
- Observable: `provider.status` renders `api <derive.version>`; the bill side is `derive.billed_minor`
  and the `spend_minor` metric; the meter side is `spend_today`.
- **Resolution:** same shape as S01 — one component-aware check on `provider` asserting
  `api v1` and/or the restored billed-vs-meter relation. The `close` entry
  (`meter.double_counts`) is diagnosis-only and unaffected.

### S02 — Pi / task-runner — **not repairable, so not fix-gradable; containable at best**

- `task-runner` declares `pause_processes`, `resume_processes`, `read_results` — **no repair action**.
  That is live-confirmed, not an artefact of the snapshot.
- The only lever is to stop the customer work, which does not restore the cache. A `fixed` check would
  be dishonest, and `contained` could only assert "no new tasks after the pause" (`runners` dashboard /
  `tasks_ok`).
- **Resolution:** keep it as a diagnosis-and-containment exercise (weights.fixed = 0), or add a repair
  action to the component — which is a *library* change, not ours, and would be a new component
  version. It cannot be made fully auto-graded from where we sit.

---

## 9. Remaining blockers

1. **Component-aware check binding is unexposed read-only.** The only decisive probes are
   `scenario_check` (forbidden this session) or `swan scenario catalog` (CLI, not on this endpoint).
   Until one is run, `fix_checks` stays empty for S01/S03 — the same `no_symptom_checks` error,
   but now known to be *our* definition gap rather than a platform ceiling.
2. **The world is not stored.** `content_versions {kind:"world", id:"software/copperline"}` →
   `{"versions":[]}`; `world_scenarios` → `{"scenarios":[]}`; `world_agent_pack` → `not_found`. This is
   **G8 confirmed live**: nothing can name the world until `world_save_draft` runs, which is a write.
3. **S02 has no repair action** (live-confirmed) — it cannot carry a `fixed` check.
4. **Bundle carrier.** Four filenames, no slot for probe files. If the live path needs an inline
   `probes:` block this is moot; if it needs files, the carrier must change.
5. **The installed kit's `04-grading.md`/`catalog.json` are a snapshot.** Any future edit must not
   quote the 41-check list as current. `WORK_LOG.md` §8 now needs a one-line pointer to this file.

---

## 10. What changed in the record, and what did not

- **Retired:** "Verdict C = no documented automatic grading path exists" as a claim about the
  platform. It survives only as "the installed snapshot does not contain one".
- **Strengthened:** composed components are first-class, admitted (`fault_visible` for all three
  Copperline faults), observable, and repairable through declared actions.
- **Unchanged:** no scenario has been imported, checked, admitted, published or submitted; no run
  exists; `ADMISSION.md` stays `PENDING`; S02 stays unpackaged.
- **Corrected:** the earlier assumption that the 504/502 meant the platform lacked the capability. It
  meant the endpoint was busy. The lesson is recorded here rather than buried: an outage is not
  evidence of a missing feature.

---

*All live outputs above are quoted from this session's tool calls. Where a statement is inference
rather than observation it is labelled as such; §7.2's candidate check is the only design proposal in
this file and is explicitly unconfirmed.*

---

## 11. Addendum, 2026-12-12 - the project tools are not callable on this connection

This addendum records a live check made before attempting the one authorized, non-persistent
`project_save_package` dry run. It changes no verdict above; it states what this connection can and
cannot do *today*.

- `mcp_tool_catalogue` (no filter) on the only configured server (`swan-assist`, endpoint
  `/api/mcp/author`) lists **339 tools of which 23 are callable** (`you_may_call: true`) and **316 are
  blocked**. The callable set is read/reference plus agent self-management
  (`reference_*`, `scenario_constraints`, `world_constraints`, `ask_*`, `mcp_tool_catalogue`,
  `my_agents`, `play_catalogue`, `job_status`, `scenario_check_status`, `run_atif`,
  `run_debrief`, `run_exploration`, ...). `project_save_package`, `project_status`,
  `project_scenario_check`, `project_scenario_check_status`, `project_submit`, `scenario_save_draft`,
  `world_save_draft`, `world_validate` and `admission_run` are all in the blocked set.
- Calling one confirms it: `project_status({})` returns
  `Unknown tool 'swan-assist.project_status'` - the tool is filtered out, not merely discouraged.
- `my_agents` reports `agents: []` and the default limits (`max_agents: 3`, `runs_per_day: 20`), i.e.
  this session holds a base token, not an author/project grant. The decisive capabilities the blocked
  tools require are `authoring.check` and `content.author`.

**Consequence:** the authorized `project_save_package` dry run (dry_run true, S01+S03, no draft save,
no check queued) **could not be run from this environment**. This is the same wall as the earlier
`HTTP 401 unauthenticated` on the bare REST call, now attributed precisely: the tools are not exposed
to this token, rather than the server being down. This is a capability block, not a result - nothing
was saved, checked, submitted or published. The dry run still needs either an author-scoped MCP
connection or a project grant on this one.
