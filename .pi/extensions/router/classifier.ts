/**
 * The LLM engine: one classifier call, only on a new user turn, only when the rules engine
 * has no opinion. Every failure path returns `undefined`, so routing continues on the
 * deterministic fallback instead of failing the request.
 *
 * Pi call shape follows the installed jev-router example:
 *   ctx.modelRegistry.findOfType("classifier", provider, id)
 *   ctx.modelRegistry.classify(model, { state, questions }, { signal })
 */

import type { RouterPolicy, Tier } from "./policy.ts";

export interface ClassifierRegistry {
	findOfType?: (type: "classifier", provider: string, id: string) => unknown;
	classify?: (
		model: unknown,
		request: {
			state: Record<string, unknown>;
			questions: Record<string, unknown>;
		},
		options?: { signal?: AbortSignal },
	) => Promise<unknown>;
}

export interface ClassifierOutcome {
	tier: Tier;
	confidence: number;
	rationale: string;
	/** Usage reported by the classifier, if any, for `pi.appendUsage`. */
	usage?: unknown;
	model?: string;
}

const MAX_PROMPT_CHARS = 16_000;

function readChoice(answer: unknown): { tier: Tier; confidence: number } | undefined {
	if (!answer || typeof answer !== "object") return undefined;
	const value = answer as Record<string, unknown>;
	if (value.type !== "choice") return undefined;
	const probabilities = value.probabilities;
	if (!probabilities || typeof probabilities !== "object") return undefined;
	const map = probabilities as Record<string, unknown>;
	const complex = typeof map.complex === "number" ? map.complex : undefined;
	const standard = typeof map.standard === "number" ? map.standard : undefined;
	if (complex === undefined && standard === undefined) return undefined;
	const p = complex ?? (standard !== undefined ? 1 - standard : 0.5);
	return { tier: p >= 0.5 ? "strong" : "mid", confidence: Math.max(p, 1 - p) };
}

export async function classifyTier(
	registry: ClassifierRegistry | undefined,
	policy: RouterPolicy,
	prompt: string,
	signal: AbortSignal | undefined,
): Promise<ClassifierOutcome | undefined> {
	if (!policy.classifier.enabled || !registry?.findOfType || !registry.classify) return undefined;

	let model: unknown;
	try {
		model = registry.findOfType("classifier", policy.classifier.provider, policy.classifier.model);
	} catch {
		return undefined;
	}
	if (!model) return undefined;

	// Combine the request signal with a timeout without requiring AbortSignal.any at runtime.
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(new Error("classifier timeout")), policy.classifier.timeoutMs);
	const onAbort = () => controller.abort(signal?.reason);
	signal?.addEventListener("abort", onAbort, { once: true });

	try {
		const result = (await registry.classify(
			model,
			{
				state: { prompt: prompt.slice(0, MAX_PROMPT_CHARS) },
				questions: {
					complexity: {
						type: "choice",
						instructions: "How demanding is the software engineering work requested in `prompt`?",
						criteria: {
							standard: "Ordinary features, fixes, reviews, or questions",
							complex: "Subtle design, cross-cutting changes, or hard debugging",
						},
					},
				},
			},
			{ signal: controller.signal },
		)) as Record<string, unknown> | undefined;

		if (!result || result.stopReason !== "stop") return undefined;
		const answers = result.answers as Record<string, unknown> | undefined;
		const choice = readChoice(answers?.complexity);
		if (!choice) return undefined;
		if (choice.confidence < policy.classifier.minConfidence) return undefined;
		const modelRef =
			model && typeof model === "object"
				? `${(model as Record<string, unknown>).provider}/${(model as Record<string, unknown>).id}`
				: undefined;
		return {
			tier: choice.tier,
			confidence: choice.confidence,
			rationale: `classifier rated complexity ${choice.confidence.toFixed(2)} for ${choice.tier}`,
			usage: result.usage,
			model: modelRef,
		};
	} catch {
		return undefined;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}
