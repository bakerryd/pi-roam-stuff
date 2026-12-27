// The bar at the page's foot: a table, a picture or a video, the lists, everything else a document may hold, and more
// about the document (its words counted, its fonts, its Markdown).

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Node } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { insertBlock, listOf, toggleQuote } from "../editor/blocks.ts";
import type { DocEditor } from "../editor/doc-editor.ts";
import { insertFootnote } from "../editor/footnotes.ts";
import { isInTable, newTable } from "../editor/tables.ts";
import { schema } from "../markdown/schema.ts";
import { messages } from "../messages.ts";
import { todayIso, useDateLabel } from "./dates.ts";
import styles from "./doc.module.css";
import { useEditor, useEditorValue } from "./editor-state.ts";
import {
	BulletsIcon,
	CodeIcon,
	ContentsIcon,
	DateIcon,
	DividerIcon,
	DropdownIcon,
	FootnoteIcon,
	FormulaIcon,
	ImageIcon,
	MediaIcon,
	PlusIcon,
	QuoteIcon,
	TableIcon,
	ToggleIcon,
	VideoIcon,
} from "./icons.tsx";
import { MorePanel, type MoreProps } from "./more.tsx";
import { useListChoices } from "./selection-bar.tsx";
import { Tool, ToolMenu } from "./tools.tsx";

const { nodes: N } = schema;

const inTable = (state: EditorState) => isInTable(state);
const listNow = (state: EditorState) => listOf(state)?.kind;

/** The bar (see the file's head); without `writable`, more about the document alone. */
export function InsertBar({
	writable,
	onPick,
	more,
}: {
	readonly writable: boolean;
	/** Asks the device for a picture or a video to add. */
	readonly onPick: (kind: "image" | "video") => void;
	readonly more: MoreProps;
}) {
	const editor = useEditor();
	return (
		<div className={styles.insertBar} data-doc-insert-bar="" role="toolbar">
			{writable ? <Inserts editor={editor} onPick={onPick} /> : null}
			<MorePanel {...more} />
		</div>
	);
}

function Inserts({
	editor,
	onPick,
}: {
	readonly editor: DocEditor;
	readonly onPick: (kind: "image" | "video") => void;
}) {
	const { t } = useMessages(messages);
	const table = useEditorValue(editor, inTable);
	const list = useEditorValue(editor, listNow);
	const lists = useListChoices(editor, list);
	const dateLabel = useDateLabel();
	const put =
		(...args: Parameters<typeof insertBlock>) =>
		() =>
			void editor.run(insertBlock(...args));
	const chip = (make: () => Node) => () =>
		void editor.run((state, dispatch) => {
			if (!state.selection.$to.parent.inlineContent || state.selection.$to.parent.type.spec.code === true)
				return false;
			const node = make();
			dispatch?.(state.tr.replaceSelectionWith(node).insertText(" ").scrollIntoView());
			return true;
		});
	return (
		<>
			{/* Markdown has no table in a table's cell. */}
			<Tool disabled={table} icon={TableIcon} label={t("table")} name="table" onPress={put(() => newTable(3, 3))} />
			<ToolMenu
				editor={editor}
				groups={[
					[
						{ name: "image", label: t("image"), icon: ImageIcon, onPick: () => onPick("image") },
						{ name: "video", label: t("video"), icon: VideoIcon, onPick: () => onPick("video") },
					],
				]}
				icon={MediaIcon}
				label={t("media")}
				name="media"
			/>
			<ToolMenu
				editor={editor}
				groups={[
					[
						...lists,
						{
							name: "toggle",
							label: t("toggleList"),
							icon: ToggleIcon,
							onPick: put(() =>
								N.toggle.create(null, [
									N.toggle_title.create(),
									N.toggle_body.create(null, N.paragraph.create()),
								]),
							),
						},
					],
				]}
				icon={BulletsIcon}
				label={t("list")}
				name="lists"
			/>
			<ToolMenu
				editor={editor}
				groups={[
					[
						{ name: "quote", label: t("quote"), icon: QuoteIcon, onPick: () => void editor.run(toggleQuote) },
						{
							name: "code-block",
							label: t("codeBlock"),
							icon: CodeIcon,
							onPick: put(() => N.code_block.create()),
						},
						{
							name: "divider",
							label: t("divider"),
							icon: DividerIcon,
							onPick: put(() => N.divider.create(), "after"),
						},
						{
							name: "contents",
							label: t("contents"),
							icon: ContentsIcon,
							onPick: put(() => N.contents.create(), "after"),
						},
						{ name: "formula", label: t("formula"), icon: FormulaIcon, onPick: put(() => N.math_block.create()) },
					],
					[
						{
							name: "dropdown",
							label: t("dropdown"),
							icon: DropdownIcon,
							onPick: chip(() =>
								N.dropdown.create({
									value: t("dropdownFirst"),
									options: [t("dropdownFirst"), t("dropdownSecond"), t("dropdownThird")],
								}),
							),
						},
						{
							name: "date",
							label: t("date"),
							icon: DateIcon,
							onPick: chip(() => {
								const iso = todayIso();
								return N.date.create({ iso, label: dateLabel(iso) });
							}),
						},
						{
							name: "footnote",
							label: t("footnote"),
							icon: FootnoteIcon,
							onPick: () => void editor.run(insertFootnote),
						},
					],
				]}
				icon={PlusIcon}
				label={t("add")}
				name="insert"
			/>
		</>
	);
}
