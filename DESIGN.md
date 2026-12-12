# DESIGN.md — how the router is built

The router is a Pi extension in [`.pi/extensions/router/`](.pi/extensions/router/). It registers a
virtual model `router/auto` and a `/route` command. This is the design **as built** on 2026-12-12,
not a plan; no real provider has been called. Evidence is the unit suite, a fake-provider harness
(`interim/simhours/WORK_LOG.md` §14) and a real-build policy load (§16).

## 1. Why a virtual model

Pi changes models with `pi.setModel()` or with a virtual model whose `route(request, ctx)` returns
the physical model for the next request. The router uses the virtual model: the selection stays
`router/auto` while the trace records the physical model that ran. `setModel()` per request would
add a `model_change` entry for every switch and make `/route off` ambiguous.

`route()` returns `{ model, thinkingLevel, state }`; Pi persists that state on the branch and
returns it next request, so tier, phase and counters survive turns. Verified against Pi 1.9.1
(`WORK_LOG.md` §13): `route()` runs, the returned model streams, the selection stays virtual. A
mid-run change taking effect at the next LLM call is a separate case and is not verified (§9).

## 2. Modules

Seven files, one per concern: `index.ts` (Pi glue, caps, `/route`, traces), `policy.ts` (defaults,
loading, validation), `economics.ts` (cost, break-even), `rules.ts` (signals → decision),
`classifier.ts` (one LLM call), `state.ts` (branch JSON), `trace.ts` (JSONL). Only `index.ts`
imports Pi, so `node --test` runs on plain Node. Policy owns lists, keywords, thresholds, caps and
the floor; `index.ts` holds no price. Rule order and logic are code (`rules.ts:102-199`). There is
no shared engine interface: `index.ts` calls `evaluateRules()` and `classifyTier()` directly, so an
engine is swapped only by editing that file.

## 3. Levels of routing

One level only: per LLM request inside a session. The router receives the messages, Pi's persisted
state and context usage, and returns a model and thinking level. The context is Pi's own history,
prompt and tools; the router does not rewrite it.

The brief's second level — a sub-task with fresh context and a written spec — is **not
implemented**: no sub-agent, spec assembly or child context.

## 4. Switch economics

Rates are USD per million tokens from `model.cost`:

```
call_cost = (uncached×input + prefix×prefixRate + output×output) / 1e6
prefixRate = cacheRead (warm) | cacheWrite (cold, 5-minute) | 2×input (cold, 1-hour)
stay      = input×in_old + prefix×prefixRate_old + output×out_old
switch    = input×in_new + prefix×prefixRate_new + output×out_new
switch pays on the next call  ⟺  stay > switch + minExpectedSavingUsd
```

**4.1 Inputs.** Prefix size comes from the last successful usage; with none, the gate is skipped.
Input is estimated as `ceil(chars / 4) + 256` tokens and output as 512
(`economics.ts:62-67,174-176`). Estimates round up, so a favourable guess cannot manufacture a
saving. The floor is on modelled saving, not the bill; some paying switches are declined.

**4.2 Caps.** `maxSwitchesPerTurn` (1) and `maxSwitchesPerSession` (8) are checked first; a capped
switch becomes a hold marked `gated: true` (`index.ts:353-361`).

**4.3 Break-even.** `cacheBreakEvenRatio = stayPrefixRate / switchPrefixRate`, from the modes
actually used (`economics.ts:75-87,168-171`). For a warm stay against a 5-minute switch write that
is `cacheRead_old / cacheWrite_new`; a cold stay uses its write rate, and a 1-hour write is
`2 × input`. Above 1 the prefix terms favour switching. At read 0.05× and 5-minute write 1.25× the
warm case is exactly "more than 25× cheaper per input token". The policy has no multiplier: on
other rates and modes 25 would be wrong, so the gate compares real rates and traces the ratio.

## 5. Request pipeline

```
policy (boot / session_start / each /route)
→ state from the branch
→ signals: reason, user text, tool errors, edits, failed stop reason, context tokens
→ rules: hold | switch(tier) | utility | classifier
→ classifier: only on "classifier"; answer or undefined
→ resolve tier: catalog + availability + price
→ cost gate → caps → clamp thinking level
→ update state, trace, return { model, thinkingLevel, state }
```

`route()` throwing ends the run, so every branch returns a model. A failed classifier, missing
price, unknown tier or refused switch never becomes an exception.

## 6. Cache and context handling

- **Continuations hold** the current model: the prefix is warm. **Edits also hold** for the turn.
- **Escalate effort, not model**: repeated tool errors raise the thinking level on the same model;
  a switch would pay a cache write for the whole prefix.
- **Retries differ**: provider pressure moves to strong once; context overflow holds at mid,
  because compaction already rewrote the prefix.
- **Compaction is not observed**: no `session_before_compact`, and the prefix is not invalidated;
  only the overflow rule reacts.
- **Thinking blocks and tool formats are not handled**: Pi drops another model's thinking blocks,
  providers format tools differently, and there is no `before_provider_request`.

## 7. State, traces and `/route`

`RouterState` is small JSON: tier, phase, thinking level, last physical model, switch counters,
turns, spend/calls and last decision. `normalizeState()` accepts anything and returns a valid
state.

One JSONL file per session at `<cwd>/.pi/router/traces/<sessionId>.jsonl`; every record carries
`v`, `ts`, `type`, `session` and `policyHash`. Types: `session_start`, `route_decision`, `usage`,
`model_select`, `cache_warming`, `command`; `route_decision` holds the reason, from/to, engine,
rule, action, gate result, estimate, economics, caps, prefix and a `cache` object (`state`,
`modelled`, `ageMs`, `ttlMs`, `retention`, `source`). The cache state is **estimated** from
message timestamps and catalog metadata; it is not a provider-confirmed cache hit.

Records are synchronous. The user message is a 12-character SHA-256 prefix, not text
(`redactMessageText: true`). At `maxFileBytes` the file rotates; a blocked rename keeps appending.

`/route on` selects `router/auto`. `/route off` tries `state.lastPhysical`, `defaults.offModel`,
the branch's last `model_change`, then the first available non-virtual model; the first Pi accepts
wins. `/route status` prints selection, policy, tiers, spend/calls, trace path and the last
decision. **No end-of-task receipt.**

## 8. Limits and failure containment

- **Cache lifetime is modelled, not observed**: age is inferred from the previous request-start
  timestamp and the catalog's `model.promptCache`, and retention from the last write's 1h split.
  A switch is assumed to pay a full write, priced at 2 × base input for a 1-hour write. Failed and
  aborted requests are ignored as cache evidence, because Pi does not guarantee their write
  completed; that can make the age look older, never newer. No real provider call has validated a
  TTL or a hit.
- **Catalog price ≠ invoice**: modelled cost only.
- **One provider** in the shipped policy; the assignment's two-provider pool is not met.
- **The classifier provider is absent**, so rules plus mid-tier fallback is what runs.
- **No cost ceiling per task, latency target or sensitive-path floor.**
- **No task outcome or receipt**, so no per-task cost or cache hit rate.
- **`cache_warming_decision` is logged and ignored**; veto semantics unverified. Pi's idle cache
  warmer can refresh an entry without appending a conversation message, so the router's modelled
  age can be older than the provider's real entry (and so read as expired when it is warm).

Failure handling: an invalid policy falls back to defaults with errors surfaced; a tier with no
model is warned at startup and a switch to it holds; no model at all throws with the policy path;
unpriced models are excluded unless nothing priced exists; unsupported thinking levels are
clamped; a trace write failure warns and continues.

## 9. Evidence status

Verified on 2026-12-12: **58 unit tests** over policy, economics, rules, classifier fallbacks,
state and traces; **29/29 checks** in a throwaway RPC harness against a fake three-model provider
(holds, gated and allowed switches, classifier fallback, continuation hold, `/route on`,
`/route off`, traces, usage); and the real policy loaded by Pi, where no credentials produce three
unavailable-tier warnings and a trace.

Not verified or claimed: any real provider call or invoice, the classifier answering, the 25×
boundary against real caches, a mid-run change at the next LLM call, a Harbor run proving the
plugin loaded. See [`KNOWN_GAPS.md`](KNOWN_GAPS.md) and [`CLAIMS.md`](CLAIMS.md).
