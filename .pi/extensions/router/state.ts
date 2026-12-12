/**
 * Router state. Pi stores this JSON on the session branch and hands it back to `route()` on
 * the next request, so it survives turns, branch navigation, and compaction.
 *
 * Keep it small and JSON-serializable. It is not a log; traces are the log.
 */

import type { Level, Tier } from "./policy.ts";

export type Phase = "plan" | "build" | "verify";

export interface LastDecision {
	ts: string;
	reason: string;
	engine: string;
	ruleId: string;
	action: string;
	to: string;
	savedUsd?: number;
}

export interface RouterState {
	/** Sticky tier for this branch. */
	tier: Tier | null;
	phase: Phase;
	thinkingLevel: Level;
	/** Last physical model the router selected, as provider/id. */
	model: string | null;
	/** Last physical model seen on the branch; /route off falls back to it. */
	lastPhysical: string | null;
	switchesThisTurn: number;
	switchesThisSession: number;
	turnsObserved: number;
	/** Mirrored from message_end usage so /route can show spend without scanning traces. */
	spendUsd: number;
	calls: number;
	lastDecision?: LastDecision;
}

export function initialState(): RouterState {
	return {
		tier: null,
		phase: "plan",
		thinkingLevel: "medium",
		model: null,
		lastPhysical: null,
		switchesThisTurn: 0,
		switchesThisSession: 0,
		turnsObserved: 0,
		spendUsd: 0,
		calls: 0,
	};
}

function num(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function str(value: unknown): string | null {
	return typeof value === "string" && value.length > 0 ? value : null;
}

function isTier(value: unknown): value is Tier {
	return value === "cheap" || value === "mid" || value === "strong";
}

function isPhase(value: unknown): value is Phase {
	return value === "plan" || value === "build" || value === "verify";
}

/** Accepts anything Pi might hand back (including a state from an older policy version). */
export function normalizeState(raw: unknown): RouterState {
	const base = initialState();
	if (!raw || typeof raw !== "object") return base;
	const value = raw as Record<string, unknown>;
	const last = value.lastDecision;
	const lastDecision =
		last && typeof last === "object"
			? {
					ts: str((last as Record<string, unknown>).ts) ?? "",
					reason: str((last as Record<string, unknown>).reason) ?? "",
					engine: str((last as Record<string, unknown>).engine) ?? "",
					ruleId: str((last as Record<string, unknown>).ruleId) ?? "",
					action: str((last as Record<string, unknown>).action) ?? "",
					to: str((last as Record<string, unknown>).to) ?? "",
					savedUsd:
						typeof (last as Record<string, unknown>).savedUsd === "number"
							? ((last as Record<string, unknown>).savedUsd as number)
							: undefined,
				}
			: undefined;
	return {
		tier: isTier(value.tier) ? value.tier : null,
		phase: isPhase(value.phase) ? value.phase : base.phase,
		thinkingLevel: (str(value.thinkingLevel) as Level | null) ?? base.thinkingLevel,
		model: str(value.model),
		lastPhysical: str(value.lastPhysical),
		switchesThisTurn: num(value.switchesThisTurn, 0),
		switchesThisSession: num(value.switchesThisSession, 0),
		turnsObserved: num(value.turnsObserved, 0),
		spendUsd: num(value.spendUsd, 0),
		calls: num(value.calls, 0),
		lastDecision,
	};
}

/** True when two states serialize identically, so route() can return `request.state` unchanged. */
export function sameState(a: RouterState, b: unknown): boolean {
	try {
		return JSON.stringify(a) === JSON.stringify(b);
	} catch {
		return false;
	}
}
