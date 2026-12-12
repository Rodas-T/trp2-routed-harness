# SOURCES — the scenario bundles in `interim/simhours/`

**Scope.** This file sources the four things a reader of `interim/simhours/` cannot check alone:
what the Sim Hours authoring kit actually requires, what each Copperline component declares,
which numbers in the scenario files were *observed in a simulation*, and which choices are ours.
External price and cache facts are **not** re-sourced here; `interim/SOURCES.md` is still the
single place aliases such as **Prompt caching prices A/B** and **Pi extensions** resolve, and this
file defers to it. Nothing in this file is a web citation unless it appears in §5.

Dates: the Sim Hours kit and the live MCP server were accessed **9 December 2026**. The external
documents behind `interim/SOURCES.md` were read **8 December 2026**, as recorded there.

---

## 1. The authoring kit (the authority for file shape)

| Alias | What it is | Where |
|---|---|---|
| **Sim Hours authoring kit** | The bundled author's kit shipped with the challenge: `reference/01-authoring-guide.md`, `02-scenario-files.md`, `04-grading.md`, `reference/catalog.json` (catalog v1), `templates/scenario.yaml`, `templates/sealed.yaml`, `templates/rubric.yaml`, `scripts/check.py` | local copy at `…\simhours-routed-harness`'s sibling folder `scenario-author\simhours-scenario-author\` (Windows path on the author's machine) |
| **Catalog v1** | `reference/catalog.json`, 269,222 bytes: mechanisms, fault drivers, action effects, grader checks, brief templates, tools, evidence generators | same kit |
| **Offline checker** | `scripts/check.py`, 1,210 lines, run as `python check.py <scenario-dir> --catalog <catalog.json>`. Its own docs call it the offline equivalent of the Author page's *Import & check* | same kit |

The kit's own precedence rule, quoted because this submission leans on it:

> "If `check.py` and the Author page disagree: the Author page is right" — `scripts/check.py`

We could not consult the Author page (see §4), so every "passes the checker" statement in
`WORK_LOG.md` is a statement about `check.py` only.

## 2. The four components (the only mechanism source for the scenario faults)Every fault hook, param, observable and action used in `scenario-01/` and `scenario-03/` is
transcribed from the live MCP interface, not invented:

| Alias | Call | What was read |
|---|---|---|
| **`model-router` interface** | `component_get({domain: "software", slug: "model-router"})` | `doc.props` (`policy_field` default `"floor"`, `floor_tier`, `fallback_respects_floor`, `budget_scope`, `processes`, `plan_rpm`, `max_fallbacks`), `doc.faults` (`policy_field_renamed {new_field}`, `fallback_ignores_floor`, `per_process_budgets`), `doc.observes` (`routing`, `below_floor`, `provider_429s`, `fallbacks`, `router_log`, `router_429_log`, each with an `every` interval), `doc.actions` (`read_policy`, `set_plugin_field {field}`) |
| **`llm-provider` interface** | `component_get({domain: "software", slug: "llm-provider"})` | `doc.faults` (`usage_fields_renamed`, `model_retired {model}`, `overloaded {share_bp}`, `rate_limit_cut {rpm}`, `slow_responses {extra_ms}`), `doc.observes` (`status`, `requests_ok`, `rate_limited`, `server_errors`, `spend_minor`, `provider_log`, `provider_errors`), `doc.actions` (`read_usage`, `pin_api_version {version: v1\|v2}` — a plain `state.pinned_version` set, safety `writes_production`) |
| **`usage-meter` interface** | `component_get({domain: "software", slug: "usage-meter"})` | `doc.props.cached_field` (enum `[cached_tokens, cache_read_tokens]`), `doc.faults` (`double_counts {share_bp}`, `drops_events {share_bp}`), `doc.observes` (`spend`, `spend_today`, `cached_share_bp`, `meter_log`), `doc.actions` (`read_meter` only) |
| **`task-runner` interface** | `component_get({domain: "software", slug: "task-runner"})` | `doc.faults` (`prompt_prefix_changed` — "a per-request value (a timestamp) at the top of the prompt, so the provider's prompt cache stops matching and no input is cached"; `retry_storm {copies}`, `traffic_spike {factor}`), `doc.observes` (`runners`, `tasks_ok`, `tasks_rate_limited`, `runner_log`), `doc.actions` (`pause_processes`, `resume_processes`, `read_results` — **no repair**) |
| **Admission reports** | `admission_report` for each of the four | all four `passed: true`, engine `0.34.0+g6c9431853446`, every declared fault `visible: true` |

`hidden_faults` is `[]` on all four, so no scenario here can be surprised by a fault it did not
plant. `can_author: false` on all four: we could read them, not change them.

### 2.1 Which source each piece of evidence comes from, per scenario

| Scenario | Evidence id | Generator | Resolves to |
|---|---|---|---|
| `scenario-01` | `ev-router-routing` | `component.observations {component_id: router, source: routing}` | `model-router` `observe.routing` (every 5 min) |
| | `ev-router-below-floor` | `… {router, source: below_floor}` | `model-router` `observe.below_floor` |
| | `ev-router-log` | `… {router, source: router_log}` | `model-router` `observe.router_log` |
| | `ev-runners-dashboard` | `… {runners, source: runners}` | `task-runner` `observe.runners` |
| | `ev-provider-status` | `… {provider, source: status}` | `llm-provider` `observe.status` |
| | `ev-meter-spend` | `… {meter, source: spend}` | `usage-meter` `observe.spend` |
| | `ev-policy-audit` | `static.table` | **authored** (G10 in `WORK_LOG.md`) |
| | `ev-msg-dana`, `ev-msg-dana-followup` | `message.text` + `inbox.notify` beat | authored |
| `scenario-03` | `ev-provider-status` | `component.observations {provider, source: status}` | `llm-provider` `observe.status` |
| | `ev-provider-emit` | `component.observations {provider, source: emit}` | `llm-provider` audit rows (`pin_api_version`, `read_usage` emit `audit_row`) |
| | `ev-provider-spend` | `… {provider, source: spend_minor}` | `llm-provider` `observe.spend_minor` (every 15 min) |
| | `ev-meter-spend` | `… {meter, source: spend}` | `usage-meter` `observe.spend` |
| | `ev-meter-changelog` | `static.table` | **authored** decoy |
| | `ev-runners-dashboard` | `… {runners, source: runners}` | `task-runner` `observe.runners` (decoy: unchanged) |
| | `ev-msg-mira`, `ev-msg-mira-followup` | `message.text` + `inbox.notify` beat | authored |

Deliberately **not** used: `usage-meter.observe.cached_share_bp` (reads 0 in the healthy control and
under both cost faults) and the routing tile's window counters (§3, G4/G5).

## 3. What is *observed*, and what that means

The numbers quoted in `WORK_LOG.md` §3 and in the header comments of each `sealed.yaml` come from
`world_simulate` runs — the live server's headless simulation of the validated world. That is a real
execution, so those numbers are observations **of a simulation**, not fabricated sample data. They
are not observations of Copperline's production, of any provider, or of any invoice, and they are
not results: no human or model played the scenario.

| Alias | Call |
|---|---|
| **World probe** | `world_simulate({world, draft: true, minutes: 60, seed: 101, faults: [{fault, target, at: 30, params}]})`, with `world` = `interim/simhours/world.yaml` parsed to JSON by PyYAML 6.0.4 (so the object is byte-equivalent to the file) |
| **World compile** | `world_validate({world, draft: true})` → `ok: true`, `issues: []`, `world_hash: sha256:5bc8505e…f9934` |

Everything a scenario *says* to the solver — persona testimony, the policy table, the meter's
release table — is authored fiction. It is consistent with the probe where the probe reaches, and it
is marked as authored in `WORK_LOG.md` §4 (G9, G10). No file in this folder claims a probe number
is a production measurement.

## 4. Sources we could not use, and why

| Alias | Status |
|---|---|
| **Author page / *Import & check*** | **Not consulted.** Running it is outside the brief's safety rules for this session (it queues the six admission checks on success). `WORK_LOG.md` §1.4 records the one live call made instead and why it could not queue anything |
| **Admission** (`admission_run`) | **Not run.** All three admission outcomes are `PENDING` in `interim/ADMISSION.md` |
| **The engine's own world schema for composed components** | Only reachable through the Author page. We have the component interfaces and the v1 catalog; that is what `build_catalog.py` transcribes, and nothing more |
| **A published world entry for `software/copperline`** | Does not exist. `catalog.merged.json` adds one for the checker only; it is not a published artifact and has no server-side effect |

## 5. External references

None are introduced by this folder. Where a scenario's arithmetic or mechanism depends on provider
behaviour, the alias resolves in `interim/SOURCES.md`:

- **Prompt caching prices A** — Anthropic prompt caching (multipliers 1.25× write / 0.05× read on
  Opus 5.5 and Sonnet 5.5; usage fields; what invalidates) — rows A1, A3, A12, A13.
- **Prompt caching prices B** — OpenAI prompt caching (write 1.25×, read 0.05× on named models,
  inclusive `input_tokens`, `cached_tokens`) — rows B2, B4, B10, B14.
- **Pi extensions** — the runner-side behaviour behind the scenario in `interim/world/scenario-02`
  (which is not packaged here; see `WORK_LOG.md` §4 G7) — rows P1–P17.

The one cross-source finding recorded there (§3 of that file) is the name collision that
`scenario-03` dramatises: both providers publish a field called `input_tokens` and mean opposite
things by it.
