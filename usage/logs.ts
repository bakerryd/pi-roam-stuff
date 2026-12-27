// Tokens and cost per model for the last 30 days, from what Pi, pi, Claude Code and Codex keep on this machine.
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Row } from "./contract.ts";

const DAYS = 30;
const HOME = homedir();

// biome-ignore lint/suspicious/noExplicitAny: other programs' files, read field by field.
type Json = any;

type Call = Omit<Row, "day" | "calls"> & { at: number };

async function files(root: string, end: string, since: number): Promise<string[]> {
	const names = await readdir(root, { recursive: true }).catch(() => [] as string[]);
	const found: string[] = [];
	for (const name of names) {
		if (!name.endsWith(end)) continue;
		const path = join(root, name);
		// A SQLite file's newest writes may be in its -wal file only.
		const changed = await Promise.all(
			[path, `${path}-wal`].map((one) =>
				stat(one).then(
					(s) => s.mtimeMs,
					() => 0,
				),
			),
		);
		if (Math.max(...changed) >= since) found.push(path);
	}
	return found;
}

async function lines(path: string, has: RegExp, each: (line: Json) => void): Promise<void> {
	for (const text of (await readFile(path, "utf8")).split("\n")) {
		if (!has.test(text)) continue;
		try {
			each(JSON.parse(text));
		} catch {
			// A line still being written.
		}
	}
}

const piCall = (app: string, message: Json, at: number): Call => ({
	at,
	app,
	model: `${message.provider}/${message.model}`,
	input: message.usage.input ?? 0,
	output: message.usage.output ?? 0,
	cacheRead: message.usage.cacheRead ?? 0,
	cacheWrite: message.usage.cacheWrite ?? 0,
	cost: message.usage.cost?.total ?? -1,
});

/** Pi's own sessions: every Pi of this machine, its workers' stores, read only. */
async function piRoam(calls: Map<string, Call>, since: number): Promise<void> {
	const data =
		process.platform === "darwin" ? join(HOME, "Library/Application Support/Pi") : join(HOME, ".local/share/pi");
	for (const path of await files(join(data, "pis"), "store.sqlite", since)) {
		if (!path.includes("/workers/")) continue;
		try {
			const store = new DatabaseSync(path, { readOnly: true });
			try {
				const entries = store.prepare(
					`select record from "pi.harness.durable:entries" where record like '%"usage"%'`,
				);
				for (const { record } of entries.all()) {
					for (const message of JSON.parse(record as string).model ?? []) {
						if (message.role !== "assistant" || !message.usage || message.timestamp < since) continue;
						calls.set(
							message.responseId ?? `${path}:${message.timestamp}`,
							piCall("Pi Roam", message, message.timestamp),
						);
					}
				}
			} finally {
				store.close();
			}
		} catch {
			// A store busy or of another layout: the others still count.
		}
	}
}

async function piTerminal(calls: Map<string, Call>, since: number): Promise<void> {
	for (const path of await files(join(HOME, ".pi/agent/sessions"), ".jsonl", since)) {
		await lines(path, /"usage"/, (line) => {
			const message = line.message;
			const at = Date.parse(line.timestamp);
			if (message?.role !== "assistant" || !message.usage || !(at >= since)) return;
			calls.set(message.responseId ?? `${path}:${line.id}`, piCall("pi (terminal)", message, at));
		});
	}
}

async function claudeCode(calls: Map<string, Call>, since: number): Promise<void> {
	for (const path of await files(join(HOME, ".claude/projects"), ".jsonl", since)) {
		await lines(path, /"usage"/, (line) => {
			const usage = line.message?.usage;
			const at = Date.parse(line.timestamp);
			if (line.type !== "assistant" || !usage || !(at >= since) || line.message.model === "<synthetic>") return;
			// One answer is written once per content block, all with its usage: kept once by its id.
			calls.set(line.message.id, {
				at,
				app: "Claude Code",
				model: line.message.model,
				input: usage.input_tokens ?? 0,
				output: usage.output_tokens ?? 0,
				cacheRead: usage.cache_read_input_tokens ?? 0,
				cacheWrite: usage.cache_creation_input_tokens ?? 0,
				cost: -1,
			});
		});
	}
}

async function codexCli(calls: Map<string, Call>, since: number): Promise<void> {
	const home = process.env.CODEX_HOME ?? join(HOME, ".codex");
	for (const path of await files(join(home, "sessions"), ".jsonl", since)) {
		let model = "unknown";
		let total = -1;
		await lines(path, /"turn_context"|"token_count"/, (line) => {
			if (line.type === "turn_context") model = line.payload.model ?? model;
			const info = line.payload?.type === "token_count" ? line.payload.info : undefined;
			const at = Date.parse(line.timestamp);
			if (!info?.last_token_usage || info.total_token_usage.total_tokens === total) return;
			total = info.total_token_usage.total_tokens;
			if (!(at >= since)) return;
			const last = info.last_token_usage;
			calls.set(`${path}:${total}`, {
				at,
				app: "Codex",
				model,
				input: last.input_tokens - (last.cached_input_tokens ?? 0),
				output: last.output_tokens,
				cacheRead: last.cached_input_tokens ?? 0,
				cacheWrite: 0,
				cost: -1,
			});
		});
	}
}

/** `at`'s day in local time, `YYYY-MM-DD`. */
export const dayOf = (at: number): string => new Date(at).toLocaleDateString("sv-SE");

export async function rows(now = Date.now()): Promise<Row[]> {
	const start = new Date(now);
	start.setHours(0, 0, 0, 0);
	start.setDate(start.getDate() - (DAYS - 1));
	const since = start.getTime();
	const calls = new Map<string, Call>();
	await Promise.all([piRoam, piTerminal, claudeCode, codexCli].map((read) => read(calls, since).catch(() => {})));

	const sums = new Map<string, Row>();
	for (const { at, ...call } of calls.values()) {
		const day = dayOf(at);
		const key = `${day} ${call.app} ${call.model}`;
		const sum = sums.get(key);
		if (!sum) sums.set(key, { day, calls: 1, ...call });
		else {
			sum.calls += 1;
			sum.input += call.input;
			sum.output += call.output;
			sum.cacheRead += call.cacheRead;
			sum.cacheWrite += call.cacheWrite;
			if (call.cost >= 0) sum.cost = Math.max(sum.cost, 0) + call.cost;
		}
	}
	return [...sums.values()];
}
