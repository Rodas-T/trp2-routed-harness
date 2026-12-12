# POLICY.md — the router's configuration surface

The router is `.pi/extensions/router/`. This file describes **policy**, not code. The code that
reads it is [`index.ts`](.pi/extensions/router/index.ts) and
[`policy.ts`](.pi/extensions/router/policy.ts); the arithmetic lives in
[`economics.ts`](.pi/extensions/router/economics.ts).

Everything below is implemented and covered by the unit suite
(`node --test .pi/extensions/router/tests/` → 58/58 passing, run 2026-12-12). Nothing here
describes a run against a real provider; see [`KNOWN_GAPS.md`](KNOWN_GAPS.md).

---

## 1. Where policy comes from

Loaded once at extension start, and again on `session_start` and on every `/route` invocation,
in this order — first hit wins:

| Order | Source | Intended use |
|---|---|---|
| 1 | `$PI_ROUTER_POLICY` | tests and evaluation runs (explicit, reproducible) |
| 2 | `<cwd>/.pi/router/policy.json` | the project policy committed with the repo |
| 3 | `~/.pi/agent/router/policy.json` | a user-wide default |
| 4 | built-in `DEFAULT_POLICY` in `policy.ts` | last resort |

A partial file is **merged over the defaults**: scalars override, arrays replace (they do not
concatenate, so a shorter keyword list means exactly that list). An unknown key is carried
through harmlessly but never read.

**Invalid policy is loud, not silent.** If the file cannot be parsed, or any field fails
validation, the router discards the whole file, falls back to the built-in defaults, and
notifies the user once with the exact error. `/route policy` shows the loaded path, a content
hash, and the error/warning list. The hash is also stamped on every trace record, so a trace
can be tied to the policy that produced it.

A test (`policy.test.ts`) loads the repository's own `.pi/router/policy.json` and asserts it
validates and is the file that actually loads. This exists because the shipped policy once
carried a `switchBreakEvenRatio` field the gate no longer read; the guard makes that class of
drift a test failure instead of a documentation bug.

---

## 2. What can be configured

### 2.1 The virtual model

```json
"virtualModel": {
  "provider": "router",
  "id": "auto",
  "name": "Copperline Auto",
  "thinkingLevels": ["low", "medium", "high"],
  "contextWindow": 200000,
  "maxTokens": 32000
}
```

`router/auto` is what the user selects (`/route on`). Pi keeps it as the session's selected
model and calls the router's `route()` before each request. Renaming `id` renames the model the
user sees; the router reads it back from policy rather than hard-coding it.

`thinkingLevels` is the set Pi offers for the virtual model. It does **not** mean every
physical model supports all three: `clampLevel()` downgrades to `off` for non-reasoning models
and consults `thinkingLevelMap` where a model maps a level to `null`.

### 2.2 Defaults and the three tiers

```json
"defaults": {
  "offModel": "anthropic/claude-sonnet-4-6",
  "utilityModel": "anthropic/claude-haiku-4-5",
  "thinkingLevel": "medium",
  "tiers": {
    "cheap":  ["anthropic/claude-haiku-4-5"],
    "mid":    ["anthropic/claude-sonnet-4-6", "anthropic/claude-sonnet-4-5"],
    "strong": ["anthropic/claude-opus-4-7", "anthropic/claude-opus-4-5"]
  }
}
```

- Each tier is an **ordered preference list**, not a single model. `resolveTier()` walks it and
  picks the first entry that (a) exists in Pi's catalog, (b) Pi reports as available
  (`modelRegistry.getAvailable()` — i.e. credentials configured), and (c) has a price. An
  unpriced model is only used if nothing priced is reachable, so the economics gate is never
  fed invented rates.
- `offModel` is the first candidate for `/route off`.
- `utilityModel` handles requests with `reason: "direct"` — Pi calls the router outside the
  agent loop (summaries, helpers). Paying Sonnet rates for a title is waste.
- `thinkingLevel` is the level used when the decision does not name one.

### 2.3 Economics

```json
"economics": {
  "minExpectedSavingUsd": 0.02,
  "maxSwitchesPerTurn": 1,
  "maxSwitchesPerSession": 8,
  "assumePrefixCacheMissOnSwitch": true
}
```

- **`minExpectedSavingUsd`** — the floor a switch must clear on the *next call*. Saves smaller
  than this are treated as noise and the router holds. This is the only economic threshold in
  policy, because it is a business preference rather than arithmetic.
- **`maxSwitchesPerTurn` / `maxSwitchesPerSession`** — hard caps. Reached, a switch request
  becomes a hold, and the trace marks it `gated: true`. A router that oscillates between models
  is a cost bug shaped like a feature.
- **`assumePrefixCacheMissOnSwitch`** — when true (the default, and the assumption the interim
  submission uses), a model change pays a **cache write** for the whole prefix on the new model
  instead of a cache read. Turning it off makes switches look cheaper; it is not known to be
  true of any real provider.

**Prices are deliberately not here.** Every rate comes from Pi's catalog (`model.cost`, USD per
million tokens). The policy may choose between models; it may not assert a price. Consequence:
swapping a provider or editing `models.json` changes the arithmetic without editing the policy.

**There is no break-even multiplier here either.** An earlier draft had
`economics.switchBreakEvenRatio: 25`. It was removed: the gate compares the two models' real
catalog rates, and "the new model must be more than 25× cheaper per input token" is what that
comparison reduces to *at Anthropic's 0.05× read / 1.25× write multipliers*, not an independent
knob. Configuring it would duplicate a derived number and could contradict the provider's
actual prices. The derivation is in [`DESIGN.md`](DESIGN.md) §4.

### 2.4 Rules

```json
"rules": {
  "cheapKeywords": ["typo", "rename", "format", "lint", "comment", "boilerplate", "changelog"],
  "strongKeywords": ["architect", "design", "refactor", "debug", "migration", "optimi",
                     "race condition", "prove", "root cause"],
  "minClassifierChars": 12,
  "escalateAfterToolErrors": 3
}
```

- Keyword lists are matched case-insensitively as substrings against the **last user message
  only**. Cheap is checked first, so "rename the architect module" goes cheap.
- `minClassifierChars` — below this length the router holds rather than paying for a
  classifier call to judge three words.
- `escalateAfterToolErrors` — this many failed tool results since the last user message
  escalates **reasoning effort on the same model**, not the model. See DESIGN.md §5 for why.

### 2.5 Classifier

```json
"classifier": {
  "enabled": true,
  "provider": "typesafe",
  "model": "jev-latest",
  "timeoutMs": 8000,
  "minConfidence": 0.6
}
```

The second engine, consulted only when the rules engine returns `needs-classifier` — i.e. a new
user turn, no keyword match, enough text. `timeoutMs` bounds the call; `minConfidence` rejects a
timid answer. Any failure (no such model, no credentials, timeout, abort, malformed reply,
low confidence) returns `undefined` and the router falls back to the **mid tier**, recorded as
`engine: "fallback"`, `ruleId: "classifier-unavailable"`. The classifier can slow a routing
decision but cannot fail a request.

The default provider `typesafe` / model `jev-latest` is what the reference implementation
(`pi-jev-router`) uses. It is *not* present in this environment's catalog, so here the
classifier is effectively disabled and the fallback is always taken. That is honest and
tested (`classifier.ts` unit tests cover every failure path); it is also listed in
[`KNOWN_GAPS.md`](KNOWN_GAPS.md).

### 2.6 Trace

```json
"trace": {
  "enabled": true,
  "dir": "traces",
  "redactMessageText": true,
  "maxFileBytes": 5000000
}
```

Files land at `<cwd>/.pi/router/traces/<sessionId>.jsonl`. `redactMessageText: true` writes a
12-hex-character SHA-256 prefix of the user message instead of the text — enough to compare two
traces, not enough to leak a customer's message into a log. Rotation at `maxFileBytes` renames
the full file and continues in `<sessionId>.1.jsonl`; nothing is truncated or dropped.

---

## 3. The shipped policy

[`.pi/router/policy.json`](.pi/router/policy.json) is the project policy: the default virtual
model, three Anthropic tiers, a $0.02 floor, one switch per turn and eight per session,
classification on, redacted traces on. It is the file the guard test loads.

Two properties of it are worth stating because they are choices:

1. **Every tier is one provider.** Anthropic Haiku 4.5 is cheap, Sonnet 4.6 mid (4.5 as a
   second preference), Opus 4.7/4.5 strong. A cross-provider pool would exercise the
   multi-provider requirement; this one does not, and the final assignment's model-pool
   requirement is therefore **not met** by this policy. See KNOWN_GAPS.md.
2. **The tiers are 1 / 3 / 5 USD per million input tokens** for Haiku 4.5, Sonnet 4.6 and
   Opus 4.7 — read on 2026-12-12 from the catalog data shipped with `@earendil-works/pi-ai`
   1.9.1 (`dist/providers/data/anthropic.json`), not asserted from memory. That is 5× from
   cheapest to most expensive, so the gate can move between tiers, which is what the
   fake-provider integration run demonstrates.
3. **The mid tier is a two-entry list on purpose.** The catalog shipped with Pi 1.9.1 has no
   `claude-sonnet-4-5`; it has `claude-sonnet-4-6`. The pair means a newer or older catalog
   resolves to a real model instead of failing the first request. The startup warning
   introduced for exactly this case is described in §5.

---

## 4. Operating it

| Command | Effect |
|---|---|
| `/route` or `/route status` | selection, policy path, resolved tier → model, session spend and calls, trace path, last decision with engine/rule/saved |
| `/route on` | selects `router/auto` |
| `/route off` | restores a physical model: branch `lastPhysical` → `defaults.offModel` → last `model_change` on the branch → first available non-virtual catalog model |
| `/route policy` | path, content hash, validation errors and warnings |
| `/route trace` | the files this session has written |

`/route off` is the escape hatch. If every candidate is refused, it says so with the last error
and leaves the selection unchanged rather than pretending to have switched.

---

## 5. What policy does not control

- **Which model a tier resolves to when the preferred one is unavailable.** The order is the
  policy; the availability filter is Pi's. A tier with no reachable model is reported at
  `session_start` with a warning naming the tier and the policy path, and recorded in the
  trace as `unavailableTiers` — it does not wait to fail the first request.
- **The trace schema.** Field names are code, versioned by `v: 1` on every record; policy only
  chooses directory, redaction and size.
- **Prices, multipliers, and the 25× boundary.** Catalog and arithmetic, respectively.
- **Whether a cache is per-model or per-provider.** Unknown; the gate takes the conservative
  reading (see DESIGN.md §6).
