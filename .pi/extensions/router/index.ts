/**
 * The router extension: registers the virtual model `router/auto`, the `/route` command,
 * and the JSONL trace writer. All decisions are made by policy + engines; this file only
 * connects them to Pi and enforces the caps.
 *
 * Verified against Pi v1.9.1 with throwaway RPC tests (see interim/simhours/WORK_LOG.md §13):
 *   - pi.setModel(virtual model) selects it and fires model_select(source:"set")
 *   - a selected virtual model calls route(request, ctx) on every request
 *   - a route() returning a physical model streams that model and keeps the virtual selection
 *
 * Not verified (see README.md "Unverified"): real-provider switching, classifier availability,
 * cache_warming_decision veto semantics, and whether a cache is per-model or per-provider.
 */

import type {
	ExtensionAPI,
	ExtensionContext,
	ModelRoute,
	ModelRouteRequest,
} from "@earendil-works/pi-coding-agent";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";

import { classifyTier } from "./classifier.ts";
import {
	ESTIMATE_DEFAULTS,
	assessCache,
	cacheSignalsFromMessages,
	cacheTraceFields,
	compareSwitch,
	estimateInputTokens,
	prefixTokensFromUsage,
	type PrefixMode,
	type Rates,
} from "./economics.ts";
import {
	loadPolicy,
	refOf,
	tierOfRef,
	type Level,
	type LoadedPolicy,
	type RouterPolicy,
	type Tier,
} from "./policy.ts";
import { analyzeMessages, evaluateRules, type RouteReason, type Signals } from "./rules.ts";
import { normalizeState, sameState, type Phase, type RouterState } from "./state.ts";
import { shortHash, TraceWriter } from "./trace.ts";

const VIRTUAL_API = "pi-virtual";
const TRACE_MEMORY_LIMIT = 64;

type AnyModel = {
	provider: string;
	id: string;
	name?: string;
	api?: string;
	reasoning?: boolean;
	cost?: Partial<Rates>;
	/** Prompt cache lifetimes in seconds, as Pi's catalog reports them. */
	promptCache?: { short?: number; long?: number };
	thinkingLevelMap?: Record<string, string | null>;
};

interface SessionStats {
	spendUsd: number;
	calls: number;
	lastUsage?: Record<string, unknown>;
}

interface TraceHub {
	writer: TraceWriter;
	hash: string;
}

function modelRef(model: AnyModel | undefined): string | undefined {
	return model ? `${model.provider}/${model.id}` : undefined;
}

function findModel(ctx: ExtensionContext, ref: string | null | undefined): AnyModel | undefined {
	if (!ref) return undefined;
	const slash = ref.indexOf("/");
	if (slash <= 0) return undefined;
	const model = ctx.modelRegistry.find(ref.slice(0, slash), ref.slice(slash + 1)) as AnyModel | undefined;
	return model && model.api !== VIRTUAL_API ? model : undefined;
}

/** First catalog model in the tier's preference list that Pi reports as available. */
function resolveTier(ctx: ExtensionContext, policy: RouterPolicy, tier: Tier): AnyModel | undefined {
	let unpriced: AnyModel | undefined;
	const available = availableRefs(ctx);
	for (const ref of policy.defaults.tiers[tier]) {
		if (available && !available.has(ref)) continue;
		const model = findModel(ctx, ref);
		if (!model) continue;
		if (hasPrices(model)) return model;
		unpriced ??= model;
	}
	return unpriced;
}

/** Refs Pi considers usable (credentials configured). Undefined when the registry cannot say. */
function availableRefs(ctx: ExtensionContext): Set<string> | undefined {
	try {
		const models = ctx.modelRegistry.getAvailable();
		if (!Array.isArray(models) || models.length === 0) return undefined;
		return new Set(models.map((model) => `${model.provider}/${model.id}`));
	} catch {
		return undefined;
	}
}

function hasPrices(model: AnyModel): boolean {
	const cost = model.cost;
	return !!cost && [cost.input, cost.output, cost.cacheRead, cost.cacheWrite].every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0);
}

function ratesOf(model: AnyModel): Rates | undefined {
	return hasPrices(model) ? (model.cost as Rates) : undefined;
}

function clampLevel(model: AnyModel, wanted: Level): Level {
	if (model.reasoning === false) return "off";
	const map = model.thinkingLevelMap;
	if (map) {
		const mapped = map[wanted];
		if (mapped === null) {
			const fallback = (["medium", "low", "high", "minimal", "off"] as Level[]).find((level) => map[level] !== null);
			return fallback ?? "off";
		}
	}
	return wanted;
}

function phaseOf(signals: Signals, state: RouterState): Phase {
	if (signals.editedThisTurn) return "build";
	if (signals.toolErrorsSinceUser > 0) return "verify";
	return state.phase;
}

export default function routerExtension(pi: ExtensionAPI) {
	const boot: LoadedPolicy = loadPolicy(process.cwd(), { env: process.env });
	let policy = boot.policy;
	let policySource = boot.source;
	let policyErrors = boot.errors;
	let policyWarnings = boot.warnings;
	let policyHash = shortHash(JSON.stringify(boot.policy));

	const stats = new Map<string, SessionStats>();
	const traces = new Map<string, TraceHub>();
	const notified = new Set<string>();

	const sessionIdOf = (ctx: ExtensionContext): string => {
		try {
			return ctx.sessionManager.getSessionId();
		} catch {
			return "ephemeral";
		}
	};

	const traceFor = (ctx: ExtensionContext, sessionId: string): TraceHub | undefined => {
		if (!policy.trace.enabled) return undefined;
		const existing = traces.get(sessionId);
		if (existing) return existing;
		const dir = join(ctx.cwd, CONFIG_DIR_NAME, "router", policy.trace.dir);
		const writer = new TraceWriter(dir, sessionId, {
			maxFileBytes: policy.trace.maxFileBytes,
			redact: policy.trace.redactMessageText,
		});
		const hub = { writer, hash: policyHash };
		traces.set(sessionId, hub);
		if (traces.size > TRACE_MEMORY_LIMIT) {
			const oldest = traces.keys().next().value;
			if (oldest) traces.delete(oldest);
		}
		return hub;
	};

	const statsFor = (sessionId: string): SessionStats => {
		let entry = stats.get(sessionId);
		if (!entry) {
			entry = { spendUsd: 0, calls: 0 };
			stats.set(sessionId, entry);
		}
		return entry;
	};

	const reloadPolicy = (ctx: ExtensionContext): void => {
		const loaded = loadPolicy(ctx.cwd, { env: process.env });
		policy = loaded.policy;
		policySource = loaded.source;
		policyErrors = loaded.errors;
		policyWarnings = loaded.warnings;
		policyHash = shortHash(JSON.stringify(loaded.policy));
		if (loaded.errors.length > 0 && !notified.has("policy")) {
			notified.add("policy");
			ctx.ui.notify(`router: policy rejected; using built-in defaults.\n${loaded.errors.join("\n")}`, "error");
		}
		for (const warning of loaded.warnings) {
			const key = `warn:${warning}`;
			if (!notified.has(key)) {
				notified.add(key);
				ctx.ui.notify(`router: ${warning}`, "warning");
			}
		}
	};

	const record = (ctx: ExtensionContext, sessionId: string, type: string, data: Record<string, unknown>): void => {
		const hub = traceFor(ctx, sessionId);
		if (!hub) return;
		hub.writer.append(type, { policyHash, ...data });
		if (hub.writer.lastError && !notified.has("trace")) {
			notified.add("trace");
			ctx.ui.notify(`router: trace write failed: ${hub.writer.lastError}`, "warning");
		}
	};

	// ---------------------------------------------------------------------------------------
	// The virtual model
	// ---------------------------------------------------------------------------------------

	pi.registerVirtualModel<RouterState>({
		provider: boot.policy.virtualModel.provider,
		id: boot.policy.virtualModel.id,
		name: boot.policy.virtualModel.name,
		thinkingLevels: boot.policy.virtualModel.thinkingLevels,
		contextWindow: boot.policy.virtualModel.contextWindow,
		maxTokens: boot.policy.virtualModel.maxTokens,
		async route(request, ctx): Promise<ModelRoute<RouterState>> {
			const sessionId = sessionIdOf(ctx);
			const started = Date.now();
			const state = normalizeState(request.state);
			const signals: Signals = {
				reason: request.reason as RouteReason,
				...analyzeMessages(request.messages),
				failedStopReason: request.failed?.message.stopReason,
				failedError: request.failed?.message.errorMessage,
				contextTokens: safeContextTokens(ctx),
			};
			if (request.reason === "user") state.switchesThisTurn = 0;

			const previousModel = (request.failed?.model ?? request.previous?.model) as AnyModel | undefined;
			const previousLevel = request.failed?.thinkingLevel ?? request.previous?.thinkingLevel;
			const previousRef = modelRef(previousModel);

			// Cache age is measured from the previous successful request's start on the model
			// that owns the entry. The catalog's lifetimes decide whether it is still live;
			// no metadata means `unknown`, which leaves the legacy pricing unchanged.
			const cache = assessCache({
				signals: cacheSignalsFromMessages(
					request.messages,
					previousModel ? { provider: previousModel.provider, id: previousModel.id } : undefined,
				),
				promptCache: previousModel?.promptCache,
				nowMs: started,
			});

			const estimate = {
				prefixTokens: prefixTokensFromUsage(lastUsage(request.messages)),
				inputTokens: estimateInputTokens(signals.lastUserText),
				outputTokens: ESTIMATE_DEFAULTS.outputTokens,
			};

			const traceBase = {
				reason: request.reason,
				from: previousRef ?? null,
				phase: state.phase,
				tier: state.tier,
				estimate,
				contextTokens: signals.contextTokens,
				messageCount: request.messages.length,
				prefix: policy.trace.redactMessageText ? shortHash(signals.lastUserText) : signals.lastUserText,
			};

			// ---- decide ---------------------------------------------------------------------
			let decision = evaluateRules(signals, policy, state);
			let engine: "rules" | "classifier" | "fallback" = "rules";

			if (decision.action === "classifier") {
				const outcome = await classifyTier(
					ctx.modelRegistry as never,
					policy,
					signals.lastUserText,
					request.signal,
				);
				if (outcome) {
					decision = {
						action: "switch",
						tier: outcome.tier,
						ruleId: "classifier-complexity",
						rationale: outcome.rationale,
						confidence: outcome.confidence,
					};
					engine = "classifier";
					if (outcome.usage && outcome.model) {
						try {
							const slash = outcome.model.indexOf("/");
							pi.appendUsage({
								kind: "router_classifier",
								provider: outcome.model.slice(0, slash),
								model: outcome.model.slice(slash + 1),
								usage: outcome.usage as never,
								note: "router classifier",
							});
						} catch {
							// Usage accounting is best effort; routing already has its answer.
						}
					}
				} else {
					decision = {
						action: "switch",
						tier: "mid",
						ruleId: "classifier-unavailable",
						rationale: "classifier gave no confident answer; use the mid tier",
						confidence: 0.4,
					};
					engine = "fallback";
				}
			}

			// ---- resolve, gate, and cap ------------------------------------------------------
			let target: AnyModel | undefined;
			let targetLevel: Level = request.thinkingLevel as Level;
			let action = decision.action as string;
			let gated = false;
			let priced = false;
			let economics: Record<string, unknown> | undefined;
			let sticky = previousModel;

			if (decision.action === "hold") {
				target = previousModel ?? resolveTier(ctx, policy, state.tier ?? "mid") ?? resolveTier(ctx, policy, "mid");
				targetLevel = clampLevel(target ?? ({ reasoning: true } as AnyModel), decision.thinkingLevel ?? ((previousLevel as Level) ?? state.thinkingLevel));
			} else if (decision.action === "utility") {
				target = findModel(ctx, policy.defaults.utilityModel) ?? resolveTier(ctx, policy, "cheap");
				targetLevel = clampLevel(target ?? ({ reasoning: true } as AnyModel), policy.defaults.thinkingLevel);
			} else {
				// switch (from a rule or the classifier)
				const tier = decision.tier;
				const candidate = resolveTier(ctx, policy, tier);
				if (!candidate) {
					action = "hold";
					decision = {
						action: "hold",
						ruleId: `${decision.ruleId}-no-candidate`,
						rationale: `no catalog model for tier ${tier}`,
						confidence: 0.2,
					};
					target = previousModel ?? resolveTier(ctx, policy, "mid");
					targetLevel = clampLevel(target ?? ({ reasoning: true } as AnyModel), (previousLevel as Level) ?? state.thinkingLevel);
				} else if (previousModel && candidate.provider === previousModel.provider && candidate.id === previousModel.id) {
					action = "hold";
					target = candidate;
					targetLevel = clampLevel(candidate, decision.thinkingLevel ?? ((previousLevel as Level) ?? state.thinkingLevel));
				} else if (
					request.reason !== "direct" &&
					(state.switchesThisTurn >= policy.economics.maxSwitchesPerTurn ||
						state.switchesThisSession >= policy.economics.maxSwitchesPerSession)
				) {
					action = "hold";
					gated = true;
					target = previousModel ?? candidate;
					targetLevel = clampLevel(target, (previousLevel as Level) ?? state.thinkingLevel);
				} else {
					const oldRates = previousModel ? ratesOf(previousModel) : undefined;
					const newRates = ratesOf(candidate);
					priced = !!oldRates && !!newRates;
					if (previousModel && oldRates && newRates && policy.economics.assumePrefixCacheMissOnSwitch && estimate.prefixTokens > 0) {
						// A live entry is a cache read. An expired one is not ordinary input: Pi still
						// sends `cache_control`, so the provider writes the prefix again, at the
						// retention tier the last write used (1h writes bill at 2x base input). Only a
						// request that disables caching would price at "none", which the router cannot
						// currently observe, so "none" is not selected here.
						const stayPrefix: PrefixMode =
							cache.state === "expired"
								? cache.retention === "long"
									? "cacheWriteLong"
									: "cacheWrite"
								: "cacheRead";
						const analysis = compareSwitch({
							oldRates,
							newRates,
							estimate,
							minSavingUsd: policy.economics.minExpectedSavingUsd,
							assumeCacheMiss: true,
							stayPrefix,
							retention: cache.retention,
						});
						economics = {
							stayUsd: analysis.stay.total,
							switchUsd: analysis.switched.total,
							savedUsd: analysis.savedUsd,
							breakEvenRatio: analysis.cacheBreakEvenRatio,
							priced,
						};
						if (!analysis.worthIt) {
							action = "hold";
							gated = true;
							target = previousModel;
							targetLevel = clampLevel(previousModel, (previousLevel as Level) ?? state.thinkingLevel);
						}
					}
					if (!target) {
						target = candidate;
						targetLevel = clampLevel(candidate, decision.thinkingLevel ?? (state.thinkingLevel || policy.defaults.thinkingLevel));
					}
				}
			}

			if (!target) {
				throw new Error(
					`router: no model available. Add at least one reachable model to ${policySource} ` +
						`(tiers.mid) or configure a provider, then try again.`,
				);
			}

			const targetRef = refOf(target);
			const switched = targetRef !== previousRef;

			// ---- state -----------------------------------------------------------------------
			const sessionStats = statsFor(sessionId);
			state.phase = phaseOf(signals, state);
			state.tier = tierOfRef(policy, targetRef) ?? (decision.action === "utility" ? "cheap" : state.tier);
			state.model = targetRef;
			state.lastPhysical = targetRef;
			state.thinkingLevel = targetLevel;
			state.switchesThisTurn += switched ? 1 : 0;
			state.switchesThisSession += switched ? 1 : 0;
			state.turnsObserved += request.reason === "user" ? 1 : 0;
			state.spendUsd = sessionStats.spendUsd;
			state.calls = sessionStats.calls;
			state.lastDecision = {
				ts: new Date().toISOString(),
				reason: request.reason,
				engine,
				ruleId: decision.ruleId,
				action,
				to: targetRef,
				savedUsd: typeof economics?.savedUsd === "number" ? economics.savedUsd : undefined,
			};

			record(ctx, sessionId, "route_decision", {
				...traceBase,
				engine,
				ruleId: decision.ruleId,
				action,
				confidence: decision.confidence,
				rationale: decision.rationale,
				gated,
				priced,
				to: targetRef,
				thinkingLevel: targetLevel,
				ofTier: state.tier,
				newPhase: state.phase,
				economics,
				cache: cacheTraceFields(cache),
				caps: {
					switchesThisTurn: state.switchesThisTurn,
					maxSwitchesPerTurn: policy.economics.maxSwitchesPerTurn,
					switchesThisSession: state.switchesThisSession,
					maxSwitchesPerSession: policy.economics.maxSwitchesPerSession,
				},
				elapsedMs: Date.now() - started,
			});

			const result: ModelRoute<RouterState> = { model: target as never, thinkingLevel: targetLevel as never };
			if (!sameState(state, request.state)) result.state = state;
			return result;
		},
	});

	// ---------------------------------------------------------------------------------------
	// Events
	// ---------------------------------------------------------------------------------------

	pi.on("session_start", (_event, ctx) => {
		reloadPolicy(ctx);
		const sessionId = sessionIdOf(ctx);
		// A tier whose catalog models are all gone would only surface as a failed first
		// request. Say it at startup instead, once per session, and record it.
		const unavailableTiers = (["cheap", "mid", "strong"] as Tier[]).filter((tier) => !resolveTier(ctx, policy, tier));
		if (unavailableTiers.length > 0) {
			ctx.ui.notify(
				`router: no available catalog model for tier(s) ${unavailableTiers.join(", ")}. ` +
					`Check your provider login or edit ${policySource}.`,
				"warning",
			);
		}
		const hub = traceFor(ctx, sessionId);
		if (hub) {
			record(ctx, sessionId, "session_start", {
				cwd: ctx.cwd,
				policySource,
				policyErrors,
				policyWarnings,
				unavailableTiers,
				traceFile: hub.writer.path,
			});
		}
	});

	pi.on("message_end", (event, ctx) => {
		if (event.message.role !== "assistant") return;
		const usage = (event.message as { usage?: Record<string, unknown> }).usage;
		if (!usage) return;
		const sessionId = sessionIdOf(ctx);
		const sessionStats = statsFor(sessionId);
		const cost = usage.cost as { total?: number } | undefined;
		if (typeof cost?.total === "number") sessionStats.spendUsd += cost.total;
		sessionStats.calls += 1;
		sessionStats.lastUsage = usage;
		record(ctx, sessionId, "usage", {
			model: `${event.message.provider}/${event.message.model}`,
			usage,
			sessionSpendUsd: sessionStats.spendUsd,
			sessionCalls: sessionStats.calls,
		});
	});

	pi.on("model_select", (event, ctx) => {
		const sessionId = sessionIdOf(ctx);
		record(ctx, sessionId, "model_select", {
			from: modelRef(event.previousModel as AnyModel | undefined) ?? null,
			to: modelRef(event.model as AnyModel | undefined) ?? null,
			source: event.source,
		});
	});

	pi.on("cache_warming_decision", (event, ctx) => {
		// Logged only. Whether a router may veto a warm is not verified in this build.
		const sessionId = sessionIdOf(ctx);
		record(ctx, sessionId, "cache_warming", {
			warmCost: event.warmCost,
			missCost: event.missCost,
			continuationProbability: event.continuationProbability,
			model: modelRef(ctx.model as AnyModel | undefined) ?? null,
		});
	});

	// ---------------------------------------------------------------------------------------
	// /route
	// ---------------------------------------------------------------------------------------

	const virtualRef = (): string => {
		const virtual = policy.virtualModel;
		return `${virtual.provider}/${virtual.id}`;
	};

	const setModelSafe = async (
		ctx: ExtensionContext,
		ref: string,
	): Promise<{ ok: boolean; error?: string }> => {
		const target = findModel(ctx, ref);
		if (!target) {
			const virtual =
				ref === virtualRef()
					? (ctx.modelRegistry.find(policy.virtualModel.provider, policy.virtualModel.id) as AnyModel | undefined)
					: undefined;
			if (!virtual) return { ok: false, error: `${ref} is not in the catalog` };
			try {
				const ok = await pi.setModel(virtual as never);
				return ok ? { ok: true } : { ok: false, error: `Pi refused ${ref}` };
			} catch (error) {
				return { ok: false, error: error instanceof Error ? error.message : String(error) };
			}
		}
		try {
			const ok = await pi.setModel(target as never);
			return ok ? { ok: true } : { ok: false, error: `Pi refused ${ref} (missing credentials?)` };
		} catch (error) {
			return { ok: false, error: error instanceof Error ? error.message : String(error) };
		}
	};

	const lastPhysicalFromBranch = (ctx: ExtensionContext): string | undefined => {
		try {
			const branch = ctx.sessionManager.getBranch();
			for (let i = branch.length - 1; i >= 0; i--) {
				const entry = branch[i] as { type?: string; provider?: string; modelId?: string; model?: string };
				if (entry.type === "model_change" && entry.provider && entry.model) return `${entry.provider}/${entry.model}`;
				if (entry.type === "model_change" && entry.provider && entry.modelId) return `${entry.provider}/${entry.modelId}`;
			}
		} catch {
			// Branch shape varies; fall through to the catalog list.
		}
		return undefined;
	};

	const statusText = (ctx: ExtensionContext): string => {
		const sessionId = sessionIdOf(ctx);
		const current = ctx.model as AnyModel | undefined;
		const virtual = current?.api === VIRTUAL_API;
		const sessionStats = stats.get(sessionId);
		const hub = traces.get(sessionId);
		const tierLines = (["cheap", "mid", "strong"] as Tier[]).map((tier) => {
			const found = resolveTier(ctx, policy, tier);
			return `${tier}: ${found ? refOf(found) : "unavailable"}`;
		});
		return [
			`selection: ${modelRef(current) ?? "none"}${virtual ? " (routing)" : " (physical, routing off)"}`,
			`policy: ${policySource}`,
			`tiers: ${tierLines.join(" | ")}`,
			`session: $${(sessionStats?.spendUsd ?? 0).toFixed(6)} over ${sessionStats?.calls ?? 0} call(s)`,
			`trace: ${hub?.writer.path ?? "(disabled)"}`,
		].join("\n");
	};

	pi.registerCommand("route", {
		description: "Router status, /route on, /route off, /route policy, /route trace",
		handler: async (args, ctx) => {
			reloadPolicy(ctx);
			const input = args.trim().toLowerCase();
			const sessionId = sessionIdOf(ctx);

			if (!input || input === "status") {
				const branchState = readStateFromBranch(ctx, policy.virtualModel.provider, policy.virtualModel.id);
				const lines = [statusText(ctx)];
				if (branchState?.lastDecision) {
					const last = branchState.lastDecision;
					lines.push(
						`last decision: ${last.action} -> ${last.to} (${last.engine}/${last.ruleId}) reason=${last.reason}${typeof last.savedUsd === "number" ? ` saved=$${last.savedUsd.toFixed(6)}` : ""}`,
					);
				}
				if (traces.get(sessionId)?.writer.lastError) {
					lines.push(`trace error: ${traces.get(sessionId)?.writer.lastError}`);
				}
				if (policyErrors.length) lines.push(`policy errors: ${policyErrors.join("; ")}`);
				ctx.ui.notify(lines.join("\n"), policyErrors.length ? "warning" : "info");
				return;
			}

			if (input === "on" || input === "auto") {
				const result = await setModelSafe(ctx, virtualRef());
				record(ctx, sessionId, "command", { cmd: `/route ${input}`, ok: result.ok, error: result.error });
				ctx.ui.notify(
					result.ok
						? `router: routing through ${virtualRef()}`
						: `router: could not enable routing: ${result.error}`,
					result.ok ? "info" : "error",
				);
				return;
			}

			if (input === "off") {
				const branchState = readStateFromBranch(ctx, policy.virtualModel.provider, policy.virtualModel.id);
				const candidates = [
					branchState?.lastPhysical,
					policy.defaults.offModel,
					lastPhysicalFromBranch(ctx),
					modelRef(ctx.modelRegistry.getAvailable().find((model) => (model as AnyModel).api !== VIRTUAL_API) as AnyModel | undefined),
				].filter((value): value is string => !!value);
				let lastError = "no physical model found";
				for (const ref of candidates) {
					const result = await setModelSafe(ctx, ref);
					if (result.ok) {
						record(ctx, sessionId, "command", { cmd: "/route off", restored: ref });
						ctx.ui.notify(`router: routing off; selection is ${ref}`, "info");
						return;
					}
					lastError = result.error ?? lastError;
				}
				record(ctx, sessionId, "command", { cmd: "/route off", ok: false, error: lastError });
				ctx.ui.notify(`router: could not restore a physical model: ${lastError}`, "error");
				return;
			}

			if (input === "policy") {
				ctx.ui.notify(
					[
						`path: ${policySource}`,
						`hash: ${policyHash}`,
						`errors: ${policyErrors.length ? policyErrors.join("; ") : "none"}`,
						`warnings: ${policyWarnings.length ? policyWarnings.join("; ") : "none"}`,
					].join("\n"),
					policyErrors.length ? "warning" : "info",
				);
				return;
			}

			if (input === "trace") {
				const hub = traces.get(sessionId);
				ctx.ui.notify(
					hub ? `trace files:\n${hub.writer.files.join("\n")}${hub.writer.lastError ? `\nerror: ${hub.writer.lastError}` : ""}` : "router: tracing is disabled",
					"info",
				);
				return;
			}

			ctx.ui.notify("router: usage is /route, /route on, /route off, /route policy, /route trace", "warning");
		},
	});
}

function safeContextTokens(ctx: ExtensionContext): number | null {
	try {
		const usage = ctx.getContextUsage();
		return usage && typeof usage.tokens === "number" ? usage.tokens : null;
	} catch {
		return null;
	}
}

function lastUsage(messages: readonly unknown[]):
	| { input?: number; cacheRead?: number; cacheWrite?: number }
	| undefined {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i] as { role?: string; usage?: Record<string, number>; stopReason?: string };
		if (message?.role !== "assistant" || !message.usage) continue;
		if (message.stopReason === "error" || message.stopReason === "aborted") continue;
		return message.usage;
	}
	return undefined;
}

/** Reads the router state Pi stored on the branch, for /route status. */
function readStateFromBranch(ctx: ExtensionContext, provider: string, modelId: string): RouterState | undefined {
	try {
		const branch = ctx.sessionManager.getBranch();
		for (let i = branch.length - 1; i >= 0; i--) {
			const entry = branch[i] as { type?: string; customType?: string; data?: { provider?: string; modelId?: string; state?: unknown } };
			if (entry.type === "custom" && entry.customType === "pi.virtual-model-state") {
				if (entry.data?.provider === provider && entry.data?.modelId === modelId) {
					return normalizeState(entry.data.state);
				}
			}
		}
	} catch {
		// No branch state available (fresh session, or RPC without persistence).
	}
	return undefined;
}
