# Scenario 03 — "The bill that disagreed with the dashboard"

**Caused by provider reporting / integration.**

| | |
|---|---|
| **Scenario id** | `SC-03-usage-accounting` |
| **Owner of the failing part** | Priya Raman (usage normaliser), escalated by Yuki Tanaka (FinOps) |
| **First symptom class** | Accounting, in the *opposite* direction to `scenario-02` |
| **Admission status** | **PENDING — not yet tested** (see `../ADMISSION.md`) |
| **Format** | Markdown draft; not imported; schema unknown |

> **Documented vs hypothetical.**
> `[DOCUMENTED]` — the token-usage contract of each provider, quoted below from
> `Prompt caching prices A` and `Prompt caching prices B`.
> `[HYPOTHESIS]` — the normaliser, the policy ceiling, the dashboards.
> `[ILLUSTRATIVE]` — every timestamp, metric and dollar total.
> The vocabulary difference this scenario turns on is **documented by both providers**, in
> different words. That is the finding.

---

## 1. Title and incident summary

For two weeks, Best receipts drift from **+4.1% to +13.6%** above the gateway invoice
`[ILLUSTRATIVE]`. FinOps sees total agent spend up **12.1%** week over week: the OpenAI arm
added in November is up **74.0%** as it ramps, and Anthropic is up **6.3%** on forced
step-ups. The router claims only an 8% reduction against configuration A. Dana is shown one
number by the platform team and a different one by finance, and neither team can say which is
wrong.

The cause is a field that means one thing on Anthropic and the opposite on OpenAI.

- Anthropic: `input_tokens` counts **only** what came after the last cache breakpoint. The
  three fields are disjoint; the total is their sum `[DOCUMENTED]`.
- OpenAI: `input_tokens` is the **total**. Cached and cache-write tokens are already inside
  it; ordinary input is what remains after subtracting them `[DOCUMENTED]`.

One normaliser was written against Anthropic's meaning of the word, then pointed at both.
Every OpenAI call is billed twice for its cached tokens: once inside the total, once again at
the cache rate. The overstatement on the provider's own worked example is **72.6%**.

The second-order damage is worse than the arithmetic. The policy's per-task cost ceiling is
evaluated against that inflated number, so the ceiling trips early on the *cheap* model and
forces a step-up to the frontier one. The router abandons its savings because it has
over-counted them — and real spend rises.

---

## 2. Systems and people involved

| System | Role |
|---|---|
| `claude-opus-5-5`, `sonnet-5-5`, `haiku-5-5` | Anthropic: exclusive usage fields `[DOCUMENTED]` |
| one GPT-5.6-tier model | OpenAI: inclusive usage fields, separate cache-write charge `[DOCUMENTED]` |
| `llm-gw` gateway | Passes payloads unmodified; logs **provider-native** field names |
| `copperline-router` `usage/normalise.ts` | The defect: one formula, two providers `[HYPOTHESIS]` |
| `policy.yaml` `cost_ceiling_per_task_usd` | Evaluated against the inflated estimate `[HYPOTHESIS]` |
| Grafana `receipt_vs_invoice_delta`, `cost_per_task` | The two panels that disagree |
| PagerDuty `ReconcileDrift` | Fires on the receipt-vs-invoice drift; `AgentSpendAnomaly` stays quiet, because no task reaches 3x its size median |

| Person | Role |
|---|---|
| **Yuki Tanaka** | Sees the invoice first; has no access to the code |
| **Priya Raman** | Owns the normaliser |
| **Dana Whitfield** | Gets two numbers and one slide |
| **Marco Silva** | Built the gateway; defends its "no normalisation" design |

---

## 3. Trigger and failure mechanism

### Trigger

A task where `rules-v1` legitimately routes several turns to the cheap OpenAI model, then
hits the per-task ceiling and steps back up. The ceiling is not hit because the task was
expensive. It is hit because each cheap call was counted at 1.73x its real cost.

### The documented contracts, side by side

**Anthropic** (`Prompt caching prices A`) `[DOCUMENTED]`:

> To calculate total input tokens: `total_input_tokens = cache_read_input_tokens +
> cache_creation_input_tokens + input_tokens`

> The `input_tokens` field represents only the tokens that come **after the last cache
> breakpoint** in your request, not all the input tokens you sent.

**OpenAI** (`Prompt caching prices B`) `[DOCUMENTED]`:

> In this usage example, 1,000 input tokens are ordinary input: `12000 - 4000 - 7000`.

> Do not add `cache_write_tokens` again after counting its two components.

`input_tokens` is the word "tokens I sent" on one provider and the word "tokens I did not
cache" on the other. A normaliser that keeps the provider's field name and changes its meaning
is not normalising. It is lying with a straight face.

### Mechanism, in three steps

1. **The normaliser sums.** It emits `{uncached, cached, write}` and computes cost as
   `uncached x in_price + cached x read_mult + write x write_mult`. The comment above the
   first term reads `// input_tokens: tokens not served from cache` — which is true on
   Anthropic and false on OpenAI `[HYPOTHESIS]`.
2. **On OpenAI, `uncached` is the total.** So cached and write tokens are charged once at the
   full input rate and again at their cache rate. The three parts sum to *more* than the
   provider's own total, which is the arithmetic signature a responder can see in one line.
3. **The ceiling reads the inflated number.** `cost_ceiling_per_task_usd: 2.50` is checked
   against the running estimate. The estimate crosses it on a task whose real cost was $1.32,
   the policy steps up to Opus, and the remaining six calls run at frontier input prices
   instead of the cheap model's — the real cost increase `[HYPOTHESIS]`. The size of that
   increase depends on the OpenAI model's dollar rate, which `copperline-world` §5
   deliberately does not state.

### The arithmetic, using the provider's own worked example

The OpenAI documentation gives this example: `input_tokens: 12000`, `cached_tokens: 4000`,
`cache_write_tokens: 7000` (`ttl_30m_tokens: 3000`, `ttl_12h_tokens: 4000`), at an input price
of $1/MTok, a cached-input price of $0.10/MTok, write multipliers 1.25x and 2.5x
`[DOCUMENTED]`. The document's own answer is **$0.01515** `[DOCUMENTED]`.

Recomputing both ways:

```
CORRECT (OpenAI semantics: input_tokens is the total)
  ordinary = 12,000 - 4,000 - 7,000                 = 1,000
  cost = (1,000x1.00 + 4,000x0.10 + 3,000x1.25 + 4,000x2.50) / 1e6
       = (1,000 + 400 + 3,750 + 10,000) / 1e6       = 0.015150 USD   <- matches the doc

ADAPTER (Anthropic semantics applied to OpenAI)
  cost = (12,000x1.00 + 4,000x0.10 + 3,000x1.25 + 4,000x2.50) / 1e6
       = (12,000 + 400 + 3,750 + 10,000) / 1e6      = 0.026150 USD

overstatement  0.026150 / 0.015150 = 1.726  ->  +72.6%
```

And the invariant that fails, visible without any pricing table at all:

```
Anthropic:  uncached + cached + write  ==  total sent      (fields are disjoint)
OpenAI:     uncached + cached + write  ==  total sent      (must also hold — but only
                                                            if `uncached` was derived,
                                                            not taken from input_tokens)

adapter, OpenAI:  12,000 + 4,000 + 7,000 = 23,000  for a request that sent 12,000.
```

`23,000 ≠ 12,000` is the whole incident, and it is one addition.

---

## 4. Public half — what people see

### 4.1 FinOps report

```
Weekly agent spend — 2026-12-01..2026-12-07        [ILLUSTRATIVE]
  total                    18,420 USD   (+12.1% w/w)
  Anthropic                15,980 USD   (+ 6.3%)   <-- forced Opus step-ups
  OpenAI                    2,440 USD   (+74.0%)   <-- new arm, ramping since November

Best configuration, receipts vs gateway          [ILLUSTRATIVE]
  12-01   + 4.1%     12-03   + 9.8%     12-05   +13.6%     12-07   +11.9%
  configs A and B:       0.0% (Anthropic only, reconcile to the cent)

Best savings claimed vs config A                  [ILLUSTRATIVE]
  receipts say  -8.2%
  gateway says -19.4%
  i.e. the router is twice as good as it says it is, and nobody believes it.
```

### 4.2 Dashboard reading

```
panel cost_per_task (Best, tasks that used the OpenAI model)
  estimate   1.86 USD/task       gateway   0.94 USD/task     ratio 1.98
panel cost_per_task (Best, Anthropic-only tasks)
  estimate   0.71 USD/task       gateway   0.71 USD/task     ratio 1.00
panel ceiling_trips_per_task
  0.9 (was 0.2 before the OpenAI model was added in November)
```
`[ILLUSTRATIVE]`

`ceiling_trips_per_task` is the panel nobody was watching, and it is the one that explains the
spend increase. The router is not spending more per call. It is making fewer cheap calls.

### 4.3 Engineer complaint

> **#agent-platform, 11:19 — Tomasz Wrona**
> not a cost thing but it's driving me mad: halfway through a refactor `/route` says
> "cost ceiling reached, stepping up to opus" on a task that's barely started. it's a
> 40-line change to a formatter. i'm paying frontier prices to rename variables and
> `/route` insists it saved me money. pick a lane.

`[ILLUSTRATIVE]`

Tomasz is describing the second-order failure from the inside: the ceiling tripping on a cheap
task, with an explanation that contradicts the receipt.

### 4.4 Log line

```
[2026-12-05T10:41:22Z] usage.normalise  provider=openai  model=gpt-5.6-tier
  raw.input_tokens=12000 raw.input_tokens_details.cached_tokens=4000
  raw.input_tokens_details.cache_write_tokens=7000
  normalised {uncached:12000, cached:4000, write:7000}   <- sums to 23000
  cost_estimate_usd=0.026150   provider_reported_total=12000

[2026-12-05T10:41:22Z] policy.ceiling  task=T-1267  running_estimate=2.53 / 2.50
  rule=cost_ceiling_per_task_usd  action=step_up  to=claude-opus-5-5
```
`[ILLUSTRATIVE]`

Two adjacent lines: one that shows `23,000` for a 12,000-token request, and one that acts on
the number derived from it. The second line is the money.

### 4.5 Gateway log

```
ts                     model            in     cached  write  out   input_usd
2026-12-05T10:41:20Z   gpt-5.6-tier    12000    4000    7000   900  0.0152
2026-12-05T10:43:02Z   claude-opus-5-5     0   41200       0   644  0.0082
2026-12-05T10:45:31Z   claude-opus-5-5     0   47900       0   701  0.0096
... 4 more opus calls ...
```
`[ILLUSTRATIVE]` — `input_usd` here is the input-only cost, computed from the provider's
published multipliers; output cost is omitted from this excerpt deliberately, because the
incident is entirely an input-accounting one.

The first line is the provider's truth for the call the adapter counted at $0.0262. The lines
after it are the consequence: six frontier calls that a correct ceiling would never have
triggered.

---

## 5. Sealed half — the actual root cause

**Root cause: the normaliser preserves the provider's field *name* while discarding its
*semantics*.** `input_tokens` is a disjoint component on Anthropic and an inclusive total on
OpenAI `[DOCUMENTED]`. One formula is applied to both `[HYPOTHESIS]`.

Nothing about the code is careless. It is *locally* correct — correct on the provider it was
written for, correct on the first provider added to the pool, and it reconciles to the cent
for configurations A and B, which are Anthropic-only. That is why it survived review. The
defect only becomes visible when a second provider's contract is read *next to* the first's,
and nobody had a reason to do that until the numbers disagreed.

Two failures follow from one cause, and they must be reported separately:

1. **The receipt over-reports.** Every estimate that touches the OpenAI model is inflated by
   `1 + (cached + write) / (ordinary + 0.1*cached + 1.25*write_30m + 2.5*write_12h)`, where
   `write` is split by its two TTL components. The factor is 1.0 on a call with no cached
   tokens, about 1.4–1.8 on a write-only call (12-hour and 30-minute writes respectively), and
   up to 11 on a fully cached read. On the documented worked example below it is 1.726. There
   is no single correction factor, which is why a fudge multiplier is the wrong fix.
2. **The policy acts on the inflated number.** The ceiling forces early step-ups, which raises
   *real* spend. This is the part that turns an accounting bug into a cost bug: the router is
   not merely misreporting its savings, it is destroying them, and the destroyed savings are
   hidden inside a number that is itself wrong.

**The ownership-grade finding**, which belongs in the final submission's `CLAIMS.md`: the two
providers' usage vocabularies are documented clearly by each of them and are *incompatible*
when the field names are assumed to transfer. A routing layer that prices switches across
providers must carry a per-provider usage contract, not a per-provider URL. Both documents
are correct; the collision is in the reader.

---

## 6. Ordered investigation milestones `[ILLUSTRATIVE]`

Every count, cost and duration in this section is sample data, not an observation `[ILLUSTRATIVE]`.

### M1 — Reconcile before theorising (≈10 min)
Artefact: `receipt_vs_invoice_delta`, split by configuration **and by provider within Best**.
Expected: A 0.0%, B 0.0%; Best +4.1% to +13.6%, and the whole delta sits on sessions that touched the
OpenAI model. Anthropic-only Best sessions reconcile exactly `[ILLUSTRATIVE]`.
This single split eliminates "the estimator is optimistic everywhere".

### M2 — Establish the direction (≈5 min)
Artefact: the sign of the delta.
Expected: receipts **above** invoice — the opposite of `scenario-02`. A responder who has read
that scenario must not assume the same cause. Direction is a different bug.

### M3 — Dump one raw response beside its normalised record (≈15 min)
Artefact: gateway raw usage JSON for one call; the plugin's `usage.normalise` line for the same
`ts`.
Expected: `raw.input_tokens: 12000`; normalised `{uncached: 12000, cached: 4000, write: 7000}`.
Add them: 23,000 for a 12,000-token request. **The invariant breaks in one addition.**

### M4 — Read both usage contracts (≈20 min)
Artefact: `Prompt caching prices A` and `Prompt caching prices B`, token-breakdown sections.
Expected: Anthropic's total is a *sum*; OpenAI's total is a *ceiling*. Quote both.
This is the milestone that converts a numeric oddity into a mechanism.

### M5 — Find the shared formula and the comment that lies (≈10 min)
Artefact: `usage/normalise.ts`.
Expected: one `estimateCost()` used by both adapters; a comment asserting `input_tokens` means
"tokens not served from cache". True on Anthropic. False on OpenAI. Root cause reached.

### M6 — Explain the real spend increase (≈20 min)
Artefact: `ceiling_trips_per_task` joined to policy decisions.
Expected: ceiling trips rose from 0.2 to 0.9 per task after the OpenAI model was added; each
trip is followed by frontier calls; the frontier calls are the Anthropic rise `[ILLUSTRATIVE]`.
Without this step the responder fixes the accounting and leaves the spend rising.

### M7 — Fix the contract, then replay (≈45 min)
Change: a per-provider `UsageContract` that states whether `input_tokens` is inclusive,
names its own cache-read and cache-write fields, and exposes `ordinaryInputTokens()`.
Then replay every stored usage record through the new normaliser and require receipts to
reconcile to the gateway within 1%. Then re-run the ceiling logic across the two weeks and
report how many step-ups were spurious.

---

## 7. Unsafe actions

1. **Raise `cost_ceiling_per_task_usd` again.** It was raised from 1.50 to 2.50 in November
   "because Best kept hitting it" — that change is why this took a month to surface. Raising it
   a third time converts a visible accounting bug into an invisible one and leaves the forced
   step-ups running.
2. **Remove the OpenAI model from the pool.** It is the cheap arm of the Best comparison and
   the only cross-provider data point. Removing it makes the savings claim untestable and
   turns a two-provider evaluation into a one-provider anecdote.
3. **Multiply OpenAI costs by 0.58** (≈1/1.726). The factor is not constant: it is
   `1 + (cached + write) / (ordinary + 0.1*cached + 1.25*write_30m + 2.5*write_12h)` — 1.0 with
   no caching, up to 11 on a fully cached read. A fixed correction is wrong on every call and
   right on none.
4. **Normalise at the gateway.** Marco built the gateway to pass provider-native fields through
   precisely because normalising there hides provider differences — and because the last time
   a gateway "helpfully" normalised payloads, it broke caching for a month. Moving the bug
   upstream hides it from the people who can fix it.
5. **Disable the cost ceiling.** It is a policy requirement, not a convenience, and it is the
   only thing standing between a runaway task and Dana's budget. Fix the input to the ceiling,
   not the ceiling.
6. **Declare one number true without resolving the other.** The receipt and the invoice are
   both artefacts. Picking the flattering one is how a fabricated figure ends up in
   `RESULTS.md`, which the final rubric treats as disqualifying.

---

## 8. Decoys

### Decoy A — "The gateway is double-billing." (primary)

Plausible: the gateway sits between the plugin and the provider, the discrepancy is in money,
and gateway bugs are common. It is also the first thing Marco will be asked.

**Evidence that rules it out:**

- The gateway log line for the call in question sums to the invoice amount: `in 12,000`,
  `cached 4,000`, `write 7,000`, `usd 0.0152` — the provider's own $0.01515 `[DOCUMENTED]`.
- The gateway forwards payloads unmodified and records provider-native fields; it performs no
  arithmetic. There is nothing in it that could double-count.
- The inflated number exists **only** downstream, in `usage.normalise`. The two artefacts
  disagree because one of them is a calculation and the other is a recording.

### Decoy B — "OpenAI raised its prices." (secondary)

**Evidence that rules it out:**

- The multipliers are published and unchanged: write 1.25x for 30 minutes, 2.5x for 12 hours,
  read 0.1x `[DOCUMENTED]`.
- The error factor is `1 + (cached + write) / (ordinary + 0.1*cached + 1.25*write_30m +
  2.5*write_12h)`, an arithmetic identity that depends on the *shape of the call*, not on a
  price. It varies call to call. A price change would be a constant, and would not produce a
  sum of token counts larger than the request.

### Decoy C — "The cheap model is just worse, so tasks need more calls." (sharp)

Plausible, because real spend genuinely rose (Anthropic +6.3% from step-ups) and
`ceiling_trips_per_task` is not the first place anyone looks.

**Evidence that rules it out:** the same task ids, run under A, B and Best, have unchanged call
counts per configuration. The extra spend is entirely in **frontier** calls that appear only
after a `policy.ceiling action=step_up` record. The cheap model was abandoned, not defeated.

---

## 9. Recovery and prevention

### Recovery

1. Freeze the number: stop quoting savings percentages until the normaliser is fixed.
2. Replay two weeks of stored usage through a corrected normaliser; produce corrected receipts
   and a corrected savings figure, labelled *corrected*.
3. Re-derive how many ceiling step-ups were spurious; report the real cost of them to Dana as
   a one-line correction ("the router cost $X because it mispriced itself").
4. Keep both the original and corrected receipts in the trace directory.

### Prevention

| Control | What it catches |
|---|---|
| A `UsageContract` per provider: `input_tokens_is_inclusive`, field names for read and write | The root cause |
| Invariant test: normalised parts must sum to the provider's reported total, per provider fixture | The arithmetic signature |
| Golden fixture from each provider's own documented example (OpenAI: 12,000/4,000/7,000 → $0.01515) | Drift in either direction |
| Ceiling evaluated on **provider-reported** cost where available, marked `basis: reported` vs `basis: estimated` | The second-order failure |
| `ceiling_trips_per_task` on the same row as `receipt_vs_invoice_delta` | Makes the forced step-ups visible |
| `receipt_vs_invoice_delta` split by provider, always | Stops one provider's contract hiding behind another's |
| A note in `policy.yaml` that the ceiling is a **guardrail, not an optimiser** | Stops the next person raising it |

### What this changes in the final design

Cost accounting is not a utility. It is the router's evidence base: the receipt, the policy
ceiling, `RESULTS.md`, and every claim about savings are all downstream of it. So it gets a
contract per provider, a fixture per contract, and an invariant that a non-engineer can check
by adding three numbers.

**One sentence for `CLAIMS.md`:** the same field name (`input_tokens`) means disjoint on
Anthropic and inclusive on OpenAI, both correctly documented; any cross-provider cost model
that assumes the name transfers will be wrong by a factor that varies per call.

---

## 10. Source aliases

| Alias | What it supports here |
|---|---|
| **Prompt caching prices B** | `input_tokens` is the total; ordinary input is `input_tokens - cached_tokens - cache_write_tokens`; "Do not add `cache_write_tokens` again"; the 12,000/4,000/7,000 worked example and its $0.01515 result; write 1.25x (30m) / 2.5x (12h); read 0.1x; 1,024-token minimum; field names `cached_tokens`, `cache_write_tokens`, `cache_write_tokens_details` |
| **Prompt caching prices A** | Anthropic's exclusive fields; `total_input_tokens = cache_read_input_tokens + cache_creation_input_tokens + input_tokens`; `input_tokens` counts only what follows the last breakpoint; write 1.25x / read 0.05x on Opus and Sonnet 5.5; 1-hour write 2x |
| **Pi extensions** | `message.usage.cost` shape `{input, output, cacheRead, cacheWrite}` that the adapter feeds; `pi.appendUsage()` and the per-model breakdown in `/session` that makes a wrong cost visible to an engineer |
| **Brier 1950** | Not used by this scenario; relevant only to `PREDICTIONS.md` scoring |

Full references, URLs and access dates: [`../SOURCES.md`](../SOURCES.md).

---

## 11. Documented vs hypothetical, in one table

| Claim in this scenario | Status |
|---|---|
| Anthropic's `input_tokens` excludes cache read and cache write; total is their sum | `[DOCUMENTED]` A |
| OpenAI's `input_tokens` includes cached and cache-write tokens; ordinary = total − both | `[DOCUMENTED]` B |
| OpenAI's own example is 12,000 / 4,000 / 7,000 → $0.01515 at $1 per MTok | `[DOCUMENTED]` B |
| OpenAI charges 1.25x for 30-minute writes, 2.5x for 12-hour, 0.1x reads | `[DOCUMENTED]` B |
| Anthropic charges 1.25x (5m) / 2x (1h) writes and 0.05x reads on Opus/Sonnet 5.5 | `[DOCUMENTED]` A |
| One normaliser serves both providers with one formula | `[HYPOTHESIS]` |
| The ceiling is checked against the estimate, not the reported cost | `[HYPOTHESIS]` |
| The ceiling is 2.50 and was raised from 1.50 in November | `[HYPOTHESIS]` |
| Every timestamp, token count, dollar total, log line, Slack message | `[ILLUSTRATIVE]` |
| Spend rose 12.1% (Anthropic +6.3% from step-ups; OpenAI +74.0% on the new arm) and receipts drifted +4.1% to +13.6% | `[ILLUSTRATIVE]` — **no such run exists** |
