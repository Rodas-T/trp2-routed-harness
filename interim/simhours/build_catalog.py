#!/usr/bin/env python3
"""Build `catalog.merged.json`: the bundled Sim Hours scenario catalog plus the entries the
Copperline world needs.

WHY THIS FILE EXISTS
--------------------
`scripts/check.py` (the offline equivalent of the Author page's *Import & check*) lints a
scenario against `reference/catalog.json`. That catalog is written for the built-in unit kinds
(`worker`, `outbox`, `external_api`, ...). The Copperline world is a world v2 built only from
**composed components** (kind `component`): `software/model-router`, `software/llm-provider`,
`software/usage-meter`, `software/task-runner`. The bundled catalog therefore knows
`component.observations` as an evidence generator, but has:

  * no world entry for `software/copperline`;
  * no mechanism / fault driver for any composed component's fault hook;
  * no action effect that targets a composed component;
  * no `component_state` grader check.

This script adds exactly those, by **transcribing published facts**, never by inventing them:

  * every mechanism and every param comes from `component_get(domain="software", slug=...)`
    (`doc.faults.<hook>.description` and `doc.faults.<hook>.params`);
  * the world entry's components are the four `use:` refs of `interim/simhours/world.yaml`,
    whose kind in a world v2 is `component` (a composed component);

  * `component.act` IS THE DOCUMENTED EFFECT TYPE. It is listed in the live scenario constraints'
    `allowed.action_effects` (`swan://reference/scenario-constraints`, read 2026-12-10), and the
    live lints `component_refs` (TRP2 2026-12-09) resolve it: `component_action_unknown` when the
    named action is not one the composed component declares, `component_action_params` when the
    params do not fit. It replaces the earlier local `component.action` spelling, which is not in
    that list. **The effect's own param names are still not documented anywhere we can read**: the
    shape below (`component_id`, `action`, `params`) is the local working shape, carried over
    unchanged, so that the checker can lint the rest of the file. Flagged in `WORK_LOG.md` (G2)
    and in every `scenario-*/scenario.yaml` header.

  * `component_state` IS THE DOCUMENTED STATE CHECK (added 2026-12-10). The live constraints list
    it bound to kind `component` (`component_kinds: ["component"]`) with params
    `component_id, field, key, op, value`, reading "the simulated state". The `component_refs`
    lint's `component_field_unknown` refuses a `field` the component does not have, described as
    "a state var or derive the component has" — so a field is a bare name resolved across state
    and derive, not a dotted `state.x` / `derive.x` path. The bundled catalog v1 has no such
    check, so it is transcribed here; the param types below are the local working shape, because
    no surface we can read documents when `key`/`op` are needed or what `op`'s values are. The
    scenarios pass only `component_id`, `field` and `value` (equality: the live `fix_rule` says
    the check reads the field "against a value").

Everything else in the catalog is copied through untouched. Run:

    python interim/simhours/build_catalog.py \
        --catalog <simhours-scenario-author>/reference/catalog.json \
        --out interim/simhours/catalog.merged.json
"""

from __future__ import annotations

import argparse
import copy
import json
from pathlib import Path

WORLD = {
    "id": "software/copperline",
    "version": "1.0.0",
    # A composed component's kind in a world v2 is `component` (glossary). check.py only reads
    # id/kind from this list.
    "components": [
        {"id": "runners", "kind": "component"},
        {"id": "router", "kind": "component"},
        {"id": "provider", "kind": "component"},
        {"id": "meter", "kind": "component"},
    ],
}

EMPTY = {"type": "object", "additionalProperties": False, "properties": {}}


def params(**props):
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": props,
        "required": list(props),
    }


# --- transcribed from component_get (software/<slug>, current.doc.faults) ---------------------
FAULTS = {
    # software/model-router@1.0.0
    "policy_field_renamed": (
        "The policy service publishes a new schema that renames the floor field; the routing "
        "plugin still reads the old name, finds nothing and treats the floor as 0 (failure mode "
        "renamed-field-read-as-default).",
        params(new_field={"type": "string", "default": "min_tier"}),
    ),
    "fallback_ignores_floor": (
        "A router release drops the floor check from the fallback path: a 429 or 5xx on a floor "
        "path falls back to a cheaper tier.",
        EMPTY,
    ),
    "per_process_budgets": (
        "Each process enforces the whole plan budget on its own, so together they send "
        "processes x plan_rpm a minute to one shared key (failure mode "
        "rate-limit-per-process).",
        EMPTY,
    ),
    # software/llm-provider@1.0.0
    "usage_fields_renamed": (
        "The account's default moves to API v2: usage comes back as "
        "input_tokens/output_tokens/cache_read_tokens, so clients reading cached_tokens read "
        "nothing (failure mode renamed-field-read-as-default).",
        EMPTY,
    ),
    # software/task-runner@1.0.0
    "prompt_prefix_changed": (
        "A change puts a per-request value (a timestamp) at the top of the prompt, so the "
        "provider's prompt cache stops matching and no input is cached.",
        EMPTY,
    ),
    "retry_storm": (
        "A client release retries every 429 at once, copies times, without backoff (failure "
        "mode retry-storm).",
        params(
            copies={
                "type": "integer",
                "minimum": 1,
                "maximum": 3,
                "default": 3,
            }
        ),
    ),
    # software/usage-meter@1.0.0
    "double_counts": (
        "A redelivered usage record is counted again (no dedupe on id), so metered spend is "
        "over the bill (failure mode duplicates-on-retry).",
        params(
            share_bp={
                "type": "integer",
                "minimum": 1,
                "maximum": 10000,
                "default": 5000,
            }
        ),
    ),
}

# --- see the module docstring: the documented effect type, local param shape -------------------
COMPONENT_ACTION = {
    "kinds": ["component"],
    "params": {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "component_id": {"type": "string", "pattern": "^[a-z0-9][a-z0-9._-]{0,99}$"},
            "action": {"type": "string", "maxLength": 100, "minLength": 1},
            "params": {"type": "object", "additionalProperties": True},
        },
        "required": ["component_id", "action"],
    },
}

# --- see the module docstring: the documented state check, local param shape ------------------
COMPONENT_STATE = {
    "kinds": ["component"],
    "params": {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "component_id": {"type": "string", "pattern": "^[a-z0-9][a-z0-9._-]{0,99}$"},
            "field": {"type": "string", "minLength": 1, "maxLength": 100},
            # Documented params we do not use: `key` indexes a map-valued field, `op` is the
            # comparison. Neither its vocabulary nor its default is published, so both are
            # accepted here as plain strings and left out of every authored check (equality).
            "key": {"type": "string", "minLength": 1, "maxLength": 100},
            "op": {"type": "string", "minLength": 1, "maxLength": 20},
            "value": {
                "anyOf": [
                    {"type": "string"},
                    {"type": "integer"},
                    {"type": "boolean"},
                ]
            },
        },
        "required": ["component_id", "field", "value"],
    },
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    cat = json.loads(Path(args.catalog).read_text(encoding="utf-8"))
    merged = copy.deepcopy(cat)

    merged["worlds"] = [w for w in merged["worlds"] if w.get("id") != WORLD["id"]]
    merged["worlds"].append(WORLD)

    cat_mech = {m["id"]: m for m in merged["mechanisms"]}
    for name, (description, _schema) in FAULTS.items():
        if name in cat_mech:
            raise SystemExit(f"mechanism {name} already in the bundled catalog")
        merged["mechanisms"].append(
            {"id": name, "description": description, "kinds": ["component"]}
        )
        merged["fault_drivers"][name] = {
            "kinds": ["component"],
            "params": FAULTS[name][1],
        }

    merged["action_effects"]["component.act"] = COMPONENT_ACTION
    merged["grader_checks"]["component_state"] = COMPONENT_STATE

    Path(args.out).write_text(json.dumps(merged, indent=1, sort_keys=True), encoding="utf-8")
    print(
        f"wrote {args.out}: worlds {len(merged['worlds'])}, "
        f"mechanisms {len(merged['mechanisms'])}, "
        f"fault_drivers {len(merged['fault_drivers'])}, "
        f"action_effects {len(merged['action_effects'])}, "
        f"grader_checks {len(merged['grader_checks'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
