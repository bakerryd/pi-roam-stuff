// What differs between two texts, as few and as small changes as it is worth finding: a live text merges small changes
// with what others type beside them, and what is anchored in it (a comment) stays where a change doesn't touch it.
// Myers' algorithm by characters, by lines first in a long text; texts with little in common are one change.

/** A change of a text: `insert` in place of what stands from `from` to `to`. */
export type Change = { readonly from: number; readonly to: number; readonly insert: string };

/** The longest stretch compared character by character; a longer one is by lines first. */
const CHARS_MAX = 4_000;

/** The most differences looked for: past them, the stretches have too little in common. */
const DIFFERENCES_MAX = 400;

/** An equal stretch shorter than this between two changes joins them: no reader's eye, nor a comment, rests on it. */
const JOINED_BELOW = 3;

/** The changes that make `a` into `b`, in order. */
export function changesBetween(a: string, b: string): Change[] {
	return whole(joined(between(a, b, 0), a), a);
}

function between(a: string, b: string, offset: number): Change[] {
	let start = 0;
	const least = Math.min(a.length, b.length);
	while (start < least && a.charCodeAt(start) === b.charCodeAt(start)) start++;
	let end = 0;
	while (end < least - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
	const from = a.slice(start, a.length - end);
	const to = b.slice(start, b.length - end);
	if (from === "" && to === "") return [];
	const all = [{ from: offset + start, to: offset + start + from.length, insert: to }];
	if (from === "" || to === "") return all;
	const byChar = from.length + to.length <= CHARS_MAX;
	const parts = byChar ? ([from.split(""), to.split("")] as const) : ([linesOf(from), linesOf(to)] as const);
	const runs = differences(parts[0], parts[1]);
	if (runs === undefined) return all;
	const changes: Change[] = [];
	const startOf = (list: readonly string[], index: number) =>
		byChar ? index : list.slice(0, index).reduce((sum, line) => sum + line.length, 0);
	for (const run of runs) {
		const at = offset + start + startOf(parts[0], run.aFrom);
		const removed = parts[0].slice(run.aFrom, run.aTo).join("");
		const added = parts[1].slice(run.bFrom, run.bTo).join("");
		if (byChar || removed === "" || added === "") changes.push({ from: at, to: at + removed.length, insert: added });
		else if (removed.length + added.length <= CHARS_MAX) changes.push(...between(removed, added, at));
		else changes.push({ from: at, to: at + removed.length, insert: added });
	}
	return changes;
}

const linesOf = (text: string) => text.split(/(?<=\n)/);

/** A text's words: a run of letters and digits, or one sign; of a script without spaces, one character. */
const wordsOf = (text: string): readonly string[] =>
	text.match(
		/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]|(?:(?![\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff])[\p{L}\p{N}_])+|[^\p{L}\p{N}_]/gu,
	) ?? [];

/**
 * The changes that make `a` into `b` by its lines, then by its words: what someone did to it, not which characters
 * happen to be alike. For placing another change in what they made of it (`rebased`).
 */
export function wordChangesBetween(a: string, b: string): Change[] {
	const lines = parted(a, b, 0, linesOf);
	const words = lines.flatMap(({ from, to, insert }) => parted(a.slice(from, to), insert, from, wordsOf));
	return whole(
		words.map((change) => trimmed(change, a)),
		a,
	);
}

/** The changes that make `a`, at `offset`, into `b`, each of whole `parts`. */
function parted(a: string, b: string, offset: number, parts: (text: string) => readonly string[]): Change[] {
	const was = parts(a);
	const is = parts(b);
	const runs = differences(was, is);
	if (runs === undefined) return [{ from: offset, to: offset + a.length, insert: b }];
	let at = offset;
	let index = 0;
	const upTo = (end: number) => {
		while (index < end) at += was[index++]!.length;
		return at;
	};
	return runs.map(({ aFrom, aTo, bFrom, bTo }) => ({
		from: upTo(aFrom),
		to: upTo(aTo),
		insert: is.slice(bFrom, bTo).join(""),
	}));
}

/** `change` of `text` without what it leaves as it is at its ends. */
function trimmed({ from, to, insert }: Change, text: string): Change {
	let start = 0;
	const least = Math.min(to - from, insert.length);
	while (start < least && text[from + start] === insert[start]) start++;
	let end = 0;
	while (end < least - start && text[to - 1 - end] === insert[insert.length - 1 - end]) end++;
	return { from: from + start, to: to - end, insert: insert.slice(start, insert.length - end) };
}

/** Where two lists differ: `a`'s stretch from `aFrom` to `aTo` is `b`'s from `bFrom` to `bTo`. */
export type Run = { readonly aFrom: number; readonly aTo: number; readonly bFrom: number; readonly bTo: number };

/** The runs where `a` and `b` differ, `undefined` past `DIFFERENCES_MAX` differences. Cost: O((n + m) · d). */
export function differences(a: readonly string[], b: readonly string[]): Run[] | undefined {
	const max = Math.min(DIFFERENCES_MAX, a.length + b.length);
	const middle = max + 1;
	const furthest = new Int32Array(2 * max + 3);
	const trace: Int32Array[] = [];
	for (let d = 0; d <= max; d++) {
		trace.push(furthest.slice());
		for (let k = -d; k <= d; k += 2) {
			const down = k === -d || (k !== d && furthest[middle + k - 1]! < furthest[middle + k + 1]!);
			let x = down ? furthest[middle + k + 1]! : furthest[middle + k - 1]! + 1;
			let y = x - k;
			while (x < a.length && y < b.length && a[x] === b[y]) {
				x++;
				y++;
			}
			furthest[middle + k] = x;
			if (x >= a.length && y >= b.length) return backtracked(trace, d, a.length, b.length, middle);
		}
	}
	return undefined;
}

/** The runs of the path that reached the end at `d` differences, from what each step before had reached. */
function backtracked(trace: readonly Int32Array[], d: number, aLength: number, bLength: number, middle: number): Run[] {
	const runs: Run[] = [];
	let x = aLength;
	let y = bLength;
	for (let step = d; step > 0; step--) {
		const reached = trace[step]!;
		const k = x - y;
		const down = k === -step || (k !== step && reached[middle + k - 1]! < reached[middle + k + 1]!);
		const before = down ? k + 1 : k - 1;
		const fromX = reached[middle + before]!;
		const fromY = fromX - before;
		const run = down
			? { aFrom: fromX, aTo: fromX, bFrom: fromY, bTo: fromY + 1 }
			: { aFrom: fromX, aTo: fromX + 1, bFrom: fromY, bTo: fromY };
		const next = runs.at(-1);
		// Runs are met from the end: one touching the one after it is one with it.
		if (next !== undefined && next.aFrom === run.aTo && next.bFrom === run.bTo)
			runs[runs.length - 1] = { aFrom: run.aFrom, aTo: next.aTo, bFrom: run.bFrom, bTo: next.bTo };
		else runs.push(run);
		x = fromX;
		y = fromY;
	}
	return runs.reverse();
}

/** `changes` of `text`, those of one line with less than `JOINED_BELOW` characters between them as one. */
function joined(changes: readonly Change[], text: string): Change[] {
	const out: Change[] = [];
	for (const change of changes) {
		const last = out.at(-1);
		const between = last === undefined ? "" : text.slice(last.to, change.from);
		if (last === undefined || between.length >= JOINED_BELOW || between.includes("\n")) {
			out.push(change);
			continue;
		}
		const insert = last.insert + between + change.insert;
		out[out.length - 1] = { from: last.from, to: change.to, insert };
	}
	return out;
}

const isLow = (code: number) => code >= 0xdc00 && code <= 0xdfff;
const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;

/** `changes` of `text` cut nowhere between the halves of a surrogate pair. */
function whole(changes: readonly Change[], text: string): Change[] {
	return changes.map(({ from, to, insert }) => {
		let start = from;
		let end = to;
		let added = insert;
		if (isLow(text.charCodeAt(start)) && isHigh(text.charCodeAt(start - 1))) {
			start--;
			added = text[start]! + added;
		}
		if (isLow(text.charCodeAt(end)) && isHigh(text.charCodeAt(end - 1))) {
			added += text[end]!;
			end++;
		}
		return { from: start, to: end, insert: added };
	});
}

/** `text` with `changes` made. */
export function changed(text: string, changes: readonly Change[]): string {
	let out = "";
	let at = 0;
	for (const { from, to, insert } of changes) {
		out += text.slice(at, from) + insert;
		at = to;
	}
	return out + text.slice(at);
}

/**
 * Where offset `at` is once `changes` are made: inside what a change replaced or at an insertion, `side` 1 is after
 * what it put there, -1 before.
 */
export function mapped(at: number, changes: readonly Change[], side: 1 | -1): number {
	let shift = 0;
	for (const { from, to, insert } of changes) {
		if (at < from || (at === from && side === -1)) break;
		if (at <= to && !(at === to && from !== to && side === -1)) {
			if (at === to && from !== to) {
				shift += insert.length - (to - from);
				continue;
			}
			return from + shift + (side === 1 ? insert.length : 0);
		}
		if (at === to) return from + shift + insert.length;
		shift += insert.length - (to - from);
	}
	return at + shift;
}

/**
 * `changes`, made to a text, for that text with `others` made to it first: beside each other, both stay. One whose
 * whole stretch another replaced puts in what it did where that stretch stood: before what is there now when both
 * started at one place, else after it.
 */
export function rebased(changes: readonly Change[], others: readonly Change[]): Change[] {
	return changes.map(({ from, to, insert }) => {
		const start = mapped(from, others, from === to ? -1 : 1);
		const end = mapped(to, others, -1);
		if (from === to || end > start) return { from: start, to: Math.max(start, end), insert };
		const together = others.some((other) => other.from === from && other.to > from);
		const at = together ? mapped(from, others, -1) : start;
		return { from: at, to: at, insert };
	});
}
