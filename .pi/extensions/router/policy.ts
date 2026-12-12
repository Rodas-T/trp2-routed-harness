/**
 * Router policy: configuration only. No routing code lives here.
 *
 * The policy is loaded from, in order:
 *   1. the path in $PI_ROUTER_POLICY (used by tests and evaluation runs),
 *   2. <cwd>/.pi/router/policy.json (project policy),
 *   3. ~/.pi/agent/router/policy.json (global policy),
 *   4. the built-in defaults below.
 *
 * Prices are deliberately NOT part of the policy. They come from Pi's model catalog
 * (`model.cost`, USD per million tokens), so the router never asserts a price that the
 * provider did not publish. The policy may only choose between catalog models.
 */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Tier = "cheap" | "mid" | "strong";

export type Level = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export const LEVELS: readonly Level[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

export interface TierRefs {
	cheap: string[];
	mid: string[];
	strong: string[];
}

export interface RouterPolicy {
	version: number;
	virtualModel: {
		provider: string;
		id: string;
		name: string;
		thinkingLevels: Level[];
		contextWindow: number;
		maxTokens: number;
	};
	defaults: {
		offModel: string;
		utilityModel: string;
		thinkingLevel: Level;
		tiers: TierRefs;
	};
	economics: {
		/**
		 * No break-even multiplier is configured: the gate compares the real catalog
		 * rates for the two models (economics.compareSwitch). The interim's ">25x
		 * cheaper per input token" is what that comparison reduces to at the usual
		 * 0.05x read / 1.25x write multipliers, so configuring it would duplicate
		 * a derived number and could disagree with the provider's actual prices.
		 */
		minExpectedSavingUsd: number;
		maxSwitchesPerTurn: number;
		maxSwitchesPerSession: number;
		assumePrefixCacheMissOnSwitch: boolean;
	};
	rules: {
		cheapKeywords: string[];
		strongKeywords: string[];
		minClassifierChars: number;
		escalateAfterToolErrors: number;
	};
	classifier: {
		enabled: boolean;
		provider: string;
		model: string;
		timeoutMs: number;
		minConfidence: number;
	};
	trace: {
		enabled: boolean;
		dir: string;
		redactMessageText: boolean;
		maxFileBytes: number;
	};
}

/**
 * The built-in policy. Model refs are catalog ids; a ref that is absent from the catalog is
 * skipped at route time, so this list is a preference order, not a guarantee.
 */
export const DEFAULT_POLICY: RouterPolicy = {
	version: 1,
	virtualModel: {
		provider: "router",
		id: "auto",
		name: "Router Auto",
		thinkingLevels: ["low", "medium", "high"],
		contextWindow: 200_000,
		maxTokens: 32_000,
	},
	defaults: {
		offModel: "anthropic/claude-sonnet-4-6",
		utilityModel: "anthropic/claude-haiku-4-5",
		thinkingLevel: "medium",
		tiers: {
			cheap: ["anthropic/claude-haiku-4-5"],
			// Sonnet 4.6 is in the catalog shipped with Pi 1.9.1; 4.5 stays as a
			// second preference for environments whose catalog predates 4.6.
			mid: ["anthropic/claude-sonnet-4-6", "anthropic/claude-sonnet-4-5"],
			strong: ["anthropic/claude-opus-4-7", "anthropic/claude-opus-4-5"],
		},
	},
	economics: {
		minExpectedSavingUsd: 0.02,
		maxSwitchesPerTurn: 1,
		maxSwitchesPerSession: 8,
		assumePrefixCacheMissOnSwitch: true,
	},
	rules: {
		cheapKeywords: ["typo", "rename", "format", "lint", "comment", "boilerplate", "changelog"],
		strongKeywords: [
			"architect",
			"design",
			"refactor",
			"debug",
			"migration",
			"optimi",
			"race condition",
			"prove",
			"root cause",
		],
		minClassifierChars: 12,
		escalateAfterToolErrors: 3,
	},
	classifier: {
		enabled: true,
		provider: "typesafe",
		model: "jev-latest",
		timeoutMs: 8_000,
		minConfidence: 0.6,
	},
	trace: {
		enabled: true,
		dir: "traces",
		redactMessageText: true,
		maxFileBytes: 5_000_000,
	},
};

export interface LoadedPolicy {
	policy: RouterPolicy;
	/** Where the policy came from, for /route and traces. */
	source: string;
	/** Fatal problems: the built-in policy was used instead. */
	errors: string[];
	/** Non-fatal problems: routing continues with the merged policy. */
	warnings: string[];
	/** Path that was read, when one existed. */
	path?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Objects merge key by key; arrays and scalars replace. */
function merge<T>(base: T, patch: unknown): T {
	if (!isRecord(base) || !isRecord(patch)) return (patch === undefined ? base : (patch as T));
	const out: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined) continue;
		const current = out[key];
		out[key] = isRecord(current) && isRecord(value) ? merge(current, value) : value;
	}
	return out as T;
}

const REF_PATTERN = /^[^/\s]+\/.+$/;

function isRef(value: unknown): value is string {
	return typeof value === "string" && REF_PATTERN.test(value.trim());
}

function isPositive(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isNonNegative(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isLevel(value: unknown): value is Level {
	return typeof value === "string" && (LEVELS as readonly string[]).includes(value);
}

/** Structural checks. Returned strings are shown to the user and written to traces. */
export function validatePolicy(policy: RouterPolicy): { errors: string[]; warnings: string[] } {
	const errors: string[] = [];
	const warnings: string[] = [];

	if (policy.version !== 1) errors.push(`version must be 1 (got ${String(policy.version)})`);
	if (!policy.virtualModel.provider || policy.virtualModel.provider.includes("/")) {
		errors.push("virtualModel.provider must be a non-empty id without '/'");
	}
	if (!policy.virtualModel.id || policy.virtualModel.id.includes("/")) {
		errors.push("virtualModel.id must be a non-empty id without '/'");
	}
	if (!(policy.virtualModel.contextWindow > 0)) warnings.push("virtualModel.contextWindow is unset; Pi shows 0 before the first response");
	if (!(policy.virtualModel.maxTokens > 0)) warnings.push("virtualModel.maxTokens is unset; Pi shows 0 before the first response");

	if (!isRef(policy.defaults.offModel)) errors.push(`defaults.offModel is not provider/id: ${String(policy.defaults.offModel)}`);
	if (!isRef(policy.defaults.utilityModel)) errors.push(`defaults.utilityModel is not provider/id: ${String(policy.defaults.utilityModel)}`);
	if (!isLevel(policy.defaults.thinkingLevel)) errors.push(`defaults.thinkingLevel is not a Pi level: ${String(policy.defaults.thinkingLevel)}`);

	for (const tier of ["cheap", "mid", "strong"] as const) {
		const refs = policy.defaults.tiers[tier];
		if (!Array.isArray(refs) || refs.length === 0) {
			warnings.push(`defaults.tiers.${tier} is empty; that tier cannot be selected`);
			continue;
		}
		for (const ref of refs) {
			if (!isRef(ref)) errors.push(`defaults.tiers.${tier} contains a non-ref: ${String(ref)}`);
		}
	}

	for (const level of policy.virtualModel.thinkingLevels) {
		if (!isLevel(level)) errors.push(`virtualModel.thinkingLevels contains an unknown level: ${String(level)}`);
	}

	if (!isNonNegative(policy.economics.minExpectedSavingUsd)) errors.push("economics.minExpectedSavingUsd must be >= 0");
	if (!Number.isInteger(policy.economics.maxSwitchesPerTurn) || policy.economics.maxSwitchesPerTurn < 0) {
		errors.push("economics.maxSwitchesPerTurn must be an integer >= 0");
	}
	if (!Number.isInteger(policy.economics.maxSwitchesPerSession) || policy.economics.maxSwitchesPerSession < 0) {
		errors.push("economics.maxSwitchesPerSession must be an integer >= 0");
	}
	if (!Array.isArray(policy.rules.cheapKeywords) || !Array.isArray(policy.rules.strongKeywords)) {
		errors.push("rules.cheapKeywords and rules.strongKeywords must be arrays");
	}
	if (policy.rules.minClassifierChars < 0) errors.push("rules.minClassifierChars must be >= 0");
	if (!Number.isInteger(policy.rules.escalateAfterToolErrors) || policy.rules.escalateAfterToolErrors < 1) {
		errors.push("rules.escalateAfterToolErrors must be an integer >= 1");
	}
	if (!isPositive(policy.classifier.timeoutMs)) errors.push("classifier.timeoutMs must be > 0");
	if (policy.classifier.minConfidence < 0 || policy.classifier.minConfidence > 1) {
		errors.push("classifier.minConfidence must be between 0 and 1");
	}
	if (!isPositive(policy.trace.maxFileBytes)) errors.push("trace.maxFileBytes must be > 0");

	return { errors, warnings };
}

export interface LoadPolicyOptions {
	configDirName?: string;
	env?: Record<string, string | undefined>;
	/** Project trust is checked by the caller; an untrusted project policy is ignored. */
	projectTrusted?: boolean;
}

function candidatePaths(cwd: string, options: LoadPolicyOptions): string[] {
	const configDir = options.configDirName ?? ".pi";
	const paths: string[] = [];
	const fromEnv = (options.env ?? {}).PI_ROUTER_POLICY;
	if (fromEnv) paths.push(fromEnv);
	if (options.projectTrusted !== false) paths.push(join(cwd, configDir, "router", "policy.json"));
	paths.push(join(homedir(), ".pi", "agent", "router", "policy.json"));
	return paths;
}

/** Read, merge with defaults, and validate. Never throws: a broken policy falls back loudly. */
export function loadPolicy(cwd: string, options: LoadPolicyOptions = {}): LoadedPolicy {
	const path = candidatePaths(cwd, options).find((candidate) => existsSync(candidate));
	if (!path) {
		return {
			policy: DEFAULT_POLICY,
			source: "built-in defaults",
			errors: [],
			warnings: ["no policy.json found; using built-in defaults"],
		};
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		return {
			policy: DEFAULT_POLICY,
			source: path,
			path,
			errors: [`policy.json could not be read as JSON: ${error instanceof Error ? error.message : String(error)}`],
			warnings: [],
		};
	}

	if (!isRecord(parsed)) {
		return {
			policy: DEFAULT_POLICY,
			source: path,
			path,
			errors: ["policy.json must be a JSON object"],
			warnings: [],
		};
	}

	const merged = merge(structuredClone(DEFAULT_POLICY), parsed);
	const { errors, warnings } = validatePolicy(merged);
	if (errors.length > 0) {
		return { policy: DEFAULT_POLICY, source: `${path} (rejected)`, path, errors, warnings };
	}
	return { policy: merged, source: path, path, errors, warnings };
}

/** The tier a catalog ref belongs to, or undefined if it is not in any tier list. */
export function tierOfRef(policy: RouterPolicy, ref: string): Tier | undefined {
	for (const tier of ["cheap", "mid", "strong"] as const) {
		if (policy.defaults.tiers[tier].includes(ref)) return tier;
	}
	return undefined;
}

export function refOf(model: { provider: string; id: string }): string {
	return `${model.provider}/${model.id}`;
}
