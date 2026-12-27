// Suggesting (target: CriticMarkup in the Markdown, `{++added++}` and `{--removed--}`). While it is on, an edit takes
// nothing away: text it would remove is marked as a removal, text it adds as an addition, and either is taken or
// refused later, by anyone. An edit is read from the document before and after it, whatever command made it:
//
// - within one line, what went and what came are marked where they are;
// - lines split or joined keep the old line with the rest marked removed, and the new line's words marked added;
// - a line made another kind (a heading, a list) is removed as it was and added as it is.
//
// Text a person adds and removes again just goes. What Markdown has no words for (a table's rows, a divider) changes at
// once: there is nothing to mark.

import { Fragment, type Mark, type Node, type Slice } from "prosemirror-model";
import { type EditorState, Selection, TextSelection, type Transaction } from "prosemirror-state";
import { ReplaceStep, type Transform } from "prosemirror-transform";
import { schema } from "../markdown/schema.ts";
import { OUTSIDE } from "./binding.ts";
import { isHistory } from "./upkeep.ts";

const { nodes: N, marks: M } = schema;
const ADDED = M.insertion.create();
const REMOVED = M.deletion.create();

/** Marks a transaction that takes or refuses suggestions, or changes what can't be one: it applies as it is. */
export const DIRECT = "yren.doc-editor.direct";

const has = (node: Node, mark: Mark) => mark.isInSet(node.marks);

/** `tr`, a person's edit of `state`, as suggestions. */
export function suggested(state: EditorState, tr: Transaction): Transaction {
	if (!tr.docChanged || isHistory(tr) || tr.getMeta(OUTSIDE) === true || tr.getMeta(DIRECT) === true) return tr;
	const out = state.tr;
	const line = lineEdit(state.doc, tr);
	const done = line === undefined ? blocksEdit(out, state.doc, tr) : inLine(out, state, tr, line);
	if (!done) return tr;
	// What the edit set beside the text (stored marks, a scroll) stays, but its document is this one.
	if (tr.scrolledIntoView) out.scrollIntoView();
	return out;
}

/** An edit within one line: what stands from `from` to `to` before it goes, `added` comes. */
type LineEdit = { readonly from: number; readonly to: number; readonly added: Fragment };

function lineEdit(doc: Node, tr: Transaction): LineEdit | undefined {
	const [step] = tr.steps;
	if (tr.steps.length === 1 && step instanceof ReplaceStep) return flat(doc, step.from, step.to, step.slice);
	const start = doc.content.findDiffStart(tr.doc.content);
	if (start === null) return undefined;
	const ends = doc.content.findDiffEnd(tr.doc.content)!;
	const overlap = Math.max(0, start - Math.min(ends.a, ends.b));
	return flat(doc, start, ends.a + overlap, tr.doc.slice(start, ends.b + overlap));
}

/** The edit putting `slice` in place of `from` to `to`, when both stay in one line that may be marked. */
function flat(doc: Node, from: number, to: number, slice: Slice): LineEdit | undefined {
	const $from = doc.resolve(from);
	if (!$from.sameParent(doc.resolve(to)) || !marked($from.parent)) return undefined;
	if (slice.openStart > 0 || slice.openEnd > 0) return undefined;
	for (const node of slice.content.content) if (!node.isInline) return undefined;
	return { from, to, added: slice.content };
}

/** Whether `node`'s text may carry marks: code can't. */
const marked = (node: Node) => node.inlineContent && node.type.spec.marks !== "";

/** Makes `edit` in `out` as suggestions, its caret where the edit left it. */
function inLine(out: Transaction, state: EditorState, tr: Transaction, { from, to, added }: LineEdit): boolean {
	const { selection } = state;
	const start = out.mapping.maps.length;
	remove(out, from, to);
	const end = out.mapping.slice(start).map(to, 1);
	if (added.size > 0) {
		// After what it replaces, so the old words are read before the new ones.
		out.replaceWith(end, end, markAll(added, ADDED));
		out.setSelection(Selection.near(out.doc.resolve(end + added.size), -1));
		return true;
	}
	// Backspace leaves the caret before what it marked, Delete after it, so either goes on from there.
	const forward = selection.empty && selection.head === from && tr.selection.head === from;
	const caret = forward ? end : out.mapping.slice(start).map(from, -1);
	out.setSelection(TextSelection.create(out.doc, caret));
	return true;
}

/** Marks what stands from `from` to `to` as removed, but a person's own addition just goes. */
function remove(out: Transform, from: number, to: number): void {
	const runs: { readonly from: number; readonly to: number; readonly own: boolean }[] = [];
	out.doc.nodesBetween(from, to, (node, pos, parent) => {
		if (!node.isInline) return true;
		if (parent === null || !marked(parent)) return false;
		runs.push({ from: Math.max(from, pos), to: Math.min(to, pos + node.nodeSize), own: has(node, ADDED) });
		return false;
	});
	for (const run of runs.reverse()) {
		if (run.own) out.delete(run.from, run.to);
		else out.addMark(run.from, run.to, REMOVED);
	}
}

/** `content` with `mark` on all its text, in place of the other suggestion's. */
function markAll(content: Fragment, mark: Mark): Fragment {
	return Fragment.fromArray(
		content.content.map((node) => {
			if (node.isInline) return node.mark(mark.addToSet(node.marks));
			return node.inlineContent && !marked(node) ? node : node.copy(markAll(node.content, mark));
		}),
	);
}

/** `content` as removed: what was only suggested in it goes. */
function removedContent(content: Fragment): Fragment {
	const kept: Node[] = [];
	content.forEach((node) => {
		if (node.isInline) {
			if (!has(node, ADDED)) kept.push(node.mark(REMOVED.addToSet(node.marks)));
		} else kept.push(node.inlineContent && !marked(node) ? node : node.copy(removedContent(node.content)));
	});
	return Fragment.fromArray(kept);
}

/** Makes an edit of whole blocks in `out` as suggestions; false where its blocks can't hold any. */
function blocksEdit(out: Transaction, before: Node, tr: Transaction): boolean {
	const change = changedBlocks(before, tr.doc);
	if (change === undefined) return false;
	const { at, old, now } = change;
	const all = [...old, ...now];
	// A table's shape, code, and blocks without words: there is nothing to mark.
	if (
		all.some(
			(node) =>
				!hasWords(node) || node.type === N.table_row || node.type === N.table_cell || node.type === N.table_header,
		)
	)
		return false;
	const [first, ...others] = old;
	const [next, ...added] = now;
	const pairs =
		first !== undefined && next !== undefined && first.isTextblock && first.sameMarkup(next) && marked(first);
	const merged = pairs ? mergedLine(first, next) : undefined;
	const blocks = [
		...(merged === undefined ? (first === undefined ? [] : [removedBlock(first)]) : [merged.line]),
		...others.map(removedBlock),
		...(merged === undefined && next !== undefined ? [addedBlock(next)] : []),
		...added.map(addedBlock),
	];
	const size = old.reduce((sum, node) => sum + node.nodeSize, 0);
	out.replaceWith(at, at + size, blocks);
	// The caret stands in the edit's own blocks, wherever they are now.
	const head = tr.selection.head - at;
	let start = 0;
	let index = 0;
	while (index < now.length - 1 && head >= start + now[index]!.nodeSize) start += now[index++]!.nodeSize;
	const inside = head - start;
	const ahead = now.length - 1 - index;
	const from = blocks.slice(0, blocks.length - 1 - ahead).reduce((sum, node) => sum + node.nodeSize, at);
	const place = merged !== undefined && index === 0 ? at + merged.place(inside) : from + inside;
	out.setSelection(Selection.near(out.doc.resolve(Math.max(0, Math.min(place, out.doc.content.size))), -1));
	return true;
}

/** Whether `node` has text that may be marked somewhere in it. */
function hasWords(node: Node): boolean {
	if (node.isTextblock) return marked(node);
	return node.childCount > 0 && node.children.some(hasWords);
}

const removedBlock = (node: Node) => node.copy(removedContent(node.content));
const addedBlock = (node: Node) => node.copy(markAll(node.content, ADDED));

/** `was` and `is`, one line before and after an edit, as one with both: what they share, what went, what came. */
function mergedLine(was: Node, is: Node): { readonly line: Node; readonly place: (inside: number) => number } {
	const start = was.content.findDiffStart(is.content) ?? was.content.size;
	const ends = was.content.findDiffEnd(is.content) ?? { a: was.content.size, b: is.content.size };
	const overlap = Math.max(0, start - Math.min(ends.a, ends.b));
	const gone = removedContent(was.content.cut(start, ends.a + overlap));
	const came = markAll(is.content.cut(start, ends.b + overlap), ADDED);
	const line = was.copy(
		was.content
			.cut(0, start)
			.append(gone)
			.append(came)
			.append(was.content.cut(ends.a + overlap)),
	);
	return { line, place: (inside) => (inside - 1 <= start ? inside : inside + gone.size) };
}

/** The deepest run of blocks that differs between `before` and `after`, and where it starts. */
function changedBlocks(
	before: Node,
	after: Node,
): { readonly at: number; readonly old: readonly Node[]; readonly now: readonly Node[] } | undefined {
	let was = before;
	let is = after;
	let at = 0;
	for (;;) {
		let first = 0;
		const least = Math.min(was.childCount, is.childCount);
		while (first < least && was.child(first).eq(is.child(first))) at += was.child(first++).nodeSize;
		let last = 0;
		while (last < least - first && was.child(was.childCount - 1 - last).eq(is.child(is.childCount - 1 - last)))
			last++;
		const old = was.children.slice(first, was.childCount - last);
		const now = is.children.slice(first, is.childCount - last);
		if (old.length === 0 && now.length === 0) return undefined;
		const [a] = old;
		const [b] = now;
		// One block of blocks changed into another of its kind: the change is inside it.
		if (old.length !== 1 || now.length !== 1 || a!.isTextblock || !a!.sameMarkup(b!) || a!.isLeaf)
			return { at, old, now };
		was = a!;
		is = b!;
		at += 1;
	}
}

/** A suggestion as a reader sees one: the stretch of additions and removals with no other text between them. */
export type Suggestion = {
	readonly from: number;
	readonly to: number;
	readonly added: string;
	readonly removed: string;
};

/** `doc`'s suggestions in order. One split over two lines (the end of one, the start of the next) is one. */
export function suggestionsOf(doc: Node): Suggestion[] {
	const found: { from: number; to: number; added: string; removed: string; open: boolean }[] = [];
	doc.descendants((node, pos) => {
		if (!node.isInline) {
			// A block without words between two suggestions parts them.
			if (node.isTextblock && node.content.size === 0) for (const one of found) one.open = false;
			return !(node.isLeaf || (node.isTextblock && !marked(node)));
		}
		const last = found.at(-1);
		const added = has(node, ADDED);
		const removed = has(node, REMOVED);
		if (!added && !removed) {
			if (last !== undefined) last.open = false;
			return false;
		}
		const text = node.isText ? node.text! : node.type.name === "hard_break" ? " " : "\u25a1";
		const one = last?.open === true ? last : { from: pos, to: pos, added: "", removed: "", open: true };
		if (one !== last) found.push(one);
		one.to = pos + node.nodeSize;
		if (added) one.added += text;
		else one.removed += text;
		return false;
	});
	return found;
}

/** Takes (`accept`) or refuses the suggestions from `from` to `to`. */
export function settle(state: EditorState, from: number, to: number, accept: boolean): Transaction {
	const tr = state.tr.setMeta(DIRECT, true);
	const goes = accept ? REMOVED : ADDED;
	const stays = accept ? ADDED : REMOVED;
	const runs: { readonly from: number; readonly to: number }[] = [];
	const lines: number[] = [];
	state.doc.nodesBetween(from, to, (node, pos) => {
		if (node.isTextblock) lines.push(pos);
		if (!node.isInline) return true;
		if (has(node, goes)) runs.push({ from: Math.max(from, pos), to: Math.min(to, pos + node.nodeSize) });
		return false;
	});
	tr.removeMark(from, to, stays);
	for (const run of runs.reverse()) tr.delete(run.from, run.to);
	// A line whose every word went goes too, with whatever held only it.
	for (const pos of lines.reverse()) {
		const line = state.doc.nodeAt(pos)!;
		if (line.content.size === 0) continue;
		const { pos: at, deleted } = tr.mapping.mapResult(pos, 1);
		const now = deleted ? null : tr.doc.nodeAt(at);
		if (now?.isTextblock === true && now.content.size === 0) removeLine(tr, at);
	}
	return tr;
}

/** Removes the empty line at `at` with the blocks around it that hold nothing else, unless the document needs it. */
function removeLine(tr: Transaction, at: number): void {
	const $at = tr.doc.resolve(at);
	let depth = $at.depth;
	while (depth > 0 && $at.node(depth).childCount === 1) depth--;
	const container = $at.node(depth);
	const cell = container.type === N.table_cell || container.type === N.table_header || container.type === N.table_row;
	if (cell || container.type === N.table || container.type === N.toggle || container.childCount === 1) return;
	const from = depth === $at.depth ? at : $at.before(depth + 1);
	const node = container.child($at.index(depth));
	const index = $at.index(depth);
	if (container.canReplace(index, index + 1)) tr.delete(from, from + node.nodeSize);
}
