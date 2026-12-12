/**
 * Cost arithmetic for one model switch. Pure functions; no Pi, no I/O.
 *
 * Rates are USD per million tokens, exactly as Pi's catalog stores them (`model.cost`).
 * The formula is the one the interim submission uses:
 *
 *   call_input_cost = uncached_tokens    * input
 *                   + cache_read_tokens  * cacheRead
 *                   + cache_write_tokens * cacheWrite
 *
 * A model switch replaces a cache read of the whole prefix with a cache write of it.
 * With only those two terms, switching pays exactly when
 *
 *   old.cacheRead > new.cacheWrite        (this file's `cacheBreakEvenRatio` > 1)
 *
 * which, at the usual 0.05x read / 1.25x write multipliers, is the interim's
 * "new model must be more than 25x cheaper per input token" rule.
 *
 * Two refinements come from the retention tier the request actually uses:
 *
 *   - Pi charges 2x base input for a 1-hour cache write (`pi-ai` `calculateCost`), not the
 *     catalog's 5-minute `cacheWrite` rate. `PrefixMode` "cacheWriteLong" prices that.
 *   - A stay whose cache entry is no longer live does not become ordinary uncached input:
 *     Pi still sends `cache_control`, so the provider writes the prefix again. That cold
 *     write is priced at the applicable retention tier ("cacheWrite" or "cacheWriteLong").
 *     "none" remains for a request that genuinely disables caching.
 *
 * `assessCache` decides which mode applies, and only for models whose catalog entry states
 * a lifetime.
 */

export interface Rates {
	/** USD per million input tokens. */
	input: number;
	/** USD per million output tokens. */
	output: number;
	/** USD per million cached-read tokens. */
	cacheRead: number;
	/** USD per million cache-write tokens. */
	cacheWrite: number;
}

export interface CostEstimate {
	/** Tokens that are already in the prompt and would be cache-read on a stay. */
	prefixTokens: number;
	/** New, uncached input tokens (the latest user message and overhead). */
	inputTokens: number;
	/** Expected output tokens for the call. */
	outputTokens: number;
}

export interface CallCost {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	total: number;
}

export type PrefixMode = "cacheRead" | "cacheWrite" | "cacheWriteLong" | "none";

/** Stable defaults used when a signal is missing. Documented as estimates in the trace. */
export const ESTIMATE_DEFAULTS = {
	outputTokens: 512,
	charsPerToken: 4,
	inputOverheadTokens: 256,
} as const;

const PER_TOKEN = 1 / 1_000_000;

/**
 * The per-token rate the prefix pays under a mode. "none" pays the ordinary input rate,
 * but its tokens are charged through the input term rather than a cache term.
 */
function prefixRate(rates: Rates, prefix: PrefixMode): number {
	switch (prefix) {
		case "cacheRead":
			return rates.cacheRead;
		case "cacheWrite":
			return rates.cacheWrite;
		case "cacheWriteLong":
			// Pi's calculateCost charges 2x base input for the 1h cache-write tier.
			return rates.input * 2;
		case "none":
			return rates.input;
	}
}

export function callCost(rates: Rates, estimate: CostEstimate, prefix: PrefixMode): CallCost {
	const uncachedPrefix = prefix === "none" ? estimate.prefixTokens : 0;
	const input = (estimate.inputTokens + uncachedPrefix) * rates.input * PER_TOKEN;
	const output = estimate.outputTokens * rates.output * PER_TOKEN;
	const cached = prefix === "none" ? 0 : estimate.prefixTokens * prefixRate(rates, prefix) * PER_TOKEN;
	return {
		input: round(input),
		output: round(output),
		cacheRead: prefix === "cacheRead" ? round(cached) : 0,
		cacheWrite: prefix === "cacheWrite" || prefix === "cacheWriteLong" ? round(cached) : 0,
		total: round(input + output + cached),
	};
}

export interface SwitchAnalysis {
	/** Cost of the next call if the previous model stays selected. */
	stay: CallCost;
	/** Cost of the next call on the candidate model, paying a cache write for the prefix. */
	switched: CallCost;
	/** stay.total - switched.total; positive means switching is cheaper. */
	savedUsd: number;
	/**
	 * The ratio of the prefix rate the stay pays to the prefix rate the switch pays, for the
	 * modes actually used. Switching pays on prefix terms alone when this is > 1. It is
	 * therefore `old.cacheRead / new.cacheWrite` only for the legacy read-vs-short-write case.
	 */
	cacheBreakEvenRatio: number;
	/** Whether the saving clears the policy's floor. */
	worthIt: boolean;
}

export interface SwitchArgs {
	oldRates: Rates;
	newRates: Rates;
	estimate: CostEstimate;
	minSavingUsd: number;
	/** The interim's rule and the default: a model change invalidates the prefix cache. */
	assumeCacheMiss: boolean;
	/**
	 * How the stay prices the existing prefix. The default `cacheRead` is the legacy
	 * assumption. A stay whose cache is assessed as expired should pass `cacheWrite`, or
	 * `cacheWriteLong` when the retention is long, because the provider writes it again.
	 * `none` is for a request that actually disables caching.
	 */
	stayPrefix?: PrefixMode;
	/**
	 * Retention the next cache write will use, when known from the last write's 1h split.
	 * `long` prices a switch write at 2x base input; anything else uses the catalog's
	 * 5-minute `cacheWrite` rate.
	 */
	retention?: CacheRetention;
}

export function compareSwitch(args: SwitchArgs): SwitchAnalysis {
	const stayMode = args.stayPrefix ?? "cacheRead";
	const switchMode: PrefixMode = args.retention === "long" ? "cacheWriteLong" : "cacheWrite";
	const stay = callCost(args.oldRates, args.estimate, stayMode);
	const switched = callCost(args.newRates, args.estimate, switchMode);
	const savedUsd = round(stay.total - switched.total);
	const cacheBreakEvenRatio = ratio(prefixRate(args.oldRates, stayMode), prefixRate(args.newRates, switchMode));
	return {
		stay,
		switched,
		savedUsd,
		cacheBreakEvenRatio,
		worthIt: savedUsd > args.minSavingUsd,
	};
}

/*
 * There is deliberately no `breakEvenInputRatio` helper and no
 * `economics.switchBreakEvenRatio` policy field: with per-model rates the exact
 * test is `cacheBreakEvenRatio > 1`, and the interim's ">25x cheaper input"
 * number is the special case where the stay is a cache read and the switch is a
 * 5-minute write (0.05 * old.input / (1.25 * new.input) > 1), not a second rule to
 * configure. At the standard multipliers the two agree. Other modes (a cold stay, or
 * a 1-hour write at 2x input) shift the ratio, and the exact ratio remains the test.
 */

function ratio(stayPrefixRate: number, switchPrefixRate: number): number {
	if (!(switchPrefixRate > 0)) return Number.POSITIVE_INFINITY;
	return round(stayPrefixRate / switchPrefixRate, 4);
}

/** Estimate new input tokens from a user message; deliberately crude and marked as an estimate. */
export function estimateInputTokens(text: string): number {
	return Math.ceil(text.length / ESTIMATE_DEFAULTS.charsPerToken) + ESTIMATE_DEFAULTS.inputOverheadTokens;
}

/** Prefix tokens from the last successful assistant usage, when the catalog reports one. */
export function prefixTokensFromUsage(usage: {
	input?: number;
	cacheRead?: number;
	cacheWrite?: number;
} | undefined): number {
	if (!usage) return 0;
	return Math.max(0, (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0));
}

/** Prompt cache lifetimes, in seconds, exactly as Pi's catalog reports them (`model.promptCache`). */
export interface PromptCacheTtl {
	short?: number;
	long?: number;
}

export type CacheRetention = "short" | "long";

/**
 * `hit` means the entry is *expected* live from the previous request-start time and the
 * catalog lifetime. It is modelled, never provider-confirmed. `unknown` keeps the legacy
 * "the prefix is a cache read" pricing.
 */
export type CacheState = "hit" | "expired" | "unknown";

/**
 * How far a timestamp may lead the local clock before the age is treated as unknown.
 * Message timestamps and `Date.now()` come from the same machine, so a small tolerance is
 * enough to absorb rounding while still rejecting corrupt or absurd values.
 */
export const CLOCK_SKEW_TOLERANCE_MS = 60_000;

export interface CacheSignals {
	/** Request-start time (Unix ms) of the most recent successful request that read or wrote cache. */
	lastAccessMs?: number;
	/** `cacheWrite1h` of the most recent successful request that wrote cache; undefined when not reported. */
	lastWrite1h?: number;
	/** `cacheWrite` of that same request; used to reject mixed or malformed 1h splits. */
	lastWriteTokens?: number;
}

export interface CacheAssessment {
	/** Always true: this is an estimate from timestamps and catalog metadata, not an observation. */
	modelled: true;
	state: CacheState;
	/** `catalog` when the model states a lifetime; `none` when it states none. */
	source: "catalog" | "none";
	ageMs?: number;
	ttlMs?: number;
	retention?: CacheRetention;
}

/**
 * Classifies the retention of the most recent write from its 1h split.
 *
 * `cacheWrite1h` is a subset of `cacheWrite` (`Usage` in pi-ai). A write is "long" only when
 * the whole write was 1h; a mixed write (0 < cacheWrite1h < cacheWrite) or a malformed split
 * (cacheWrite1h > cacheWrite) has no single tier, so it returns undefined. A positive split
 * without the total is also undefined: mixed cannot be ruled out, and the tier is not guessed.
 */
function retentionOf(signals: CacheSignals | undefined): CacheRetention | undefined {
	if (!signals || typeof signals.lastWrite1h !== "number") return undefined;
	const oneHour = signals.lastWrite1h;
	if (!Number.isFinite(oneHour) || oneHour < 0) return undefined;
	if (oneHour === 0) return "short";
	const total = signals.lastWriteTokens;
	if (typeof total !== "number" || !Number.isFinite(total)) return undefined;
	if (oneHour > total) return undefined;
	if (oneHour === total) return "long";
	return undefined; // mixed 5-minute and 1-hour entries
}

/**
 * Extracts cache evidence from a conversation. Pure: messages are plain records.
 *
 * Only successful assistant messages from the model whose cache is being assessed count.
 * `lastAccessMs` is the request-start timestamp of the most recent of them that read or
 * wrote cache - Pi stamps an assistant message with the time its request started. The
 * retention comes from the most recent write only: when that write did not report the 1h
 * split, the entry's retention is unknown and an older write must not supply it.
 *
 * If the newest cache event has no usable timestamp, the result carries no `lastAccessMs`
 * rather than pairing that event with an older timestamp; `assessCache` then returns
 * `unknown`. A failed or aborted request is ignored on purpose: Pi does not guarantee that
 * its cache write completed, so using it as evidence would be an assumption. The scan falls
 * back to the most recent successful request, which can make the age older (and the cache
 * more likely to read as expired) than reality.
 */
export function cacheSignalsFromMessages(
	messages: readonly unknown[],
	model?: { provider: string; id: string },
): CacheSignals | undefined {
	let lastAccessMs: number | undefined;
	let lastWrite1h: number | undefined;
	let lastWriteTokens: number | undefined;
	let sawUsage = false;
	let sawAccess = false;
	let sawWrite = false;
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i] as
			| {
					role?: string;
					provider?: string;
					model?: string;
					stopReason?: string;
					timestamp?: number;
					usage?: Record<string, unknown>;
			  }
			| undefined;
		if (message?.role !== "assistant" || !message.usage) continue;
		if (message.stopReason === "error" || message.stopReason === "aborted") continue;
		if (model && (message.provider !== model.provider || message.model !== model.id)) continue;
		sawUsage = true;
		const usage = message.usage;
		const read = typeof usage.cacheRead === "number" ? usage.cacheRead : 0;
		const write = typeof usage.cacheWrite === "number" ? usage.cacheWrite : 0;
		if (!sawWrite && write > 0) {
			sawWrite = true;
			lastWrite1h = typeof usage.cacheWrite1h === "number" ? usage.cacheWrite1h : undefined;
			lastWriteTokens = write;
		}
		if (!sawAccess && (read > 0 || write > 0)) {
			sawAccess = true;
			if (typeof message.timestamp === "number" && Number.isFinite(message.timestamp)) {
				lastAccessMs = message.timestamp;
			} else {
				// Never pair the newest cache event with an older event's timestamp.
				return { lastAccessMs: undefined, lastWrite1h, lastWriteTokens };
			}
		}
		if (sawAccess && sawWrite) break;
	}
	if (!sawUsage) return undefined;
	return { lastAccessMs, lastWrite1h, lastWriteTokens };
}

/**
 * Estimates whether the stay model's prompt cache is still live.
 *
 * Provider-specific assumption, unverified until a real provider call is made: a successful
 * cache read refreshes the entry at that request's start, because the provider counts the
 * lifetime from last use. The lifetime itself comes from Pi's catalog (`model.promptCache`,
 * seconds). Retention is read from the provider-reported 1h split and never assumed; an
 * absent or mixed split, absent metadata, a missing timestamp or an invalid lifetime all
 * return `unknown`, which leaves the legacy economics untouched.
 *
 * Pi's idle cache warmer can refresh an entry without appending a conversation message
 * (`sessionManager.appendUsage("cache_warm", ...)`, not a message), so this scan cannot see
 * that refresh. A warmer-refreshed entry may therefore read as older, and more likely
 * expired, than the provider's real entry. The state is modelled, never provider-confirmed.
 */
export function assessCache(args: {
	signals: CacheSignals | undefined;
	promptCache: PromptCacheTtl | undefined;
	nowMs: number;
}): CacheAssessment {
	const { signals, promptCache, nowMs } = args;
	if (!promptCache) return { modelled: true, state: "unknown", source: "none" };
	const retention = retentionOf(signals);
	if (!retention) return { modelled: true, state: "unknown", source: "catalog" };
	const seconds = promptCache[retention];
	if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
		return { modelled: true, state: "unknown", source: "catalog", retention };
	}
	const ttlMs = seconds * 1000;
	const lastAccessMs = signals?.lastAccessMs;
	if (typeof lastAccessMs !== "number" || !Number.isFinite(lastAccessMs) || !Number.isFinite(nowMs)) {
		return { modelled: true, state: "unknown", source: "catalog", ttlMs, retention };
	}
	// A timestamp materially ahead of the clock is corrupt, not a permanently fresh cache.
	if (lastAccessMs > nowMs + CLOCK_SKEW_TOLERANCE_MS) {
		return { modelled: true, state: "unknown", source: "catalog", ttlMs, retention };
	}
	// Clock skew must never produce a negative age: a slightly future timestamp reads as "just used".
	const ageMs = Math.max(0, nowMs - lastAccessMs);
	return {
		modelled: true,
		state: ageMs >= ttlMs ? "expired" : "hit",
		source: "catalog",
		ageMs,
		ttlMs,
		retention,
	};
}

/**
 * The `cache` object written to `route_decision`. `modelled: true` keeps the trace honest:
 * `state` is inferred, not a provider-confirmed cache hit. Undefined fields are omitted so a
 * reader does not mistake a missing value for zero.
 */
export function cacheTraceFields(cache: CacheAssessment): Record<string, unknown> {
	return {
		state: cache.state,
		modelled: cache.modelled,
		...(cache.ageMs !== undefined ? { ageMs: cache.ageMs } : {}),
		...(cache.ttlMs !== undefined ? { ttlMs: cache.ttlMs } : {}),
		...(cache.retention !== undefined ? { retention: cache.retention } : {}),
		source: cache.source,
	};
}

function round(value: number, digits = 6): number {
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
}
