// The handles of the table the caret is in: one over its column, one beside its row, each with what can be done with
// it; and a plus at its right and its foot for one more.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Command, EditorState } from "prosemirror-state";
import { CellSelection, selectedRect } from "prosemirror-tables";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { alignOf, setAlign } from "../editor/blocks.ts";
import {
	addColumnAfter,
	addColumnBefore,
	addLastColumn,
	addLastRow,
	addRowAfter,
	addRowBefore,
	deleteTable,
	isInTable,
	removeColumn,
	removeRow,
	tableAt,
} from "../editor/tables.ts";
import type { Align } from "../markdown/schema.ts";
import { messages } from "../messages.ts";
import styles from "./doc.module.css";
import { sameOrNone, useEditor, useEditorValue } from "./editor-state.ts";
import {
	AlignCenterIcon,
	AlignLeftIcon,
	AlignRightIcon,
	DownIcon,
	GripIcon,
	LeftIcon,
	PlusIcon,
	RightIcon,
	TrashIcon,
	UpIcon,
} from "./icons.tsx";
import { keepFocus, ToolMenu } from "./tools.tsx";

type Here = {
	readonly pos: number;
	readonly row: number;
	readonly column: number;
	readonly rows: number;
	readonly columns: number;
	readonly align: Align;
};

function hereOf(state: EditorState): Here | undefined {
	const table = isInTable(state) ? tableAt(state) : undefined;
	if (table === undefined) return undefined;
	const { top, left, map } = selectedRect(state);
	return { pos: table.pos, row: top, column: left, rows: map.height, columns: map.width, align: alignOfCell(state) };
}

function alignOfCell(state: EditorState): Align {
	const { $from } = state.selection;
	const cell = state.selection instanceof CellSelection ? state.selection.$anchorCell.nodeAfter : $from.node(-1);
	return (cell?.attrs.align as Align | undefined) ?? alignOf(state);
}

export function TableTools({ frame }: { readonly frame: RefObject<HTMLElement | null> }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const here = useEditorValue(editor, hereOf, sameOrNone);
	const layer = useRef<HTMLDivElement>(null);
	const place = useRef(() => {});
	place.current = () => {
		const element = layer.current;
		const outer = frame.current;
		if (element === null || outer === null || here === undefined || editor.view.isDestroyed) return;
		const dom = editor.view.nodeDOM(here.pos);
		const table = dom instanceof HTMLElement ? dom.querySelector("table") : null;
		const row = table?.rows[here.row];
		const cell = row?.cells[here.column];
		if (table === null || table === undefined || row === undefined || cell === undefined) return;
		const base = outer.getBoundingClientRect();
		// A table wider than the page scrolls in its own frame: what is out of sight there has no handle.
		const shown = (dom as HTMLElement).getBoundingClientRect();
		const at = cell.getBoundingClientRect();
		const line = row.getBoundingClientRect();
		const all = table.getBoundingClientRect();
		const set = (name: string, value: number) => element.style.setProperty(name, `${value}px`);
		const middle = Math.max(shown.left, Math.min(shown.right, at.left + at.width / 2));
		set("--column", middle - base.left);
		set("--row", line.top + line.height / 2 - base.top);
		set("--left", shown.left - base.left);
		set("--top", all.top - base.top);
		set("--right", Math.min(all.right, shown.right) - base.left);
		set("--bottom", all.bottom - base.top);
		set("--width", Math.min(all.right, shown.right) - shown.left);
		set("--height", all.height);
	};
	useLayoutEffect(() => place.current());
	const pos = here?.pos;
	useEffect(() => {
		if (pos === undefined) return;
		const dom = editor.view.nodeDOM(pos);
		const again = () => place.current();
		const observer = new ResizeObserver(again);
		observer.observe(editor.view.dom);
		if (dom instanceof HTMLElement) {
			observer.observe(dom);
			dom.addEventListener("scroll", again, { passive: true });
		}
		return () => {
			observer.disconnect();
			if (dom instanceof HTMLElement) dom.removeEventListener("scroll", again);
		};
	}, [editor, pos]);
	if (here === undefined) return null;
	const run = (command: Command) => () => void editor.run(command);
	const first = here.row === 0;
	return (
		<div className={styles.tableTools} data-doc-table-tools="" ref={layer}>
			<span className={styles.columnHandle}>
				<ToolMenu
					align="center"
					caret={false}
					editor={editor}
					groups={[
						[
							{ name: "column-before", label: t("columnBefore"), icon: LeftIcon, onPick: run(addColumnBefore) },
							{ name: "column-after", label: t("columnAfter"), icon: RightIcon, onPick: run(addColumnAfter) },
						],
						[
							{
								name: "left",
								label: t("alignLeft"),
								icon: AlignLeftIcon,
								checked: here.align === null,
								onPick: run(setAlign(null)),
							},
							{
								name: "center",
								label: t("alignCenter"),
								icon: AlignCenterIcon,
								checked: here.align === "center",
								onPick: run(setAlign("center")),
							},
							{
								name: "right",
								label: t("alignRight"),
								icon: AlignRightIcon,
								checked: here.align === "right",
								onPick: run(setAlign("right")),
							},
						],
						[
							{
								name: "delete-column",
								label: t("deleteColumn"),
								icon: TrashIcon,
								danger: true,
								onPick: run(removeColumn),
							},
							{
								name: "delete-table",
								label: t("deleteTable"),
								icon: TrashIcon,
								danger: true,
								onPick: run(deleteTable),
							},
						],
					]}
					handle="column"
					icon={GripIcon}
					label={t("columnOptions")}
					name="column"
					side="bottom"
				/>
			</span>
			<span className={styles.rowHandle}>
				<ToolMenu
					caret={false}
					editor={editor}
					groups={[
						[
							// The first row is the table's headings: nothing stands above it.
							{
								name: "row-above",
								label: t("rowAbove"),
								icon: UpIcon,
								disabled: first,
								onPick: run(addRowBefore),
							},
							{ name: "row-below", label: t("rowBelow"), icon: DownIcon, onPick: run(addRowAfter) },
						],
						[
							{
								name: "delete-row",
								label: t("deleteRow"),
								icon: TrashIcon,
								danger: true,
								onPick: run(removeRow),
							},
							{
								name: "delete-table",
								label: t("deleteTable"),
								icon: TrashIcon,
								danger: true,
								onPick: run(deleteTable),
							},
						],
					]}
					handle="row"
					icon={GripIcon}
					label={t("rowOptions")}
					name="row"
					side="bottom"
				/>
			</span>
			<button
				aria-label={t("addColumn")}
				className={styles.addColumn}
				data-doc-tool="add-column"
				onClick={run(addLastColumn)}
				onMouseDown={keepFocus}
				title={t("addColumn")}
				type="button"
			>
				<PlusIcon />
			</button>
			<button
				aria-label={t("addRow")}
				className={styles.addRow}
				data-doc-tool="add-row"
				onClick={run(addLastRow)}
				onMouseDown={keepFocus}
				title={t("addRow")}
				type="button"
			>
				<PlusIcon />
			</button>
		</div>
	);
}
