import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { DEFAULT_POLICY, loadPolicy, refOf, tierOfRef, validatePolicy } from "../policy.ts";

test("the built-in policy validates", () => {
	const result = validatePolicy(DEFAULT_POLICY);
	assert.deepEqual(result.errors, []);
});

test("a partial policy merges over the defaults and arrays replace", () => {
	const dir = mkdtempSync(join(tmpdir(), "router-policy-"));
	const path = join(dir, "policy.json");
	writeFileSync(
		path,
		JSON.stringify({
			defaults: { tiers: { cheap: ["local/tiny"], mid: ["local/mid"], strong: ["local/big"] } },
			economics: { minExpectedSavingUsd: 1 },
		}),
	);
	const loaded = loadPolicy("unused", { env: { PI_ROUTER_POLICY: path } });
	assert.deepEqual(loaded.errors, []);
	assert.equal(loaded.source, path);
	assert.deepEqual(loaded.policy.defaults.tiers.cheap, ["local/tiny"]);
	assert.equal(loaded.policy.economics.minExpectedSavingUsd, 1);
	// Untouched values come from the defaults.
	assert.equal(loaded.policy.rules.minClassifierChars, DEFAULT_POLICY.rules.minClassifierChars);
	assert.equal(loaded.policy.virtualModel.id, DEFAULT_POLICY.virtualModel.id);
});

test("an invalid policy is rejected loudly and the defaults are used", () => {
	const dir = mkdtempSync(join(tmpdir(), "router-policy-"));
	const path = join(dir, "policy.json");
	writeFileSync(path, JSON.stringify({ defaults: { offModel: "not-a-ref" } }));
	const loaded = loadPolicy("unused", { env: { PI_ROUTER_POLICY: path } });
	assert.ok(loaded.errors.length > 0);
	assert.match(loaded.errors[0], /offModel/);
	assert.equal(loaded.policy, DEFAULT_POLICY);
	assert.match(loaded.source, /rejected/);
});

test("malformed JSON is reported, not thrown", () => {
	const dir = mkdtempSync(join(tmpdir(), "router-policy-"));
	const path = join(dir, "policy.json");
	writeFileSync(path, "{ this is not json");
	const loaded = loadPolicy("unused", { env: { PI_ROUTER_POLICY: path } });
	assert.equal(loaded.errors.length, 1);
	assert.match(loaded.errors[0], /could not be read as JSON/);
	assert.equal(loaded.policy, DEFAULT_POLICY);
});

test("model refs map back to tiers", () => {
	assert.equal(tierOfRef(DEFAULT_POLICY, "anthropic/claude-haiku-4-5"), "cheap");
	assert.equal(tierOfRef(DEFAULT_POLICY, "anthropic/claude-sonnet-4-6"), "mid");
	assert.equal(tierOfRef(DEFAULT_POLICY, "anthropic/claude-sonnet-4-5"), "mid");
	assert.equal(tierOfRef(DEFAULT_POLICY, "anthropic/claude-opus-4-7"), "strong");
	assert.equal(tierOfRef(DEFAULT_POLICY, "other/model"), undefined);
	assert.equal(refOf({ provider: "local", id: "model" }), "local/model");
});

test("the project policy in .pi/router validates and is the file that loads", () => {
	// Guards against the shipped policy drifting from the schema (it once carried a
	// break-even field the gate no longer reads).
	const cwd = fileURLToPath(new URL("../../../..", import.meta.url));
	const loaded = loadPolicy(cwd, { env: {} });
	assert.deepEqual(loaded.errors, []);
	assert.match(loaded.source, /\.pi[\\/]router[\\/]policy\.json$/);
	assert.equal(loaded.policy.virtualModel.provider, "router");
	assert.deepEqual(loaded.policy.defaults.tiers.strong, ["google/gemini-2.5-pro"]);
	assert.equal(loaded.policy.economics.assumePrefixCacheMissOnSwitch, true);
});
