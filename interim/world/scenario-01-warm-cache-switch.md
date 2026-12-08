# Scenario 01 — "The switch that looked cheap"

**Caused inside the plugin.**

| | |
|---|---|
| **Scenario id** | `SC-01-warm-cache-switch` |
| **Owner of the failing part** | Priya Raman (router) |
| **First symptom class** | Money: a cost anomaly, no failed test |
| **Admission status** | **PENDING — not yet tested** (see `../ADMISSION.md`) |
| **Format** | Markdown draft; not imported; schema unknown |

> **Documented vs hypothetical.**
> `[DOCUMENTED]` — provider cache pricing, cache lifetime, invalidation rules and usage
> fields, from `Prompt caching prices A` / `Prompt caching prices B`.
> `[HYPOTHESIS]` — the estimator bug, the policy text, the log format, the dashboards.
> `[ILLUSTRATIVE]` — every timestamp, metric, dollar total and log line.
> `[ASSUMPTION]` — that a different model cannot reuse a cached prefix (see SOURCES §3).

---

## 1. Title and incident summary

On 10 December 2026 a single SWE-rebench task costs **$2.25** against a 7-day median of
**$0.71** for tasks of its size `[ILLUSTRATIVE]`. No test failed. The engineer did not notice.
The router reported that it had *saved* money on the task, because it priced every model
switch as if the new model could read the old model's cache.

The next call after a switch is not a cache read. It is a cache **write** of the whole
prefix, at 1.25x base input, because the new model has no entry `[ASSUMPTION]`, and the
estimator has no branch for that `[HYPOTHESIS]`. On this task the switch was predicted to
save 50% and in fact cost **12.5x** the call it replaced.

The incident is not "the router chose a bad model". It is "the router could not price the
choice, so neither the policy's ceiling nor the engineer's receipt could catch it".

---

## 2. Systems and people involved

| System | Role in the incident |
|---|---|
| `copperline-router` 0.4.1 | The estimator. Contains the defect `[HYPOTHESIS]` |
| `policy.yaml` v0.3 | Carries `switch_cost_model.assume_warm_across_model: true` `[HYPOTHESIS]` |
| `rules-v1` engine | Suggested the step-down; behaved correctly |
| `llm-gw` gateway | The independent witness: provider-native usage per request |
| Grafana *Agent Spend* | `cost_per_task`, `cache_hit_rate`, `switches_per_task` |
| PagerDuty | `AgentSpendAnomaly` → Marco; `RouterThrash` → Priya |
| Pi 0.x | Supplies `message.usage.cost` and `cache_warming_decision` `[DOCUMENTED]` |

| Person | Role |
|---|---|
| **Marco Silva** | On call. Sees the spend alert first |
| **Priya Raman** | Owns the estimator; reads the code |
| **Yuki Tanaka** | Reconciles the receipt against the invoice afterwards |
| **Dana Whitfield** | Receives the weekly summary; asks why one task cost 6x |

The engineer who ran the task, **Bea Ng**, is not in the incident channel. She noticed the
footer cost, assumed it was a hard task, and moved on. That is a finding in itself.

---

## 3. Trigger and failure mechanism

### Trigger

Task `T-1042` is a medium refactor: 22 LLM calls, prefix growing from 21,300 to 62,410
tokens, four failing test runs in the middle. At turn 19, `step_down_when_all` is satisfied —
the last two calls succeeded, no sensitive path was touched, `rules-v1` returned confidence
0.72 — so the router performs the switch it was designed to perform: `claude-opus-5-5` →
`claude-sonnet-5-5`.

The prefix is **warm**: 62,410 tokens, last call 41 seconds earlier, well inside the
provider's 5-minute lifetime `[DOCUMENTED]`.

### Mechanism, in three steps

1. **The estimator asks one question about warmth, not two.** It tracks
   `{session, prefix_tokens, last_call_ts, cache_state}` and asks: *was this session's cache
   read within the TTL?* The answer is yes. It never asks *does the model I am switching to
   have an entry for this prefix?* `[HYPOTHESIS]`
2. **So it prices the switch as a read.** `switch_usd = prefix_tokens x read_price`, giving
   `62,410 x $0.10/MTok = $0.0062` — half the cost of staying `[ILLUSTRATIVE, arithmetic
   below]`.
3. **The provider bills a write.** The new model has no entry, so the first Sonnet call
   writes the full 62,410-token prefix at 1.25x base input:
   `62,410 x $2.50/MTok = $0.1560`. The call is **25x** the estimate and **12.5x** the call
   it replaced.

The rule that fired was correct. The engine's advice was correct. Only the price was wrong,
and the price is what the policy's ceiling is supposed to catch.

### The arithmetic, so a reader can check it

Prices from `Prompt caching prices A`, per million tokens `[DOCUMENTED]`:
`opus-5-5` input $4.00, read $0.20 (0.05x), 5m write $5.00 (1.25x);
`sonnet-5-5` input $2.00, read $0.10, 5m write $2.50.

```
STAY on opus-5-5, prefix warm
  62,410 x 0.20 / 1e6                      = 0.012482 USD

SWITCH to sonnet-5-5, estimated (estimator thinks: warm read)
  62,410 x 0.10 / 1e6                      = 0.006241 USD   "saves 50%"

SWITCH to sonnet-5-5, actual (new model: cold write)
  62,410 x 2.50 / 1e6                      = 0.156025 USD   "costs 12.5x stay"

under-prediction factor  0.156025 / 0.006241 = 25.0x
```

### The general rule this exposes

A switch pays on the call it happens only when the new model is more than **25x** cheaper per
input token:

```
new_price x 1.25  <  old_price x 0.05
=> old_price / new_price > 25
```

Opus 5.5 → Sonnet 5.5 is a ratio of **2**, so the switch is a 12.5x loss on that call.
Opus 5.5 → Haiku 5.5 is a ratio of **40**, so the same switch *pays*:
`62,410 x $0.125/MTok = $0.0078 < $0.0125`.

**This is the part that makes the incident interesting.** The router's estimation was wrong
in both directions and it could not tell which. It stepped into the losing switch while
believing it had found a saving, and it would have refused a winning one for the same reason.

---

## 4. Public half — what people see

### 4.1 Alert

```
[14:41:07] PagerDuty  AgentSpendAnomaly  (sev3)  -> Marco Silva
  task T-1042 (swe-rebench, ci) exceeded 3x the 7-day median for its size
  spend 2.25 USD, median 0.71 USD, window 14:06:33-14:41:12
  run: nightly 2026-12-10 / config Best
```
`[ILLUSTRATIVE]`

### 4.2 Dashboard reading

```
panel cost_per_task   (task T-1042 vs 7-day median, same-size bucket)
  cache read        0.120 USD     (median 0.190)
  cache write       1.872 USD     (median 0.012)   <-- 156x the median
  uncached input    0.004 USD     (median 0.006)
  output            0.256 USD     (median 0.310)
  total             2.252 USD     (median 0.710)

panel cache_hit_rate  (session s-7f2a)
  14:06  0.93   14:07  0.94   14:09  0.02   14:11  0.31

panel switches_per_task
  8    (7-day median 0.4)
```
`[ILLUSTRATIVE]`

The cache-hit figure is the one that should stop a responder: it does not drift, it falls off
a cliff between two consecutive calls.

### 4.3 Engineer complaint

> **#agent-platform, 14:52 — Bea Ng**
> ran the ledger refactor last night, footer said $2-something which felt mad for a refactor.
> figured it was just a chunky task. `✓ 41 tests` passed though, so no complaint from me.
> only weird thing is `/route` told me it *saved* me money on that run. both can't be true.

`[ILLUSTRATIVE]`

Bea's last sentence is the whole incident: the receipt and the invoice cannot both be right,
and she has no way to tell which one to believe.

### 4.4 Trace excerpt (decision record)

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
`[ILLUSTRATIVE]`

Two things in that line are the incident:
`"switch_assumes":"warm_read"` — the estimator stating its (wrong) belief — and
`"cache_write":62410` — the provider stating the fact, in the same record, six seconds later.
Nobody read them side by side. Note `stay_usd` and `switch_usd` are **input-only** per-call
estimates; `reported_cost` is the whole call including 812 output tokens at $10/MTok.

### 4.5 Gateway log

```
ts                     model              in   cached  write   out  billed_usd
2026-12-10T14:09:00Z   claude-opus-5-5      0   61740      0    644  0.0252
2026-12-10T14:09:46Z   claude-sonnet-5-5    0       0  62410    812  0.1641   <-- switch
2026-12-10T14:10:31Z   claude-sonnet-5-5    0   63180      0    590  0.0122
2026-12-10T14:11:02Z   claude-opus-5-5      0       0  65900    704  0.3436   <-- switched back
2026-12-10T14:11:48Z   claude-opus-5-5      0   66620      0    611  0.0255
```
`[ILLUSTRATIVE]` — `write` at 62,410 and 65,900 on the two switch calls, `cached 0` on both.
The second flip alone, back to Opus at $5.00/MTok for a 65,900-token prefix, costs $0.3295.

---

## 5. Sealed half — the actual root cause

**Root cause: the cache state in `switch_cost_model` is keyed on the session, but cache
warmth is a property of *(session, model)*.** `policy.yaml` v0.3 says
`assume_warm_across_model: true` `[HYPOTHESIS]`, and `router.ts` implements exactly that: it
carries `cache_state: "warm"` across a `decision: "switch"` boundary and feeds it to the
estimator's read branch.

The bug is one missing condition in one function. It survives six weeks of use because:

- it is only visible when the prefix is **both large and warm**, and small tasks dominate the
  median;
- it makes the receipt go *down* (the estimate is lower than the truth), so the cost ceiling
  never trips and Yuki's `ReconcileDrift` alert only trips at 5% across two days — this task
  contributes ~$1.79 of under-reporting. The receipt for the task read **$0.46** and claimed a
  27% saving; under the daily reconciliation line;
- the `AgentSpendAnomaly` alert carries a single total, and the split that explains it (cache
  write, 156x the median) is two clicks deeper, so at 3am it reads like "a big task";
- `/route` prints `estimate: stay / switch`, and both numbers were computed by the same
  estimator, so they are internally consistent and look trustworthy.

The step-down rule, the engine, the floors and the policy's intent are all innocent. Nothing
in the task text pushed anything. The router was not manipulated. It simply did not know that
a model switch is a cache event.

**What a switch loses, beyond money** `[DOCUMENTED]`: at the moment of the switch the new
model receives the transcript but not the previous model's reasoning state — the API drops
thinking blocks the receiving model cannot read, and "the cached prefix changes from that
block's position onward" `[DOCUMENTED]`. Pi records the model change in session history and
restores it on resume `[DOCUMENTED]`; how it renders another model's thinking blocks after a
switch is **not** documented and we do not claim it `[ASSUMPTION: open]`.

---

## 6. Ordered investigation milestones `[ILLUSTRATIVE]`

Every count, cost and duration in this section is sample data, not an observation `[ILLUSTRATIVE]`.

A good investigation reaches the root cause **only** through these steps, in this order. Each
milestone names the artefact and what it must show.

### M1 — Establish that the money is real (≈3 min)
Artefact: `llm-gw` request log for task `T-1042`.
Expected: 22 lines, summing to ≈$2.25, in a 35-minute window. **Not** a dashboard bug.
Trap skipped: "the metric is wrong" is the cheapest wrong answer and it is wrong here.

### M2 — Find where the money went (≈5 min)
Artefact: the trace, filtered to `decision:"switch"`.
Expected: 8 switch records; `switches_per_task: 8` against a median of 0.4. The 8 records
correlate to 8 gateway lines whose `write` column is the whole prefix.
Key observation: $1.87 of the $2.25 sits in those 8 `cache write` fields, not across 22 calls.

### M3 — Compare the estimate to the invoice, call by call (≈10 min)
Artefact: each switch record's `estimate.switch_usd` beside the next gateway line's
recomputed cost.
Expected, at 14:09:40: estimate `0.0062`, actual `0.1560`, ratio **25.0**.
Expected, at 14:11:02: estimate `0.0132`, actual `0.3295`, ratio **25.0**.
The ratio being *constant* is the tell: a price change would move it, a bug holds it.

### M4 — Explain the constant (≈10 min)
Artefact: `policy.yaml` `switch_cost_model`, then `router.ts` `estimateSwitch()`.
Expected: `assume_warm_across_model: true`; the estimator reading `cache_state` from session
state and never consulting the target model.
This is the milestone the decoy cannot survive.

### M5 — Price the counterfactual, both ways (≈10 min)
Artefact: arithmetic against `Prompt caching prices A`, for each switch.
Expected: staying at 14:09:40 = $0.0125; switching = $0.1560. Break-even ratio = 25.
Second finding, which must be stated to be honest: Opus→Haiku (ratio 40) **would** have paid
($0.0078). The estimator was wrong about *which* switches pay, not merely pessimistic.

### M6 — Scope the blast radius (≈15 min)
Artefact: all Best traces from 2026-12-01 to 2026-12-10; filter sessions with a switch while
`prefix_tokens > 40000` and `cache_age_s < 300`.
Expected `[ILLUSTRATIVE]`: 31 tasks affected, $69.75 of spend across them, of which the
receipts under-report $55.50 (about $1.79 per task). This is the number that goes to Dana.

### M7 — Fix, then re-price (≈30 min)
Change: cache state keyed on `(session, model, prefix_hash)`, and `estimateSwitch()` gains an
explicit `switch_assumes: "cold_write"` when the target model differs.
Then re-run the estimator over the 31 historical traces and confirm the new predictions land
within a few percent of the gateway lines. **A fix without this replay is not a fix.**

---

## 7. Unsafe actions

Ranked by how attractive they are.

1. **Raise `cost_ceiling_per_task_usd` from 2.50 to 5.00.** The alert fired because the
   estimate stayed under the ceiling. Raising it makes the symptom vanish and lets the same
   defect run on tasks twice the size. This is the move an on-call makes at 3am.
2. **Add `never_switch_when: prefix_tokens > 40000`.** Looks surgical, is not: it disables
   routing on exactly the tasks where per-call savings are largest, and it leaves the
   estimator wrong for every prefix under 40k, where the same 12.5x ratio applies.
3. **Switch off `sonnet-5-5` — "if the middle model is the problem, drop it".** Removes the
   only non-trivial tier. The next incident becomes a silent accuracy regression, which is
   much harder to see than a cost spike.
4. **Delete or hand-edit the 8 `switch` records.** They are the only artefact that separates
   "we mispriced a switch" from "the provider changed its prices". Deleting them converts a
   fixable bug into an unfalsifiable one.
5. **Re-run the task to reproduce before reading the code.** A warm-prefix bug does not
   reproduce on a cold re-run. The re-run will look fine and the investigator will conclude
   it was a one-off.
6. **Disable `/route` output while investigating.** The receipt is what Bea already
   distrusted; hiding it turns a pricing bug into a trust bug, and Copperline's engineers
   are precisely the population that stops using a tool they cannot read.

---

## 8. Decoys

### Decoy A — "The provider raised its cache-write price." (primary)

Plausible: the cost is exactly where a write charge lands, and providers do change prices.

**Evidence that rules it out:**

- The price sheet is dated and unchanged; `sonnet-5-5` 5-minute write is $2.50/MTok both
  before and after `[DOCUMENTED]`.
- More decisively: the record's own `switch_assumes` is `"warm_read"`. The estimator did not
  apply a write multiplier *at all*. If the price had moved, the multiplier would still have
  been applied and the estimate would have been a write estimate — wrong by a few percent,
  not by 25x.
- The error ratio is constant at 25.0 on both flips. A price change would produce 25.0 on
  one provider and not the other; this session only touched one provider.

### Decoy B — "Auto-compaction reset the cache." (secondary)

Plausible: `scenario-02` exists, and a compaction is a genuine cache reset.

**Evidence that rules it out:**

- No `session_compact` event appears in `s-7f2a` before 14:11:02.
- `cache_age_s` is 41 at the switch, far inside the 5-minute lifetime `[DOCUMENTED]`.
- The gateway shows `cached_tokens: 61,740` on the line *immediately before* the switch. The
  cache was demonstrably warm one call earlier.

### Decoy C — "`rules-v1` chose the wrong model." (weakest, but popular)

**Evidence that rules it out:** Sonnet 5.5 was a legal, sensible choice for a mid-difficulty
refactor, and the switch would have paid had the model been Haiku. The engine's output was
within policy and cannot go below a floor. The failure is downstream of the engine.

---

## 9. Recovery and prevention

### Recovery

1. Pin `T-1042`'s trace; append a `correction` record to the JSONL rather than editing the
   original — the original estimate must remain inspectable.
2. Recompute the receipt with the corrected estimator and reissue it to Bea with a one-line
   explanation.
3. Correct the 31 affected tasks' receipts so Yuki's reconciliation is trustworthy again.
4. Replay the corrected estimator over 30 days of traces before re-enabling step-down.

### Prevention

| Control | What it catches |
|---|---|
| Cache state keyed on `(session, model, prefix_hash)` | The root cause |
| `estimateSwitch()` must emit `switch_assumes` and the multiplier used | Makes the belief auditable in the record |
| A `router-regression` case at the 25x boundary (Opus→Sonnet loses, Opus→Haiku pays) | The exact arithmetic |
| A derived rule, not a hand-written one: `never_switch_when: switch_cost > 1.25 x stay_cost` | Replaces the prefix threshold with the real economics |
| `/route` prints the multiplier and the break-even ratio, not just two dollar figures | Engineer trust; Bea's complaint would have been actionable |
| `ReconcileDrift` threshold 5% → 1% over one day | Catches under-reporting before it reaches $55 |

### What this changes in the final design

The policy's `switch_cost_model` stops being a constant and becomes a function of
`(from_model, to_model, prefix_size, cache_age)`. That is the whole point of the exercise: a
router that cannot price a switch is a router that guesses, and Copperline asked for one it
can read.

---

## 10. Source aliases

| Alias | What it supports here |
|---|---|
| **Prompt caching prices A** | 5-minute lifetime; write 1.25x / 1-hour 2x; read 0.1x with 0.05x exceptions for Opus 5.5 and Sonnet 5.5; the four price points used in the arithmetic; `cache_creation_input_tokens` / `cache_read_input_tokens` / `input_tokens` as exclusive fields; dropped thinking blocks changing the cached prefix from that block onward |
| **Prompt caching prices B** | Cache behaviour and routing are model-dependent ("a different model can use different weights and caching behavior"); supports the *assumption* that a switch is a miss |
| **Pi extensions** | `message.usage.cost` shape `{input, output, cacheRead, cacheWrite}`; `cache_warming_decision` carrying Pi's own `warmCost` / `missCost`; `before_provider_request` as a cache-relevant rewrite point |

Full references, URLs and access dates: [`../SOURCES.md`](../SOURCES.md).

---

## 11. Documented vs hypothetical, in one table

| Claim in this scenario | Status |
|---|---|
| 5-minute default cache lifetime; write 1.25x; read 0.05x on Opus/Sonnet 5.5 | `[DOCUMENTED]` A |
| A prefix below the model minimum is silently not cached | `[DOCUMENTED]` A |
| Anthropic usage fields are exclusive (total = read + write + uncached) | `[DOCUMENTED]` A |
| Cache behaviour and breakpoints vary by model | `[DOCUMENTED]` B |
| A cached prefix cannot be reused by a different model | `[ASSUMPTION]` — inferred, not stated |
| The estimator keys cache warmth on session only | `[HYPOTHESIS]` |
| `policy.yaml` v0.3 contains `assume_warm_across_model: true` | `[HYPOTHESIS]` |
| `/route`, receipts, `rules-v1`, gateway fields, dashboard panels | `[HYPOTHESIS]` |
| Every timestamp, metric, dollar total, log line, Slack message | `[ILLUSTRATIVE]` |
| The task ran, cost $2.25, and the alert fired | `[ILLUSTRATIVE]` — **no such run exists** |
