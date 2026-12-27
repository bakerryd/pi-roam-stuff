// The bar over selected words: their style, marks and colours, lists, alignment, a link, a reaction and a comment. It
// stands over the selection's first line, at the text's left edge as far as the words allow, and under the last line
// where there is no room above. A reader who can't write gets the reaction and the comment alone.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { toggleMark } from "prosemirror-commands";
import type { MarkType } from "prosemirror-model";
import { AllSelection, type Command, type EditorState, TextSelection } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
	alignOf,
	inQuote,
	type LineStyle,
	type ListKind,
	lineStyleOf,
	listOf,
	setAlign,
	setLineStyle,
	toggleList,
	toggleQuote,
} from "../editor/blocks.ts";
import type { DocEditor } from "../editor/doc-editor.ts";
import type { Align } from "../markdown/schema.ts";
import { schema } from "../markdown/schema.ts";
import { messages } from "../messages.ts";
import { COLOURS, type Colour } from "./colours.ts";
import { ReactionGrid } from "./comments.tsx";
import styles from "./doc.module.css";
import { sameOrNone, useEditor, useEditorValue } from "./editor-state.ts";
import {
	AlignCenterIcon,
	AlignLeftIcon,
	AlignRightIcon,
	BoldIcon,
	BracesIcon,
	BulletsIcon,
	ChecklistIcon,
	ClearIcon,
	CommentIcon,
	ItalicIcon,
	LinkIcon,
	NumbersIcon,
	ReactIcon,
	StrikeIcon,
	SubscriptIcon,
	SuperscriptIcon,
	UnderlineIcon,
} from "./icons.tsx";
import { LinkForm } from "./link.tsx";
import { type Choice, Divide, keepFocus, keysText, Tool, ToolMenu, ToolPanel } from "./tools.tsx";

const { marks: M } = schema;

/** What the bar shows of the selection. */
type Selected = {
	readonly from: number;
	readonly to: number;
	readonly style: LineStyle | undefined;
	readonly quote: boolean;
	readonly list: ListKind | undefined;
	readonly align: Align;
	readonly strong: boolean;
	readonly em: boolean;
	readonly underline: boolean;
	readonly strike: boolean;
	readonly superscript: boolean;
	readonly subscript: boolean;
	readonly code: boolean;
	readonly link: boolean;
	readonly ink: string | undefined;
	readonly paper: string | undefined;
	readonly suggesting: boolean;
};

/** Whether every selected word has `type`. */
function marked(state: EditorState, type: MarkType): boolean {
	let all = true;
	let any = false;
	for (const { $from, $to } of state.selection.ranges)
		state.doc.nodesBetween($from.pos, $to.pos, (node) => {
			if (!node.isText || node.text!.trim() === "") return;
			any = true;
			all &&= type.isInSet(node.marks) !== undefined;
		});
	return any && all;
}

/** The selected words' first colour of `type`; `""` for its plain one. */
function colourOf(state: EditorState, type: MarkType): string | undefined {
	let found: string | undefined;
	const { from, to } = state.selection;
	state.doc.nodesBetween(from, to, (node) => {
		const mark = type.isInSet(node.marks);
		if (node.isText && mark !== undefined) found ??= (mark.attrs.color as string | null) ?? "";
	});
	return found;
}

function selectedOf(state: EditorState, { mode }: DocEditor): Selected | undefined {
	const { selection } = state;
	const words =
		selection instanceof TextSelection || selection instanceof AllSelection || selection instanceof CellSelection;
	if (!words || selection.empty) return undefined;
	if (
		!(selection instanceof CellSelection) &&
		state.doc.textBetween(selection.from, selection.to, " ", "\u25a1").trim() === ""
	)
		return undefined;
	const code = selection.$from.parent.type.spec.code === true;
	return {
		from: selection.from,
		to: selection.to,
		style: lineStyleOf(state),
		quote: inQuote(state),
		list: listOf(state)?.kind,
		align: alignOf(state),
		strong: marked(state, M.strong),
		em: marked(state, M.em),
		underline: marked(state, M.underline),
		strike: marked(state, M.strike),
		superscript: marked(state, M.superscript),
		subscript: marked(state, M.subscript),
		code: code || marked(state, M.code),
		link: marked(state, M.link),
		ink: colourOf(state, M.color),
		paper: colourOf(state, M.highlight),
		suggesting: mode === "suggesting",
	};
}

/** The bar's selection, `undefined` while there is none to show it for (a drag under way, the focus elsewhere). */
function useSelected(editor: DocEditor, open: boolean): Selected | undefined {
	const selected = useEditorValue(editor, selectedOf, sameOrNone);
	const focused = useEditorValue(editor, hasFocus);
	const [dragging, setDragging] = useState(false);
	useEffect(() => {
		const { dom } = editor.view;
		const page = dom.ownerDocument;
		const down = (event: PointerEvent) => {
			if (event.button === 0) setDragging(true);
		};
		const up = () => setDragging(false);
		dom.addEventListener("pointerdown", down);
		page.addEventListener("pointerup", up);
		page.addEventListener("pointercancel", up);
		return () => {
			dom.removeEventListener("pointerdown", down);
			page.removeEventListener("pointerup", up);
			page.removeEventListener("pointercancel", up);
		};
	}, [editor]);
	return !dragging && (focused || open) ? selected : undefined;
}

const hasFocus = (_state: EditorState, { view }: DocEditor) => view.hasFocus();

/** What a comment or a reaction is about, and where it stands. */
export type Commented = { readonly from: number; readonly to: number };

/** The bar (see the file's head). */
export function SelectionBar({
	writable,
	onComment,
	onReact,
	linkAsked,
}: {
	readonly writable: boolean;
	/** Starts a comment; `undefined` where comments go nowhere. */
	readonly onComment: ((about: Commented) => void) | undefined;
	readonly onReact: ((about: Commented, reaction: string) => void) | undefined;
	/** The link's form asked for by a key, a new number each time. */
	readonly linkAsked: number;
}) {
	const editor = useEditor();
	const [open, setOpen] = useState(false);
	const selected = useSelected(editor, open);
	if (selected === undefined) return null;
	const about = { from: selected.from, to: selected.to };
	const talk =
		onComment === undefined ? null : (
			<Talk onComment={() => onComment(about)} onOpen={setOpen} onReact={(reaction) => onReact?.(about, reaction)} />
		);
	if (!writable && talk === null) return null;
	return (
		<Over editor={editor} from={selected.from} to={selected.to}>
			{writable ? (
				<>
					<Formats linkAsked={linkAsked} onOpen={setOpen} selected={selected} />
					{talk === null ? null : <Divide />}
				</>
			) : null}
			{talk}
		</Over>
	);
}

/** The bar's place (see the file's head): measured before it is painted, again as the page's layout changes. */
function Over({
	editor,
	from,
	to,
	children,
}: {
	readonly editor: DocEditor;
	readonly from: number;
	readonly to: number;
	readonly children: ReactNode;
}) {
	const bar = useRef<HTMLDivElement>(null);
	const place = useCallback(() => {
		const element = bar.current;
		const root = element?.offsetParent;
		if (element === null || root === null || root === undefined || editor.view.isDestroyed) return;
		const { view } = editor;
		const size = view.state.doc.content.size;
		const start = view.coordsAtPos(Math.min(from, size), 1);
		const end = view.coordsAtPos(Math.min(to, size), -1);
		const frame = root.getBoundingClientRect();
		const text = view.dom.getBoundingClientRect();
		const width = element.offsetWidth;
		const height = element.offsetHeight;
		const most = Math.max(frame.left + 8, Math.min(text.right, frame.right - 8) - width);
		const left = Math.min(Math.max(Math.max(frame.left + 8, text.left), start.left - width + 48), most);
		const scroller = scrollerOf(root as HTMLElement).getBoundingClientRect();
		const above = start.top - height - 10;
		const top = above > scroller.top + 48 ? above : Math.min(end.bottom + 10, scroller.bottom - height - 64);
		element.style.left = `${left - frame.left}px`;
		element.style.top = `${top - frame.top}px`;
		element.style.visibility = "visible";
	}, [editor, from, to]);
	// After every render too: what the bar shows changes its width.
	useLayoutEffect(place);
	useEffect(() => {
		const observer = new ResizeObserver(place);
		observer.observe(editor.view.dom);
		return () => observer.disconnect();
	}, [editor, place]);
	return (
		<div className={styles.selectionBar} data-doc-selection-bar="" onMouseDown={keepFocus} ref={bar} role="toolbar">
			{children}
		</div>
	);
}

/** The nearest element around `element` that scrolls, else the page. */
export function scrollerOf(element: HTMLElement): HTMLElement {
	for (let parent: HTMLElement | null = element; parent !== null; parent = parent.parentElement) {
		const { overflowY } = getComputedStyle(parent);
		if (overflowY === "auto" || overflowY === "scroll") return parent;
	}
	return element.ownerDocument.documentElement;
}

/** A style's name, and its size as the style menu shows it: beside each other, not what a screen measures. */
export const STYLES = [
	{ style: 1, name: "title", size: 26, keys: "Alt-Mod-1" },
	{ style: 2, name: "heading1", size: 18, keys: "Alt-Mod-2" },
	{ style: 3, name: "heading2", size: 14, keys: "Alt-Mod-3" },
	{ style: 4, name: "heading3", size: 12, keys: "Alt-Mod-4" },
	{ style: "body", name: "body", size: 11, keys: "Alt-Mod-0" },
] as const;

const LISTS = [
	{ kind: "bullet", name: "bulleted", icon: BulletsIcon, keys: "Shift-Mod-8" },
	{ kind: "ordered", name: "numbered", icon: NumbersIcon, keys: "Shift-Mod-7" },
	{ kind: "task", name: "checklist", icon: ChecklistIcon, keys: "Shift-Mod-9" },
] as const;

/** The lists as choices, for the bar and the document's own. */
export function useListChoices(editor: DocEditor, now: ListKind | undefined): readonly Choice[] {
	const { t } = useMessages(messages);
	return LISTS.map(({ kind, name, icon, keys }) => ({
		name,
		label: t(name),
		icon,
		keys,
		checked: now === kind,
		onPick: () => void editor.run(toggleList(kind)),
	}));
}

/** The marks, styles and lists of the selected words. */
function Formats({
	selected,
	linkAsked,
	onOpen,
}: {
	readonly selected: Selected;
	readonly linkAsked: number;
	readonly onOpen: (open: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const lists = useListChoices(editor, selected.list);
	const mark = (type: MarkType, attrs?: object) => () => void editor.run(toggleMark(type, attrs));
	const style = STYLES.find((one) => one.style === selected.style);
	const smaller = typeof selected.style === "number" && selected.style > 4;
	return (
		<>
			<ToolMenu
				onOpen={onOpen}
				align="start"
				editor={editor}
				groups={[
					STYLES.map((one) => ({
						name: one.name,
						label: (
							<span className={styles.styleName} data-style={one.style}>
								{t(one.name)}
							</span>
						),
						keys: one.keys,
						checked: selected.style === one.style,
						onPick: () => void editor.run(setLineStyle(one.style)),
					})),
					[
						{
							name: "quote",
							label: t("quote"),
							checked: selected.quote,
							onPick: () => void editor.run(toggleQuote),
						},
					],
				]}
				label={t("style")}
				name="style"
				side="bottom"
				trigger={
					<span className={styles.styleShown}>
						{style === undefined ? t(smaller ? "heading3" : "style") : t(style.name)}
						<span className={styles.size}>{style?.size ?? (smaller ? 11 : "")}</span>
					</span>
				}
			/>
			<Tool
				icon={BoldIcon}
				keys={keysText("Mod-B")}
				label={t("bold")}
				name="bold"
				onPress={mark(M.strong)}
				pressed={selected.strong}
			/>
			<Tool
				icon={ItalicIcon}
				keys={keysText("Mod-I")}
				label={t("italic")}
				name="italic"
				onPress={mark(M.em)}
				pressed={selected.em}
			/>
			<span className={styles.pair}>
				<Tool
					icon={UnderlineIcon}
					keys={keysText("Mod-U")}
					label={t("underline")}
					name="underline"
					onPress={mark(M.underline)}
					pressed={selected.underline}
				/>
				<ToolMenu
					onOpen={onOpen}
					editor={editor}
					groups={[
						[
							{
								name: "strike",
								label: t("strike"),
								icon: StrikeIcon,
								keys: "Shift-Mod-X",
								checked: selected.strike,
								onPick: mark(M.strike),
							},
							{
								name: "superscript",
								label: t("superscript"),
								icon: SuperscriptIcon,
								keys: "Mod-.",
								checked: selected.superscript,
								onPick: mark(M.superscript),
							},
							{
								name: "subscript",
								label: t("subscript"),
								icon: SubscriptIcon,
								keys: "Mod-,",
								checked: selected.subscript,
								onPick: mark(M.subscript),
							},
						],
						[
							{
								name: "clear",
								label: t("clearFormats"),
								icon: ClearIcon,
								onPick: () => void editor.run(clearFormats),
							},
						],
					]}
					label={t("moreFormats")}
					name="formats"
					side="bottom"
				/>
			</span>
			<Tool
				icon={BracesIcon}
				keys={keysText("Mod-E")}
				label={t("inlineCode")}
				name="code"
				onPress={mark(M.code)}
				pressed={selected.code}
			/>
			<ToolPanel
				editor={editor}
				label={t("textColour")}
				name="colour"
				onOpen={onOpen}
				side="bottom"
				trigger={
					<span className={styles.swatchShown} data-ink={selected.ink}>
						A
					</span>
				}
			>
				{(close) => (
					<Swatches
						kind="ink"
						now={selected.ink}
						onPick={(colour) => {
							editor.run(colour === undefined ? removeMark(M.color) : setMark(M.color, { color: colour.ink }));
							close();
						}}
					/>
				)}
			</ToolPanel>
			<ToolPanel
				editor={editor}
				label={t("highlight")}
				name="highlight"
				onOpen={onOpen}
				side="bottom"
				trigger={<span className={styles.swatchShown} data-paper={selected.paper ?? "none"} />}
			>
				{(close) => (
					<Swatches
						kind="paper"
						now={selected.paper}
						onPick={(colour) => {
							// Yellow is Markdown's own highlight, without a colour named.
							const color = colour?.name === "yellow" ? null : colour?.paper;
							editor.run(colour === undefined ? removeMark(M.highlight) : setMark(M.highlight, { color }));
							close();
						}}
					/>
				)}
			</ToolPanel>
			<Divide />
			<ToolMenu
				onOpen={onOpen}
				active={selected.list !== undefined}
				editor={editor}
				groups={[lists]}
				icon={LISTS.find(({ kind }) => kind === selected.list)?.icon ?? BulletsIcon}
				label={t("list")}
				name="list"
				side="bottom"
			/>
			<ToolMenu
				onOpen={onOpen}
				editor={editor}
				groups={[
					[
						{
							name: "left",
							label: t("alignLeft"),
							icon: AlignLeftIcon,
							checked: selected.align === null,
							onPick: () => void editor.run(setAlign(null)),
						},
						{
							name: "center",
							label: t("alignCenter"),
							icon: AlignCenterIcon,
							checked: selected.align === "center",
							onPick: () => void editor.run(setAlign("center")),
						},
						{
							name: "right",
							label: t("alignRight"),
							icon: AlignRightIcon,
							checked: selected.align === "right",
							onPick: () => void editor.run(setAlign("right")),
						},
					],
				]}
				icon={
					selected.align === "center"
						? AlignCenterIcon
						: selected.align === "right"
							? AlignRightIcon
							: AlignLeftIcon
				}
				label={t("align")}
				name="align"
				side="bottom"
			/>
			<ToolPanel
				active={selected.link}
				caret
				editor={editor}
				icon={LinkIcon}
				keepSelection
				label={t("link")}
				name="link"
				onOpen={onOpen}
				open={linkAsked}
				side="bottom"
			>
				{(close) => <LinkForm onDone={close} />}
			</ToolPanel>
		</>
	);
}

/** A reaction and a comment on the selected words. */
function Talk({
	onReact,
	onComment,
	onOpen,
}: {
	readonly onReact: (reaction: string) => void;
	readonly onComment: () => void;
	readonly onOpen: (open: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	return (
		<>
			<ToolPanel
				align="end"
				editor={editor}
				icon={ReactIcon}
				label={t("react")}
				name="react"
				onOpen={onOpen}
				side="bottom"
			>
				{(close) => (
					<ReactionGrid
						onPick={(reaction) => {
							onReact(reaction);
							close();
						}}
					/>
				)}
			</ToolPanel>
			<Tool icon={CommentIcon} label={t("comment")} name="comment" onPress={onComment} />
		</>
	);
}

/** Colours to pick, the first none. */
function Swatches({
	kind,
	now,
	onPick,
}: {
	readonly kind: "ink" | "paper";
	readonly now: string | undefined;
	readonly onPick: (colour: Colour | undefined) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.swatches}>
			<button
				aria-label={t("colourDefault")}
				aria-pressed={now === undefined}
				className={styles.swatch}
				data-doc-colour="none"
				data-ink={kind === "ink" ? "none" : undefined}
				data-paper={kind === "paper" ? "none" : undefined}
				onClick={() => onPick(undefined)}
				onMouseDown={keepFocus}
				title={t("colourDefault")}
				type="button"
			>
				{kind === "ink" ? "A" : ""}
			</button>
			{COLOURS.map((colour) => (
				<button
					aria-label={t(colour.name)}
					aria-pressed={now === colour[kind] || (kind === "paper" && now === "" && colour.name === "yellow")}
					className={styles.swatch}
					data-doc-colour={colour.name}
					data-ink={kind === "ink" ? colour.ink : undefined}
					data-paper={kind === "paper" ? colour.paper : undefined}
					key={colour.name}
					onClick={() => onPick(colour)}
					onMouseDown={keepFocus}
					title={t(colour.name)}
					type="button"
				>
					{kind === "ink" ? "A" : ""}
				</button>
			))}
		</div>
	);
}

/** Marks the selected words `type`, in place of another of its kind. */
function setMark(type: MarkType, attrs: object): Command {
	return (state, dispatch) => {
		const { tr } = state;
		for (const { $from, $to } of state.selection.ranges) tr.addMark($from.pos, $to.pos, type.create(attrs));
		dispatch?.(tr);
		return true;
	};
}

function removeMark(type: MarkType): Command {
	return (state, dispatch) => {
		const { tr } = state;
		for (const { $from, $to } of state.selection.ranges) tr.removeMark($from.pos, $to.pos, type);
		dispatch?.(tr);
		return true;
	};
}

/** Takes every mark but a suggestion's off the selected words. */
const clearFormats: Command = (state, dispatch) => {
	const { tr } = state;
	for (const { $from, $to } of state.selection.ranges)
		for (const type of Object.values(M))
			if (type !== M.insertion && type !== M.deletion && type !== M.soft_break)
				tr.removeMark($from.pos, $to.pos, type);
	dispatch?.(tr);
	return true;
};
