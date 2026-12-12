import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { shortHash, TraceWriter } from "../trace.ts";

function records(path: string): Record<string, unknown>[] {
	return readFileSync(path, "utf8")
		.split("\n")
		.filter((line) => line.trim().length > 0)
		.map((line) => JSON.parse(line) as Record<string, unknown>);
}

test("records are one JSON object per line with version, time, type, session", () => {
	const dir = mkdtempSync(join(tmpdir(), "router-trace-"));
	const writer = new TraceWriter(dir, "session-1", { maxFileBytes: 1_000_000, redact: true });
	assert.equal(writer.append("route_decision", { action: "switch", to: "local/big" }), true);
	assert.equal(writer.append("usage", { input: 10 }), true);
	const lines = records(writer.path);
	assert.equal(lines.length, 2);
	assert.equal(lines[0].v, 1);
	assert.equal(lines[0].type, "route_decision");
	assert.equal(lines[0].session, "session-1");
	assert.equal(lines[0].to, "local/big");
	assert.ok(typeof lines[0].ts === "string" && !Number.isNaN(Date.parse(lines[0].ts as string)));
});

test("the trace never contains message text unless the caller writes it", () => {
	const dir = mkdtempSync(join(tmpdir(), "router-trace-"));
	const writer = new TraceWriter(dir, "session-2", { maxFileBytes: 1_000_000, redact: true });
	const secret = "the user's private request text";
	writer.append("route_decision", { prefix: shortHash(secret), messageCount: 3 });
	const raw = readFileSync(writer.path, "utf8");
	assert.equal(raw.includes(secret), false);
	assert.ok(raw.includes(shortHash(secret)));
});

test("rotation starts a new file and loses nothing", () => {
	const dir = mkdtempSync(join(tmpdir(), "router-trace-"));
	const writer = new TraceWriter(dir, "session-3", { maxFileBytes: 300, redact: true });
	for (let i = 0; i < 8; i++) writer.append("route_decision", { i, padding: "x".repeat(40) });
	assert.ok(readdirSync(dir).length > 1);
	const all = readdirSync(dir).flatMap((name) => records(join(dir, name)));
	assert.equal(all.length, 8);
	assert.deepEqual(
		all.map((record) => record.i).sort((a, b) => Number(a) - Number(b)),
		[0, 1, 2, 3, 4, 5, 6, 7],
	);
});
