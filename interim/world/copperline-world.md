# Copperline — the agent platform as the people who run it see it

**World file for the TRP2 Week 1 interim.**
Status: Markdown draft. Not imported. No Admission result. See `../ADMISSION.md`.

> **Reading convention.** Every technical mechanism below is marked. `[DOCUMENTED]` means
> quoted from a cited source. `[HYPOTHESIS]` means invented behaviour of Copperline's own
> software. `[ILLUSTRATIVE]` means invented sample data. `[ASSUMPTION]` means taken from the
> brief without independent verification. Aliases (`Prompt caching prices A`, etc.) resolve
> in [`../SOURCES.md`](../SOURCES.md).

---

## 1. The company

**Copperline** is a payments company in Toronto. 220 engineers. It moves money for
marketplaces: payouts, ledgers, reconciliation, fraud screening, and the boring settlement
work in between.

Most engineering work now runs through a coding agent. The internal tooling team
standardised on **Pi** because it is small enough to read end to end — a property the
security review cares about more than any benchmark.

Two years of growth took the agent bill from roughly $40k to roughly $95k a month.
Nobody can say which half of that is useful work.

### The mandate

The VP of Engineering sent this to the tooling team:

> Our agent bill doubled in two quarters. Every vendor tells me their router halves it with
> no loss of quality, and none of them will show me how it decides. My engineers already
> distrust tools that switch models behind their backs. I want a router we can read and
> switch off, that tells an engineer what it did, and that proves on our kind of work what
> it saves and what it costs us in failed tasks. If the honest answer is that routing
> doesn't pay for us, I want that answer.

That sentence — *if the honest answer is that routing doesn't pay* — is the reason the
platform team keeps a pinned-model baseline running alongside the router at all times.

---

## 2. The people

| Person | Role | Owns | Paged for |
|---|---|---|---|
| **Dana Whitfield** | VP of Engineering | The mandate, the budget line | Nothing directly; receives the weekly summary |
| **Priya Raman** | Staff engineer, Platform/Tooling | `copperline-router`, `policy.yaml`, the decision engines | `RouterThrash`, router correctness |
| **Marco Silva** | Platform engineer, on-call | The Pi rollout, the gateway, engineer support | `AgentSpendAnomaly`, `CacheHitRateLow` |
| **Ajay Patel** | Payments code owner | `payments/`, `ledger/`, `auth/` | Anything the router does to a money-path change |
| **Yuki Tanaka** | FinOps analyst | Provider invoices, cost allocation | Invoice-vs-dashboard reconciliation |
| **Sam Okafor** | SRE | CI runners, trace pipeline, dashboards | Trace loss, runner capacity |
| **The engineers** | ~220 | Their own tickets | Nothing; they complain in `#agent-platform` |

Ownership matters for the scenarios: the router's defects belong to Priya, Pi's behaviour
belongs to Marco (who owns the Pi version pin), and provider-reporting defects land on
Yuki first because FinOps is who notices an invoice that disagrees with a dashboard.

---

## 3. What an engineer sees

An engineer opens a terminal, runs `pi`, and works. They do not see a router. What they can
see, if they look:

```
$ pi
  copperline-router 0.4.1   policy v0.3   engine: rules-v1   [routing: on]
```

- **Footer** — the active model, the reasoning effort, and a per-session cost figure. Pi
  itself reports per-message usage as `{input, output, cacheRead, cacheWrite}` and totals it
  into the footer and `/session` `[DOCUMENTED]`.
- **`/route`** — a plain-words explanation of the last few decisions:
  ```
  $ /route
  3 decisions this session.
  14:07:12  stayed on claude-opus-5-5 (high)   reason: prefix warm, switch would cost 12.5x this call
  14:09:40  stepped down to claude-sonnet-5-5    reason: 3 turns without a passing test; save 50% per call
            estimate: stay $0.0125 / switch $0.1560  -> predicted switch saving 0.5x
  14:11:02  stepped back up to claude-opus-5-5   reason: test failed twice on the cheap model
  /route off turns routing off and pins claude-opus-5-5.
  ```
  `[ILLUSTRATIVE]` — the numbers are the arithmetic of `scenario-01`, not a real session.
- **Receipt** — at the end of a task, a short block: the model mix, the total cost, the
  cache hit rate, and the *estimated* cost of staying pinned to configuration A's model,
  labelled as an estimate:
  ```
  Task receipt — 22 LLM calls — 2.25 USD — cache hit rate 0.58
  models: claude-opus-5-5 (15 calls), claude-sonnet-5-5 (7 calls)
  pinned to claude-opus-5-5 (estimate): 0.63 USD
  [ILLUSTRATIVE]
  ```
- **Kill switch** — one command, `/route off`, returns Pi to a single pinned model and stops
  writing decisions. It does not uninstall the plugin, so the traces stay continuous.

An engineer who distrusts the router has three moves: read `/route`, run `/route off`, or
ask Priya. All three are documented in the internal wiki page `agent-platform/router`.

---

## 4. The plugin

`copperline-router` is a Pi extension `[HYPOTHESIS]` — it is the thing this repository will
build in the final submission. It is described here as it is *intended* to work, because
the scenarios are about how it fails.

### 4.1 Shape

```
copperline-router/
  policy.yaml            # the rules a non-engineer can read; versioned
  engines/
    rules-v1.ts          # no LLM; session features and thresholds
    jev-v1.ts            # hosted decision model, returns a suggestion + confidence
  router.ts              # asks the engine, applies the policy, prices the switch, logs
  receipt.ts             # end-of-task receipt
  commands/route.ts      # /route and /route off
```

The split that the brief demands and that the grading rubric checks: **an engine suggests;
the policy decides.** An engine returns a model, an effort and a confidence. It cannot
return a decision. It cannot go below a floor.

### 4.2 The policy file

`policy.yaml`, version **0.3**. Readable by a non-engineer. Abridged here to the rules the
scenarios touch:

```yaml
version: 0.3
allowed_models: [claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5, <openai-model>]
cost_ceiling_per_task_usd: 2.50
latency_target_p50_ms: 2500

sensitive_paths:
  minimum_tier: opus            # never below claude-opus-5-5
  paths: ["payments/", "ledger/", "auth/", "settlement/"]
  detected_from: edited_paths   # NOT from ticket text

step_up_when_any:
  - failing_tests_two_turns
  - failed_command_two_turns
  - same_region_edited_three_times
  - turns_without_progress >= 3

step_down_when_all:
  - last_two_calls_succeeded
  - no_sensitive_path_touched
  - engine_confidence >= 0.7

never_switch_when_any:
  - prefix_tokens > 40000 and cache_age_s < 300   # warm and big: a switch is a write
  - tools_changed_this_turn
  - minutes_to_deadline < 5

switch_cost_model:
  cache_ttl_seconds: 300          # provider default 5-minute lifetime
  assume_warm_across_model: true  # <-- the defect in scenario-01 lives here [HYPOTHESIS]
```

The last line is a plant. It is the bug.

### 4.3 The decision record

Every decision is one JSONL line. This is the object the final submission's rubric calls a
"decision record", and it is the object a responder reads first.

```json
{"ts":"2026-12-10T14:09:40.118Z","session":"s-7f2a","task":"T-1042","level":"between_calls",
 "turn":19,"engine":{"name":"rules-v1","model":"claude-opus-5-5","effort":"high","confidence":0.72},
 "policy_rule":"step_down_when_all","floors_checked":["not_sensitive_path"],
 "estimate":{"prefix_tokens":62410,"cache_age_s":41,"cache_state":"warm",
             "stay_usd":0.0125,"switch_usd":0.0062,"switch_assumes":"warm_read"},
 "decision":"switch","to":{"model":"claude-sonnet-5-5","effort":"high"},
 "usage":{"uncached":0,"cache_read":0,"cache_write":62410,"output":812,"reported_cost":0.1641},
 "outcome":null}
```

`[ILLUSTRATIVE]` — this line is constructed to show the shape, and its numbers are the
arithmetic of `scenario-01`. Note the gap it exposes: `switch_usd` was computed with
`switch_assumes: warm_read`, and the actual usage line reports a **cache write of 62,410**,
not a read. The record predicted 0.0062 and reality charged 0.1560.

### 4.4 Where the records go

`traces/<date>/<session>.jsonl` on the engineer's machine, shipped by `trace-shipper` to
`s3://copperline-agent-traces/` within a minute, and indexed by task id. CI runs ship to the
same place from the runner. The pipeline is Sam's; the schema is Priya's.

---

## 5. The model pool

Four models, two providers, chosen so the most expensive costs 40x the cheapest per input
token `[ILLUSTRATIVE]` choice, `[DOCUMENTED]` prices.

Prices below are Anthropic's published per-million-token rates, read 8 December 2026
(`Prompt caching prices A`). Columns are: base input / 5-minute cache write / 1-hour cache
write / cache read / output.

| Model | Input | Write 5m | Write 1h | Read | Output |
|---|---|---|---|---|---|
| `claude-opus-5-5` | $4.00 | $5.00 | $8.00 | $0.20 | $20.00 |
| `claude-sonnet-5-5` | $2.00 | $2.50 | $4.00 | $0.10 | $10.00 |
| `claude-haiku-5-5` (prompts ≤100k) | $0.10 | $0.125 | $0.20 | $0.01 | $0.50 |
| `claude-haiku-5-5` (prompts >100k) | $0.50 | $0.625 | $1.00 | $0.05 | $2.50 |

Plus one OpenAI model at the GPT-5.6 tier, used as the cheap arm of the Best comparison.
**Its dollar rate is deliberately not restated here**: only its cache multipliers and
minimums were verified (`Prompt caching prices B`), so the plugin reads its rate from the
provider price sheet at runtime. Writing a number we did not check would be worse than
pointing at the sheet.

Cache multipliers, verified:

- Anthropic 5-minute write **1.25x** base input, 1-hour write **2x**, read **0.1x** with per
  model exceptions — **0.05x** for Opus 5.5 and Sonnet 5.5 `[DOCUMENTED]`.
- OpenAI GPT-5.6-and-later: write **1.25x** for the default 30-minute lifetime, **2.5x** for
  a 12-hour lifetime; read **0.1x**, or **0.05x** on four named GPT-6.x models. Earlier
  OpenAI models carry **no additional cache-write charge** `[DOCUMENTED]`.

### Why the pool is shaped this way

Configuration **A** is `claude-opus-5-5` at default effort. Configuration **B** is
`claude-haiku-5-5` at default effort. **Best** is the plugin. The gap between A and B is
40x on input and 40x on output, which is wide enough that any saving the router claims is
visible above noise, and wide enough that a mispriced switch is also visible.

The middle model, `sonnet-5-5`, exists because a router that only ever picks the extreme
ends is not a router. It is also the model that makes `scenario-01` expensive: it is
**2x** cheaper than Opus, and 2x is nowhere near enough.

---

## 6. How the providers' caches behave

This is the part of the world that the scenarios rest on, so it is stated carefully and
separated from what we merely assume.

### 6.1 Documented

**Anthropic** (`Prompt caching prices A`):

- The cache covers `tools` → `system` → `messages`, up to the breakpoint. A change at one
  level invalidates that level and everything after it. Changing **tool definitions**
  invalidates the entire cache `[DOCUMENTED]`.
- Default lifetime is **5 minutes**; a 1-hour TTL is available at 2x the write price. The
  lifetime is measured **from the start of the request** that writes or reads the entry, so
  time spent generating counts against it `[DOCUMENTED]`.
- A prompt below the model's minimum cacheable length is "processed without caching, and no
  error is returned" — check `cache_creation_input_tokens` and `cache_read_input_tokens`;
  if both are 0, nothing was cached `[DOCUMENTED]`. Minimums: 512 tokens for Opus 5.5,
  Sonnet 5.5 and Haiku 5.5 `[DOCUMENTED]`.
- Changing thinking parameters **always** invalidates message blocks, and on some models
  tool and system caches too; changing `output_config.effort` can do the same. Setting
  effort to the model's default is equivalent to omitting it `[DOCUMENTED]`.
- **Usage fields are exclusive.** `total_input_tokens = cache_read_input_tokens +
  cache_creation_input_tokens + input_tokens`, where `input_tokens` counts only what comes
  after the last breakpoint `[DOCUMENTED]`.
- A cache entry only becomes available after the first response **starts** `[DOCUMENTED]`.

**OpenAI** (`Prompt caching prices B`):

- Minimum cacheable prefix is **1,024 visible input tokens** on GPT-5.6 and later; it varies
  by request settings on earlier models. Reported `cached_tokens` rounds down to a multiple
  of 128 and excludes hidden system tokens `[DOCUMENTED]`.
- Cache entries live on individual machines. "A request can reuse a cached prefix only if it
  reaches a machine holding a matching entry that has not expired", and traffic above 15
  requests per minute "can lead to overflow routing" `[DOCUMENTED]`.
- Caches are not shared across organisations or regional processing boundaries. Routing for
  a given model depends on machine load, a hash of the initial tokens, and `prompt_cache_key`
  `[DOCUMENTED]`. **"A different model can use different weights and caching behavior"**
  `[DOCUMENTED]`.
- **Usage fields are inclusive.** `input_tokens` is the total; ordinary input is
  `input_tokens - cached_tokens - cache_write_tokens`. "Do not add `cache_write_tokens`
  again after counting its two components" `[DOCUMENTED]`.
- Lifetimes: `"in_memory"` entries "typically remain active for around 5 to 10 minutes of
  inactivity, up to one hour"; GPT-5.6 offers 30-minute or 12-hour minimum lifetimes
  `[DOCUMENTED]`.

### 6.2 Assumed, not documented

- **A cached prefix cannot be reused by a different model.** Neither price sheet states this
  as a rule. Both make cache behaviour model-dependent, and the brief treats a switch as a
  guaranteed miss, so the world adopts it — but it is marked `[ASSUMPTION]` everywhere it is
  load-bearing. If we later observe a counter-example, `scenario-01` needs rewriting.
- **Reasoning effort changes keep or break the cache differently per provider.** Anthropic
  documents that changing thinking parameters or effort *can* invalidate the prefix
  `[DOCUMENTED]`; OpenAI documents nothing equivalent for effort. We assume the practical
  rule "effort change on Anthropic = possible miss, on OpenAI = unknown" `[ASSUMPTION]`.

### 6.3 Pi's own cache economics

Pi is not passive here. It has a `cache_warming_decision` event that fires before each
prompt-cache refresh, carrying **its own** `warmCost`, `missCost` and
`continuationProbability`, and its decision `"warm" | "stop"`. An extension may override it,
last handler wins `[DOCUMENTED]`.

That means Copperline's world has **two** estimators that can disagree: Pi's and the
plugin's. The plugin's `/route` output is the one engineers read; Pi's footer cost is the one
they can also see. When they disagree, the engineer believes neither.

Pi also lets an extension rewrite the outgoing payload in `before_provider_request`, which
the documentation describes as "mainly useful for debugging provider serialization and cache
behavior" — i.e. Pi's authors know that rewriting the payload is a cache event `[DOCUMENTED]`.

---

## 7. The gateway

`llm-gw` — a thin proxy in front of both providers, owned by Marco.

- Per-team API keys, so spend can be attributed.
- Passes provider payloads through **unmodified**; it does not reorder tools, rewrite system
  prompts, or inject anything. This is a deliberate design choice after a 2025 incident where
  a "helpful" gateway normalisation broke caching for a month.
- Logs one line per request: `ts, team, session, task, model, provider, input_tokens,
  cached_tokens, cache_write_tokens, output_tokens, latency_ms, http_status`, using
  **provider-native field names** rather than a normalised schema. The normaliser lives in
  the plugin, not the gateway, which is exactly why `scenario-03` is a plugin defect with a
  provider-shaped trigger.
- Hard budget alerts at 80% of the monthly line; nothing that blocks a request.

The gateway is important to the scenarios for one reason: **it is the independent witness.**
Its numbers come from the provider's response, not from our arithmetic. When the receipt and
the invoice disagree, the gateway log is how a responder tells which one is lying.

---

## 8. CI and evaluation

- **`swe-rebench-nightly`** — a GitHub Actions workflow that runs a fixed list of
  SWE-rebench task ids through Pi in a container, once per configuration (A, B, Best), and
  publishes the run files and traces. Tasks take 10–30 minutes each; the nightly runs a
  subset.
- **`router-regression`** — a small suite of synthetic sessions with known shapes (a long
  warm prefix, a compaction, a sensitive-path diff) that asserts the estimator's output
  against hand-computed costs. It exists because the estimator is the thing most likely to
  be quietly wrong.
- **Runners** — 4 vCPU / 8 GB, Docker on the host, per-task container. Sam owns them.

CI ships traces to the same `s3://copperline-agent-traces/` prefix as engineer sessions, with
a `source: ci` field, so a responder can tell a nightly run from a person at a keyboard.

---

## 9. Dashboards, alerts, and the numbers on them

Grafana, folder *Agent Platform*.

| Panel | Definition | Why it exists |
|---|---|---|
| `cost_per_task` | gateway spend ÷ tasks, split cached / uncached / output | The headline number the VP asks for |
| `cache_hit_rate` | `cached_tokens ÷ (cached_tokens + uncached_tokens + cache_write_tokens)` | The number that moves first when a cache breaks |
| `switches_per_task` | count of `decision:"switch"` records ÷ tasks | Thrash detector |
| `receipt_vs_invoice_delta` | Σ receipt costs − Σ gateway costs, per day | The reconciliation panel Yuki built |
| `p50_latency_per_call` | gateway `latency_ms` | The latency target in the policy |

Alerts:

| Alert | Condition | Routes to |
|---|---|---|
| `AgentSpendAnomaly` | one task > 3x the 7-day median for its size | Marco |
| `CacheHitRateLow` | session `cache_hit_rate` < 0.2 over ≥5 calls | Marco |
| `RouterThrash` | > 5 switches in one task | Priya |
| `ReconcileDrift` | \|receipt_vs_invoice_delta\| > 5% for 2 days | Yuki |

The distinction between `AgentSpendAnomaly` and `ReconcileDrift` is the distinction between
*spending more* and *counting wrong*. Scenario 1 trips the first. Scenario 3 trips the second
and never the first, which is why it survives longer.

---

## 10. Where the evidence lives

A responder's map. This is the part of the world that makes a scenario solvable.

| Question | Where |
|---|---|
| What did the router decide, and why? | `traces/<date>/<session>.jsonl`, one line per decision |
| What did the provider actually charge? | `llm-gw` request log, provider-native fields |
| What did we *think* it charged? | the receipt, at the end of the trace file |
| Which model ran, on which call? | trace `decision` + gateway `model` column — correlate on `ts` |
| Was the cache warm? | gateway `cached_tokens` / `cache_write_tokens` on the *previous* line, plus `ts` delta |
| Did the context change under us? | `session_compact` events, mirrored into the trace as `event:"compaction"` |
| What is the price today? | the provider price sheets (`Prompt caching prices A` / `B`) |
| What did the policy say? | `policy.yaml` at the commit; `version:` is in every record |
| Who changed what? | repo history on `copperline-router`, owned by Priya |

If a responder cannot get from an alert to a root cause using this table, the scenario is
unfair and gets rewritten.

---

## 11. Deliberate simplifications

Where this world departs from a real 220-person payments company, so the scenarios can be
read honestly:

1. **One task = one trace file.** In reality sessions span tasks. We collapse it.
2. **The gateway logs provider-native names with no normalisation.** Real gateways normalise;
   we removed that layer because it would hide `scenario-03`'s mechanism inside a vendor.
3. **Only two providers, four models.** A real pool is larger and the routing problem is
   correspondingly nastier. The 40x spread is at the wide end of realistic.
4. **Prices are a snapshot.** Cache multipliers and lifetimes have changed before and will
   change again; every number here is dated 8 December 2026.
5. **`policy.yaml` is short.** A real policy accumulates exceptions. We keep the five rules
   that the scenarios turn on.
6. **No human review of router decisions.** Real teams would audit a sample. Copperline
   audits only when an alert fires, which is the whole problem.
