/**
 * Append-only JSONL traces. One file per session, one JSON object per line.
 *
 * Nothing here guesses: a record is written from a decision the router actually made or a
 * usage number Pi actually reported. Message text is never written when `redact` is on
 * (the default); a short hash lets two traces be compared without exposing content.
 *
 * Appends are synchronous (`appendFileSync`) so a crash after a routing decision still
 * leaves the decision on disk before the request runs.
 */

import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

export const TRACE_VERSION = 1;

export function shortHash(value: string, length = 12): string {
	return createHash("sha256").update(value).digest("hex").slice(0, length);
}

export interface TraceOptions {
	maxFileBytes: number;
	redact: boolean;
}

export interface TraceRecord {
	[key: string]: unknown;
}

export class TraceWriter {
	readonly dir: string;
	readonly sessionId: string;
	/** Every file this writer created, oldest first. */
	readonly files: string[] = [];
	readonly options: TraceOptions;
	private current: string;
	private bytes = 0;
	lastError?: string;

	constructor(dir: string, sessionId: string, options: TraceOptions) {
		this.dir = dir;
		this.sessionId = sessionId;
		this.options = options;
		this.current = this.fileFor(0);
		try {
			mkdirSync(dir, { recursive: true });
			if (existsSync(this.current)) this.bytes = statSync(this.current).size;
			this.files.push(this.current);
		} catch (error) {
			this.lastError = error instanceof Error ? error.message : String(error);
		}
	}

	get path(): string {
		return this.current;
	}

	private fileFor(index: number): string {
		const suffix = index === 0 ? "" : `.${index}`;
		return join(this.dir, `${this.sessionId || "ephemeral"}${suffix}.jsonl`);
	}

	/** Returns false when the record could not be written; the reason stays in `lastError`. */
	append(type: string, data: TraceRecord): boolean {
		const line = JSON.stringify({
			v: TRACE_VERSION,
			ts: new Date().toISOString(),
			type,
			session: this.sessionId,
			...data,
		});
		try {
			if (this.bytes > 0 && this.bytes + line.length + 1 > this.options.maxFileBytes) {
				const next = this.fileFor(this.files.length);
				if (existsSync(this.current)) {
					try {
						renameSync(this.current, `${this.current}.${Date.now()}`);
					} catch {
						// Another process reading the file on Windows can block the rename; keep appending.
					}
				}
				this.current = next;
				this.bytes = 0;
				this.files.push(next);
			}
			appendFileSync(this.current, `${line}\n`, "utf8");
			this.bytes += Buffer.byteLength(line) + 1;
			return true;
		} catch (error) {
			this.lastError = error instanceof Error ? error.message : String(error);
			return false;
		}
	}
}
