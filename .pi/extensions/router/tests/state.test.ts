import assert from "node:assert/strict";
import { test } from "node:test";

import { initialState, normalizeState, sameState } from "../state.ts";

test("a missing state becomes the initial state", () => {
	assert.deepEqual(normalizeState(undefined), initialState());
	assert.deepEqual(normalizeState(null), initialState());
	assert.deepEqual(normalizeState("junk"), initialState());
});

test("valid fields survive and invalid fields fall back", () => {
	const state = normalizeState({
		tier: "strong",
		phase: "build",
		thinkingLevel: "high",
		model: "local/big",
		lastPhysical: "local/big",
		switchesThisTurn: 1,
		switchesThisSession: 2,
		turnsObserved: 3,
		spendUsd: 0.25,
		calls: 4,
		lastDecision: { ts: "t", reason: "user", engine: "rules", ruleId: "r", action: "switch", to: "local/big", savedUsd: 0.01 },
	});
	assert.equal(state.tier, "strong");
	assert.equal(state.phase, "build");
	assert.equal(state.model, "local/big");
	assert.equal(state.spendUsd, 0.25);
	assert.equal(state.lastDecision?.ruleId, "r");

	const broken = normalizeState({ tier: "enormous", phase: "dance", thinkingLevel: 7, spendUsd: -3, calls: "many" });
	assert.equal(broken.tier, null);
	assert.equal(broken.phase, "plan");
	assert.equal(broken.thinkingLevel, "medium");
	assert.equal(broken.spendUsd, 0);
	assert.equal(broken.calls, 0);
});

test("state equality is by serialized value, so unchanged state is not re-appended", () => {
	const a = initialState();
	assert.equal(sameState(a, structuredClone(a)), true);
	assert.equal(sameState(a, { ...a, switchesThisTurn: 1 }), false);
	assert.equal(sameState(a, undefined), false);
});
