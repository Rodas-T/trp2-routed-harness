# world_validate record — `interim/simhours/world.yaml`

**Date:** 2026-12-09. **Tool:** `swan-assist` MCP → `world_validate({world, draft: true})`.
`world_validate` "writes nothing" (its own description); nothing was saved, submitted or published.

## Result — passed

```json
{
  "ok": true,
  "issues": [],
  "storable": true,
  "composition": { "composed": ["runners", "router", "provider", "meter"], "units": [] },
  "world_hash": "sha256:5bc8505eadc46b41d82746f7968c080e8da6b2e52711bd8ab10b6cfbd18f9934",
  "nodes": [
    { "path": "meter",    "use": "software/usage-meter@1.0.0",  "hash": "sha256:8f73fe6ce3fd0143b2a09771f94e750a503f105b5e1f0a122870b8d24a1e6551" },
    { "path": "provider", "use": "software/llm-provider@1.0.0", "hash": "sha256:e9b233d6e504ac8b2f6300a3ea6902e80cf2fdcb3a69050cb0f48865286779a4" },
    { "path": "router",   "use": "software/model-router@1.0.0", "hash": "sha256:b208f988dded029c40b7aa2f7f9698b40005b4e6eb585846c3c0f9f36b24128a" },
    { "path": "runners",  "use": "software/task-runner@1.0.0",  "hash": "sha256:5b93802f1c4cbc0e9c71af32917fcc6fd895910d4ad644ac0574edce0ee06281" }
  ],
  "storage": "world_save_draft stores it as a world v2 version (exact pins: published versions or your own drafts; publishing needs every pinned version published)"
}
```

## What this does and does not prove

| Claim | Status |
|---|---|
| The world document compiles against the live registry, all four refs resolve at their exact published versions, every connector joins an `out` port to an `in` port of the same schema, and the world is storable | **Verified** by the call above |
| The file on disk is valid YAML **as parsed by Sim Hours** | **Verified on 2026-12-09**, differently from how it is described below. `scenario_check` was called with `world.yaml` alone (base64). It returned `compiles: false` with schema errors only — `schema.string_pattern_mismatch` on `id`, `schema.missing` for `components[n].kind / .ports / .params / .fidelity`, `schema.extra_forbidden` for `components[n].use / .layout`. Schema errors mean the text parsed: the file is valid YAML. See the update note below. |
| Admission | **Not run.** No admission check exists for a world; admission is per scenario. |
| Any fault, symptom or run | **None in this record.** The fault probes and the three mechanism probes are in `WORK_LOG.md` §3. `world.yaml` itself holds no fault. |

### Update, 2026-12-09 — what the compile attempt actually showed

The world-only `scenario_check` call is safe to have made (its answer is immediate, and a file that
does not compile cannot be queued for admission), but the result is not what was hoped for:

- it **closes** the "the `.yaml` text was never parsed" gap — the document is valid YAML;
- it **opens** a packaging gap: the import/compile path validates a *v1* world document
  (`kind`, `ports`, `params`, `fidelity`; no `use`/`layout`; no `/` in ids), while `world_validate`
  accepts the *v2* composed-component document. So `world.yaml` cannot be shipped as a file inside
  an import bundle; it has to resolve as a stored world by `id@version`.

`world.yaml` was not edited in response: the content is correct and hashed, and the mismatch is in
the packaging path, not in the world.

## Decisions recorded

1. **Props left unset.** All four components' props have published defaults; the defaults are what
   keep the three planned faults visible — `router.policy_field="floor"`,
   `router.budget_scope="shared"`, `router.fallback_respects_floor=true`,
   `provider.api_version="v1"`, `meter.cached_field="cached_tokens"`. Overriding any of them here
   would neutralise a fault before its scenario plants it.
2. **No `protocol` on connectors.** The live composed interfaces declare a `connector`
   (`query`/`stream`) per port but no transport protocol, so none is written rather than guessed.
   A probe showed `protocol` is silently accepted in a v2 connector (`world_validate` returned no
   issue), but "accepted" is not "documented": it is omitted.
3. **Schema probes** (all `world_validate`, all writing nothing): unknown top-level and
   component-instance keys are rejected (`schema.additionalProperties`); `context` is an open
   object (nested free-form keys accepted) and is therefore display-only context; a wrong port
   direction is refused with `port_direction` and a port hint; an unknown prop is refused with
   `prop_unknown` and the list of props the component takes.

## Second pass, 2026-12-09 — re-validated, and the packaging gap proved

Run after the two bundles gained their `call_pattern_cited` fix checks (`WORK_LOG.md` §10).

**World, exact current bytes.** Parsed locally with PyYAML, sent as an object:

- `world_validate({world, draft: true})` → `ok: true`, `issues: []`, `storable: true`, same
  `world_hash: sha256:5bc8505e…f9934` as the first record above.
- `world_compose({world, draft: true})` → `ok: true`, `issues: []`, same hash.

The identical hash also proves the byte transfer used for `scenario_check` did not alter the file.

**The world is not stored.** `world_agent_pack({id: "software/copperline"})`, with and without the
hash, answers `{"error": {"code": "not_found", "message": "no such world version you can read"}}`.
So the `not verified as stored` bullet above is now a verified *absence*, not a doubt.

**Scenario admission did not run.** `scenario_check`, four read-only calls:

| Files | Result |
|---|---|
| `world.yaml` + S01's three | `compiles: false`; 76 issues (32 `schema.missing`, 20 `schema.extra_forbidden`, 20 `schema.model_type`, 2 `schema.string_pattern_mismatch`, 2 `world_v1_not_v2`); `scenario: null`, `report: null` |
| `world.yaml` + S03's three | identical shape and counts |
| `world.yaml` alone | 38 issues, 1 `world_v1_not_v2` |
| S01's three, no world | 1 issue, `world_compile` "1 world issue(s)" |

`world_v1_not_v2` is the tool's own explanation: a bundled `world.yaml` is read as a v1
(data-platforms) document. The file already has the v2 form that message describes (`domain:`,
`<domain>/<slug>` id, `use:` components), so the document is right and the bundling path is the
obstacle. Without the file, the world cannot be resolved by id because it was never stored.

**Local lint after the fix-check edit:** `check.py` → **0 errors**, 1 warning
(`no_tempting_shortcut`) for both bundles. With `world.yaml` added, the same checker crashes in the
v2 connector shape (`AttributeError` at `check.py:434`) — the v1-only limitation above, unchanged.

## Third pass, 2026-12-10 — the fix checks are now `component_state`

The two bundles' `fix_checks` were replaced (`WORK_LOG.md` §11): `component_state` on
`router`'s derive `floor` (S01) and `provider`'s derive `version` (S03). Both public halves also
changed their effect type from the local `component.action` to the documented `component.act`.
`world.yaml` was **not** touched, and this pass made no live call: the local checker ran against the
transcribed catalog, and the component internals the checks read were read from `component_get` on
2026-12-10 (`WORK_LOG.md` §11.2).

**Local lint:** `check.py` → 0 errors, 1 warning (`no_tempting_shortcut`) for both bundles. The
`component_state` check and the `component.act` effect are visible to it only because
`interim/simhours/catalog.merged.json` now carries them (42 grader checks). Against the bundled
catalog, the same run reports `effect_unknown: component.act` and `check_unknown: component_state`.

The world hash in the first two records is unaffected: `world.yaml` did not change.

## Still outstanding (known gaps)

- The `.yaml` text is valid YAML and compiles as a v2 world, but the import/compile path used by
  `scenario_check` reads a bundled world as v1. Nothing has been imported, saved, submitted or
  published; storing the world (`world_save_draft`) is the one missing step and it is a write.
- `scenario-01` and `scenario-03` are written and pass every offline lint, now with a real
  `component_state` repair check (`WORK_LOG.md` §11.5). `scenario-02` is not packaged
  (`WORK_LOG.md` §4 G7, §11.6).
- No admission check has produced a result. The unverified items are §11.7's: whether a bare `field`
  resolves across state and derive, whether `op` is required (none is passed), whether
  `component.act` forwards the action's `params`, and the effect's param names.
