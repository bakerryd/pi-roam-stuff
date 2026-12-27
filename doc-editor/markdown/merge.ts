// Others' changes made to the document shown, as small as they can be told apart: the blocks before and after are
// paired by their words, a pair's lines compared character by character. So a caret, a selection, a comment's words and
// the undo history stay where they are, also when an agent wrote anew everything around them.

import { Fragment, type Node, Slice } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { ReplaceStep } from "prosemirror-transform";
import { differences } from "./diff.ts";
import { schema } from "./schema.ts";

const { nodes: N } = schema;

/** The most pairs of blocks compared; more are one change. */
const PAIRS_MAX = 2_500;

/** The longest line compared character by character. */
const LINE_MAX = 4_000;

/** How alike two blocks must be to be one block changed: the share of their words both have. */
const ALIKE = 0.3;

/** A change, in the positions before any: a stretch replaced, or a block's kind changed. */
type Op =
	| { readonly from: number; readonly to: number; readonly slice: Slice }
	| { readonly at: number; readonly as: Node };

/** Makes `before` (`from` to `to` of `tr`'s document) into `after`. */
export function merged(tr: Transaction, from: number, to: number, after: readonly Node[]): void {
	const ops: Op[] = [];
	blocks(tr.doc.slice(from, to).content.content, after, from, ops);
	for (const op of ops.toReversed()) {
		if ("as" in op) tr.setNodeMarkup(op.at, op.as.type, op.as.attrs, op.as.marks);
		else tr.step(new ReplaceStep(op.from, op.to, op.slice));
	}
}

/** The changes of siblings `a`, the first at `at`, into `b`. */
function blocks(a: readonly Node[], b: readonly Node[], at: number, ops: Op[]): void {
	let start = 0;
	let pos = at;
	while (start < a.length && start < b.length && a[start]!.eq(b[start]!)) pos += a[start++]!.nodeSize;
	let end = 0;
	while (end < a.length - start && end < b.length - start && a.at(-1 - end)!.eq(b.at(-1 - end)!)) end++;
	const was = a.slice(start, a.length - end);
	const is = b.slice(start, b.length - end);
	if (was.length === 0 && is.length === 0) return;
	let done = 0;
	let made = 0;
	const replace = (upTo: number, by: number) => {
		const size = was.slice(done, upTo).reduce((sum, node) => sum + node.nodeSize, 0);
		if (upTo > done || by > made)
			ops.push({ from: pos, to: pos + size, slice: new Slice(Fragment.from(is.slice(made, by)), 0, 0) });
		pos += size;
		done = upTo;
		made = by;
	};
	for (const [from, to] of paired(was, is)) {
		replace(from, to);
		one(was[from]!, is[to]!, pos, ops);
		pos += was[from]!.nodeSize;
		done++;
		made++;
	}
	replace(was.length, is.length);
}

/** The changes of block `a`, at `at`, into `b`, of the same kind. */
function one(a: Node, b: Node, at: number, ops: Op[]): void {
	if (a.eq(b)) return;
	if (a.isLeaf) {
		ops.push({ from: at, to: at + a.nodeSize, slice: new Slice(Fragment.from(b), 0, 0) });
		return;
	}
	if (!a.sameMarkup(b)) ops.push({ at, as: b });
	if (a.isTextblock) line(a, b, at + 1, ops);
	else blocks(a.children, b.children, at + 1, ops);
}

/** The changes of a line's words, its content at `at`. */
function line(a: Node, b: Node, at: number, ops: Op[]): void {
	const start = a.content.findDiffStart(b.content);
	if (start === null) return;
	const ends = a.content.findDiffEnd(b.content)!;
	const overlap = Math.max(0, start - Math.min(ends.a, ends.b));
	const aTo = ends.a + overlap;
	const bTo = ends.b + overlap;
	const long = aTo - start + (bTo - start) > LINE_MAX;
	const runs = (long ? undefined : differences(characters(a, start, aTo), characters(b, start, bTo))) ?? [
		{ aFrom: 0, aTo: aTo - start, bFrom: 0, bTo: bTo - start },
	];
	for (const run of runs)
		ops.push({
			from: at + start + run.aFrom,
			to: at + start + run.aTo,
			slice: new Slice(b.content.cut(start + run.bFrom, start + run.bTo), 0, 0),
		});
}

/** What stands at each position of `line` from `from` to `to`: a character with its marks, or a node. */
function characters(line: Node, from: number, to: number): string[] {
	const out: string[] = [];
	line.content.nodesBetween(from, to, (node, pos) => {
		const marks = node.marks.length === 0 ? "" : JSON.stringify(node.marks);
		if (!node.isText) out.push(JSON.stringify(node));
		else for (const char of node.text!.slice(Math.max(0, from - pos), to - pos).split("")) out.push(char + marks);
		return false;
	});
	return out;
}

/** Containers whose parts have each its own place: the title and the body of a toggle, a table's rows and cells. */
const FIXED = new Set([N.toggle_title, N.toggle_body, N.table_cell, N.table_header]);

/** Which of `a` became which of `b`, in order: those most alike. */
function paired(a: readonly Node[], b: readonly Node[]): (readonly [number, number])[] {
	if (
		a.length === b.length &&
		a.every((node, index) => node.type === b[index]!.type && (a.length === 1 || FIXED.has(node.type)))
	)
		return a.map((_, index) => [index, index] as const);
	if (a.length === 0 || b.length === 0 || a.length * b.length > PAIRS_MAX) return [];
	const words = new Map<Node, ReadonlyMap<string, number>>();
	const wordsOf = (node: Node) => {
		let known = words.get(node);
		if (known === undefined) {
			known = counted(node);
			words.set(node, known);
		}
		return known;
	};
	const width = b.length + 1;
	// The best sum of likenesses from each pair of places on.
	const best = new Float64Array((a.length + 1) * width);
	const like = new Float64Array(a.length * b.length);
	for (let i = a.length - 1; i >= 0; i--)
		for (let j = b.length - 1; j >= 0; j--) {
			const alike = likeness(a[i]!, b[j]!, wordsOf);
			like[i * b.length + j] = alike;
			best[i * width + j] = Math.max(
				best[(i + 1) * width + j]!,
				best[i * width + j + 1]!,
				alike === 0 ? 0 : alike + best[(i + 1) * width + j + 1]!,
			);
		}
	const pairs: [number, number][] = [];
	for (let i = 0, j = 0; i < a.length && j < b.length; ) {
		const now = best[i * width + j]!;
		const alike = like[i * b.length + j]!;
		if (alike > 0 && now === alike + best[(i + 1) * width + j + 1]!) pairs.push([i++, j++]);
		else if (now === best[(i + 1) * width + j]!) i++;
		else j++;
	}
	return pairs;
}

/** How alike `a` and `b` are, 0 to 1; 0 for blocks of two kinds that hold different things, or too little alike. */
function likeness(a: Node, b: Node, wordsOf: (node: Node) => ReadonlyMap<string, number>): number {
	const lines = (node: Node) => node.type === N.paragraph || node.type === N.heading;
	if (a.type !== b.type && !(lines(a) && lines(b))) return 0;
	if (a.eq(b)) return 1;
	const was = wordsOf(a);
	const is = wordsOf(b);
	let shared = 0;
	let all = 0;
	for (const [word, count] of was) {
		all += count;
		shared += Math.min(count, is.get(word) ?? 0);
	}
	for (const count of is.values()) all += count;
	const alike = all === 0 ? 0 : (2 * shared) / all;
	return alike < ALIKE ? 0 : alike * 0.99;
}

function counted(node: Node): ReadonlyMap<string, number> {
	const counts = new Map<string, number>();
	const text = node.textBetween(0, node.content.size, " ", " ");
	// Writing without spaces is counted by its characters.
	for (const [word] of text.matchAll(/[\u3040-\u30ff\u3400-\u9fff]|[\p{L}\p{N}]+/gu))
		counts.set(word, (counts.get(word) ?? 0) + 1);
	return counts;
}
