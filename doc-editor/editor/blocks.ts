// What blocks a selection is in, and the commands that change them: a line's style (title, headings, body), lists,
// quotes, toggles, alignment, and new blocks put where the caret is.

import { setBlockType } from "prosemirror-commands";
import type { Node, NodeType, ResolvedPos } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import {
	type Command,
	type EditorState,
	NodeSelection,
	Selection,
	TextSelection,
	type Transaction,
} from "prosemirror-state";
import { canJoin, findWrapping } from "prosemirror-transform";
import { type Align, schema } from "../markdown/schema.ts";

const { nodes: N } = schema;

/** A line's style: a heading by its level, or body text. */
export type LineStyle = "body" | 1 | 2 | 3 | 4 | 5 | 6;

/** A list's kind as the toolbars name them. */
export type ListKind = "bullet" | "ordered" | "task";

export const isList = (node: Node | null | undefined) => node?.type === N.bullet_list || node?.type === N.ordered_list;

/** The depth of the innermost node around `$pos` that `found` names, or `undefined`. */
export function depthOf($pos: ResolvedPos, found: (node: Node) => boolean): number | undefined {
	for (let depth = $pos.depth; depth > 0; depth--) if (found($pos.node(depth))) return depth;
	return undefined;
}

/** The style of the line the selection starts in, `undefined` where none applies (code, a picture). */
export function lineStyleOf(state: EditorState): LineStyle | undefined {
	const { parent } = state.selection.$from;
	if (parent.type === N.heading) return parent.attrs.level as LineStyle;
	return parent.type === N.paragraph ? "body" : undefined;
}

/** Makes the selected lines `style`. */
export function setLineStyle(style: LineStyle): Command {
	const set = style === "body" ? setBlockType(N.paragraph) : setBlockType(N.heading, { level: style });
	return (state, dispatch, view) => {
		// The lines keep where they sit: only their kind changes.
		const { align } = state.selection.$from.parent.attrs as { align?: Align };
		if (align === null || align === undefined) return set(state, dispatch, view);
		const typed =
			style === "body" ? setBlockType(N.paragraph, { align }) : setBlockType(N.heading, { level: style, align });
		return typed(state, dispatch, view);
	};
}

/** Where the selected lines sit. */
export function alignOf(state: EditorState): Align {
	return (state.selection.$from.parent.attrs.align as Align | undefined) ?? null;
}

/** Sits the selected paragraphs, headings and table columns at `align`. */
export function setAlign(align: Align): Command {
	return (state, dispatch) => {
		const { tr } = state;
		for (const { $from, $to } of state.selection.ranges) {
			state.doc.nodesBetween($from.pos, $to.pos, (node, pos, parent) => {
				const cell = parent?.type === N.table_cell || parent?.type === N.table_header;
				if (cell) {
					alignColumn(tr, state.doc.resolve(pos), align);
					return false;
				}
				if ((node.type === N.paragraph || node.type === N.heading) && node.attrs.align !== align)
					tr.setNodeAttribute(pos, "align", align);
				return !node.isTextblock;
			});
		}
		if (!tr.docChanged) return false;
		dispatch?.(tr.scrollIntoView());
		return true;
	};
}

/** Aligns every cell of the column of the cell around `$pos`: Markdown aligns columns, not cells. */
function alignColumn(tr: Transaction, $pos: ResolvedPos, align: Align): void {
	const depth = depthOf($pos, (node) => node.type === N.table);
	if (depth === undefined) return;
	const table = $pos.node(depth);
	const column = $pos.index(depth + 1);
	let at = $pos.start(depth);
	table.forEach((row) => {
		let cell = at + 1;
		row.forEach((node, _offset, index) => {
			if (index === column) tr.setNodeAttribute(cell, "align", align === "justify" ? null : align);
			cell += node.nodeSize;
		});
		at += row.nodeSize;
	});
}

/** The innermost list around the selection, and the kind of the item it starts in. */
export function listOf(state: EditorState): { readonly kind: ListKind; readonly depth: number } | undefined {
	const { $from, $to } = state.selection;
	const shared = $from.sharedDepth($to.pos);
	for (let depth = shared; depth > 0; depth--) {
		const node = $from.node(depth);
		if (!isList(node)) continue;
		const item = $from.node(depth + 1) as Node | undefined;
		const task = item?.type === N.list_item && item.attrs.checked !== null;
		return { kind: node.type === N.ordered_list ? "ordered" : task ? "task" : "bullet", depth };
	}
	return undefined;
}

/** Makes the selected lines a list of `kind`; those that are one already are lines again. */
export function toggleList(kind: ListKind): Command {
	const type = kind === "ordered" ? N.ordered_list : N.bullet_list;
	return (state, dispatch, view) => {
		const list = listOf(state);
		if (list?.kind === kind) return liftListItem(N.list_item)(state, dispatch, view);
		if (list !== undefined) {
			if (dispatch === undefined) return true;
			const { $from, $to } = state.selection;
			const node = $from.node(list.depth);
			const at = $from.before(list.depth);
			const { tr } = state;
			if (node.type !== type) tr.setNodeMarkup(at, type, { tight: node.attrs.tight });
			// The items selected take or lose their box; the others of the list keep theirs, but a numbered one has none.
			node.forEach((item, offset) => {
				const start = at + 1 + offset;
				const selected = start < $to.pos && start + item.nodeSize > $from.pos;
				const checked =
					kind === "ordered"
						? null
						: selected
							? kind === "task"
								? (item.attrs.checked ?? false)
								: null
							: item.attrs.checked;
				if (checked !== item.attrs.checked) tr.setNodeAttribute(start, "checked", checked);
			});
			dispatch(tr.scrollIntoView());
			return true;
		}
		// A heading in a list is a line of it.
		const { tr } = state;
		for (const { $from, $to } of state.selection.ranges)
			state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
				if (node.type === N.heading) tr.setNodeMarkup(tr.mapping.map(pos), N.paragraph);
				return !node.isTextblock;
			});
		const lines = tr.docChanged ? state.apply(tr) : state;
		let wrapped: Transaction | undefined;
		const wrap = (made: Transaction) => {
			wrapped = made;
		};
		if (!wrapInList(type)(lines, wrap) || wrapped === undefined) return false;
		if (dispatch === undefined) return true;
		for (const step of wrapped.steps) tr.step(step);
		tr.setSelection(Selection.fromJSON(tr.doc, wrapped.selection.toJSON()));
		const { $from } = tr.selection;
		const depth = depthOf($from, isList);
		if (depth !== undefined) {
			const made = $from.node(depth);
			const at = $from.before(depth);
			if (kind === "task")
				made.forEach((_item, offset) => void tr.setNodeAttribute(at + 1 + offset, "checked", false));
			joinLists(tr, at);
		}
		dispatch(tr.scrollIntoView());
		return true;
	};
}

/** Joins the list at `at` with the ones of its kind right before and after it, whose mark it takes. */
function joinLists(tr: Transaction, at: number): void {
	const node = tr.doc.nodeAt(at)!;
	const after = at + node.nodeSize;
	const next = tr.doc.resolve(after).nodeAfter;
	if (next?.type === node.type && canJoin(tr.doc, after)) {
		tr.setNodeAttribute(at, "marker", next.attrs.marker);
		tr.join(after);
	}
	const before = tr.doc.resolve(at).nodeBefore;
	if (before?.type === node.type && canJoin(tr.doc, at)) tr.join(at);
}

/** Enter in a list: a new item, its box empty in a list of tasks. */
export const splitItem: Command = (state, dispatch, view) => {
	const { $from } = state.selection;
	const depth = depthOf($from, (node) => node.type === N.list_item);
	if (depth === undefined || $from.depth !== depth + 1) return false;
	const { checked } = $from.node(depth).attrs;
	return splitListItem(N.list_item, { checked: checked === null ? null : false })(state, dispatch, view);
};

export const indentItem: Command = sinkListItem(N.list_item);
export const outdentItem: Command = liftListItem(N.list_item);

/** Backspace at an item's start: the item leaves its list, or goes a level out. */
export const leaveItem: Command = (state, dispatch, view) => {
	const { $from, empty } = state.selection;
	if (!empty || $from.parentOffset > 0) return false;
	const depth = $from.depth - 1;
	if (depth < 1 || $from.node(depth).type !== N.list_item || $from.index(depth) !== 0) return false;
	return liftListItem(N.list_item)(state, dispatch, view);
};

/** Backspace at a heading's start, or in an empty code block or formula: a line of text again. */
export const plainLine: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
	if (!empty || $from.parentOffset > 0) return false;
	const { parent } = $from;
	const code = parent.type.spec.code === true && parent.content.size === 0;
	if (parent.type !== N.heading && !code) return false;
	const align = parent.type === N.heading ? parent.attrs.align : null;
	dispatch?.(state.tr.setBlockType($from.pos, $from.pos, N.paragraph, { align }).scrollIntoView());
	return true;
};

/** Whether the selection is in a quote. */
export const inQuote = (state: EditorState) =>
	depthOf(state.selection.$from, (node) => node.type === N.blockquote) !== undefined;

/** Puts the selected blocks in a quote, or takes them out of theirs. */
export const toggleQuote: Command = (state, dispatch) => {
	const { $from, $to } = state.selection;
	const depth = depthOf($from, (node) => node.type === N.blockquote);
	if (depth !== undefined) {
		if (dispatch === undefined) return true;
		const at = $from.before(depth);
		const quote = $from.node(depth);
		const { tr } = state;
		tr.replaceWith(at, at + quote.nodeSize, quote.content);
		const inside = (pos: number) => Math.max(at, Math.min(tr.doc.content.size, pos - 1));
		tr.setSelection(TextSelection.between(tr.doc.resolve(inside($from.pos)), tr.doc.resolve(inside($to.pos))));
		dispatch(tr.scrollIntoView());
		return true;
	}
	const range = $from.blockRange($to);
	const wrapping = range && findWrapping(range, N.blockquote);
	if (!range || !wrapping) return false;
	dispatch?.(state.tr.wrap(range, wrapping).scrollIntoView());
	return true;
};

/** Where the caret goes once a block is put in: its first line, or the line after it. */
type Caret = "inside" | "after";

/**
 * Puts `node` where the caret is: in place of an empty line, else after the block the caret is in, as deep as it may
 * stand (in a list's item, a quote, a toggle; after a table, not in its cell).
 */
export function insertBlock(make: (state: EditorState) => Node, caret: Caret = "inside"): Command {
	return (state, dispatch) => {
		const { $from, $to } = state.selection;
		const node = make(state);
		const place = placeFor($from, $to, node.type);
		if (place === undefined) return false;
		if (dispatch === undefined) return true;
		const { tr } = state;
		tr.replaceWith(place.from, place.to, node);
		const end = place.from + node.nodeSize;
		if (caret === "inside" && !node.isAtom) tr.setSelection(Selection.near(tr.doc.resolve(place.from + 1), 1));
		else {
			// Typing goes on after it: in the line there, else in a new one.
			const next = tr.doc.resolve(end).nodeAfter;
			if (next === null || !next.isTextblock) tr.insert(end, N.paragraph.create());
			tr.setSelection(TextSelection.create(tr.doc, end + 1));
		}
		dispatch(tr.scrollIntoView());
		return true;
	};
}

function placeFor($from: ResolvedPos, $to: ResolvedPos, type: NodeType): { from: number; to: number } | undefined {
	// From a toggle's title, a new block is the first thing in it.
	if ($from.parent.type === N.toggle_title) {
		const body = $from.after() + 1;
		return { from: body, to: body };
	}
	const { parent } = $from;
	const alone = $from.sameParent($to) && parent.type === N.paragraph && parent.content.size === 0;
	for (let depth = $to.depth; depth > 0; depth--) {
		const container = $to.node(depth - 1);
		if (
			depthOf($to, ({ type: around }) => around === N.table) !== undefined &&
			depth > depthOf($to, ({ type: around }) => around === N.table)!
		)
			continue;
		const index = $to.index(depth - 1);
		if (
			alone &&
			depth === $to.depth &&
			container.canReplaceWith(index, index + 1, type) &&
			container.type !== N.list_item
		)
			return { from: $to.before(depth), to: $to.after(depth) };
		if (container.canReplaceWith(index + 1, index + 1, type)) return { from: $to.after(depth), to: $to.after(depth) };
	}
	return undefined;
}

/** A line below the last block, for a press on the empty room under it: the last line where it is an empty one. */
export const lineBelow: Command = (state, dispatch) => {
	const last = state.doc.lastChild!;
	const { tr } = state;
	if (last.type !== N.paragraph || last.content.size > 0) tr.insert(state.doc.content.size, N.paragraph.create());
	dispatch?.(tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView());
	return true;
};

/** The arrow down at the end of the last block that isn't a line: a line after it. */
export const lineAfterLast: Command = (state, dispatch, view) => {
	const { $from, empty } = state.selection;
	const last = state.doc.lastChild!;
	if (last.type === N.paragraph || last.type === N.heading) return false;
	const inLast = $from.depth > 0 ? $from.index(0) === state.doc.childCount - 1 : $from.nodeAfter === last;
	if (!inLast) return false;
	const atEnd =
		state.selection instanceof NodeSelection ||
		(empty && Selection.atEnd(state.doc).head <= state.selection.head) ||
		(empty &&
			$from.pos + ($from.depth > 0 ? $from.parent.content.size - $from.parentOffset : 0) >=
				Selection.atEnd(state.doc).head &&
			view?.endOfTextblock("down") === true);
	return atEnd && lineBelow(state, dispatch, view);
};

/** Moves the item, or the document's own block, the selection is in past its neighbour. */
export function moveBlock(direction: "up" | "down"): Command {
	return (state, dispatch) => {
		const { $from, $to } = state.selection;
		const depth = depthOf($from, (node) => node.type === N.list_item) ?? ($from.depth === 0 ? 0 : 1);
		const at = depth === 0 ? $from.pos : $from.before(depth);
		const node = state.doc.nodeAt(at);
		if (node === null || $to.pos > at + node.nodeSize) return false;
		return moveAt(at, direction)(state, dispatch);
	};
}

/** Moves the block at `at` past its neighbour, a selection in it with it. */
export function moveAt(at: number, direction: "up" | "down"): Command {
	return (state, dispatch) => {
		const node = state.doc.nodeAt(at);
		if (node === null) return false;
		const end = at + node.nodeSize;
		const other = direction === "up" ? state.doc.resolve(at).nodeBefore : state.doc.resolve(end).nodeAfter;
		if (other === null) return false;
		if (dispatch === undefined) return true;
		const from = direction === "up" ? at - other.nodeSize : at;
		const pair = direction === "up" ? [node, other] : [other, node];
		const tr = state.tr.replaceWith(from, from + node.nodeSize + other.nodeSize, pair);
		const shift = direction === "up" ? -other.nodeSize : other.nodeSize;
		const { selection } = state;
		if (selection.from >= at && selection.to <= end)
			tr.setSelection(
				selection instanceof NodeSelection
					? NodeSelection.create(tr.doc, selection.from + shift)
					: TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift),
			);
		dispatch(tr.scrollIntoView());
		return true;
	};
}

/** Puts a copy of the block at `at` after it. */
export function duplicateAt(at: number): Command {
	return (state, dispatch) => {
		const node = state.doc.nodeAt(at);
		if (node === null) return false;
		dispatch?.(state.tr.insert(at + node.nodeSize, node).scrollIntoView());
		return true;
	};
}

/** Removes the block at `at`; with its last item, a list goes too. */
export function removeAt(at: number): Command {
	return (state, dispatch) => {
		const node = state.doc.nodeAt(at);
		if (node === null) return false;
		dispatch?.(state.tr.deleteRange(at, at + node.nodeSize).scrollIntoView());
		return true;
	};
}

/**
 * Where a block of `type` may stand nearest after `pos`: after the innermost block around it whose container takes one;
 * in place of that block when it is an empty line.
 */
export function gapAfter(
	state: EditorState,
	pos: number,
	type: NodeType,
): { readonly from: number; readonly to: number } {
	const $pos = state.doc.resolve(pos);
	return placeFor($pos, $pos, type) ?? { from: state.doc.content.size, to: state.doc.content.size };
}

/** Containers that go with the last block they hold. */
const EMPTIED = new Set<NodeType>([N.bullet_list, N.ordered_list, N.blockquote, N.list_item]);

/** `node`, from `$from`, as it may stand at `$to`: itself, or a list's item in a list of its own; `undefined` where neither may. */
function standingAt(node: Node, $from: ResolvedPos, $to: ResolvedPos): Node | undefined {
	const index = $to.index();
	const may = (type: NodeType) => $to.parent.canReplaceWith(index, index, type);
	if (may(node.type)) return node;
	if (node.type !== N.list_item || !may($from.parent.type)) return undefined;
	return $from.parent.type.create($from.parent.attrs, node);
}

/** The gap beside the block at `at` (-1 before it, 1 after it) that takes the block at `from`. */
export function gapFor(doc: Node, from: number, at: number, side: -1 | 1): number | undefined {
	const node = doc.nodeAt(from);
	if (node === null) return undefined;
	const $from = doc.resolve(from);
	let $at = doc.resolve(at);
	let to = side === -1 ? at : at + (doc.nodeAt(at)?.nodeSize ?? 0);
	for (;;) {
		if (to > from && to < from + node.nodeSize) return undefined;
		if (standingAt(node, $from, doc.resolve(to)) !== undefined) return to;
		if ($at.depth === 0) return undefined;
		to = side === -1 ? $at.before() : $at.after();
		$at = doc.resolve($at.before());
	}
}

/** Moves the block at `from` to the gap at `to`. */
export function moveTo(from: number, to: number): Command {
	return (state, dispatch) => {
		const { doc, tr } = state;
		const node = doc.nodeAt(from);
		if (node === null || (to >= from && to <= from + node.nodeSize)) return false;
		const $from = doc.resolve(from);
		const moved = standingAt(node, $from, doc.resolve(to));
		if (moved === undefined) return false;
		if (dispatch === undefined) return true;
		let start = from;
		let end = from + node.nodeSize;
		let depth = $from.depth;
		while (depth > 0 && $from.node(depth).childCount === 1 && EMPTIED.has($from.node(depth).type)) {
			start = $from.before(depth);
			end = $from.after(depth);
			depth--;
		}
		const alone = depth > 0 ? $from.node(depth).childCount === 1 : doc.childCount === 1;
		tr.insert(to, moved);
		const first = tr.mapping.map(start, 1);
		const last = tr.mapping.map(end, -1);
		if (alone) tr.replaceWith(first, last, N.paragraph.create());
		else tr.delete(first, last);
		const put = to <= start ? to : to - (end - start) + (alone ? 2 : 0);
		dispatch(tr.setSelection(Selection.near(tr.doc.resolve(put + 1))).scrollIntoView());
		return true;
	};
}
