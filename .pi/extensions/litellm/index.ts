/**
 * LiteLLM provider extension — additive, and removable by deleting this directory.
 *
 * Registers one provider, `litellm`, whose models address a LiteLLM proxy running on
 * this machine. The Copperline router keeps choosing the model; this file only makes
 * the proxy's models reachable as `litellm/<alias>`. It does not route, retry, fall
 * back, cache responses, or read `.pi/router/policy.json`.
 *
 * Transport, per model (see `DEPLOYMENTS`):
 *   - Anthropic deployments  -> `anthropic-messages`   http://127.0.0.1:4000
 *   - OpenAI-compatible ones -> `openai-completions`   http://127.0.0.1:4000/v1
 *
 * Provenance of every number below: `cost`, `contextWindow`, `maxTokens`,
 * `promptCache`, `thinkingLevelMap` and `compat` are copied from the installed
 * Pi 1.9.1 model catalog
 * (`@earendil-works/pi-ai/dist/providers/data/{anthropic,openai}.json`), the same
 * catalog the router already prices direct provider models from. They were **not**
 * retrieved from a provider price sheet for this file, and no LiteLLM request has
 * been made. A deployment whose catalog entry lacks a complete cost makes the
 * provider fail to register, with the reason in the load error — see `buildModel`.
 *
 * Unverified, and not claimed here:
 *   - whether LiteLLM forwards `cache_control.ttl: "1h"` to Anthropic;
 *   - whether it reports `cache_creation.ephemeral_1h_input_tokens`, the only field
 *     that tells the router a cache write used the long retention;
 *   - streaming usage, error envelopes and added latency through the proxy.
 *
 * Credentials: `LITELLM_API_KEY` is an environment reference that Pi resolves at
 * auth time. The LiteLLM master key is a separate server-side setting and never
 * appears in this file or in `litellm/config.yaml`.
 */

import type { ExtensionAPI, ProviderConfig, ProviderModelConfig } from "@earendil-works/pi-coding-agent";

export const PROVIDER_NAME = "litellm";

/** Pi reads this variable when it authenticates the registered provider. */
export const API_KEY_ENV = "LITELLM_API_KEY";

/** Pi's env-interpolation form; the value is not present in source. */
export const API_KEY_REFERENCE = `$${API_KEY_ENV}`;

export type DeploymentApi = "anthropic-messages" | "openai-completions";

/** Base URL per wire API. A model never chooses its own URL, so the pairing cannot drift. */
export const BASE_URLS: Readonly<Record<DeploymentApi, string>> = {
	"anthropic-messages": "http://127.0.0.1:4000",
	"openai-completions": "http://127.0.0.1:4000/v1",
};

export interface DeploymentCostTier {
	readonly inputTokensAbove: number;
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
}

export interface DeploymentCost {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly tiers?: readonly DeploymentCostTier[];
}

export interface Deployment {
	/** Pi model id and LiteLLM `model_name`, slash-bearing on purpose. */
	readonly id: string;
	readonly name: string;
	readonly api: DeploymentApi;
	readonly reasoning: boolean;
	readonly input: readonly ("text" | "image")[];
	/** USD per million tokens, the shape Pi's catalog stores. */
	readonly cost: DeploymentCost;
	/** Explicitly verified zero-price deployment. */
	readonly free?: true;
	readonly contextWindow: number;
	readonly maxTokens: number;
	/** Seconds per retention tier. Only set where the catalog reports it. */
	readonly promptCache?: { readonly short?: number; readonly long?: number };
	readonly thinkingLevelMap?: Readonly<Record<string, string | null>>;
	/**
	 * Model-behaviour flags copied from the catalog entry. Transport-affecting keys
	 * are deliberately not set: the proxy is not `api.anthropic.com`, so Pi must not
	 * send Anthropic message threads through it.
	 */
	readonly compat?: Readonly<Record<string, unknown>>;
}

/**
 * The initial model list. Each `id` equals its LiteLLM `model_name`, which equals
 * `litellm_params.model` in `litellm/config.yaml`; the test suite enforces that.
 */
export const DEPLOYMENTS: readonly Deployment[] = [
	{
		id: "anthropic/claude-haiku-4-5",
		name: "Claude Haiku 4.5 via LiteLLM",
		api: "anthropic-messages",
		reasoning: true,
		input: ["text", "image"],
		cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
		contextWindow: 200_000,
		maxTokens: 64_000,
		promptCache: { short: 300, long: 3_600 },
		compat: { supportsStrictTools: true },
	},
	{
		id: "anthropic/claude-sonnet-4-6",
		name: "Claude Sonnet 4.6 via LiteLLM",
		api: "anthropic-messages",
		reasoning: true,
		input: ["text", "image"],
		cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
		contextWindow: 1_000_000,
		maxTokens: 128_000,
		promptCache: { short: 300, long: 3_600 },
		thinkingLevelMap: { max: "max" },
		compat: { forceAdaptiveThinking: true, supportsStrictTools: true },
	},
	{
		id: "anthropic/claude-opus-4-7",
		name: "Claude Opus 4.7 via LiteLLM",
		api: "anthropic-messages",
		reasoning: true,
		input: ["text", "image"],
		cost: { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
		contextWindow: 1_000_000,
		maxTokens: 128_000,
		promptCache: { short: 300, long: 3_600 },
		thinkingLevelMap: { xhigh: "xhigh", max: "max" },
		compat: { forceAdaptiveThinking: true, supportsTemperature: false, supportsStrictTools: true },
	},
	{
		// The only OpenAI-compatible deployment, and the one that exercises the
		// per-model `api`/`baseUrl` override. Its catalog entry has no `promptCache`,
		// so none is declared here.
		id: "openai/gpt-6.1-sol",
		name: "GPT-6.1 Sol via LiteLLM",
		api: "openai-completions",
		reasoning: true,
		input: ["text", "image"],
		cost: {
			input: 2,
			output: 10,
			cacheRead: 0.1,
			cacheWrite: 2.5,
			tiers: [{ inputTokensAbove: 272_000, input: 4, output: 15, cacheRead: 0.2, cacheWrite: 5 }],
		},
		contextWindow: 272_000,
		maxTokens: 128_000,
		thinkingLevelMap: {
			off: null,
			minimal: null,
			low: "low",
			medium: "medium",
			high: "high",
			xhigh: "xhigh",
			max: "max",
		},
	},
        {
                id: "gemini/gemini-4-hydrogen",
                name: "Gemini 4 Hydrogen via LiteLLM",
                api: "openai-completions",
                reasoning: true,
                input: ["text", "image"],
                cost: { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 0 },
                contextWindow: 1_048_576,
                maxTokens: 65_536,
                thinkingLevelMap: {
                        off: null,
                        minimal: "minimal",
                        low: "low",
                        medium: "medium",
                        high: "high",
                        xhigh: "xhigh",
                        max: null,
                },
        },
        {
                // Reference rates for routing comparison; the :free endpoint costs $0.
                id: "nvidia/nemotron-3-ultra-550b-a55b:free",
                free: true,
		name: "Nemotron 3 Ultra Free via LiteLLM",
                api: "openai-completions",
                reasoning: true,
                input: ["text"],
                cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
                contextWindow: 262_144,
                maxTokens: 65_536,
        },
];

function fail(message: string): never {
	throw new Error(`litellm provider: ${message}`);
}

function rate(label: string, value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
		fail(`${label} must be a finite, non-negative number of USD per million tokens`);
	}
	return value;
}

function positiveInteger(label: string, value: unknown): number {
	if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
		fail(`${label} must be a positive integer`);
	}
	return value;
}

function costOf(deployment: Deployment): DeploymentCost {
	const cost = deployment.cost as DeploymentCost | undefined;
	if (!cost) fail(`model "${deployment.id}" has no cost; an unpriced model is not registered`);
	const input = rate(`model "${deployment.id}" cost.input`, cost.input);
	const output = rate(`model "${deployment.id}" cost.output`, cost.output);
	const cacheRead = rate(`model "${deployment.id}" cost.cacheRead`, cost.cacheRead);
	const cacheWrite = rate(`model "${deployment.id}" cost.cacheWrite`, cost.cacheWrite);
	if (input <= 0 && cacheRead <= 0 && deployment.free !== true) {
		fail(`model "${deployment.id}" has no usable input price; the router would treat it as unpriced`);
	}
	if (cost.tiers !== undefined) {
		if (!Array.isArray(cost.tiers) || cost.tiers.length === 0) {
			fail(`model "${deployment.id}" cost.tiers must be a non-empty array when present`);
		}
		for (const tier of cost.tiers) {
			positiveInteger(`model "${deployment.id}" cost.tiers[].inputTokensAbove`, tier.inputTokensAbove);
			rate(`model "${deployment.id}" cost.tiers[].input`, tier.input);
			rate(`model "${deployment.id}" cost.tiers[].output`, tier.output);
			rate(`model "${deployment.id}" cost.tiers[].cacheRead`, tier.cacheRead);
			rate(`model "${deployment.id}" cost.tiers[].cacheWrite`, tier.cacheWrite);
		}
	}
	return {
		input,
		output,
		cacheRead,
		cacheWrite,
		...(cost.tiers !== undefined
			? {
					tiers: cost.tiers.map((tier) => ({
						inputTokensAbove: tier.inputTokensAbove,
						input: tier.input,
						output: tier.output,
						cacheRead: tier.cacheRead,
						cacheWrite: tier.cacheWrite,
					})),
				}
			: {}),
	};
}

/**
 * Turn one deployment into Pi's model-config shape, or throw. Throws rather than
 * omitting silently so a bad entry is visible in the extension load error.
 */
export function buildModel(deployment: Deployment): ProviderModelConfig {
	const slash = deployment.id.indexOf("/");
	if (slash <= 0 || slash === deployment.id.length - 1) {
		fail(`model id "${deployment.id}" must be "<upstream>/<model>" so the router's first-slash ref split can address it`);
	}
	if (deployment.api !== "anthropic-messages" && deployment.api !== "openai-completions") {
		fail(`model "${deployment.id}" has unsupported api "${String(deployment.api)}"`);
	}
	if (typeof deployment.name !== "string" || deployment.name.length === 0) {
		fail(`model "${deployment.id}" has no display name`);
	}
	if (!Array.isArray(deployment.input) || deployment.input.length === 0) {
		fail(`model "${deployment.id}" must declare at least one input modality`);
	}

	const baseUrl = BASE_URLS[deployment.api];
	const model: ProviderModelConfig = {
		id: deployment.id,
		name: deployment.name,
		api: deployment.api,
		baseUrl,
		input: [...deployment.input],
		cost: costOf(deployment),
		reasoning: deployment.reasoning === true,
		contextWindow: positiveInteger(`model "${deployment.id}" contextWindow`, deployment.contextWindow),
		maxTokens: positiveInteger(`model "${deployment.id}" maxTokens`, deployment.maxTokens),
		...(deployment.promptCache
			? {
					promptCache: {
						...(deployment.promptCache.short !== undefined
							? { short: positiveInteger(`model "${deployment.id}" promptCache.short`, deployment.promptCache.short) }
							: {}),
						...(deployment.promptCache.long !== undefined
							? { long: positiveInteger(`model "${deployment.id}" promptCache.long`, deployment.promptCache.long) }
							: {}),
					},
				}
			: {}),
		...(deployment.thinkingLevelMap ? { thinkingLevelMap: { ...deployment.thinkingLevelMap } } : {}),
		...(deployment.compat ? { compat: { ...deployment.compat } } : {}),
	};
	return model;
}

export function buildModels(deployments: readonly Deployment[] = DEPLOYMENTS): ProviderModelConfig[] {
	const seen = new Set<string>();
	const models = deployments.map((deployment) => {
		const model = buildModel(deployment);
		if (seen.has(model.id)) fail(`duplicate model id "${model.id}"`);
		seen.add(model.id);
		return model;
	});
	if (models.length === 0) fail("no models to register");
	return models;
}

/**
 * The provider config handed to `pi.registerProvider`.
 *
 * Provider-level `api`/`baseUrl` restate the Anthropic default; every model sets its
 * own pair, so the OpenAI-compatible entry never inherits the wrong URL.
 */
export function buildProviderConfig(): ProviderConfig {
	return {
		name: "LiteLLM (local proxy)",
		api: "anthropic-messages",
		baseUrl: BASE_URLS["anthropic-messages"],
		apiKey: API_KEY_REFERENCE,
		models: buildModels(),
	};
}

export default function litellmExtension(pi: ExtensionAPI): void {
	pi.registerProvider(PROVIDER_NAME, buildProviderConfig());
}
