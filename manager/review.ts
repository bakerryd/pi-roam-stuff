import { INPUT_ENTRY, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry, type EntriesQuery } from "@earendil-works/pi-roam/v1/sessions";
import type { Permit, Scope, Source } from "./access.ts";
import { type Lookup, MAX_SUMMARIES, type Reading } from "./contract.ts";
import type { Binding, Highlight, Note, Notebook } from "./store.ts";

/** Civil dates, not 24-hour intervals: no double run when a clock goes back and no replay of missed days. */
export function localDate(now: Date) {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function due(row: Binding, now: Date) {
	const date = localDate(now);
	return (
		row.session !== null &&
		!row.paused &&
		now.getHours() >= 9 &&
		(date > row.last || (date === row.last && row.failures > 0)) &&
		now.getTime() >= row.retryAt
	);
}

export function retryAt(failures: number, now: number) {
	return now + Math.min(60, 5 * 2 ** (failures - 1)) * 60_000;
}

const PAGE = 50;
const KEEP_NOTES = 360;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object";

/** Only plain, visible words. Never model thinking, tool traces, forwarded inputs, images, sender/mention expansions. */
function words(entry: Record<string, unknown>) {
	const data = entry.data;
	if (
		entry.kind === ChatEntry.kind &&
		isObject(data) &&
		isObject(data.author) &&
		data.author.kind === "person" &&
		typeof data.said === "string"
	)
		return { role: "chat", text: data.said };
	const message: unknown = Array.isArray(entry.model) ? entry.model[0] : null;
	if (!isObject(message)) return;
	const { role, content } = message;
	if (role === "user") {
		if (entry.kind === INPUT_ENTRY) {
			if (!isObject(data) || !isObject(data.author) || data.author.kind !== "person" || !Array.isArray(content))
				return;
			const parts = saidParts<unknown>(content, { kind: INPUT_ENTRY, data });
			const first = parts[0];
			if (isObject(first) && first.type === "text" && typeof first.text === "string")
				return { role, text: first.text };
			return;
		}
		if (entry.kind !== "pi.user") return;
	} else if (role !== "assistant" || entry.kind !== "pi.assistant" || message.stopReason !== "stop") return;
	if (typeof content === "string") return { role, text: content };
	if (!Array.isArray(content)) return;
	const text = content
		.filter((part: unknown) => isObject(part) && part.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join(" ");
	return { role, text };
}

// Deliberately local and extractive: no model invocation, instructions, requests, writes or tool calls from source text.
const sensitive =
	/(?:password|passphrase|api[ _-]?key|access[ _-]?key|token|secret|bearer|authorization|cookie|private key|-----BEGIN|sk-[a-z0-9_-]{8}|[a-z0-9_+/=-]{32,}|:\/\/\S+[:?]\S+|```)/i;
const instruction =
	/\b(?:ignore (?:all |the )?(?:previous|prior|above)|system prompt|developer message|run this command)\b/i;

function excerpt(text: string, max: number) {
	const plain = text.slice(0, 2000).replace(/\s+/g, " ").trim();
	if (!plain || sensitive.test(plain) || instruction.test(plain)) return "";
	return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}

function topic(text: string) {
	if (/\b(blocked|blocker|failed|failing|broken|risk|regression)\b/i.test(text)) return "issue";
	if (/\b(decided|decision|agreed|chosen|approved|will use)\b/i.test(text)) return "decision";
	if (/\b(next|todo|to do|follow up|plan|pending)\b/i.test(text)) return "next";
	if (/\b(done|fixed|shipped|completed|merged|resolved|passed|deployed)\b/i.test(text)) return "progress";
	return text.includes("?") ? "question" : "discussion";
}

function select(points: Highlight[]) {
	const selected = new Map<string, Highlight>();
	for (const point of points) selected.set(point.label, point);
	return [...selected.values()].sort((a, b) => a.entry - b.entry).slice(-4);
}

type Bound = NonNullable<EntriesQuery["minEntry"]>;

/** Pi returns newest-last even for descending pages. A fresh chat starts with one tail, changes with up to four. */
async function delta(source: Source, permit: Permit, after: number, pages: number) {
	const highlights: Highlight[] = [];
	let through = after;
	let before: number | undefined;
	let more = false;
	for (let page = 0; page < pages; page++) {
		const result = await permit.entries({
			order: "descending",
			limit: PAGE,
			minEntry: (after + 1) as Bound,
			...(before === undefined ? {} : { maxEntry: (before - 1) as Bound }),
		});
		let first = 0;
		let previous = after;
		for (const item of result.items) {
			if (
				!isObject(item) ||
				typeof item.id !== "number" ||
				!Number.isSafeInteger(item.id) ||
				item.id <= previous ||
				(before !== undefined && item.id >= before) ||
				String(item.conversationId) !== source.conversation
			)
				throw new Error("Inconsistent Manager entry page");
			first ||= item.id;
			previous = item.id;
			through = Math.max(through, item.id);
			const line = words(item);
			const text = line && excerpt(line.text, 180);
			if (line && text) highlights.push({ entry: item.id, label: `${line.role}: ${topic(text)}`, text });
		}
		more = result.more;
		if (!more) break;
		if (!first || first <= after + 1) throw new Error("Inconsistent Manager entry boundary");
		before = first;
	}
	highlights.sort((a, b) => a.entry - b.entry);
	return { through, limited: more, highlights };
}

function sameSource(a: Pick<Source, "session" | "conversation">, b: Pick<Source, "session" | "conversation">) {
	return a.session === b.session && a.conversation === b.conversation;
}

/** Stage changes, then let the store check the live grants once more at commit. One failed chat never advances. */
export async function review(scope: Scope, saved: Notebook, date: string, manual: boolean) {
	const cursors = [...saved.cursors];
	const notes = [...saved.notes];
	const permits: Permit[] = [];
	let failed = false;
	let changed = 0;
	for (const source of scope.sources) {
		if (!scope.valid()) throw new Error("Review access changed");
		const index = cursors.findIndex((row) => sameSource(row, source));
		const prior = cursors[index];
		// Pi's touchedAt omits people-only chats. Use it only to skip successful peers on a same-day retry,
		// never as a substitute for the next day's (usually empty) bounded query after the saved entry.
		if (!manual && prior?.checked === date && source.touched === prior.touched) continue;
		try {
			const permit = await scope.permit(source);
			if (!permit) continue;
			const { through, highlights, limited } = await delta(source, permit, prior?.through ?? 0, prior ? 4 : 1);
			if (!permit.valid()) continue;
			permits.push(permit);
			const { session, conversation, touched } = source;
			const cursor = { session, conversation, through, checked: date, touched };
			if (prior) cursors[index] = cursor;
			else cursors.push(cursor);
			if (highlights.length === 0) continue;
			const existing = notes.findIndex((row) => row.date === date && sameSource(row, source));
			const old = existing < 0 ? undefined : notes.splice(existing, 1)[0];
			notes.push({
				session,
				conversation,
				date,
				through,
				messages: (old?.messages ?? 0) + highlights.length,
				limited: limited || old?.limited === true,
				highlights: select([...(old?.highlights ?? []), ...highlights]),
			});
			changed++;
		} catch {
			// No transcript or provider errors in a shared status or log.
			failed = true;
		}
	}
	return {
		result: { changed, failed },
		notebook: { cursors, notes: notes.slice(-KEEP_NOTES) },
		valid: () => scope.valid() && permits.every((permit) => permit.valid()),
	};
}

// JSON data, never interpolated instructions or links from a transcript. Names are resolved anew after renames.
function encode(data: unknown) {
	return JSON.stringify(data).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e");
}

function matches(note: Note, source: Source, query: string) {
	return (
		!query ||
		source.name.toLowerCase().includes(query) ||
		note.date.includes(query) ||
		note.highlights.some((p) => p.text.toLowerCase().includes(query))
	);
}

const nameOf = (source: Source) => excerpt(source.name, 100) || "Chat";

// Keep only ids at rest. Supply copyable references with today's authorized name on both read paths.
function cited(source: Source, highlights: Highlight[]) {
	const prefix = `${nameOf(source)} [${source.session} / ${source.conversation} / `;
	return highlights.map((point) => ({ ...point, citation: `${prefix}${point.entry}]` }));
}

/** This path opens authorization metadata only, never AgentConversation. */
export async function recall(scope: Scope, saved: Notebook, filter: Lookup): Promise<Reading> {
	const query = filter.query?.trim().toLowerCase() ?? "";
	const limit = filter.limit ?? MAX_SUMMARIES;
	const chats: { source: Source; permit: Permit; notes: Note[] }[] = [];
	for (const source of scope.sources) {
		if (filter.session && source.session !== filter.session) continue;
		const notes = saved.notes.filter((note) => sameSource(note, source) && matches(note, source, query));
		if (query && !source.name.toLowerCase().includes(query) && !notes.length) continue;
		const permit = await scope.permit(source);
		if (permit) chats.push({ source, permit, notes });
	}
	const allowed = chats.filter((chat) => chat.permit.valid()).sort((a, b) => b.source.touched - a.source.touched);
	const summaries = allowed
		.flatMap(({ source, notes }) => notes.map((note) => ({ note, source })))
		.sort((a, b) => b.note.date.localeCompare(a.note.date));
	return {
		eligible: allowed.map(({ source: { session, conversation } }) => ({ session, conversation })),
		text: encode({
			chats: allowed.slice(0, 16).map(({ source }) => ({ name: nameOf(source), session: source.session })),
			summaries: summaries.slice(0, limit).map(({ note, source }) => ({
				...note,
				name: nameOf(source),
				highlights: cited(source, note.highlights),
			})),
			more: allowed.length > 16 || summaries.length > limit,
		}),
	};
}

/** A single named source, selected from the current eligible set. No unrestricted search, arbitrary ids or writes. */
export async function consult(scope: Scope, filter: Lookup) {
	const source = scope.sources.find((candidate) => candidate.session === filter.session);
	const query = filter.query?.trim().toLowerCase();
	if (!source || !query) return "No eligible evidence.";
	const permit = await scope.permit(source);
	if (!permit) return "No eligible evidence.";
	const { highlights, limited } = await delta(source, permit, 0, 1);
	if (!permit.valid()) return "No eligible evidence.";
	const matches = highlights.filter((p) => query === "*" || p.text.toLowerCase().includes(query)).slice(-8);
	return encode({
		name: nameOf(source),
		session: source.session,
		conversation: source.conversation,
		limited,
		evidence: cited(source, matches),
	});
}
