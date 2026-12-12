import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_POLICY } from "../policy.ts";
import { analyzeMessages, evaluateRules, matchesKeyword, type Signals } from "../rules.ts";
import { initialState } from "../state.ts";

const policy = DEFAULT_POLICY;
const base: Signals = {
	reason: "user",
	lastUserText: "please improve this function",
	toolCallsSinceUser: 0,
	toolErrorsSinceUser: 0,
	editedThisTurn: false,
	contextTokens: 10_000,
};

test("tool follow-ups hold the model to keep the prefix cache", () => {
	const decision = evaluateRules({ ...base, reason: "continuation" }, policy, initialState());
	assert.equal(decision.action, "hold");
	assert.equal(decision.ruleId, "continuation-cache-hold");
});

test("a continuation after an edit holds the implementing model", () => {
	const decision = evaluateRules({ ...base, reason: "continuation", editedThisTurn: true }, policy, initialState());
	assert.equal(decision.action, "hold");
	assert.equal(decision.ruleId, "implementation-hold");
});

test("a retry under provider pressure escalates to strong", () => {
	const decision = evaluateRules(
		{ ...base, reason: "retry", failedError: "upstream overloaded_error", failedStopReason: "error" },
		policy,
		initialState(),
	);
	assert.equal(decision.action, "switch");
	assert.equal(decision.ruleId, "retry-provider-pressure");
	if (decision.action === "switch") assert.equal(decision.tier, "strong");
});

test("a retry after context overflow holds instead of paying a cache write", () => {
	const decision = evaluateRules(
		{ ...base, reason: "retry", failedError: "context length exceeded" },
		policy,
		initialState(),
	);
	assert.equal(decision.action, "hold");
	assert.equal(decision.ruleId, "retry-context-overflow");
});

test("repeated tool errors raise thinking level on the same model", () => {
	const decision = evaluateRules(
		{ ...base, reason: "continuation", toolErrorsSinceUser: 3, toolCallsSinceUser: 4 },
		policy,
		initialState(),
	);
	assert.equal(decision.action, "hold");
	assert.equal(decision.ruleId, "tool-error-escalation");
	if (decision.action === "hold") assert.equal(decision.thinkingLevel, "high");
});

test("a cheap keyword selects the cheap tier", () => {
	const decision = evaluateRules({ ...base, lastUserText: "rename this variable" }, policy, initialState());
	assert.equal(decision.action, "switch");
	if (decision.action === "switch") assert.equal(decision.tier, "cheap");
});

test("a strong keyword selects the strong tier", () => {
	const decision = evaluateRules({ ...base, lastUserText: "debug the race condition in the queue" }, policy, initialState());
	assert.equal(decision.action, "switch");
	if (decision.action === "switch") assert.equal(decision.tier, "strong");
});

test("a very short message holds rather than guessing", () => {
	const decision = evaluateRules({ ...base, lastUserText: "ok" }, policy, initialState());
	assert.equal(decision.action, "hold");
	assert.equal(decision.ruleId, "short-message-hold");
});

test("a neutral message asks the classifier", () => {
	const decision = evaluateRules({ ...base, lastUserText: "implement the new endpoint for invoices" }, policy, initialState());
	assert.equal(decision.action, "classifier");
});

test("keyword matching is word-prefix, not substring", () => {
	assert.equal(matchesKeyword("please rename it", ["rename"]), "rename");
	assert.equal(matchesKeyword("this is showing up", ["why"]), undefined);
	assert.equal(matchesKeyword("optimise the query", ["optimi"]), "optimi");
});

test("message analysis counts tool results and edits after the last user message", () => {
	const signals = analyzeMessages([
		{ role: "user", content: "do the thing" },
		{ role: "assistant", content: [{ type: "toolCall", name: "read" }] },
		{ role: "toolResult", toolName: "read", isError: false },
		{ role: "assistant", content: [{ type: "toolCall", name: "edit" }] },
		{ role: "toolResult", toolName: "edit", isError: false },
		{ role: "toolResult", toolName: "bash", isError: true },
	]);
	assert.equal(signals.lastUserText, "do the thing");
	assert.equal(signals.toolCallsSinceUser, 3);
	assert.equal(signals.toolErrorsSinceUser, 1);
	assert.equal(signals.editedThisTurn, true);
});

test("message analysis ignores a user message that follows tool activity", () => {
	const signals = analyzeMessages([
		{ role: "user", content: "first" },
		{ role: "toolResult", toolName: "bash", isError: true },
		{ role: "user", content: [{ type: "text", text: "second" }] },
	]);
	assert.equal(signals.lastUserText, "second");
	assert.equal(signals.toolCallsSinceUser, 0);
	assert.equal(signals.toolErrorsSinceUser, 0);
});
