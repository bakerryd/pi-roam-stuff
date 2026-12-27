// Tables, as Markdown has them: a first row of headings, columns with an alignment, cells of one line. The commands are
// ProseMirror's; what they leave otherwise (a heading's cell in another row, a cell aligned unlike its column) the
// document's own upkeep puts right (`upkeep.ts`).

import type { Node } from "prosemirror-model";
import type { Command, EditorState } from "prosemirror-state";
import {
	addColumn,
	addColumnAfter,
	addColumnBefore,
	addRow,
	addRowAfter,
	addRowBefore,
	deleteColumn,
	deleteRow,
	deleteTable,
	goToNextCell,
	isInTable,
	selectedRect,
} from "prosemirror-tables";
import { schema } from "../markdown/schema.ts";

const { nodes: N } = schema;

export { addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, deleteTable, isInTable };

/** An empty table of `rows` rows, the first its headings, and `columns` columns. */
export function newTable(rows: number, columns: number): Node {
	const row = (type: typeof N.table_cell) =>
		N.table_row.create(
			null,
			Array.from({ length: columns }, () => type.create(null, N.paragraph.create())),
		);
	return N.table.create(null, [row(N.table_header), ...Array.from({ length: rows - 1 }, () => row(N.table_cell))]);
}

/** One more row at the table's foot. */
export const addLastRow: Command = (state, dispatch) => {
	if (!isInTable(state)) return false;
	const rect = selectedRect(state);
	dispatch?.(addRow(state.tr, rect, rect.map.height));
	return true;
};

/** One more column at the table's right. */
export const addLastColumn: Command = (state, dispatch) => {
	if (!isInTable(state)) return false;
	const rect = selectedRect(state);
	dispatch?.(addColumn(state.tr, rect, rect.map.width));
	return true;
};

/** Removes the selected rows, or the table with its last one. */
export const removeRow: Command = (state, dispatch) => {
	if (!isInTable(state)) return false;
	const { top, bottom, map } = selectedRect(state);
	return (bottom - top >= map.height ? deleteTable : deleteRow)(state, dispatch);
};

/** Removes the selected columns, or the table with its last one. */
export const removeColumn: Command = (state, dispatch) => {
	if (!isInTable(state)) return false;
	const { left, right, map } = selectedRect(state);
	return (right - left >= map.width ? deleteTable : deleteColumn)(state, dispatch);
};

/** Tab in a table: the next cell, or a new row's first after the last. */
export const nextCell: Command = (state, dispatch, view) => {
	if (!isInTable(state)) return false;
	if (goToNextCell(1)(state, dispatch, view)) return true;
	if (dispatch === undefined) return true;
	const rect = selectedRect(state);
	dispatch(addRow(state.tr, rect, rect.map.height));
	if (view !== undefined) goToNextCell(1)(view.state, view.dispatch, view);
	return true;
};

export const previousCell: Command = goToNextCell(-1);

/** The table around the selection, with where it stands; `undefined` outside one. */
export function tableAt(state: EditorState): { readonly node: Node; readonly pos: number } | undefined {
	const { $from } = state.selection;
	for (let depth = $from.depth; depth > 0; depth--)
		if ($from.node(depth).type === N.table) return { node: $from.node(depth), pos: $from.before(depth) };
	return undefined;
}
