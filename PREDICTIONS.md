# PREDICTIONS

**These are forecasts, not results.** Every number on this page is a probability about our
own runs this week `[FORECAST]`. Nothing here has happened yet. There are no runs to point at.

| | |
|---|---|
| Forecast made | 8 December 2026 |
| Scored against | `FAILURES.md`, after the final submission (Brier score, per the interim brief) |
| Rule | Revised only on a documented reason; the interim-deadline version is preserved by the interim commit |

---

## 1. The three forecasts

| # | Scenario | P(it occurs in our runs this week) |
|---|---|---|
| 01 | The switch that looked cheap | **0.65** |
| 02 | The invisible reset | **0.45** |
| 03 | The bill that disagreed with the dashboard | **0.75** |

Summary: **mean 0.617, range 0.30**. They are not all equal, and the differences come from
specific features of the plugin we intend to build, not from a general feeling about software.

---

## 2. What counts as "occurring"

A forecast is only scorable if the event is defined before it happens. Each definition below is
something we can check in a trace file with no judgement.

**01 — warm-cache switch.** Occurs if, in any Best run, a `decision:"switch"` record exists
where `estimate.cache_state` is warm and `estimate.cache_age_s` is inside the provider's
published lifetime, **and** the next gateway call reports cache-write tokens equal to at least
half the estimated prefix, **and** the billed input cost exceeds `estimate.switch_usd` by more
than 2x.

**02 — invisible reset.** Occurs if any Best run contains a compaction event — Pi's
`session_compact`, or a provider-side compaction — and the next decision's estimated input cost
differs from the following call's billed input cost by more than 2x, in either direction.

**03 — usage accounting.** Occurs if Best receipts differ from the gateway total by more than
5% in the same direction across two or more tasks that used more than one provider.

A scenario can occur more than once; for scoring it counts as occurring or not.

---

## 3. Why 0.65 for scenario 01

**The features that push it up:**

- The intended estimator keys cache warmth on the **session**, because that is the natural key
  when you first write it: the session is what has a prefix. Keying it on `(session, model)` is
  the correction, and the correction is only obvious after the first expensive mistake. I
  expect us to write the natural version first.
- `policy.yaml` already has a `step_down_when_all` rule with three conditions
  (`last_two_calls_succeeded`, `no_sensitive_path_touched`, `engine_confidence >= 0.7`). None
  of them mentions cache state. So the rule will fire on long tasks, which is where prefixes
  are big and warm.
- SWE-rebench tasks run 10–30 minutes, which means a session long enough to have a 40k+ token
  prefix and at least one step-down is the *normal* case, not the edge case.
- The 25x break-even is unintuitive. A team that has not computed it will believe a 2x cheaper
  model is a saving, and will switch to it on a warm prefix.

**The features that pull it down:**

- The intended `never_switch_when` includes `prefix_tokens > 40000 and cache_age_s < 300`,
  which blocks the *worst* instances. That guard is itself evidence someone was thinking about
  warmth, so the naive bug may not survive to the runs.
- If the first engine we ship (`rules-v1`) mostly stays pinned and only steps down on small
  prefixes, the window for this is narrow.
- We may not get a long, warm, multi-model session through the harness at all this week.

**What would move it:** if the estimator lands with a per-model prefix key (0.25), or if the
policy's `never_switch_when` is expressed as a cost comparison rather than a prefix threshold
(0.35). If the first week's runs are all short tasks, this drops regardless of the code.

---

## 4. Why 0.45 for scenario 02

**The features that push it up:**

- Subscribing to `session_compact` requires knowing it exists. Pi documents it clearly, but a
  router written from the cache-pricing docs alone — which is where the work starts — will
  model warmth from calls and never think about context rebuilds.
- The failure is silent in the flattering direction: receipts go *down*, the ceiling never
  trips, and no spend alert fires. Nothing forces us to look.
- The runner will produce long tasks. If a task crosses the threshold, compaction is automatic
  and there is no human step to skip.

**The features that pull it down, and why this is lower than 01:**

- It is **conditional on compaction actually firing**. Pi compacts at
  `contextWindow − reserveTokens` with a 16,384-token reserve by default. Many SWE-rebench
  tasks will finish without ever crossing it. A short task cannot exhibit this bug at all.
- I intend to write the compaction handler in the same pass as the estimator, because the brief
  explicitly warns that compaction must be treated as a cache reset. That instruction is in
  front of us while we build, which is exactly the condition that suppresses this class of bug.
- Even when it fires, the *visible* consequence is an accounting drift under the 5% daily
  reconciliation threshold unless several long tasks land in the same day.

**What would move it:** if the first Best run set includes any task over ~150k context (0.70),
or if the estimator is deliberately deferred to after the first runs (0.75). If all tuning
tasks are short, this stays at or below 0.3.

---

## 5. Why 0.75 for scenario 03

This is the highest of the three, and the reason is structural rather than about our diligence:
**we are writing one normaliser and pointing it at two providers whose usage contracts are
incompatible.**

**The features that push it up:**

- Anthropic's `input_tokens` is exclusive; OpenAI's is inclusive. Both documents state this
  clearly, and a developer reading one at a time will not notice the collision. I noticed it
  only by reading the two token-breakdown sections on the same afternoon.
- The pool requires at least two providers. So the second adapter is not optional.
- The bug is locally correct: it reconciles to the cent on the Anthropic-only configurations
  A and B, which is most of our early testing. It will look verified.
- The invoice and the receipt come from different systems. Only a deliberate reconciliation
  catches it, and the reconciliation alert is set at 5% over two days — generous enough to sit
  quiet through the first week.
- The second-order effect (the ceiling tripping on an inflated estimate) makes real spend move,
  which means the *first* symptom we see is "spend up", which points at the models rather than
  at the arithmetic.

**The features that pull it down:**

- The invariant is trivially checkable: `uncached + cached + write` must equal what the
  provider says it sent. If we write that assertion in the normaliser, the bug cannot ship.
- If the first runs are single-provider (one key available, or one provider configured first),
  the bug exists but does not manifest. That is the main way this lands below 0.5.
- If we store the provider's raw usage record alongside the normalised one — which we should,
  for the receipt's auditability — the discrepancy is visible in every trace line without any
  reconciliation at all.

**What would move it:** if only one provider is configured for the first run set (0.45); if a
normaliser invariant test is written before the second adapter (0.35). If both providers are
live in week 1 and no invariant exists, this is closer to 0.85 than 0.75.

---

## 6. How these will be scored, and what limits that

The interim brief scores this against `FAILURES.md` with a Brier score (Brier 1950). The score
is the mean squared difference between each forecast and whether the event occurred:

```
Brier = (1/N) * sum( (p_i - o_i)^2 ),   o_i in {0, 1}
```

For these three forecasts, the possible outcomes are:

| Outcome | Brier |
|---|---|
| None occur | 0.396 |
| Only 01 | 0.296 |
| Only 02 | 0.429 |
| Only 03 | 0.229 |
| 01 and 02 | 0.329 |
| **01 and 03** | **0.129** |
| 02 and 03 | 0.263 |
| All three occur | 0.163 |

Values are rounded half-up to three decimal places throughout; the two exact ties (0.2625 and
0.1625) therefore appear as 0.263 and 0.163.

The best outcome available to these forecasts is 0.129, if exactly scenarios 01 and 03 occur.
The worst is 0.429, if only 02 occurs. Note the asymmetry: forecasting a high probability is
cheap if the event happens and expensive if it does not, which is why 03 at 0.75 is the
forecast with the most to lose. A Brier score of 0 would require certainty, which we do not
have, and claiming it would be a worse error than being out of date.

**The honest limitation:** these forecasts are only scored if the plugin runs this week. If no
Best run reaches SWE-rebench tasks by Saturday, all three resolve to "did not occur", the Brier
score is 0.396, and that outcome reflects the schedule rather than the quality of the
reasoning. That is a real risk and it is not something the forecasts can control. It is
recorded here so the score is not later explained away. The score in that case is 0.396, the
"none occur" row above — the worst plausible outcome for this set apart from "only 02".

Full text of Brier 1950 was not opened; the scoring rule above is the one stated in the
interim brief. See `interim/SOURCES.md` §5.

---

## 7. Revision policy

- A probability may be revised **only** with a documented reason: a run that shows the
  mechanism, a code change that removes the mechanism, or a change in the run set.
- The revised reason is appended below, with a date. Nothing above is edited.
- The **interim-deadline version** — this version — is the one the final score is computed
  against. It is preserved by the interim commit. **There is no git history yet**; until that
  commit exists, this file has exactly one version and nothing is preserved.

### Revision log

| Date | Scenario | Old | New | Reason |
|---|---|---|---|---|
| — | — | — | — | — |
