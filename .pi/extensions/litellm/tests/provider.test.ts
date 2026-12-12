/**
 * Offline tests for the `litellm` provider extension.
 *
 * No network, no proxy, no SDK: every test either inspects the extension's own
 * exports, reads `litellm/config.yaml` as text, or reads files under
 * `.pi/extensions/router/` that this stage must not have changed.
 *
 * The one place a test imitates Pi is the credential-gated availability rule:
 * Pi reports a model as available only when its provider has configured
 * credentials (`pi-coding-agent/dist/core/model-runtime.js`, the `available`
 * check). That rule is modelled here with `availability()`. It is not Pi's
 * implementation, and the test names say so.
 */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import {
	API_KEY_ENV,
	API_KEY_REFERENCE,
	BASE_URLS,
	DEPLOYMENTS,
	PROVIDER_NAME,
	buildModel,
	buildModels,
	buildProviderConfig,
	default as litellmExtension,
	type Deployment,
} from "../index.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = join(HERE, "..", "..", "..", "..", "litellm", "config.yaml");
const ROUTER_DIR = join(HERE, "..", "..", "router");

/** Minimal recording stand-in for `pi` — only the methods the two factories use. */
function fakePi() {
	const providers = new Map<string, unknown>();
	const commands: string[] = [];
	const virtualModels: { provider: string; id: string }[] = [];
	const events: string[] = [];
	const api = {
		registerProvider(name: string, config: unknown) {
			providers.set(name, config);
		},
		unregisterProvider(name: string) {
			providers.delete(name);
		},
		registerCommand(name: string) {
			commands.push(name);
		},
		registerVirtualModel(definition: { provider: string; id: string }) {
			virtualModels.push(definition);
		},
		on(event: string) {
			events.push(event);
			return () => {};
		},
		setModel() {},
		appendUsage() {},
	};
	return { api: api as unknown as ExtensionAPI, providers, commands, virtualModels, events };
}

/**
 * Pi's availability rule, applied to the extension's own config: a provider's
 * models count only when its credential reference resolves. `$NAME` is Pi's env
 * interpolation form.
 */
function availability(config: { apiKey?: string }, env: Record<string, string | undefined>): boolean {
	const reference = config.apiKey ?? "";
	if (!reference.startsWith("$")) return reference.length > 0;
	const name = reference.slice(1);
	return typeof env[name] === "string" && env[name]!.length > 0;
}

/** Parse the small YAML subset this repo uses: `model_list` entries and `model:` lines. */
function parseModelList(text: string): { aliases: string[]; upstream: string[]; body: string } {
	const aliases: string[] = [];
	const upstream: string[] = [];
	let inList = false;
	const body: string[] = [];
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.replace(/\s+#.*$/, "");
		if (/^model_list:\s*$/.test(line)) {
			inList = true;
			continue;
		}
		if (/^\S/.test(line) && line.trim().length > 0) {
			if (inList && !/^model_list:/.test(line)) inList = false;
			continue;
		}
		if (!inList) continue;
		body.push(line);
		const alias = /^\s*-\s*model_name:\s*(\S+)\s*$/.exec(line);
		if (alias) aliases.push(alias[1]!);
		const model = /^\s{4,}model:\s*(\S+)\s*$/.exec(line);
		if (model) upstream.push(model[1]!);
	}
	return { aliases, upstream, body: body.join("\n") };
}

// --- 1. registration shape -------------------------------------------------

test("registers exactly one provider, named litellm, with every required model field", () => {
	const pi = fakePi();
	litellmExtension(pi.api);

	assert.equal(pi.providers.size, 1);
	assert.deepEqual([...pi.providers.keys()], [PROVIDER_NAME]);
	const config = pi.providers.get(PROVIDER_NAME) as ReturnType<typeof buildProviderConfig>;

	assert.equal(typeof config.name, "string");
	assert.equal(config.apiKey, API_KEY_REFERENCE);
	assert.ok(Array.isArray(config.models) && config.models.length === DEPLOYMENTS.length);
	for (const model of config.models!) {
		for (const field of ["id", "name", "api", "baseUrl", "input", "cost", "contextWindow", "maxTokens"] as const) {
			assert.ok(model[field as keyof typeof model] !== undefined, `${model.id} is missing ${field}`);
		}
		assert.equal(typeof model.reasoning, "boolean", `${model.id} must state reasoning explicitly`);
		assert.ok(model.input!.length > 0, `${model.id} must declare an input modality`);
		assert.ok(model.contextWindow! > 0 && model.maxTokens! > 0, `${model.id} must state both token budgets`);
	}
});

test("the extension factory only registers; it starts nothing and subscribes to nothing", () => {
	const pi = fakePi();
	litellmExtension(pi.api);
	assert.deepEqual(pi.events, []);
	assert.deepEqual(pi.commands, []);
	assert.deepEqual(pi.virtualModels, []);
	// Removable by deleting the directory: the provider name can be withdrawn again.
	assert.equal(typeof pi.api.unregisterProvider, "function");
	pi.api.unregisterProvider(PROVIDER_NAME);
	assert.equal(pi.providers.size, 0);
});

// --- 2. slash ids and alias parity ----------------------------------------

test("every model id keeps its slash and mirrors its LiteLLM model_name exactly", () => {
	const { aliases, upstream } = parseModelList(readFileSync(CONFIG_PATH, "utf8"));
	const ids = DEPLOYMENTS.map((deployment) => deployment.id);

	assert.equal(aliases.length, ids.length, "config.yaml and index.ts disagree on how many deployments exist");
	assert.deepEqual([...aliases].sort(), [...ids].sort());
	assert.deepEqual([...upstream].sort(), [...ids].sort(), "each alias must name the same upstream model string");

	for (const id of ids) {
		const first = id.indexOf("/");
		assert.ok(first > 0 && first < id.length - 1, `${id} must be <upstream>/<model>`);
		assert.equal(id.indexOf("/", first + 1), -1, `${id} must contain exactly one slash`);
	}

	// The ids survive the router's first-slash ref split: provider "litellm", then the alias.
	for (const model of buildModels()) {
		const ref = `${PROVIDER_NAME}/${model.id}`;
		const slash = ref.indexOf("/");
		assert.equal(ref.slice(0, slash), PROVIDER_NAME);
		assert.equal(ref.slice(slash + 1), model.id);
	}
});

test("the slash-bearing ids are unique and url-safe enough for a YAML key and a CLI ref", () => {
	const ids = DEPLOYMENTS.map((deployment) => deployment.id);
	assert.equal(new Set(ids).size, ids.length);
	for (const id of ids) {
		assert.match(id, /^[a-z0-9][a-z0-9._/-]*$/, `${id} should stay lowercase and separator-free`);
	}
});

// --- 3. per-model api and baseUrl -----------------------------------------

test("each model carries its own api and baseUrl; the provider default never leaks onto the OpenAI entry", () => {
	const config = buildProviderConfig();
	assert.equal(config.baseUrl, BASE_URLS["anthropic-messages"]);
	assert.equal(config.baseUrl, "http://127.0.0.1:4000");

	const byId = new Map(config.models!.map((model) => [model.id, model]));
	const anthropic = byId.get("anthropic/claude-sonnet-4-6")!;
	const openai = byId.get("openai/gpt-6.1-sol")!;

	assert.equal(anthropic.api, "anthropic-messages");
	assert.equal(anthropic.baseUrl, "http://127.0.0.1:4000");
	assert.equal(openai.api, "openai-completions");
	assert.equal(openai.baseUrl, "http://127.0.0.1:4000/v1");
        const gemini = byId.get("gemini/gemini-4-hydrogen")!;
        assert.equal(gemini.api, "openai-completions");
        assert.equal(gemini.baseUrl, "http://127.0.0.1:4000/v1");

	for (const model of config.models!) {
		assert.equal(model.baseUrl, BASE_URLS[model.api as keyof typeof BASE_URLS]);
	        assert.equal(model.id.split("/")[0], model.id.startsWith("anthropic/") ? "anthropic" : model.id.startsWith("openai/") ? "openai" : model.id.startsWith("gemini/") ? "gemini" : "nvidia");
		assert.ok(model.baseUrl!.startsWith("http://127.0.0.1:4000"), "the proxy is loopback-only");
	}
});

test("Nemotron 3 Ultra Free is registered with the OpenRouter route and zero actual cost", () => {
        const nemotron = buildModels().find((model) => model.id === "nvidia/nemotron-3-ultra-550b-a55b:free");
        assert.ok(nemotron, "Nemotron deployment must be registered");
        assert.equal(nemotron.api, "openai-completions");
        assert.equal(nemotron.baseUrl, "http://127.0.0.1:4000/v1");
        assert.deepEqual(nemotron.input, ["text"]);
        assert.deepEqual(nemotron.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
        assert.equal(nemotron.contextWindow, 262_144);
        assert.equal(nemotron.maxTokens, 65_536);
});

test("Gemini 4 Hydrogen carries the installed Pi catalog metadata", () => {
    const gemini = buildModels().find((model) => model.id === "gemini/gemini-4-hydrogen");
    assert.ok(gemini, "Gemini deployment must be registered");
    assert.equal(gemini.api, "openai-completions");
    assert.equal(gemini.baseUrl, "http://127.0.0.1:4000/v1");
    assert.deepEqual(gemini.input, ["text", "image"]);
    assert.deepEqual(gemini.cost, { input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 0 });
    assert.equal(gemini.contextWindow, 1_048_576);
    assert.equal(gemini.maxTokens, 65_536);
    assert.deepEqual(gemini.thinkingLevelMap, { off: null, minimal: "minimal", low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: null });
    assert.equal(gemini.promptCache, undefined);
});
test("promptCache is declared only where the Pi catalog reports it, and with its values", () => {
	const byId = new Map(buildModels().map((model) => [model.id, model]));
	for (const id of ["anthropic/claude-haiku-4-5", "anthropic/claude-sonnet-4-6", "anthropic/claude-opus-4-7"]) {
		assert.deepEqual(byId.get(id)!.promptCache, { short: 300, long: 3600 }, `${id} promptCache`);
	}
	// The OpenAI deployment's catalog entry has no promptCache; claiming one would invent a lifetime.
	assert.equal(byId.get("openai/gpt-6.1-sol")!.promptCache, undefined);
});

// --- 4. credential is a reference, never a value --------------------------

test("the provider credential is an env reference and no secret is baked into source or config", () => {
	const previous = process.env[API_KEY_ENV];
	process.env[API_KEY_ENV] = "sk-offline-sentinel-do-not-leak";
	try {
		const config = buildProviderConfig();
		assert.equal(config.apiKey, "$LITELLM_API_KEY");
		assert.equal(API_KEY_ENV, "LITELLM_API_KEY");
		assert.doesNotMatch(JSON.stringify(config), /sk-offline-sentinel-do-not-leak/);
	} finally {
		if (previous === undefined) delete process.env[API_KEY_ENV];
		else process.env[API_KEY_ENV] = previous;
	}

	const source = readFileSync(join(HERE, "..", "index.ts"), "utf8");
	assert.doesNotMatch(source, /\bsk-[A-Za-z0-9]/);
	assert.doesNotMatch(source, /LITELLM_MASTER_KEY/);

	const yaml = readFileSync(CONFIG_PATH, "utf8");
	assert.doesNotMatch(yaml, /\bsk-[A-Za-z0-9]/);
	const masterKeyLine = yaml.split(/\r?\n/).find((line) => /master_key\s*:/.test(line));
	assert.equal(masterKeyLine?.trim(), "master_key: os.environ/LITELLM_MASTER_KEY");
});

test("config.yaml adds no fallbacks, no response cache and no extra retries", () => {
	const yaml = readFileSync(CONFIG_PATH, "utf8");
	const { body } = parseModelList(yaml);
	for (const forbidden of ["fallbacks", "context_window_fallbacks", "cache_responses", "num_retries", "max_retries", "rpm", "tpm"]) {
		assert.equal(body.includes(forbidden), false, `config.yaml must not set ${forbidden}`);
		assert.equal(new RegExp(`^\\s*${forbidden}\\s*:`, "m").test(yaml), false, `config.yaml must not set ${forbidden}`);
	}
	assert.equal(/router_settings\s*:/.test(yaml), false);
	assert.equal(/^\s*cache\s*:/m.test(yaml), false);
});

// --- 5. unknown or unsupported pricing is rejected ------------------------

test("a model without a cost is rejected, not registered at zero", () => {
	const deployment = { ...DEPLOYMENTS[0]!, id: "anthropic/claude-mystery-9" } as unknown as Deployment;
	delete (deployment as { cost?: unknown }).cost;
	assert.throws(() => buildModel(deployment), /no cost/);
});

test("negative, non-finite or non-numeric rates are rejected", () => {
	const base = DEPLOYMENTS[0]!;
	for (const cost of [
		{ ...base.cost, input: -1 },
		{ ...base.cost, output: Number.NaN },
		{ ...base.cost, cacheRead: Number.POSITIVE_INFINITY },
		{ ...base.cost, cacheWrite: "1.25" as unknown as number },
	]) {
		assert.throws(() => buildModel({ ...base, cost } as Deployment), /finite, non-negative/);
	}
});

test("a model with no usable input price is rejected", () => {
	const base = DEPLOYMENTS[0]!;
	assert.throws(
		() => buildModel({ ...base, cost: { ...base.cost, input: 0, cacheRead: 0 } } as Deployment),
		/no usable input price/,
	);
});
test("an explicitly free model is accepted at zero cost", () => {
    const base = DEPLOYMENTS.find((model) => model.free === true);
    assert.ok(base, "free deployment must exist");
    const model = buildModel(base);
    assert.deepEqual(model.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
});

test("unsupported api names, empty ids, and malformed ids are rejected", () => {
	const base = DEPLOYMENTS[0]!;
	assert.throws(() => buildModel({ ...base, api: "openai-responses" } as unknown as Deployment), /unsupported api/);
	assert.throws(() => buildModel({ ...base, id: "claude-sonnet-4-6" } as Deployment), /must be/);
	assert.throws(() => buildModel({ ...base, id: "anthropic/" } as Deployment), /must be/);
	assert.throws(() => buildModel({ ...base, id: "/sonnet" } as Deployment), /must be/);
	assert.throws(() => buildModel({ ...base, contextWindow: 0 } as Deployment), /positive integer/);
	assert.throws(() => buildModel({ ...base, maxTokens: 1.5 } as Deployment), /positive integer/);
});

test("empty tier lists and malformed tiers are rejected", () => {
	const base = DEPLOYMENTS[3]!;
	assert.throws(() => buildModel({ ...base, cost: { ...base.cost, tiers: [] } } as Deployment), /non-empty/);
	assert.throws(
		() =>
			buildModel({
				...base,
				cost: { ...base.cost, tiers: [{ inputTokensAbove: 0, input: 4, output: 15, cacheRead: 0.2, cacheWrite: 5 }] },
			} as Deployment),
		/positive integer/,
	);
});

test("duplicate ids and an empty deployment list are rejected", () => {
	const base = DEPLOYMENTS[0]!;
	assert.throws(() => buildModels([base, base]), /duplicate model id/);
	assert.throws(() => buildModels([]), /no models to register/);
});

// --- 6. router unaffected without LiteLLM credentials --------------------

test("with no LiteLLM credential the litellm models are unavailable, so nothing is routed to them", () => {
	const config = buildProviderConfig();
	const env: Record<string, string | undefined> = {};
	assert.equal(availability(config, env), false);

	// With the key present the same models become available; the gate is the credential only.
	assert.equal(availability(config, { [API_KEY_ENV]: "sk-test" }), true);

	// The router's active refs are direct Anthropic refs, so an unavailable provider changes nothing.
	const policy = JSON.parse(readFileSync(join(HERE, "..", "..", "..", "router", "policy.json"), "utf8")) as {
		defaults: { offModel: string; utilityModel: string; tiers: Record<string, string[]> };
	};
	const refs = [policy.defaults.offModel, policy.defaults.utilityModel, ...Object.values(policy.defaults.tiers).flat()];
	for (const ref of refs) {
		assert.equal(ref.startsWith(`${PROVIDER_NAME}/`), false, `${ref} must not depend on the proxy in this stage`);
	}
});

/** First ref in the tier's preference list that Pi would report as available. */
function firstAvailable(refs: readonly string[], available: ReadonlySet<string>): string | undefined {
	return refs.find((ref) => available.has(ref));
}

test("every tier still resolves to its direct Anthropic ref whether or not the proxy is available", async () => {
	const { DEFAULT_POLICY, validatePolicy } = await import("../../router/policy.ts");
	assert.deepEqual(validatePolicy(DEFAULT_POLICY).errors, []);
	assert.notEqual(DEFAULT_POLICY.virtualModel.provider, PROVIDER_NAME);

	const proxyModels = DEPLOYMENTS.map((deployment) => `${PROVIDER_NAME}/${deployment.id}`);
	const direct = [
		DEFAULT_POLICY.defaults.offModel,
		DEFAULT_POLICY.defaults.utilityModel,
		...Object.values(DEFAULT_POLICY.defaults.tiers).flat(),
	];
	// No LITELLM_API_KEY: the proxy contributes nothing, exactly as Pi would report it.
	const withProxyOff = new Set(direct);
	// Key present: the proxy's models exist, but no tier ref points at them in this stage.
	const withProxyOn = new Set([...direct, ...proxyModels]);

	for (const [tier, refs] of Object.entries(DEFAULT_POLICY.defaults.tiers)) {
		assert.equal(firstAvailable(refs, withProxyOff), refs[0], `${tier} must not depend on the proxy`);
		assert.equal(firstAvailable(refs, withProxyOn), refs[0], `${tier} selection is unchanged by the proxy`);
	}
	assert.equal(firstAvailable(DEFAULT_POLICY.defaults.tiers.mid, withProxyOff), "anthropic/claude-sonnet-4-6");
});

// --- 7. the router was not touched ---------------------------------------

test("no router file mentions litellm, and the Stage 2 pricing surface is intact", () => {
	const names = readdirSync(ROUTER_DIR, { recursive: true }) as string[];
	const files = names.filter((name) => /\.(ts|json)$/.test(name));
	assert.ok(files.length >= 10, "expected the router sources and tests to be present");

	for (const name of files) {
		const text = readFileSync(join(ROUTER_DIR, name), "utf8");
		assert.equal(/litellm/i.test(text), false, `${name} should not reference the additive provider`);
	}

	const economics = readFileSync(join(ROUTER_DIR, "economics.ts"), "utf8");
	for (const symbol of ["export function compareSwitch", "export function assessCache", "function retentionOf"]) {
		assert.ok(economics.includes(symbol), `economics.ts should still contain ${symbol}`);
	}
});
