import assert from "node:assert/strict";
import { test } from "node:test";

import {
	callCost,
	compareSwitch,
	assessCache,
	cacheSignalsFromMessages,
	cacheTraceFields,
	estimateInputTokens,
	prefixTokensFromUsage,
	CLOCK_SKEW_TOLERANCE_MS,
	ESTIMATE_DEFAULTS,
	type PromptCacheTtl,
	type Rates,
} from "../economics.ts";

// USD per million tokens, the same shape Pi's catalog stores.
const SONNET: Rates = { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 3.75 };
const OPUS: Rates = { input: 15, output: 75, cacheRead: 0.75, cacheWrite: 18.75 };
// A model 30x cheaper per input token than Opus.
const THIRTY_TIMES_CHEAPER: Rates = { input: 0.5, output: 2, cacheRead: 0.025, cacheWrite: 0.625 };

const estimate = { prefixTokens: 100_000, inputTokens: 1_000, outputTokens: 500 };

test("switching Sonnet -> Opus loses money on the call it happens", () => {
	const analysis = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
	});
	// stay: 100k*0.15/1M + 1k*3/1M + 500*15/1M
	assert.equal(analysis.stay.cacheRead, 0.015);
	assert.equal(analysis.stay.input, 0.003);
	assert.equal(analysis.stay.output, 0.0075);
	assert.equal(analysis.stay.total, 0.0255);
	// switch: 100k*18.75/1M + 1k*15/1M + 500*75/1M
	assert.equal(analysis.switched.cacheWrite, 1.875);
	assert.equal(analysis.switched.total, 1.9275);
	assert.ok(analysis.savedUsd < 0);
	assert.equal(analysis.worthIt, false);
	// old.cacheRead / new.cacheWrite = 0.15 / 18.75
	assert.equal(analysis.cacheBreakEvenRatio, 0.008);
});

test("switching Opus -> a model 30x cheaper per input token pays", () => {
	const analysis = compareSwitch({
		oldRates: OPUS,
		newRates: THIRTY_TIMES_CHEAPER,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
	});
	assert.equal(analysis.savedUsd, 0.0635);
	assert.equal(analysis.worthIt, true);
	assert.ok(analysis.cacheBreakEvenRatio > 1);
	// 15 / 0.5 = 30, above the interim's 25x floor.
	assert.ok(OPUS.input / THIRTY_TIMES_CHEAPER.input > 25);
});

test("the cache break-even ratio is exactly 1 at 25x cheaper input", () => {
	const oldRates: Rates = { input: 25, output: 50, cacheRead: 1.25, cacheWrite: 31.25 };
	const newRates: Rates = { input: 1, output: 2, cacheRead: 0.05, cacheWrite: 1.25 };
	const at = (rates: Rates) =>
		compareSwitch({ oldRates, newRates: rates, estimate, minSavingUsd: 0, assumeCacheMiss: true });
	assert.equal(at(newRates).cacheBreakEvenRatio, 1);
	// Above 25x the ratio exceeds 1; below it does not.
	assert.ok(at({ ...newRates, input: 0.5, cacheWrite: 0.625 }).cacheBreakEvenRatio > 1);
	assert.ok(at({ ...newRates, input: 2, cacheWrite: 2.5 }).cacheBreakEvenRatio < 1);
});

test("with zero prefix tokens no cache term is charged, but the price ratio still reports", () => {
	const analysis = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate: { prefixTokens: 0, inputTokens: 10, outputTokens: 10 },
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
	});
	assert.equal(analysis.stay.cacheRead, 0);
	assert.equal(analysis.switched.cacheWrite, 0);
	// The ratio is a property of the prices, not of this request's token counts.
	assert.equal(analysis.cacheBreakEvenRatio, 0.008);
});

test("callCost keeps the four terms separate", () => {
	const cost = callCost(SONNET, estimate, "cacheRead");
	assert.deepEqual(cost, { input: 0.003, output: 0.0075, cacheRead: 0.015, cacheWrite: 0, total: 0.0255 });
});

test("estimates are deterministic and marked as estimates", () => {
	assert.equal(estimateInputTokens("a".repeat(400)), 100 + ESTIMATE_DEFAULTS.inputOverheadTokens);
	assert.equal(prefixTokensFromUsage(undefined), 0);
	assert.equal(prefixTokensFromUsage({ input: 10, cacheRead: 90, cacheWrite: 0 }), 100);
});

// --- Cache lifetime ------------------------------------------------------------------------
// Pi's catalog reports lifetimes in seconds; `cacheWrite1h` distinguishes the 1h retention.
const ANTHROPIC: PromptCacheTtl = { short: 300, long: 3_600 };
const T0 = 1_700_000_000_000;

test("a cache access inside the short TTL is a hit", () => {
	const cache = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0 + 60_000,
	});
	assert.equal(cache.state, "hit");
	assert.equal(cache.ageMs, 60_000);
	assert.equal(cache.ttlMs, 300_000);
	assert.equal(cache.retention, "short");
	assert.equal(cache.source, "catalog");
});

test("expiry is inclusive: age equal to the TTL is expired", () => {
	const cache = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0 + 300_000,
	});
	assert.equal(cache.state, "expired");
	assert.equal(cache.ageMs, 300_000);
});

test("an access after the TTL is expired", () => {
	const cache = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0 + 300_001,
	});
	assert.equal(cache.state, "expired");
	assert.equal(cache.ageMs, 300_001);
});

test("cache age is measured from the request start and ignores the response duration", () => {
	const model = { provider: "anthropic", id: "claude-sonnet-4-6" };
	const signals = cacheSignalsFromMessages(
		[
			{
				role: "assistant",
				provider: "anthropic",
				model: "claude-sonnet-4-6",
				stopReason: "endTurn",
				timestamp: T0,
				usage: { input: 10, cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 0 },
			},
			{
				role: "assistant",
				provider: "anthropic",
				model: "claude-sonnet-4-6",
				stopReason: "endTurn",
				timestamp: T0 + 50_000,
				// A long generation consumes the provider's lifetime, so the age must not
				// start at the end of the response.
				durationMs: 120_000,
				usage: { input: 10, cacheRead: 1_000, cacheWrite: 0 },
			},
		],
		model,
	);
	assert.equal(signals?.lastAccessMs, T0 + 50_000);
	const cache = assessCache({ signals, promptCache: ANTHROPIC, nowMs: T0 + 349_999 });
	// The exact age pins the start-based origin: from response end it would be 179_999.
	assert.equal(cache.ageMs, 299_999);
	assert.equal(cache.state, "hit");
	assert.equal(assessCache({ signals, promptCache: ANTHROPIC, nowMs: T0 + 350_000 }).state, "expired");
});

test("a successful cache read refreshes the lifetime at that request's start", () => {
	const model = { provider: "anthropic", id: "claude-sonnet-4-6" };
	const messages = [
		{
			role: "assistant",
			provider: "anthropic",
			model: "claude-sonnet-4-6",
			stopReason: "endTurn",
			timestamp: T0,
			usage: { input: 1_000, cacheRead: 0, cacheWrite: 100_000, cacheWrite1h: 0 },
		},
		{ role: "user", timestamp: T0 + 10_000 },
		{
			role: "assistant",
			provider: "anthropic",
			model: "claude-sonnet-4-6",
			stopReason: "endTurn",
			timestamp: T0 + 200_000,
			usage: { input: 10, cacheRead: 100_000, cacheWrite: 0 },
		},
		// A utility-model response after the read must not refresh the routed model's cache.
		{
			role: "assistant",
			provider: "anthropic",
			model: "claude-haiku-4-5",
			stopReason: "endTurn",
			timestamp: T0 + 250_000,
			usage: { input: 10, cacheRead: 500, cacheWrite: 0 },
		},
	];
	const signals = cacheSignalsFromMessages(messages, model);
	assert.equal(signals?.lastAccessMs, T0 + 200_000);
	assert.equal(signals?.lastWrite1h, 0);
	const refreshed = assessCache({ signals, promptCache: ANTHROPIC, nowMs: T0 + 400_000 });
	assert.equal(refreshed.state, "hit");
	assert.equal(refreshed.ageMs, 200_000);
	// The same moment without the read would be expired.
	const stale = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0 + 400_000,
	});
	assert.equal(stale.state, "expired");
});

test("different providers can have different TTLs", () => {
	const shortLived = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: { short: 60 },
		nowMs: T0 + 90_000,
	});
	assert.equal(shortLived.state, "expired");

	const longLived = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 1, lastWriteTokens: 1 },
		promptCache: { short: 60, long: 3_600 },
		nowMs: T0 + 90_000,
	});
	assert.equal(longLived.state, "hit");
	assert.equal(longLived.retention, "long");
	assert.equal(longLived.ttlMs, 3_600_000);
});

test("an unknown provider preserves the legacy economics", () => {
	const cache = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: undefined,
		nowMs: T0 + 10_000_000,
	});
	assert.equal(cache.state, "unknown");
	assert.equal(cache.source, "none");

	const legacy = compareSwitch({ oldRates: SONNET, newRates: OPUS, estimate, minSavingUsd: 0.02, assumeCacheMiss: true });
	const routed = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
		stayPrefix: cache.state === "expired" ? "cacheWrite" : "cacheRead",
	});
	assert.deepEqual(routed, legacy);

	// A known provider whose cache is a hit also prices the stay exactly as before.
	const hit = assessCache({ signals: { lastAccessMs: T0, lastWrite1h: 0 }, promptCache: ANTHROPIC, nowMs: T0 + 1_000 });
	assert.equal(hit.state, "hit");
	const routedHit = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
		stayPrefix: hit.state === "expired" ? "cacheWrite" : "cacheRead",
	});
	assert.deepEqual(routedHit, legacy);
});

test("missing timestamps or usage make the cache state unknown", () => {
	assert.equal(assessCache({ signals: undefined, promptCache: ANTHROPIC, nowMs: T0 }).state, "unknown");
	assert.equal(assessCache({ signals: { lastWrite1h: 0 }, promptCache: ANTHROPIC, nowMs: T0 }).state, "unknown");
	assert.equal(cacheSignalsFromMessages([]), undefined);
	assert.equal(
		cacheSignalsFromMessages([
			{
				role: "assistant",
				provider: "anthropic",
				model: "claude-sonnet-4-6",
				stopReason: "error",
				timestamp: T0,
				usage: { input: 10, cacheRead: 1_000, cacheWrite: 0 },
			},
		]),
		undefined,
	);
});

test("invalid TTLs are unknown and clock skew never yields a negative age", () => {
	const zero = assessCache({ signals: { lastAccessMs: T0, lastWrite1h: 0 }, promptCache: { short: 0 }, nowMs: T0 + 1_000 });
	assert.equal(zero.state, "unknown");
	const negative = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: { short: -300 },
		nowMs: T0 + 1_000,
	});
	assert.equal(negative.state, "unknown");
	const infinite = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: { short: Number.POSITIVE_INFINITY },
		nowMs: T0 + 1_000,
	});
	assert.equal(infinite.state, "unknown");

	const skewed = assessCache({
		signals: { lastAccessMs: T0 + 5_000, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0,
	});
	assert.equal(skewed.state, "hit");
	assert.equal(skewed.ageMs, 0);

	const badNow = assessCache({
		signals: { lastAccessMs: T0, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: Number.NaN,
	});
	assert.equal(badNow.state, "unknown");
});

test("ambiguous retention is unknown rather than assumed long", () => {
	const ambiguous = assessCache({ signals: { lastAccessMs: T0 }, promptCache: ANTHROPIC, nowMs: T0 + 1_000 });
	assert.equal(ambiguous.state, "unknown");
	assert.equal(ambiguous.source, "catalog");

	// The most recent write decides: a later write without the split must not inherit an
	// older write's 1h retention.
	const messages = [
		{
			role: "assistant",
			provider: "anthropic",
			model: "claude-sonnet-4-6",
			stopReason: "endTurn",
			timestamp: T0,
			usage: { input: 10, cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 1 },
		},
		{
			role: "assistant",
			provider: "anthropic",
			model: "claude-sonnet-4-6",
			stopReason: "endTurn",
			timestamp: T0 + 150_000,
			usage: { input: 10, cacheRead: 1_000, cacheWrite: 500 },
		},
	];
	const signals = cacheSignalsFromMessages(messages, { provider: "anthropic", id: "claude-sonnet-4-6" });
	assert.equal(signals?.lastWrite1h, undefined);
	assert.equal(assessCache({ signals, promptCache: ANTHROPIC, nowMs: T0 + 160_000 }).state, "unknown");
});

test("mixed or malformed retention splits are unknown, never guessed long", () => {
	const model = { provider: "anthropic", id: "claude-sonnet-4-6" };
	const fromUsage = (usage: Record<string, unknown>) =>
		assessCache({
			signals: cacheSignalsFromMessages(
				[
					{
						role: "assistant",
						provider: "anthropic",
						model: "claude-sonnet-4-6",
						stopReason: "stop",
						timestamp: T0,
						usage,
					},
				],
				model,
			),
			promptCache: ANTHROPIC,
			nowMs: T0 + 1_000,
		});

	// The entire write was 1h: the 1h lifetime applies.
	const allLong = fromUsage({ cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 1_000 });
	assert.equal(allLong.state, "hit");
	assert.equal(allLong.retention, "long");
	// No 1h tokens: the 5-minute lifetime applies.
	assert.equal(fromUsage({ cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 0 }).retention, "short");
	// A split between 0 and the total belongs to no single tier.
	assert.equal(fromUsage({ cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 50 }).state, "unknown");
	// More 1h tokens than the total is malformed.
	assert.equal(fromUsage({ cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 1_001 }).state, "unknown");
	// A positive split with no recorded total cannot rule out a mixed write.
	assert.equal(
		assessCache({ signals: { lastAccessMs: T0, lastWrite1h: 5 }, promptCache: ANTHROPIC, nowMs: T0 + 1_000 }).state,
		"unknown",
	);
});

test("a timestamp beyond the clock-skew tolerance is unknown, not permanently fresh", () => {
	const atTolerance = assessCache({
		signals: { lastAccessMs: T0 + CLOCK_SKEW_TOLERANCE_MS, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0,
	});
	assert.equal(atTolerance.state, "hit");
	assert.equal(atTolerance.ageMs, 0);

	const beyond = assessCache({
		signals: { lastAccessMs: T0 + CLOCK_SKEW_TOLERANCE_MS + 1, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0,
	});
	assert.equal(beyond.state, "unknown");
	assert.equal(beyond.retention, "short");

	const absurd = assessCache({
		signals: { lastAccessMs: Number.MAX_SAFE_INTEGER, lastWrite1h: 0 },
		promptCache: ANTHROPIC,
		nowMs: T0,
	});
	assert.equal(absurd.state, "unknown");
});

test("a newer cache event without a timestamp makes the state unknown", () => {
	const model = { provider: "anthropic", id: "claude-sonnet-4-6" };
	const messages = [
		{
			role: "assistant",
			provider: "anthropic",
			model: "claude-sonnet-4-6",
			stopReason: "stop",
			timestamp: T0,
			usage: { input: 10, cacheRead: 1_000, cacheWrite: 0 },
		},
		// Newest event, no timestamp: it must not be paired with the older access time.
		{
			role: "assistant",
			provider: "anthropic",
			model: "claude-sonnet-4-6",
			stopReason: "stop",
			usage: { input: 10, cacheRead: 1_000, cacheWrite: 0 },
		},
	];
	const signals = cacheSignalsFromMessages(messages, model);
	assert.equal(signals?.lastAccessMs, undefined);
	assert.equal(assessCache({ signals, promptCache: ANTHROPIC, nowMs: T0 + 1_000 }).state, "unknown");
});

test("failed and aborted requests are not used as cache evidence", () => {
	const model = { provider: "anthropic", id: "claude-sonnet-4-6" };
	for (const stopReason of ["error", "aborted"]) {
		const signals = cacheSignalsFromMessages(
			[
				{
					role: "assistant",
					provider: "anthropic",
					model: "claude-sonnet-4-6",
					stopReason,
					timestamp: T0,
					usage: { cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 0 },
				},
			],
			model,
		);
		assert.equal(signals, undefined);
	}
	// A successful request before an aborted one still counts; the aborted one does not.
	const mixed = cacheSignalsFromMessages(
		[
			{
				role: "assistant",
				provider: "anthropic",
				model: "claude-sonnet-4-6",
				stopReason: "stop",
				timestamp: T0,
				usage: { cacheRead: 0, cacheWrite: 1_000, cacheWrite1h: 0 },
			},
			{
				role: "assistant",
				provider: "anthropic",
				model: "claude-sonnet-4-6",
				stopReason: "aborted",
				timestamp: T0 + 100_000,
				usage: { cacheRead: 1_000, cacheWrite: 0 },
			},
		],
		model,
	);
	assert.equal(mixed?.lastAccessMs, T0);
});

test("the trace marks cache state as modelled and omits absent fields", () => {
	const unknown = assessCache({ signals: undefined, promptCache: undefined, nowMs: T0 });
	assert.equal(unknown.modelled, true);
	assert.deepEqual(cacheTraceFields(unknown), { state: "unknown", modelled: true, source: "none" });

	const hit = assessCache({ signals: { lastAccessMs: T0, lastWrite1h: 0 }, promptCache: ANTHROPIC, nowMs: T0 + 1_000 });
	assert.deepEqual(cacheTraceFields(hit), {
		state: "hit",
		modelled: true,
		ageMs: 1_000,
		ttlMs: 300_000,
		retention: "short",
		source: "catalog",
	});
});

// --- Corrected cache-write economics -------------------------------------------------------

test("a 1-hour cache write is priced at 2x base input, not the 5-minute rate", () => {
	const longWrite = callCost(SONNET, estimate, "cacheWriteLong");
	// 100_000 * (3 * 2) / 1M = 0.6; the 5-minute rate would be 0.375.
	assert.equal(longWrite.cacheWrite, 0.6);
	assert.equal(longWrite.total, 0.6105);

	const shortWrite = callCost(SONNET, estimate, "cacheWrite");
	assert.equal(shortWrite.cacheWrite, 0.375);
	assert.equal(shortWrite.total, 0.3855);
});

test("long retention prices the switch write at 2x input", () => {
	const longSwitch = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
		retention: "long",
	});
	// 100_000 * (15 * 2) / 1M = 3.0 for the prefix, not 1.875.
	assert.equal(longSwitch.switched.cacheWrite, 3);
	assert.equal(longSwitch.switched.total, 3.0525);

	const shortSwitch = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
		retention: "short",
	});
	assert.equal(shortSwitch.switched.cacheWrite, 1.875);
	assert.equal(shortSwitch.switched.total, 1.9275);
});

test("an expired short-retention stay is a cold cache write, not ordinary input", () => {
	const analysis = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
		stayPrefix: "cacheWrite",
		retention: "short",
	});
	// 100_000 * 3.75 / 1M = 0.375 for the prefix, not the uncached-input 0.30.
	assert.equal(analysis.stay.cacheRead, 0);
	assert.equal(analysis.stay.cacheWrite, 0.375);
	assert.equal(analysis.stay.input, 0.003);
	assert.equal(analysis.stay.total, 0.3855);
});

test("an expired long-retention stay is a cold 2x-input write", () => {
	const analysis = compareSwitch({
		oldRates: SONNET,
		newRates: OPUS,
		estimate,
		minSavingUsd: 0.02,
		assumeCacheMiss: true,
		stayPrefix: "cacheWriteLong",
		retention: "long",
	});
	// 100_000 * (3 * 2) / 1M = 0.6 for the prefix.
	assert.equal(analysis.stay.cacheWrite, 0.6);
	assert.equal(analysis.stay.total, 0.6105);
});

test("the break-even ratio reflects the stay and switch modes actually used", () => {
	const oldRates: Rates = { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 3.75 };
	const newRates: Rates = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 1 };
	const warm = compareSwitch({ oldRates, newRates, estimate, minSavingUsd: 0, assumeCacheMiss: true });
	const cold = compareSwitch({
		oldRates,
		newRates,
		estimate,
		minSavingUsd: 0,
		assumeCacheMiss: true,
		stayPrefix: "cacheWrite",
		retention: "short",
	});
	// The warm ratio is old.cacheRead / new.cacheWrite = 0.15 / 1 = 0.15.
	assert.equal(warm.cacheBreakEvenRatio, 0.15);
	// The expired stay pays old.cacheWrite, not old.cacheRead: 3.75 / 1 = 3.75, and the
	// router's verdict agrees with it (savedUsd > 0).
	assert.equal(cold.cacheBreakEvenRatio, 3.75);
	assert.ok(cold.savedUsd > 0);
	assert.equal(cold.worthIt, true);
});

test("PrefixMode none stays ordinary uncached input for genuinely disabled caching", () => {
	const stay = callCost(SONNET, estimate, "none");
	assert.equal(stay.cacheRead, 0);
	assert.equal(stay.cacheWrite, 0);
	// (100_000 prefix + 1_000 new input) * 3 / 1M
	assert.equal(stay.input, 0.303);
	assert.equal(stay.output, 0.0075);
	assert.equal(stay.total, 0.3105);
});
