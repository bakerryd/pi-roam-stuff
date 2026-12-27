// What the person's edits may leave that Markdown has no way to write, put right in the same step of the undo history:
// two lists of one kind and mark in a row are one, a table's first row is its headings and its cells follow their
// column's alignment, only a line of text has a box before it. Others' changes are read from Markdown, so they need
// none; neither does an undo, which goes back to where this was so.

import { type EditorState, Plugin, type Transaction } from "prosemirror-state";
import { canJoin } from "prosemirror-transform";
import { schema } from "../markdown/schema.ts";
import { OUTSIDE } from "./binding.ts";
import { isList } from "./blocks.ts";

const { nodes: N } = schema;

/** Whether `tr` undoes or redoes: ProseMirror's history marks its own transactions by its key. */
export const isHistory = (tr: Transaction) => tr.getMeta("history$") !== undefined;

export const upkeep = new Plugin({
	appendTransaction(transactions, _before, state) {
		if (!transactions.some((tr) => tr.docChanged)) return null;
		if (transactions.some((tr) => tr.getMeta(OUTSIDE) === true || isHistory(tr))) return null;
		const { from, to } = changedRange(transactions, state);
		const tr = state.tr;
		const joins: number[] = [];
		state.doc.nodesBetween(from, to, (node, pos, parent, index) => {
			if (node.type === N.table) {
				shapeTable(tr, node, pos);
				return false;
			}
			if (node.type === N.list_item && node.attrs.checked !== null && node.firstChild!.type !== N.paragraph)
				tr.setNodeAttribute(pos, "checked", null);
			const before = index > 0 ? parent?.child(index - 1) : undefined;
			if (isList(node) && before?.type === node.type && before.attrs.marker === node.attrs.marker) joins.push(pos);
			return !node.isTextblock;
		});
		for (const pos of joins.reverse()) if (canJoin(tr.doc, pos)) tr.join(pos);
		return tr.docChanged ? tr : null;
	},
});

/** Where `transactions` changed `state`'s document, with the blocks beside it. */
function changedRange(transactions: readonly Transaction[], state: EditorState): { from: number; to: number } {
	let from = state.doc.content.size;
	let to = 0;
	transactions.forEach((tr, index) => {
		tr.steps.forEach((step, at) => {
			step.getMap().forEach((_oldFrom, _oldTo, newFrom, newTo) => {
				const rest = tr.mapping.slice(at + 1);
				let start = rest.map(newFrom, -1);
				let end = rest.map(newTo, 1);
				for (const later of transactions.slice(index + 1)) {
					start = later.mapping.map(start, -1);
					end = later.mapping.map(end, 1);
				}
				from = Math.min(from, start);
				to = Math.max(to, end);
			});
		});
	});
	const size = state.doc.content.size;
	return { from: Math.max(0, Math.min(from, size) - 1), to: Math.min(size, to + 2) };
}

function shapeTable(tr: Transaction, table: typeof tr.doc, at: number): void {
	const aligns = table.firstChild!.children.map(({ attrs }) => attrs.align);
	table.forEach((row, rowOffset, rowIndex) => {
		row.forEach((cell, offset, column) => {
			const type = rowIndex === 0 ? N.table_header : N.table_cell;
			const align = aligns[column] ?? null;
			if (cell.type === type && cell.attrs.align === align) return;
			tr.setNodeMarkup(at + 1 + rowOffset + 1 + offset, type, { ...cell.attrs, align });
		});
	});
}
