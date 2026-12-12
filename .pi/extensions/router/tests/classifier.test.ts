import assert from "node:assert/strict";
import { test } from "node:test";

import { classifyTier, type ClassifierRegistry } from "../classifier.ts";
import { DEFAULT_POLICY } from "../policy.ts";

const policy = DEFAULT_POLICY;

function registry(answer: unknown, stopReason = "stop"): ClassifierRegistry {
	return {
		findOfType: () => ({ provider: "typesafe", id: "jev-latest" }),
		classify: async () => ({ stopReason, answers: { complexity: answer }, usage: { input: 5, output: 1 } }),
	};
}

test("a confident 'complex' answer selects strong", async () => {
	const outcome = await classifyTier(
		registry({ type: "choice", probabilities: { standard: 0.2, complex: 0.8 } }),
		policy,
		"implement a new scheduler",
		undefined,
	);
	assert.ok(outcome);
	assert.equal(outcome?.tier, "strong");
	assert.equal(outcome?.confidence, 0.8);
	assert.equal(outcome?.model, "typesafe/jev-latest");
});

test("a confident 'standard' answer selects mid", async () => {
	const outcome = await classifyTier(
		registry({ type: "choice", probabilities: { standard: 0.9, complex: 0.1 } }),
		policy,
		"add a test",
		undefined,
	);
	assert.equal(outcome?.tier, "mid");
});

test("low confidence returns no opinion so the fallback decides", async () => {
	const outcome = await classifyTier(
		registry({ type: "choice", probabilities: { standard: 0.55, complex: 0.45 } }),
		policy,
		"add a test",
		undefined,
	);
	assert.equal(outcome, undefined);
});

test("a failed classifier returns no opinion", async () => {
	const outcome = await classifyTier(
		registry({ type: "choice", probabilities: { standard: 0.1, complex: 0.9 } }, "error"),
		policy,
		"anything",
		undefined,
	);
	assert.equal(outcome, undefined);
});

test("a throwing classifier registry returns no opinion instead of failing the request", async () => {
	const throwing: ClassifierRegistry = {
		findOfType: () => {
			throw new Error("no classifier");
		},
		classify: async () => {
			throw new Error("unreachable");
		},
	};
	assert.equal(await classifyTier(throwing, policy, "anything", undefined), undefined);
});

test("an absent classifier returns no opinion", async () => {
	assert.equal(await classifyTier(undefined, policy, "anything", undefined), undefined);
	assert.equal(await classifyTier({ findOfType: () => undefined }, policy, "anything", undefined), undefined);
});

test("a disabled classifier is never called", async () => {
	let called = false;
	const spy: ClassifierRegistry = {
		findOfType: () => ({}),
		classify: async () => {
			called = true;
			return {};
		},
	};
	const outcome = await classifyTier(spy, { ...policy, classifier: { ...policy.classifier, enabled: false } }, "x", undefined);
	assert.equal(outcome, undefined);
	assert.equal(called, false);
});
