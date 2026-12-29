// The grip beside the block the pointer is at: dragged, it moves the block (a list's item on its own); pressed, it
// lists what can be done with it.

import { Menu, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { setBlockType } from "prosemirror-commands";
import { type Command, NodeSelection, TextSelection } from "prosemirror-state";
import { type DragEvent, type RefObject, useEffect, useRef, useState } from "react";
import {
	duplicateAt,
	gapFor,
	moveAt,
	moveTo,
	removeAt,
	setLineStyle,
	toggleList,
	toggleQuote,
} from "../editor/blocks.ts";
import type { DocEditor } from "../editor/doc-editor.ts";
import { schema } from "../markdown/schema.ts";
import { messages } from "../messages.ts";
import styles from "./doc.module.css";
import { useEditor } from "./editor-state.ts";
import {
	BulletsIcon,
	ChecklistIcon,
	CodeIcon,
	DownIcon,
	DuplicateIcon,
	GripIcon,
	NumbersIcon,
	QuoteIcon,
	TrashIcon,
	UpIcon,
} from "./icons.tsx";
import { STYLES } from "./selection-bar.tsx";
import { type Choice, Choices } from "./tools.tsx";

const { nodes: N } = schema;

type Place = { readonly pos: number; readonly top: number; readonly left: number };

/** The block the pointer is at height `y` of, and where its grip stands in `frame`. */
function placeAt({ view }: DocEditor, y: number, frame: HTMLElement): Place | undefined {
	const text = view.dom.getBoundingClientRect();
	if (y < text.top || y > text.bottom) return undefined;
	const style = getComputedStyle(view.dom);
	// Inside an item's own words, wherever its list indents them to.
	const at = view.posAtCoords({ left: text.right - Number.parseFloat(style.paddingRight) - 24, top: y });
	if (at === null) return undefined;
	const { doc } = view.state;
	let pos: number | undefined;
	if (at.inside >= 0 && doc.nodeAt(at.inside)?.isBlock === true && doc.resolve(at.inside).parent.type !== N.table_row)
		pos = at.inside;
	const $at = doc.resolve(pos === undefined ? at.pos : Math.min(pos + 1, doc.content.size));
	for (let depth = $at.depth; depth > 0; depth--) {
		const node = $at.node(depth);
		const parent = $at.node(depth - 1);
		if (node.type === N.list_item || parent.type === N.doc || parent.type === N.toggle_body) {
			pos = $at.before(depth);
			break;
		}
	}
	// A block without a depth of its own: a picture, a line.
	if ($at.depth === 0) pos = at.inside >= 0 ? at.inside : undefined;
	if (pos === undefined) return undefined;
	const node = doc.nodeAt(pos);
	const dom = view.nodeDOM(pos);
	if (node === null || !(dom instanceof HTMLElement)) return undefined;
	const box = dom.getBoundingClientRect();
	const outer = frame.getBoundingClientRect();
	const first = firstLine(view, pos, box);
	// An item's sign stands before its words, a subchapter's square too.
	const signed = node.type === N.list_item || (node.type === N.heading && node.attrs.level === 3);
	return { pos, top: first - outer.top - 12, left: box.left - outer.left - (signed ? 44 : 28) };
}

/** The middle of the first line of the block at `pos`. */
function firstLine(view: DocEditor["view"], pos: number, box: DOMRect): number {
	const { node } = { node: view.state.doc.nodeAt(pos)! };
	let depth = 1;
	for (let inner = node; inner.isBlock && !inner.isTextblock && inner.firstChild !== null; inner = inner.firstChild)
		depth++;
	if (node.isAtom || node.isLeaf || node.type.spec.code === true)
		return Math.min(box.top + 16, (box.top + box.bottom) / 2);
	const line = view.coordsAtPos(Math.min(pos + depth, view.state.doc.content.size));
	return (line.top + line.bottom) / 2;
}

/** Where a dragged block would go, and the line that says so in the page. */
type Gap = { readonly to: number; readonly top: number; readonly left: number; readonly width: number };

/** The gap nearest height `y` for the block at `from`. */
function gapAt(editor: DocEditor, from: number, y: number, frame: HTMLElement): Gap | undefined {
	const { view } = editor;
	const text = view.dom.getBoundingClientRect();
	const outer = frame.getBoundingClientRect();
	const { doc } = view.state;
	if (y <= text.top || y >= text.bottom) {
		const to = y <= text.top ? 0 : doc.content.size;
		return {
			to,
			top: (y <= text.top ? text.top - 4 : text.bottom + 2) - outer.top,
			left: text.left - outer.left,
			width: text.width,
		};
	}
	const at = placeAt(editor, y, frame);
	if (at === undefined) return undefined;
	const dom = view.nodeDOM(at.pos);
	if (!(dom instanceof HTMLElement)) return undefined;
	const box = dom.getBoundingClientRect();
	const side = y < box.top + box.height / 2 ? -1 : 1;
	const to = gapFor(doc, from, at.pos, side);
	if (to === undefined) return undefined;
	const beside = side === -1 ? doc.resolve(to).nodeAfter : doc.resolve(to).nodeBefore;
	const shown = view.nodeDOM(side === -1 ? to : to - (beside?.nodeSize ?? 0));
	const line = shown instanceof HTMLElement ? shown.getBoundingClientRect() : box;
	return {
		to,
		top: (side === -1 ? line.top - 5 : line.bottom + 2) - outer.top,
		left: line.left - outer.left,
		width: text.right - line.left,
	};
}

/** The grip (see the file's head), for the page `frame` holds. */
export function BlockHandle({ frame }: { readonly frame: RefObject<HTMLElement | null> }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const popup = usePopup();
	const [place, setPlace] = useState<Place>();
	const grip = useRef<HTMLButtonElement>(null);
	const busy = useRef(false);
	busy.current = popup.open;
	/** The block being dragged, and the gap it would go to, as a line there. */
	const dragged = useRef<number>(undefined);
	const [gap, setGap] = useState<Gap>();
	useEffect(() => {
		const element = frame.current;
		if (element === null) return;
		let asked: number | undefined;
		let y = 0;
		const look = () => {
			asked = undefined;
			if (busy.current || editor.view.isDestroyed) return;
			const now = placeAt(editor, y, element);
			setPlace((before) =>
				before?.pos === now?.pos && before?.top === now?.top && before?.left === now?.left ? before : now,
			);
		};
		const move = (event: PointerEvent) => {
			if (event.pointerType === "touch" || event.buttons !== 0) return;
			// On the grip itself: it stays.
			if (grip.current?.contains(event.target as Node) === true) return;
			y = event.clientY;
			asked ??= requestAnimationFrame(look);
		};
		const leave = () => {
			if (!busy.current) setPlace(undefined);
		};
		element.addEventListener("pointermove", move);
		element.addEventListener("pointerleave", leave);
		// Typing moves what is under the pointer: the grip is out of the way until it moves again.
		const keys = () => leave();
		editor.view.dom.addEventListener("keydown", keys);
		return () => {
			element.removeEventListener("pointermove", move);
			element.removeEventListener("pointerleave", leave);
			editor.view.dom.removeEventListener("keydown", keys);
			if (asked !== undefined) cancelAnimationFrame(asked);
		};
	}, [editor, frame]);
	useEffect(() => {
		const element = frame.current;
		if (element === null) return;
		// Before ProseMirror, whose own drops go by the character under the pointer: a block goes by its height.
		const over = (event: globalThis.DragEvent) => {
			if (dragged.current === undefined) return;
			event.preventDefault();
			event.stopPropagation();
			const now = gapAt(editor, dragged.current, event.clientY, element);
			if (event.dataTransfer !== null) event.dataTransfer.dropEffect = now === undefined ? "none" : "move";
			setGap((before) => (before?.to === now?.to && before?.top === now?.top ? before : now));
		};
		const drop = (event: globalThis.DragEvent) => {
			if (dragged.current === undefined) return;
			event.preventDefault();
			event.stopPropagation();
			const now = gapAt(editor, dragged.current, event.clientY, element);
			if (now !== undefined) editor.run(moveTo(dragged.current, now.to));
			dragged.current = undefined;
			setGap(undefined);
			setPlace(undefined);
		};
		element.addEventListener("dragover", over, true);
		element.addEventListener("drop", drop, true);
		return () => {
			element.removeEventListener("dragover", over, true);
			element.removeEventListener("drop", drop, true);
		};
	}, [editor, frame]);
	if (place === undefined) return null;
	const { pos } = place;
	const drag = (event: DragEvent) => {
		const { view } = editor;
		const selection = NodeSelection.create(view.state.doc, pos);
		view.dispatch(view.state.tr.setSelection(selection));
		const slice = selection.content();
		const { dom, text } = view.serializeForClipboard(slice);
		event.dataTransfer.clearData();
		event.dataTransfer.setData("text/html", dom.innerHTML);
		event.dataTransfer.setData("text/plain", text);
		event.dataTransfer.effectAllowed = "copyMove";
		const drawn = view.nodeDOM(pos);
		if (drawn instanceof HTMLElement) event.dataTransfer.setDragImage(drawn, 0, 0);
		dragged.current = pos;
	};
	return (
		<Menu.Root modal={false} popup={popup}>
			<button
				aria-label={t("blockOptions")}
				className={styles.grip}
				data-doc-grip=""
				data-open={popup.open ? "" : undefined}
				draggable
				onClick={() => popup.onOpenChange(true)}
				onDragEnd={() => {
					dragged.current = undefined;
					setGap(undefined);
					setPlace(undefined);
				}}
				onDragStart={drag}
				ref={grip}
				style={{ insetBlockStart: `${place.top}px`, insetInlineStart: `${place.left}px` }}
				title={t("blockOptions")}
				type="button"
			>
				<GripIcon />
			</button>
			<BlockMenu anchor={grip} pos={pos} />
			{gap === undefined ? null : (
				<div
					className={styles.dropLine}
					style={{
						insetBlockStart: `${gap.top}px`,
						insetInlineStart: `${gap.left}px`,
						inlineSize: `${gap.width}px`,
					}}
				/>
			)}
		</Menu.Root>
	);
}

function BlockMenu({ pos, anchor }: { readonly pos: number; readonly anchor: RefObject<HTMLElement | null> }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const node = editor.state.doc.nodeAt(pos);
	if (node === null) return null;
	const text = node.type === N.list_item ? node.firstChild! : node;
	/** `command` with the caret at the block's first words. */
	const there = (command: Command) => () => {
		const { view } = editor;
		const depth = node.type === N.list_item ? 2 : 1;
		view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + depth))));
		editor.run(command);
	};
	const run = (command: Command) => () => void editor.run(command);
	const line = text.type === N.paragraph || text.type === N.heading;
	const item = node.type === N.list_item;
	const turn: Choice[] = line
		? [
				...(item
					? []
					: STYLES.map(({ style, name }) => ({
							name,
							label: (
								<span className={styles.styleName} data-style={style}>
									{t(name)}
								</span>
							),
							checked:
								style === "body"
									? text.type === N.paragraph
									: text.type === N.heading && text.attrs.level === style,
							onPick: there(setLineStyle(style)),
						}))),
			]
		: [];
	const lists: Choice[] = line
		? [
				{ name: "bulleted", label: t("bulleted"), icon: BulletsIcon, onPick: there(toggleList("bullet")) },
				{ name: "numbered", label: t("numbered"), icon: NumbersIcon, onPick: there(toggleList("ordered")) },
				{ name: "checklist", label: t("checklist"), icon: ChecklistIcon, onPick: there(toggleList("task")) },
				...(item
					? []
					: [
							{ name: "quote", label: t("quote"), icon: QuoteIcon, onPick: there(toggleQuote) },
							{
								name: "code-block",
								label: t("codeBlock"),
								icon: CodeIcon,
								onPick: there(setBlockType(N.code_block)),
							},
						]),
			]
		: [];
	const own: Choice[] = [
		{ name: "duplicate", label: t("duplicate"), icon: DuplicateIcon, onPick: run(duplicateAt(pos)) },
		{
			name: "up",
			label: t("moveUp"),
			icon: UpIcon,
			keys: "Alt-↑",
			disabled: !editor.can(moveAt(pos, "up")),
			onPick: run(moveAt(pos, "up")),
		},
		{
			name: "down",
			label: t("moveDown"),
			icon: DownIcon,
			keys: "Alt-↓",
			disabled: !editor.can(moveAt(pos, "down")),
			onPick: run(moveAt(pos, "down")),
		},
	];
	const gone: Choice[] = [
		{ name: "delete", label: t("remove"), icon: TrashIcon, danger: true, onPick: run(removeAt(pos)) },
	];
	return (
		<Choices
			anchor={anchor}
			editor={editor}
			groups={[turn, lists, own, gone].filter((group) => group.length > 0)}
			name="block"
		/>
	);
}
