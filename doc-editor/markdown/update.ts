// The two ways a document and its Markdown change each other.
//
// `written`: the person edited, so some blocks are new. Their source is made from the source of the blocks they stand
// in place of: the edit, found between the two as this editor writes them, is made to the source as it was, so a `*`
// bullet, a padded table or an odd escape stays where nobody touched it. What comes out is read back, and taken only
// if it shows what was edited; else the blocks are written anew.
//
// `read`: the text changed under the editor (an agent, another person), so some pieces are new. Pieces whose source
// didn't change keep their blocks, and what changed becomes as small a change of the document as shows it, so a caret,
// a selection and the undo history around it stay.

import type { Node } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { type Change, changed, changesBetween, differences, mapped } from "./diff.ts";
import { merged } from "./merge.ts";
import { emptyPiece, type Parsed, parseMarkdown } from "./parse.ts";
import { schema } from "./schema.ts";
import type { Writer } from "./serialize.ts";
import { skeletons } from "./skeleton.ts";
import { type Piece, type Pieces, type Stretch, sizeOf } from "./source.ts";

const { nodes: NODES } = schema;

/** What an edit of the document makes of its source: the pieces after it, and the text's changes. */
export type Written = { readonly source: Pieces; readonly changes: readonly Change[] };

/** The source of `nodes`, the document's blocks now, from `before`, the source of its blocks before. */
export function written(before: Pieces, nodes: readonly Node[], writer: Writer): Written {
	const { pieces, gaps } = before;
	let first = 0;
	let start = 0;
	while (first < pieces.length && sameNodes(pieces[first]!, nodes, start)) start += pieces[first++]!.nodes.length;
	let last = pieces.length;
	let end = nodes.length;
	while (last > first && end > start) {
		const piece = pieces[last - 1]!;
		if (end - piece.nodes.length < start || !sameNodes(piece, nodes, end - piece.nodes.length)) break;
		last--;
		end -= piece.nodes.length;
	}
	if (first === last && start === end) return { source: before, changes: [] };
	// A new list beside an old one of its kind must take another mark, or the two would be one: both are written.
	if (first > 0 && start < end && neighbours(pieces[first - 1]!.nodes.at(-1)!, nodes[start]!))
		start -= pieces[--first]!.nodes.length;
	if (last < pieces.length && start < end && neighbours(nodes[end - 1]!, pieces[last]!.nodes[0]!))
		end += pieces[last++]!.nodes.length;
	const old = pieces.slice(first, last);
	const added = nodes.slice(start, end);
	const inner = joinedText(old, gaps.slice(first + 1, last));
	const made = piecesOf(old, inner, added, writer);
	const all = [...pieces.slice(0, first), ...made.pieces, ...pieces.slice(last)];
	const gapsAfter = [...gaps.slice(0, first + 1), ...made.gaps, ...gaps.slice(last)];
	// Pure removal leaves the two gaps around it, an addition alone splits the one it stands in.
	if (made.pieces.length === 0)
		gapsAfter.splice(first, 2, widest(gaps[first]!, gaps[last]!, first, last, pieces.length));
	else if (old.length === 0) splitGap(gapsAfter, first, made.pieces.length, gaps[first]!, all.length);
	const touched = { from: Math.max(0, first - 1), to: Math.min(all.length, first + made.pieces.length + 1) };
	const source = { pieces: all, gaps: settledGaps(all, gapsAfter, touched) };
	const region = (one: Pieces, from: number, to: number) =>
		joinedText(one.pieces.slice(from, to), one.gaps.slice(from, to + 1), true);
	const offset = joinedText(
		pieces.slice(0, Math.max(0, first - 1)),
		gaps.slice(0, Math.max(0, first - 1) + 1),
		true,
		true,
	).length;
	const lead = Math.max(0, first - 1);
	const tail = Math.min(pieces.length, last + 1);
	const was = region(before, lead, tail);
	const is = region(source, lead, all.length - (pieces.length - tail));
	return {
		source,
		changes: changesBetween(was, is).map((change) => ({
			from: change.from + offset,
			to: change.to + offset,
			insert: change.insert,
		})),
	};
}

function sameNodes(piece: Piece, nodes: readonly Node[], at: number): boolean {
	return piece.nodes.every((node, index) => nodes[at + index] === node);
}

const isList = ({ type }: Node) => type === NODES.bullet_list || type === NODES.ordered_list;
const neighbours = (a: Node, b: Node) => isList(a) && a.type === b.type;

/**
 * `pieces` as text with `gaps`: those between them, or (`around`) the ones before and after too. `head`: only the
 * pieces and the gaps before each, without the last one.
 */
function joinedText(pieces: readonly Piece[], gaps: readonly string[], around = false, head = false): string {
	let text = "";
	pieces.forEach((piece, index) => {
		if (around) text += gaps[index]!;
		else if (index > 0) text += gaps[index - 1]!;
		text += piece.text;
	});
	return around && !head ? text + (gaps[pieces.length] ?? "") : text;
}

/** The pieces of `added`, blocks in place of those of `old`, whose text is `text`. */
function piecesOf(
	old: readonly Piece[],
	text: string,
	added: readonly Node[],
	writer: Writer,
): { readonly pieces: readonly Piece[]; readonly gaps: readonly string[] } {
	if (added.length === 0) return { pieces: [], gaps: [] };
	const anew = writer.blocks(added);
	const wanted = skeletons(added);
	const candidates: string[] = [];
	if (old.length > 0) {
		const normal = writer.blocks(old.flatMap(({ nodes }) => nodes));
		if (normal !== text) candidates.push(patched(text, normal, anew));
	}
	candidates.push(anew);
	for (const candidate of candidates) {
		const read = parseMarkdown(candidate, writer.definitions);
		const nodes = read.pieces.flatMap((piece) => piece.nodes);
		if (nodes.length !== added.length || skeletons(nodes) !== wanted) continue;
		let at = 0;
		const pieces = read.pieces.map((piece, index) => {
			const own = added.slice(at, at + piece.nodes.length);
			at += piece.nodes.length;
			// Spaces around what was read (a line starting with one) stay the piece's.
			const lead = index === 0 ? read.gaps[0]! : "";
			const trail = index === read.pieces.length - 1 ? read.gaps.at(-1)! : "";
			return fitted(padded(piece, lead, trail), own);
		});
		return { pieces, gaps: read.gaps.slice(1, -1) };
	}
	// Something Markdown can't hold as it is: each block as near as it can be written.
	return {
		pieces: added.map((node) => {
			const own = writer.block(node);
			const read = parseMarkdown(own, writer.definitions);
			if (read.pieces.length !== 1) return { ...emptyPiece(node), text: own, stretches: loose(node, own) };
			return fitted(padded(read.pieces[0]!, read.gaps[0]!, read.gaps[1]!), [node]);
		}),
		gaps: added.slice(1).map(() => "\n\n"),
	};
}

/** `piece` with the blanks `lead` and `trail` around its text. */
function padded(piece: Piece, lead: string, trail: string): Piece {
	if (lead === "" && trail === "") return piece;
	return {
		...piece,
		text: lead + piece.text + trail,
		stretches: piece.stretches.map((stretch) => ({ ...stretch, src: stretch.src + lead.length })),
	};
}

/** One stretch for all of `node`: the fallback where its source can't be matched to it. */
function loose(node: Node, text: string): Stretch[] {
	return [{ pm: 0, size: node.nodeSize, src: 0, length: text.length, exact: false }];
}

/** The edit that makes `normal` into `edited`, made to `source`, which `normal` writes in this editor's way. */
export function patched(source: string, normal: string, edited: string): string {
	const across = changesBetween(normal, source);
	const edits = changesBetween(normal, edited).map(({ from, to, insert }) => {
		const start = mapped(from, across, from === to ? -1 : 1);
		return { from: start, to: Math.max(start, mapped(to, across, -1)), insert };
	});
	return changed(source, edits);
}

/** `piece`, whose blocks were read from its text, standing for `own`, which show the same. */
function fitted(piece: Piece, own: readonly Node[]): Piece {
	if (piece.nodes.every((node, index) => node.eq(own[index]!))) return { ...piece, nodes: own };
	// Spaces, or where a mark ends, differ: the characters both have are matched, one after another.
	const read = flattened(piece.nodes);
	const shown = flattened(own);
	const changes = changesBetween(read.text, shown.text);
	const stretches: Stretch[] = [];
	for (const stretch of piece.stretches) {
		// The stretch's characters in `read`, by the position each has.
		const from = read.at.findIndex((pm) => pm >= stretch.pm);
		if (from < 0) continue;
		const count =
			stretch.size === 0 ? 1 : read.at.filter((pm) => pm >= stretch.pm && pm < stretch.pm + stretch.size).length;
		let run: { readonly index: number; readonly to: number } | undefined;
		const flush = (end: number) => {
			if (run === undefined) return;
			const size = stretch.size === 0 ? 0 : end - run.index;
			const src = stretch.exact ? stretch.src + (read.at[run.index]! - stretch.pm) : stretch.src;
			const length = stretch.exact ? size : stretch.length;
			stretches.push({ pm: shown.at[run.to]!, size, src, length, exact: stretch.exact });
			run = undefined;
		};
		for (let index = from; index < from + count; index++) {
			const to = matched(index, changes);
			// One run while its characters follow each other in both: another line's start ends it.
			const follows =
				run !== undefined &&
				to === run.to + (index - run.index) &&
				shown.at[to]! - shown.at[run.to]! === read.at[index]! - read.at[run.index]!;
			if (!follows) flush(index);
			if (to !== undefined && run === undefined) run = { index, to };
		}
		flush(from + count);
	}
	return { ...piece, nodes: own, stretches };
}

/** Where character `index` is once `changes` are made, `undefined` when one replaced it. */
function matched(index: number, changes: readonly Change[]): number | undefined {
	let shift = 0;
	for (const { from, to, insert } of changes) {
		if (index < from) break;
		if (index < to) return undefined;
		shift += insert.length - (to - from);
	}
	return index + shift;
}

/** What stands for an empty line, and for a node that isn't text, among a document's characters. */
const EMPTY_LINE = "\ue000";
const WHOLE_NODE = "\ufffc";

/** `nodes`' characters with each one's position, an empty line and a node of its own as one each. */
function flattened(nodes: readonly Node[]): { readonly text: string; readonly at: readonly number[] } {
	let text = "";
	const at: number[] = [];
	const add = (chars: string, pm: number, step: 0 | 1) => {
		text += chars;
		for (let index = 0; index < chars.length; index++) at.push(pm + index * step);
	};
	let base = 0;
	for (const node of nodes) {
		const visit = (child: Node, pm: number) => {
			if (child.isText) return add(child.text!, pm, 1);
			if (child.isLeaf) return add(WHOLE_NODE, pm, 0);
			if (child.isTextblock && child.childCount === 0) add(EMPTY_LINE, pm + 1, 0);
			child.forEach((inner, offset) => visit(inner, pm + 1 + offset));
		};
		visit(node, base);
		base += node.nodeSize;
	}
	return { text, at };
}

const breaksIn = (gap: string) => gap.split("\n").length - 1;

/** The gap left where the pieces between `before` and `after` went. */
function widest(before: string, after: string, first: number, last: number, count: number): string {
	if (first === 0) return before;
	if (last === count) return after;
	return breaksIn(before) >= breaksIn(after) ? before : after;
}

/** `gaps` with the one `made` new pieces stand in, `gap`, before them and after them. */
function splitGap(gaps: string[], first: number, made: number, gap: string, count: number): void {
	const atStart = first === 0;
	const atEnd = first + made === count;
	// Where the text starts or ends, its own gap stays outside the new pieces.
	gaps[first] = atStart ? gap : "\n\n";
	gaps[first + made] = atEnd ? (atStart ? "" : gap) : "\n\n";
}

/**
 * `gaps` of `pieces` with those around the pieces from `from` to `to` holding what they part: two line breaks beside an
 * empty paragraph, at least two where one would make two blocks one.
 */
function settledGaps(
	pieces: readonly Piece[],
	gaps: readonly string[],
	{ from, to }: { readonly from: number; readonly to: number },
): string[] {
	return gaps.map((gap, index) => {
		if (index === 0 || index === pieces.length || index < from || index > to) return gap;
		const before = pieces[index - 1]!;
		const after = pieces[index]!;
		if (before.text === "" || after.text === "") return "\n\n";
		const breaks = breaksIn(gap);
		if (breaks >= 4) return "\n\n";
		if (breaks >= 2 || (breaks === 1 && parted(before.nodes.at(-1)!, after.nodes[0]!))) return gap;
		return "\n\n";
	});
}

/** Whether one line break parts `before` from `after`: a block that ends with its line, or one that starts another. */
function parted(before: Node, after: Node): boolean {
	const line = (node: Node) =>
		(node.type === NODES.heading && node.attrs.markup === "#" && node.attrs.align === null) ||
		node.type === NODES.code_block ||
		(node.type === NODES.math_block && node.textContent.trim() !== "");
	return (
		line(before) ||
		(before.type === NODES.divider && !isList(after)) ||
		(before.type === NODES.paragraph && line(after))
	);
}

/** What a changed text makes of the document: its pieces, and the runs of pieces that are new. */
export type Read = {
	readonly source: Parsed;
	readonly runs: readonly { readonly from: number; readonly to: number; readonly nodes: readonly Node[] }[];
};

/** `parsed`, the text now, against `before`: pieces with the same source keep their blocks. */
export function read(before: Pieces, parsed: Parsed, sameDefinitions: boolean): Read {
	const keys = (pieces: readonly Piece[]) =>
		pieces.map((piece) => (sameDefinitions ? piece.text : `${piece.text}\u0000${skeletons(piece.nodes)}`));
	const was = keys(before.pieces);
	const is = keys(parsed.pieces);
	let start = 0;
	while (start < was.length && start < is.length && was[start] === is[start]) start++;
	let end = 0;
	while (end < was.length - start && end < is.length - start && was.at(-1 - end) === is.at(-1 - end)) end++;
	const middleWas = was.slice(start, was.length - end);
	const middleIs = is.slice(start, is.length - end);
	const inner = differences(middleWas, middleIs) ?? [
		{ aFrom: 0, aTo: middleWas.length, bFrom: 0, bTo: middleIs.length },
	];
	const pieces: Piece[] = [];
	const runs: { from: number; to: number; nodes: readonly Node[] }[] = [];
	const starts = [0];
	for (const piece of before.pieces) starts.push(starts.at(-1)! + sizeOf(piece.nodes));
	let at = 0;
	for (const run of inner) {
		const from = start + run.aFrom;
		const to = start + run.aTo;
		while (at < from) pieces.push(before.pieces[at++]!);
		const added = parsed.pieces.slice(start + run.bFrom, start + run.bTo);
		pieces.push(...added);
		runs.push({ from: starts[from]!, to: starts[to]!, nodes: added.flatMap(({ nodes }) => nodes) });
		at = to;
	}
	while (at < before.pieces.length) pieces.push(before.pieces[at++]!);
	return { source: { pieces, gaps: parsed.gaps, definitions: parsed.definitions }, runs };
}

/** Makes `runs` on `tr`'s document, each as small as shows it, the last first. */
export function applied(tr: Transaction, runs: Read["runs"]): Transaction {
	for (const { from, to, nodes } of runs.toReversed()) merged(tr, from, to, nodes);
	return tr;
}

/** `source` standing for `doc`'s own blocks, which show what its pieces' do. */
export function rebound(source: Pieces, doc: Node): Pieces {
	let at = 0;
	const pieces = source.pieces.map((piece) => {
		const own = doc.children.slice(at, at + piece.nodes.length);
		at += piece.nodes.length;
		return own.every((node, index) => node === piece.nodes[index]) ? piece : { ...piece, nodes: own };
	});
	return { pieces, gaps: source.gaps };
}
