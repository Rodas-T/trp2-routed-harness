/**
 * The deterministic rules engine. Pure: it reads signals and policy, returns a decision.
 * It never touches Pi, never calls a model, and costs no tokens.
 *
 * Rules are ordered; the first match wins. The order is:
 *   1. retry after provider pressure      -> strong, once
 *   2. retry after context overflow       -> hold at medium
 *   3. repeated tool errors this turn     -> raise thinking level, keep the model (cache-safe)
 *   4. edits already made this turn       -> hold (implementation phase)
 *   5. any other continuation             -> hold (cache-safe)
 *   6. direct request (summary, helper)   -> utility model
 *   7. user message with a cheap keyword  -> cheap
 *   8. user message with a strong keyword -> strong
 *   9. user message too short to judge    -> hold
 *  10. any other user message             -> ask the classifier (index.ts), else mid
 */

import type { Level, RouterPolicy, Tier } from "./policy.ts";
import type { RouterState } from "./state.ts";

export type RouteReason = "user" | "continuation" | "retry" | "direct";

export interface Signals {
	reason: RouteReason;
	lastUserText: string;
	toolCallsSinceUser: number;
	toolErrorsSinceUser: number;
	editedThisTurn: boolean;
	failedStopReason?: string;
	failedError?: string;
	contextTokens: number | null;
}

export type RuleDecision =
	| { action: "hold"; ruleId: string; rationale: string; confidence: number; thinkingLevel?: Level }
	| { action: "switch"; ruleId: string; rationale: string; confidence: number; tier: Tier; thinkingLevel?: Level }
	| { action: "utility"; ruleId: string; rationale: string; confidence: number }
	| { action: "classifier"; ruleId: string; rationale: string; confidence: number };

const OVERLOAD = /overload|rate.?limit|429|500|502|503|504|timeout|econnreset|socket hang up/i;
const CONTEXT_OVERFLOW = /context|token limit|too long|maximum context/i;
const EDIT_TOOLS = new Set(["edit", "write"]);

function textOf(message: { role?: string; content?: unknown }): string {
	const content = message.content;
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((block) => {
			if (!block || typeof block !== "object") return [];
			const value = block as Record<string, unknown>;
			return value.type === "text" && typeof value.text === "string" ? [value.text] : [];
		})
		.join("\n");
}

/** Signals that need no model and no context object. Defensive about message shapes. */
export function analyzeMessages(messages: readonly unknown[]): {
	lastUserText: string;
	toolCallsSinceUser: number;
	toolErrorsSinceUser: number;
	editedThisTurn: boolean;
} {
	const list = messages as readonly { role?: string; content?: unknown; toolName?: string; isError?: boolean }[];
	let lastUser = -1;
	for (let i = list.length - 1; i >= 0; i--) {
		if (list[i]?.role === "user") {
			lastUser = i;
			break;
		}
	}
	const lastUserText = lastUser >= 0 ? textOf(list[lastUser]) : "";
	let toolCallsSinceUser = 0;
	let toolErrorsSinceUser = 0;
	let editedThisTurn = false;
	for (let i = lastUser + 1; i < list.length; i++) {
		const message = list[i];
		// Only completed results count; an assistant tool-call block is not a call until it has a result.
		if (message?.role === "toolResult") {
			toolCallsSinceUser++;
			if (message.isError) toolErrorsSinceUser++;
			if (!message.isError && message.toolName && EDIT_TOOLS.has(message.toolName)) editedThisTurn = true;
		}
	}
	return { lastUserText, toolCallsSinceUser, toolErrorsSinceUser, editedThisTurn };
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True when any keyword appears as a word prefix ("optimi" matches "optimise", "why" not "showing"). */
export function matchesKeyword(text: string, keywords: readonly string[]): string | undefined {
	const lower = text.toLowerCase();
	for (const keyword of keywords) {
		if (!keyword) continue;
		if (new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword.toLowerCase())}`, "i").test(lower)) return keyword;
	}
	return undefined;
}

export function evaluateRules(signals: Signals, policy: RouterPolicy, state: RouterState): RuleDecision {
	const failedText = `${signals.failedError ?? ""} ${signals.failedStopReason ?? ""}`;

	if (signals.reason === "retry" && OVERLOAD.test(failedText)) {
		return {
			action: "switch",
			tier: "strong",
			ruleId: "retry-provider-pressure",
			rationale: "the previous request failed under provider pressure; try the strongest tier",
			confidence: 0.8,
		};
	}

	if (signals.reason === "retry" && CONTEXT_OVERFLOW.test(failedText)) {
		return {
			action: "hold",
			thinkingLevel: "medium",
			ruleId: "retry-context-overflow",
			rationale: "context overflow retry: compaction already rewrote the prefix",
			confidence: 0.6,
		};
	}

	if (signals.toolErrorsSinceUser >= policy.rules.escalateAfterToolErrors) {
		return {
			action: "hold",
			thinkingLevel: "high",
			ruleId: "tool-error-escalation",
			rationale: `${signals.toolErrorsSinceUser} tool errors this turn; raise thinking on the same model instead of paying a cache miss`,
			confidence: 0.7,
		};
	}

	if (signals.reason === "continuation" && signals.editedThisTurn) {
		return {
			action: "hold",
			ruleId: "implementation-hold",
			rationale: "the turn already made an edit; stay on the model that made it",
			confidence: 0.9,
		};
	}

	if (signals.reason === "continuation") {
		return {
			action: "hold",
			ruleId: "continuation-cache-hold",
			rationale: "tool follow-up in the same turn; holding keeps the prompt cache warm",
			confidence: 0.9,
		};
	}

	if (signals.reason === "direct") {
		return {
			action: "utility",
			ruleId: "direct-utility",
			rationale: "request outside the agent loop; use the utility model",
			confidence: 0.8,
		};
	}

	// From here on: reason === "user".
	const cheap = matchesKeyword(signals.lastUserText, policy.rules.cheapKeywords);
	if (cheap) {
		return {
			action: "switch",
			tier: "cheap",
			ruleId: "cheap-keyword",
			rationale: `keyword "${cheap}" marks a low-risk edit`,
			confidence: 0.8,
		};
	}

	const strong = matchesKeyword(signals.lastUserText, policy.rules.strongKeywords);
	if (strong) {
		return {
			action: "switch",
			tier: "strong",
			ruleId: "strong-keyword",
			rationale: `keyword "${strong}" marks demanding work`,
			confidence: 0.75,
		};
	}

	if (signals.lastUserText.trim().length < policy.rules.minClassifierChars) {
		return {
			action: "hold",
			ruleId: "short-message-hold",
			rationale: "too little text to justify changing models",
			confidence: 0.5,
		};
	}

	return {
		action: "classifier",
		ruleId: "needs-classifier",
		rationale: "no keyword matched; ask the classifier, then fall back to mid",
		confidence: state.tier ? 0.6 : 0.5,
	};
}
