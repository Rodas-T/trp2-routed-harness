# Scenario 02 — "The invisible reset"

**Caused by Pi.**

| | |
|---|---|
| **Scenario id** | `SC-02-compaction-reset` |
| **Owner of the failing part** | Marco Silva (Pi version pin) with Priya Raman (estimator state) |
| **First symptom class** | Accounting: receipts drift below the invoice, slowly |
| **Admission status** | **PENDING — not yet tested** (see `../ADMISSION.md`) |
| **Format** | Markdown draft; not imported; schema unknown |

> **Documented vs hypothetical.**
> `[DOCUMENTED]` — Pi's compaction trigger, rebuild algorithm, hooks, and the fact that
> summarisation requests disable cache writes (`Pi extensions`, Pi compaction reference via
> the same documentation set); provider cache accounting (`Prompt caching prices A` / `B`).
> `[HYPOTHESIS]` — the plugin failing to subscribe to `session_compact`; the policy text;
> the dashboards. `[ILLUSTRATIVE]` — every timestamp, metric and dollar total.

---

## 1. Title and incident summary

Over three days in December, Best receipts total **11.8% less** than the gateway invoice for
the same tasks `[ILLUSTRATIVE]`. There is no spend spike, no failed test, and no alert except
the one Yuki built for exactly this: `ReconcileDrift`.

The cause is not arithmetic. It is a stale belief. Pi compacted a long session — rewriting
the front of the context into a summary and keeping only the recent tail — and the plugin's
estimator went on believing it still held a warm 118,240-token prefix. Every post-compaction
call was priced as a cheap cache read of a prefix that no longer existed, and was billed as a
cold write of a much smaller one.

The router got one thing badly wrong and never noticed: **compaction is the cheapest moment
in the whole session to change model**, because the cache is already gone. It spent the
session refusing to switch for cache reasons that had just been erased, and paid full price
to stay.

---

## 2. Systems and people involved

| System | Role |
|---|---|
| Pi 0.x, auto-compaction | Rewrites context at the threshold; emits `session_compact` `[DOCUMENTED]` |
| `copperline-router` 0.4.1 | Subscribes to `message_end` and `turn_end`; **not** to `session_compact` `[HYPOTHESIS]` |
| `policy.yaml` v0.3 | `cache_ttl_seconds: 300`; `never_switch_when: prefix_tokens > 40000` `[HYPOTHESIS]` |
| `llm-gw` gateway | Billed usage per request; sees the summary call and the post-compaction call |
| Grafana `receipt_vs_invoice_delta` | Yuki's reconciliation panel |
| PagerDuty `ReconcileDrift` | \|delta\| > 5% for two days → Yuki |

| Person | Role |
|---|---|
| **Yuki Tanaka** | Notices first, from the reconciliation panel. Not an engineer |
| **Priya Raman** | Owns the estimator's state machine |
| **Marco Silva** | Owns the Pi version pin and `settings.json` |
| **Sam Okafor** | Confirms the gateway and the trace pipeline agree |

Yuki is the right first responder here and that shape matters: the symptom is an accounting
one, and the person who can see it does not read TypeScript.

---

## 3. Trigger and failure mechanism

### Trigger

A long task — 34 LLM calls, a lot of test output — reaches the point where Pi's projected
context crosses `contextWindow − reserveTokens` and auto-compaction fires with
`reason: "threshold"` `[DOCUMENTED]`. Pi summarises the older span and rebuilds the context
from the summary plus the messages after `firstKeptEntryId` `[DOCUMENTED]`.

The prefix goes from **118,240** tokens to **41,300** `[ILLUSTRATIVE]`. The model does not
change. The cache does: the front of the context is new bytes, so no existing entry matches.

### Mechanism, in three steps

1. **Pi tells everyone.** `session_compact` fires with `event.compactionEntry`,
   `event.reason` and `event.willRetry` `[DOCUMENTED]`. The information is available, free and
   on time.
2. **The plugin is not listening.** It subscribes to `message_end` and `turn_end` and derives
   warmth from the last observed call `[HYPOTHESIS]`. No `message_end` fires for a
   compaction, so `{prefix_tokens: 118240, cache_state: "warm"}` survives untouched.
3. **The next call is priced against a context that no longer exists.** Estimated:
   `118,240 x $0.20/MTok = $0.0236` (a warm read). Billed: `41,300 x $5.00/MTok = $0.2065`
   (a cold write). **8.7x** under, in the direction that makes the router feel thrifty.

### The arithmetic

Prices from `Prompt caching prices A` `[DOCUMENTED]`; prefix sizes are accounts of a
hypothetical session `[ILLUSTRATIVE]`.

```
BEFORE compaction — estimator's belief
  prefix 118,240, cache warm
  stay  118,240 x 0.20 / 1e6              = 0.023648 USD
  switch to sonnet-5-5 (write)            = 0.295600 USD
  => decision: STAY (switch looks 12.5x worse)

COMPACTION — context rebuilt as summary + tail
  tokensBefore 118,240 -> projected 41,300
  cache: gone. The front of the prefix is new bytes.

AFTER compaction — first call, still on opus-5-5
  estimate  118,240 x 0.20 / 1e6           = 0.023648 USD
  actual     41,300 x 5.00 / 1e6           = 0.206500 USD
  under-prediction factor                   8.7x

THE MISSED MOVE — what a competent router does here
  switch to haiku-5-5 (cold write anyway)
     41,300 x 0.125 / 1e6                  = 0.005163 USD
  i.e. 40x cheaper than what was actually paid, and the cache was already lost.
```

### Two costs, not one

The plugin accounts for neither:

- **The summary request itself.** Pi documents that "summarization requests disable
  prompt-cache writes because these one-off prompts are unlikely to be reused"
  `[DOCUMENTED]`. That means the compaction call bills its whole input at the uncached rate —
  on a 118,240-token context at Opus rates, `118,240 x $4.00/MTok = $0.473` `[ILLUSTRATIVE]`.
  The router never sees it, because it is not an assistant turn `[HYPOTHESIS]`.
- **The re-read.** After the rebuild, the task continues and the new 41,300-token prefix is
  written once, then read warm. The estimator believes it is reading the old 118,240-token
  prefix at 0.05x and is wrong for the rest of the session.

---

## 4. Public half — what people see

### 4.1 Alert

```
[2026-12-12 09:02] PagerDuty  ReconcileDrift  (sev4)  -> Yuki Tanaka
  receipt_vs_invoice_delta = -11.8% (receipts 22.99 vs gateway 26.07 USD), 2 consecutive days
  window: 2026-12-09..2026-12-11, config Best only
  configs A and B: delta 0.0%
```
`[ILLUSTRATIVE]`

The last line is the clue that matters. Pinned configurations reconcile exactly. Only Best
drifts — and only in one direction.

### 4.2 Dashboard reading

```
panel receipt_vs_invoice_delta
  12-09  -9.4%     12-10  -12.1%     12-11  -13.9%     (A: 0.0%, B: 0.0%)

panel cache_hit_rate (engineer sessions with >= 1 compaction)
  0.88 -> 0.03 -> 0.61 -> 0.79 -> 0.04 -> 0.58      (sawtooth, period ~ compaction)

panel cost_per_task
  unchanged. The spend is normal; the accounting is not.
```
`[ILLUSTRATIVE]`

Note what is *not* on the dashboard: no spike, no threshold breach, no red. The router's
error makes its own numbers look better, so the panels built on those numbers stay green.

### 4.3 Yuki's message

> **#agent-platform, 09:14 — Yuki Tanaka**
> three days of Best runs don't add up. receipts say $22.99 across the three long tasks,
> gateway says $26.07. A and B reconcile to the cent. I'm not saying the router is wrong,
> I'm saying I can't tell Dana which number is true, and one of them is going on a slide.
> also — every Best task with a weird delta is a *long* one. the short ones are fine.

`[ILLUSTRATIVE]`

"I can't tell which number is true" is the incident. A router whose accounting is wrong is
worse than a router with no accounting, because the slide gets built anyway.

### 4.4 Trace excerpt

```json
{"ts":"2026-12-09T16:44:10.902Z","session":"s-91c4","task":"T-1188","turn":27,
 "event":"compaction","reason":"threshold","tokens_before":118240,"tokens_after":41300}
{"ts":"2026-12-09T16:44:12.004Z","session":"s-91c4","task":"T-1188","turn":27,
 "engine":{"name":"rules-v1","model":"claude-opus-5-5","confidence":0.61},
 "policy_rule":"never_switch_when","floors_checked":[],
 "estimate":{"prefix_tokens":118240,"cache_age_s":19,"cache_state":"warm",
             "stay_usd":0.0236,"switch_usd":0.2956},
 "decision":"stay",
 "usage":{"uncached":41300,"cache_read":0,"cache_write":41300,"output":734,
          "reported_cost":0.2212}}
```
`[ILLUSTRATIVE]`

Everything needed is on two adjacent lines. Line 1 says the context was rebuilt and names
the new size. Line 2 estimates against the old size and says the cache is warm. The record
contains its own contradiction and no code ever looks across the two lines.

### 4.5 Gateway log

```
ts                     model              in    cached  write  out  billed_usd
2026-12-09T16:43:52Z   claude-opus-5-5   118240     0      0    390  0.4808   <-- summary call
2026-12-09T16:44:14Z   claude-opus-5-5      0      0   41300    734  0.2212   <-- post-compaction
2026-12-09T16:44:59Z   claude-opus-5-5      0   41880      0    612  0.0206
```
`[ILLUSTRATIVE]`

The first line is the summary request: **118,240 uncached input tokens**, cache disabled by
design `[DOCUMENTED]`. It is by a wide margin the most expensive single call in the session,
and it appears in no decision record.

---

## 5. Sealed half — the actual root cause

**Root cause: the router's cache state is derived from observed LLM calls, and a compaction
is not an LLM call it observes.** Pi emits `session_compact` `[DOCUMENTED]`; the plugin has
no handler for it `[HYPOTHESIS]`. State that is only updated on `message_end` cannot be
invalidated by an event that never reaches it.

Two consequences follow, and they are separate bugs with one cause:

1. **Wrong prices.** Every post-compaction call is priced against a prefix that no longer
   exists, in the flattering direction. Receipts under-report; the cost ceiling never trips;
   `ReconcileDrift` is the only control that can see it, and it is set at 5% over two days.
2. **Wrong decisions.** `never_switch_when: prefix_tokens > 40000` keeps firing after the
   rebuild, when the prefix is 41,300 and the cache is already cold — the one moment when a
   step-down costs nothing to try. The router's own policy prevents it from taking its best
   opportunity, for a reason that expired at the compaction.

Nothing here is a provider misbehaviour. Pi did exactly what it documents, on time, with an
event. The plugin simply built its world model out of the wrong signals.

**What compaction costs, beyond money** `[DOCUMENTED]`: the summary is lossy by construction —
Pi truncates tool results to 2,000 characters during serialisation, replacing the remainder
with a marker saying how much was cut. A 3,000-line test failure becomes a paragraph. If a
model switch follows a compaction, the new model inherits the summary's losses and not the
old model's reasoning; on Anthropic, thinking blocks the receiving model cannot read are
dropped and "the cached prefix changes from that block's position onward" `[DOCUMENTED]`.

---

## 6. Ordered investigation milestones `[ILLUSTRATIVE]`

Every count, cost and duration in this section is sample data, not an observation `[ILLUSTRATIVE]`.

### M1 — Trust the delta, not the spend (≈5 min)
Artefact: `receipt_vs_invoice_delta`, split by configuration.
Expected: A 0.0%, B 0.0%, Best −11.8%. A defect that exists only where the plugin computes
cost is a defect in the plugin's cost model, not in the provider or the gateway.

### M2 — Localise to long tasks (≈10 min)
Artefact: per-task delta against prefix size and call count.
Expected: short tasks reconcile; every task with delta > 5% has ≥ 25 calls `[ILLUSTRATIVE]`.
This eliminates "the estimator is consistently optimistic", which would affect all tasks.

### M3 — Find the deviating calls (≈15 min)
Artefact: join trace `estimate.stay_usd` to gateway recomputed cost, per call.
Expected: most calls within a few percent; a small set under-estimated by 5–12x.
The distribution is bimodal, which is the signature of a state reset, not of drift.

### M4 — Ask what precedes them (≈10 min)
Artefact: the trace lines immediately before each deviating call.
Expected: 100% of deviations follow an `event:"compaction"` record; 0% occur otherwise
`[ILLUSTRATIVE]`.
This is the discriminator, and it is the milestone the primary decoy cannot pass.

### M5 — Confirm the documented behaviour (≈10 min)
Artefact: the Pi compaction reference and `Pi extensions`.
Expected: compaction rebuilds context from summary + `firstKeptEntryId`; `session_compact`
carries `reason` and `compactionEntry`; summary requests disable cache writes; auto-compaction
triggers at `contextWindow − reserveTokens` (default reserve 16,384) and can fire
mid-run during `prepareNextTurn`.
This establishes that Pi behaved correctly and told us so.

### M6 — Find the missing subscription (≈10 min)
Artefact: `router.ts`, grep for `session_compact`, `session_before_compact`.
Expected: no match. Only `message_end` / `turn_end`.
Root cause reached. Everything before this was narrowing; this is the answer.

### M7 — Account for the summary call too (≈15 min)
Artefact: gateway lines with `cached 0` and no matching decision record.
Expected: one per compaction, at full uncached input price. `$1.89` of the `$3.09` gap
(4 summary calls at `$0.473` — one task compacted twice) is *unaccounted spend*; the other
`$1.20` (8 post-compaction calls under-estimated by `$0.15` each) is *mispriced spend*. The
two components sum to `$3.09`; the three-day headline in §4.3 reads `$3.08` because both of
its totals are rounded to the cent.
Two different errors, one cause.
Finding: the receipt is not merely wrong, it is incomplete.

### M8 — Fix and replay (≈45 min)
Change: subscribe to `session_before_compact` / `session_compact`; on either, invalidate the
estimator (`prefix_tokens := tokens_after`, `cache_state := "cold"`, `cache_age_s := 0`) and
append a `compaction` record; account for the summary call's usage.
Then replay the estimator over the affected sessions and require post-compaction estimates
within 5% of the gateway lines. Also re-check the `never_switch_when` rule: after
invalidation it should stop blocking the switch.

---

## 7. Unsafe actions

1. **Turn auto-compaction off** (`"enabled": false`). Stops the symptom by removing the
   safety valve. Long tasks then hit the context limit; Pi's overflow recovery exists but is
   a recovery path, not a plan `[DOCUMENTED]`. Tasks start failing, which is a worse incident
   than a mispriced one.
2. **Shrink `reserveTokens` so compaction happens later.** Pushes the reset further out and
   makes every pre-compaction call more expensive, because the prefix is larger. Delays the
   bug and raises the bill.
3. **"Warm the cache after compaction."** Superficially clever, and directly contradicted by
   the documentation: summary requests disable cache writes because that content is unlikely
   to be reused `[DOCUMENTED]`. You would pay a full write for a prefix the next turn replaces.
4. **Edit historical receipts to match the invoice.** The receipts are the evidence. The
   `ReconcileDrift` alert is built on them, and so is this investigation.
5. **Add a 1.2x fudge factor to estimates.** The error is not a constant — 8.7x here, a
   different value at a different prefix size — so a fudge factor corrupts the good estimates
   without fixing the bad ones.
6. **Remove the receipt from the task output.** Fixes Yuki's complaint by removing Yuki's
   evidence, and gives Dana a slide with no source.

---

## 8. Decoys

### Decoy A — "The cache TTL is shorter than we assumed." (primary)

Plausible: `cache_ttl_seconds: 300` is a configured constant, the provider's 5-minute default
is documented, and long tasks have gaps between calls. A shorter effective TTL would explain
misses.

**Evidence that rules it out:**

- Deviations cluster **only** after compaction, including compactions that occur 19 seconds
  after a fully-cached call — far inside any plausible TTL.
- The immediately preceding gateway line shows `cached_tokens` at nearly the full prefix.
- A TTL problem would produce misses with no compaction present. There are none in the
  sample.

### Decoy B — "Compaction can't hurt the cache, because Pi disables cache writes for
summary requests." (sharp, and wrong)

This is the best decoy in the set because it quotes a real sentence and misreads it. The
documented statement is that **the summary request** disables cache writes — it is about the
one-off summarisation call, not about the main thread's prefix `[DOCUMENTED]`.

**Evidence that rules it out:** after the rebuild, the next normal call is billed as
`cache_write: 41,300`, `cached: 0`. A prefix that was still cached would be billed as a read.
The gateway settles it without reference to any documentation.

### Decoy C — "The gateway is mis-billing the summary call." (secondary)

**Evidence that rules it out:** the summary call is billed at the uncached input rate for its
full input, which is exactly what the provider documents for a request with cache writes
disabled `[DOCUMENTED]`. The gateway passes payloads through unmodified and logs
provider-native fields. The error is that we never counted the call, not that it cost the
wrong amount.

---

## 9. Recovery and prevention

### Recovery

1. Recompute the affected receipts from gateway lines and reissue them, labelled
   *corrected*, keeping the originals for audit.
2. Reconcile the three days to zero and tell Dana which number was true.
3. Add the summary-call spend to the accounting — it is a real cost of the task.
4. Replay the corrected estimator before re-enabling the cost ceiling's enforcement.

### Prevention

| Control | What it catches |
|---|---|
| Subscribe to `session_before_compact` **and** `session_compact` | The root cause |
| On compaction: invalidate `prefix_tokens`, `cache_state`, `cache_age_s` | The stale belief |
| Emit a `compaction` record into the trace, with `reason` and `tokensBefore` | Makes the reset visible next time |
| Account for the summary call via Pi's usage path | The unaccounted spend |
| Treat post-compaction as the **preferred** switch point, not a forbidden one | The missed opportunity |
| `router-regression`: a synthetic session that forces a compaction, then asserts the next estimate within 5% | The specific arithmetic |
| A `compactions_per_task` panel next to `switches_per_task` | Gives the on-call the same clue the investigator used |
| `ReconcileDrift`: 5% over 2 days → 2% over 1 day, and alert on *one direction* | Earlier detection; under-reporting is a different risk from over-reporting |

### What this changes in the final design

The estimator stops being a function of the last call and becomes a function of the
**context's identity**: `(model, prefix_hash, size, age)`. Anything that changes the prefix —
a compaction, a tool-definition change, a payload rewrite, a model switch — invalidates it.
Pi documents all four as cache-relevant `[DOCUMENTED]`; a router that models three of them
is a router that is wrong one time in four.

---

## 10. Source aliases

| Alias | What it supports here |
|---|---|
| **Pi extensions** | `session_before_compact` / `session_compact` / `session_compact_failed` with `reason`, `compactionEntry`, `willRetry`; `context_with_system` and the note that an unchanged message list "retain[s] their cached prefix"; `cache_warming_decision` and Pi's own `warmCost` / `missCost` |
| **Prompt caching prices A** | 5-minute lifetime and refresh semantics; write 1.25x; read 0.05x on Opus/Sonnet 5.5; exclusive usage fields; dropped thinking blocks shifting the cached prefix |
| **Prompt caching prices B** | Compaction is a cache event on the other provider too: `context_management` "replaces earlier conversation content with a compacted context that can prevent reuse from the first changed token onward" |
| **Brier 1950** | Not used by this scenario; relevant only to `PREDICTIONS.md` scoring |

Full references, URLs and access dates: [`../SOURCES.md`](../SOURCES.md).

---

## 11. Documented vs hypothetical, in one table

| Claim in this scenario | Status |
|---|---|
| Auto-compaction triggers at `contextTokens > contextWindow − reserveTokens`; default reserve 16,384; can fire between turns during `prepareNextTurn` | `[DOCUMENTED]` Pi |
| Compaction rebuilds context as summary + messages from `firstKeptEntryId` | `[DOCUMENTED]` Pi |
| `session_compact` fires with `reason` and `compactionEntry` | `[DOCUMENTED]` Pi |
| Summarisation requests disable prompt-cache writes | `[DOCUMENTED]` Pi |
| Tool results are truncated to 2,000 characters in the summary | `[DOCUMENTED]` Pi |
| Provider-side compaction also prevents prefix reuse from the first changed token | `[DOCUMENTED]` B |
| A rebuilt prefix is a cache miss at full write price | `[DOCUMENTED]` A (inference from prefix identity) |
| The plugin does not subscribe to `session_compact` | `[HYPOTHESIS]` |
| The summary call is invisible to the router's accounting | `[HYPOTHESIS]` |
| `policy.yaml` v0.3; panels; alert text; `/route` | `[HYPOTHESIS]` |
| Every timestamp, token count, dollar total, log line, Slack message | `[ILLUSTRATIVE]` |
| Three days drifted 11.8% and Yuki raised it | `[ILLUSTRATIVE]` — **no such run exists** |

**Note on overlap:** this scenario and `scenario-01` both concern a stale cache estimate. They
are kept separate because the trigger, the owner and the evidence differ: `scenario-01` is a
*decision* that misprices a switch, caught by a spend alert; this one is a *state* that
survives an event, caught by a reconciliation panel. A responder who has read one will not
immediately see the other, which is why both exist.
