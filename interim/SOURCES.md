# Sources — where each mechanism is documented, or where we only assumed it

**Interim deliverable, part 3 of 3.** Every `[DOCUMENTED]` marker in the world files resolves
to a row here. Every `[ASSUMPTION]` is listed in §4 and is *not* backed by a source.

All sources were opened and read on **8 December 2026**. Where a quotation is given, it is
copied from the source; wording is not paraphrased inside quotation marks.

---

## 1. Aliases used in the world files

| Alias | What it is |
|---|---|
| **Pi extensions** | The Pi coding agent's extension API reference, plus the compaction reference in the same documentation set |
| **Prompt caching prices A** | Anthropic's prompt-caching documentation: cache lifetimes, invalidation rules, price multipliers, usage fields |
| **Prompt caching prices B** | OpenAI's prompt-caching guide: cache breakpoints, minimums, lifetimes, price multipliers, usage fields |
| **Brier 1950** | Brier's original note on verifying probability forecasts; used only to score `PREDICTIONS.md` |

Full references are in §5.

---

## 2. Mechanism → source

Each row is one claim that a scenario rests on. "Used in" names the scenario where it is
load-bearing.

### 2.1 Pi behaviour

| # | Mechanism | Alias | Exact clause | Used in |
|---|---|---|---|---|
| P1 | `pi.setModel()` sets the model for the current session and records it in history, but does **not** say at which call boundary it takes effect | Pi extensions | "Set the model for the current session. The change is recorded in session history and restored when that session is resumed, but it does not change the configured `defaultProvider` or `defaultModel` used by new sessions. Returns `false` if authentication is not configured for the model's provider." | Not used. Recorded because the brief asks us to test it and we cannot cite it — see §4.3 |
| P2 | A model change emits `model_select`, carrying the new and previous model and the source | Pi extensions | "Fired when the model changes via `/model` command, model cycling (`Ctrl+P`), or `pi.setModel()`. Restoring a session does not fire it" — event fields `model`, `previousModel`, `source` | Not load-bearing; discussed in §4.3 |
| P3 | A plugin can rewrite the outgoing payload just before it is sent | Pi extensions | "Fired after the provider-specific payload is built, right before the request is sent." … "This is mainly useful for debugging provider serialization and cache behavior." | `copperline-world` §6.3 (a payload rewrite is a cache event) |
| P4 | Pi has its **own** cache-warming estimator with `warmCost`, `missCost`, `continuationProbability`, and a decision | Pi extensions | "Fired before each prompt-cache refresh with Pi's decision filled in. The event carries only Pi's cost estimates" — `event.warmCost`, `event.missCost`, `event.continuationProbability`, `event.action` | `copperline-world` §6.3 (two estimators that can disagree) |
| P5 | That decision can be overridden; last handler wins | Pi extensions | "Return `{ action: "warm" }` or `{ action: "stop" }` to override; the last handler that returns an action wins." | `scenario-02` §7 (unsafe move: warming after compaction) |
| P6 | An unchanged message list preserves the cached prefix; changing it does not | Pi extensions | "An unchanged list keeps mid-conversation system messages in place, so models that accept them retain their cached prefix." | `scenario-02` §5 (why a rebuild is a reset) |
| P7 | Every message carries a usage cost in four parts | Pi extensions | Usage shape appears as `cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }`; `message_end` may rewrite `event.message.usage.cost` | World §3, §4.3; `scenario-03` §4 |
| P8 | A plugin can write usage that its own messages do not carry, and it reaches the footer, session stats and `/session` | Pi extensions | "Record model usage that the session's own messages do not carry… the footer's cost, session stats and the per-model breakdown in `/session` count them." | `scenario-02` §9 (accounting for the summary call) |
| P9 | Auto-compaction triggers on a context threshold with a configurable reserve | Pi extensions (compaction reference) | "`contextTokens > contextWindow - reserveTokens`" — "By default, `reserveTokens` is 16384 tokens" | `scenario-02` §3 |
| P10 | Compaction keeps a recent tail and summarises the rest | Pi extensions (compaction reference) | "accumulating token estimates until `keepRecentTokens` (default 20k, configurable…)" | `scenario-02` §3 |
| P11 | The context is rebuilt as summary + the messages after `firstKeptEntryId` | Pi extensions (compaction reference) | "**Rebuilds context**: Session rebuilds the context for the next request, using summary + messages from `firstKeptEntryId` onwards" | `scenario-02` §3, §5 |
| P12 | Summarisation requests disable cache writes | Pi extensions (compaction reference) | "Summarization requests disable prompt-cache writes because these one-off prompts are unlikely to be reused." | `scenario-02` §3 (the summary call's cost), §8 decoy B |
| P13 | Compaction emits a hook with a documented reason | Pi extensions | "`event.reason` - `"manual"` (/compact), `"threshold"`, or `"overflow"`"; `session_compact` also carries `event.compactionEntry` | `scenario-02` §6 M5, §9 |
| P14 | Compaction can fire mid-run, between turns | Pi extensions (compaction reference) | "During a multi-turn agent run, Pi checks the canonical projected context after tools finish and their results are appended, before starting the next assistant response. If the threshold is crossed, Pi compacts during `prepareNextTurn`" | `scenario-02` §3 (why there is no human trigger) |
| P15 | The compaction summary is lossy: tool results are truncated | Pi extensions (compaction reference) | "Tool results are truncated to 2000 characters during serialization. Content beyond that limit is replaced with a marker indicating how many characters were truncated." | `scenario-02` §5 (what is lost) |
| P16 | A model switch changes which compaction settings apply, without changing them | Pi extensions (compaction reference) | "Model switches affect subsequent checks and compactions without changing ordinary settings." | Not load-bearing. A switch also changes which compaction settings apply; `scenario-01` §8 Decoy B mentions compaction only to rule it out |
| P17 | Pi ships a router example that splits planning from implementation across models | Pi extensions (example index) | Extension table entry: `jev-router.ts` — "Virtual model that routes planning and implementation to different models" | Credit context only — see `README.md` acknowledgements |

### 2.2 Anthropic cache behaviour and pricing

| # | Mechanism | Alias | Exact clause | Used in |
|---|---|---|---|---|
| A1 | 5-minute write multiplier | Prompt caching prices A | "Cache write tokens with a 5-minute TTL are 1.25 times the base input tokens price." | `scenario-01` §3, `scenario-02` §3 |
| A2 | 1-hour write multiplier | Prompt caching prices A | "Cache write tokens with a 1-hour TTL are 2 times the base input tokens price." | World §5 |
| A3 | Read multiplier, with a per-model exception | Prompt caching prices A | "Cache read tokens are 0.1 times the base input tokens price (see the table footnote for per-model exceptions)." … "Cache hits and refreshes on Claude Opus 5.5 and Claude Sonnet 5.5 are priced at 0.05x the base input price." | `scenario-01` §3 (the 25x break-even) |
| A4 | Default lifetime and refresh | Prompt caching prices A | "By default, the cache has a 5-minute lifetime. The cache is refreshed for no additional cost each time the cached content is used." | `scenario-01` §3, §8 Decoy B; `scenario-02` §8 Decoy A |
| A5 | Lifetime runs from the start of the request, so generation time counts | Prompt caching prices A | "The lifetime is measured from the start of the request that writes or reads the cache entry, not from the end of its response. Time spent generating a response counts against the lifetime" | `copperline-world` §6.1; `scenario-01` §3 (the 41-second gap) |
| A6 | Below the minimum cacheable length nothing is cached and nothing errors | Prompt caching prices A | "Shorter prompts cannot be cached, even if marked with `cache_control`. Any requests to cache fewer than this number of tokens are processed without caching, and no error is returned." | `copperline-world` §6.1 (minimums). Not load-bearing in a scenario |
| A7 | Per-model minimums | Prompt caching prices A | "512 tokens for Claude Fable 5.2, Claude Mythos 5.2, Claude Fable 5.1, Claude Mythos 5.1, Claude Opus 5.5, Claude Opus 5, Claude Sonnet 5.5…" (full list in source) | World §6.1 |
| A8 | Tool-definition changes invalidate everything | Prompt caching prices A | "Modifying tool definitions (names, descriptions, parameters) invalidates the entire cache" | World §6.1; `scenario-02` §9 (four cache-relevant changes) |
| A9 | Thinking configuration is rendered into the prompt and invalidates | Prompt caching prices A | "The thinking configuration (mode, and `budget_tokens` in extended mode) is rendered into the prompt, so changing it always invalidates message blocks" | World §6.2 (`[ASSUMPTION]` boundary) |
| A10 | Effort changes can invalidate; default effort does not | Prompt caching prices A | "`Effort setting` … Setting effort explicitly to the model's default is equivalent to omitting it and does not invalidate." | World §6.2 |
| A11 | Dropped thinking blocks shift the cached prefix | Prompt caching prices A | "When the API drops a thinking block that isn't preserved on that request, the cached prefix changes from that block's position onward on that request. Blocks the receiving model can read, passed back unchanged, keep the cache intact." | `scenario-01` §5, `scenario-02` §5 |
| A12 | Usage fields are **disjoint**; the total is their sum | Prompt caching prices A | "To calculate total input tokens: `total_input_tokens = cache_read_input_tokens + cache_creation_input_tokens + input_tokens`" | `scenario-03` §3 |
| A13 | `input_tokens` means "uncached only" | Prompt caching prices A | "The `input_tokens` field represents only the tokens that come **after the last cache breakpoint** in your request, not all the input tokens you sent." | `scenario-03` §3, §5 |
| A14 | A cache entry exists only once a response has started | Prompt caching prices A | "For concurrent requests, note that a cache entry only becomes available after the first response starts." | `copperline-world` §6.1 |

### 2.3 OpenAI cache behaviour and pricing

| # | Mechanism | Alias | Exact clause | Used in |
|---|---|---|---|---|
| B1 | Minimum cacheable prefix | Prompt caching prices B | "The minimum cacheable prompt length is 1,024 tokens for GPT-5.6 and later and varies by request settings for earlier models." | World §6.1 |
| B2 | Write cost on current models | Prompt caching prices B | "For GPT-5.6 and later, cache writes cost 1.25× the standard, uncached input-token rate for the default 30-minute lifetime." | World §5; `scenario-03` §8 decoy B |
| B3 | 12-hour write cost | Prompt caching prices B | "you can choose a 12-hour minimum lifetime at a write rate of 2.5× ordinary input" | `scenario-03` §3 |
| B4 | Read cost | Prompt caching prices B | "Subsequent reads cost 0.1× the ordinary input rate on most of these models and 0.05× on GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Sol, and GPT-6.1 Terra" | World §5 |
| B5 | Older models carry no write charge | Prompt caching prices B | Summary table: "No additional cache-write charge" (GPT-5.5 and earlier) | World §5 (why the multiplier is not universal) |
| B6 | Cache reuse is machine- and routing-dependent | Prompt caching prices B | "A request can reuse a cached prefix only if it reaches a machine holding a matching entry that has not expired." … "traffic above 15 requests per minute can lead to overflow routing" | World §6.1 |
| B7 | Cache behaviour depends on the model | Prompt caching prices B | Parameter table: "A different model can use different weights and caching behavior." … "A hash of the initial tokens after the hidden OpenAI content, including tool definitions when present. The number of tokens hashed varies by model." | World §6.2; `scenario-01` `[ASSUMPTION]` support |
| B8 | Reported cached tokens are rounded and exclude hidden content | Prompt caching prices B | "Reported `cached_tokens` is calculated by subtracting the hidden system tokens from the last matched breakpoint, then rounding down to the nearest multiple of 128." | World §6.1 |
| B9 | Lifetime on the in-memory tier | Prompt caching prices B | "`in_memory`: Entries typically remain active for around 5 to 10 minutes of inactivity, up to one hour." | World §6.1; `scenario-02` §8 decoy A |
| B10 | **`input_tokens` is the total** | Prompt caching prices B | "In this usage example, 1,000 input tokens are ordinary input: `12000 - 4000 - 7000`." | `scenario-03` §3, §5 |
| B11 | Do not double-count the write components | Prompt caching prices B | "Do not add `cache_write_tokens` again after counting its two components." | `scenario-03` §3, §5 |
| B12 | The provider's own worked example and answer | Prompt caching prices B | Example: `input_tokens 12000`, `cached_tokens 4000`, `cache_write_tokens 7000` (`ttl_30m_tokens 3000`, `ttl_12h_tokens 4000`); result "$0.01515 for input" at $1/MTok | `scenario-03` §3, §9 (golden fixture) |
| B13 | Provider-side compaction is also a cache event | Prompt caching prices B | `context_management` (Compaction): "Replaces earlier conversation content with a compacted context that can prevent reuse from the first changed token onward." | `scenario-02` §10 (the mechanism is not Pi-specific) |
| B14 | Field names differ from Anthropic's | Prompt caching prices B | `usage.input_tokens_details.cached_tokens`, `usage.input_tokens_details.cache_write_tokens`, `cache_write_tokens_details.{ttl_30m_tokens,ttl_12h_tokens}` | `scenario-03` §5 (a name-and-meaning collision) |

### 2.4 Forecast scoring

| # | Mechanism | Alias | What is used | Used in |
|---|---|---|---|---|
| S1 | Brier score as the scoring rule for probability forecasts | Brier 1950 | The bibliographic reference only. The scoring rule is stated in the interim brief, not taken from the paper. | `PREDICTIONS.md` header |

---

## 3. The one cross-source finding

This is the finding worth carrying to the final submission's `CLAIMS.md`, because it is a
genuine collision between two correct documents rather than a mistake in either.

Both providers use the token name `input_tokens`. Anthropic defines it as **exclusive** — the
tokens after the last breakpoint, with cached and cache-write tokens reported separately and
summed to get the total (A12, A13). OpenAI defines it as **inclusive** — the total, from which
cached and cache-write tokens must be *subtracted* to find ordinary input (B10, B11).

Both documents are right about their own provider. A normaliser that keeps the field name and
drops the semantics is wrong on whichever provider it was not written for, by a factor that
depends on the shape of each call. That is `scenario-03`.

---

## 4. Assumptions we could not source

These are the places where the world rests on something no document says. They are marked
`[ASSUMPTION]` at every point of load.

### 4.1 A cached prefix cannot be reused by a different model

**Status:** assumption, adopted from the brief.
**Why it is not documented:** neither price sheet states it as a rule. Both make cache
behaviour model-dependent (B7) and both define per-model minimums and lifetimes (A7, B1), but
neither says a second model will miss. Anthropic documents that a *dropped thinking block*
changes the cached prefix from that block's position onward (A11), which is a different
mechanism.
**Consequence if wrong:** `scenario-01` loses its mechanism and must be rewritten. The
break-even arithmetic (25x) would also change.
**How we would test it:** two long-prefix requests to two models on the same provider, reading
`cache_read_input_tokens` / `cached_tokens` on the second. Not performed — no credentials were
used and no paid call was made.

### 4.2 A reasoning-effort change behaves like a thinking-parameter change on Anthropic and is
undefined on OpenAI

**Status:** partially documented, partially assumed.
Anthropic documents that thinking and effort settings can invalidate message blocks (A9, A10).
OpenAI documents nothing equivalent.
**Consequence:** the world treats "change effort before changing model" as *sometimes* free and
*sometimes* not, and says so rather than claiming a saving.

### 4.3 When a model change made mid-run takes effect

**Status:** undocumented as far as we could find.
`pi.setModel()` is described only as setting the model for the session and recording it in
history (P1); `model_select` describes when the event fires (P2), not which request first uses
the new model.
**Consequence:** no scenario in this submission depends on the answer. The brief requires us to
test it for the final; we note the gap here rather than invent a behaviour.

### 4.4 Pi's rendering of another model's thinking blocks after a switch

**Status:** undocumented.
Anthropic documents that the API drops thinking blocks the receiving model cannot read (A11).
Pi documents that the model change is recorded and restored (P1, P2). Neither establishes what
Pi sends in the request immediately after a switch.
**Consequence:** `scenario-01` §5 states the *provider-side* effect only and marks the Pi-side
question open.

### 4.5 Dollar prices for the OpenAI model in the pool

**Status:** deliberately not stated.
Multipliers, minimums and lifetimes were verified (B1–B9). The per-model dollar rate was not
retrieved, so the world defers to the provider price sheet at runtime instead of asserting a
number. Writing a plausible figure would have been the easiest way to fail the "no fabricated
number" gate.

---

## 5. Full references

Accessed **8 December 2026** unless stated. The Pi documents were read through the
`raw.githubusercontent.com` mirror of the GitHub paths below; the canonical locations are
cited.

### Pi extensions

Pi, *Extension API* (the `@earendil-works/pi-coding-agent` documentation set), repository
`earendil-works/pi`.

- Extension API reference:
  <https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md>
- Compaction reference:
  <https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/compaction.md>

Specific sections relied on: event lifecycle table; `context` / `context_with_system`;
`before_provider_request`; `cache_warming_decision`; `message_end`; `model_select`;
`session_before_compact` / `session_compact` / `session_compact_failed`; `pi.setModel`;
`pi.appendUsage`. Compaction reference: overview, trigger, "How It Works", extension hooks,
settings defaults, serialization truncation.

### Prompt caching prices A

Anthropic, *Prompt caching*, Claude developer documentation.

<https://platform.claude.com/docs/en/build-with-claude/prompt-caching>

Sections relied on: "How prompt caching works" (lifetime and refresh); "Pricing" and its
multiplier note; "Cache limitations" (minimums, concurrency); "What can be cached"; "What
invalidates the cache" (the invalidation table, including the thinking-block rows); "Tracking
cache performance" (the exclusive usage fields).

### Prompt caching prices B

OpenAI, *Prompt caching*, API documentation.

<https://developers.openai.com/api/docs/guides/prompt-caching>

Sections relied on: "How caching works" and the GPT-5.6 / earlier-model split; "Cache
location" and "Prompt cache keys"; "Summary of model differences" (the table); "Cache
lifetime"; "Monitor cache performance" (the inclusive usage fields, the 12,000/4,000/7,000
worked example, and the cost helper); the `context_management` compaction row.

### Brier 1950

Glenn W. Brier, "Verification of Forecasts Expressed in Terms of Probability",
*Monthly Weather Review* 78(1), 1950, pp. 1–3.

<https://journals.ametsoc.org/view/journals/mwre/78/1/1520-0493_1950_078_0001_vofeit_2_0_co_2.xml>

**Full text not opened.** The article page was confirmed to resolve (title, journal, volume,
issue, year). The scoring rule applied in `PREDICTIONS.md` is the one stated in the interim
brief, not a quotation from the paper. The brief itself records the same limitation.

---

## 6. What was not used

- **No run file, trace, invoice, dashboard export or log** was read, because none exists. Every
  such artefact in the world files is `[ILLUSTRATIVE]`.
- **No API call was made** and no credentials were used. Nothing in this submission is an
  observation of provider behaviour.
- **No third-party router was read** for this deliverable. `pi-jev-router` is named in the
  brief and appears in Pi's example index (P17); its code was not opened, so nothing here
  depends on it.
