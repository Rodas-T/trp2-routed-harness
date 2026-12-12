# MEMO.md — router pilot recommendation

**To:** Vice-President, Engineering, Copperline
**From:** The Routed Harness team
**Date:** 12 December 2026
**Subject:** Model router — recommend a limited pilot, not production

## Recommendation

**Run a limited, supervised pilot on internal, non-payment work. Do not deploy it to production or
attach it to customer or payment traffic.** The routing core is built and tested but has never
handled a real provider call; a pilot is the smallest step to the evidence a production decision
needs.

## What is demonstrated

- Per-request routing inside one Pi session through a virtual model, with deterministic rules
  first and an optional classifier second. Every classifier failure falls back to a model.
- A cost gate that prices the next call both ways from catalog rates before any switch, including
  the cache read a stay keeps and the cache write a switch pays.
- Cache-preserving holds on continuations and edits, effort escalation instead of switching, and
  caps of one switch per turn and eight per session.
- Append-only JSONL traces of every decision, estimate and usage record; `/route` status; and
  `/route off`, which restores a physical model.
- 58 unit tests and a 29-check harness against a fake three-model provider. The real policy also
  loads in the real Pi build.

## Known limitations

- **Neither a real provider call nor a held-out run exists.** All prices and savings are modelled
  or simulated; on those tasks routing has saved and cost nothing measurable yet.
- The classifier has **never answered** here; its configured provider is absent, so the mid-tier
  fallback runs.
- Cache liveness is **modelled, not observed**: age is inferred from the previous request-start
  timestamp and the catalog's `model.promptCache`, and a switch still assumes a full write (priced
  at 2 × base input for a 1-hour write). No provider-confirmed cache hit or hit rate exists, and
  Pi's idle cache warmer can refresh an entry without a conversation message, so the estimate can
  be stale.
- No fresh-context sub-task level, end-of-task receipt, cost ceiling per task, latency target or
  sensitive-path minimum tier. The shipped policy also has one provider, not the two required.

## Evidence a pilot must produce

1. Real calls with invoice reconciliation: do catalog-rate estimates match the bill?
2. A/B/Best runs on the shared held-out tasks: does routing preserve pass rate against pinned
   baselines, and where does it lose?
3. Cache behaviour: hit rate and the real cost of a cold prefix.
4. Per-task receipts, so an engineer can attribute cost to a task rather than a session.

## Engineer visibility and control

Each decision is a JSONL record with the rule, targets, estimate, gate result and break-even
ratio; `/route` shows policy, resolved tiers, spend and the last decision. `/route off` returns the
session to a physical model, and the trace records the restore. Pi runs extensions with full
machine access and no permission prompts, so any pilot must run in a container without production
credentials.

## Exit criteria

Continue only if estimates reconcile with invoices within a pre-agreed tolerance, held-out pass
rate does not regress materially, and engineers can explain decisions from traces. Otherwise stop
and keep the router off. **This memo claims no savings and no performance improvement; none has
been measured.**
