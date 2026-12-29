// The notebook's gutter at the text's right: a bracket beside each cell, one around each group (`editor/cells.ts`). A
// press on a bracket selects it, a double press on a heading's folds its section or opens it; so does the box after the
// heading's words, which shows while the section is folded or the pointer is on the heading's line.
//
// The gutter scrolls with the page. What it draws is measured from the blocks as they are laid out, those near the
// reader's place only, in the frame each change shows in: after an edit, a resize, a font or a picture that came.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EditorState } from "prosemirror-state";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DocEditor } from "../editor/doc-editor.ts";
import { type Bracket, foldingOf, selectBracket, toggleFold } from "../editor/folding.ts";
import { messages } from "../messages.ts";
import {
	bracketAt,
	bracketsIn,
	foldOf,
	gutterWidth,
	linesOf,
	openerAt,
	type Shape,
	type Span,
} from "./bracket-geometry.ts";
import styles from "./doc.module.css";
import { sameFields, sameOrNone, useEditor, useEditorValue } from "./editor-state.ts";
import { scrollerOf } from "./selection-bar.tsx";
import { keepFocus } from "./tools.tsx";

/** The box that folds a heading's section, or opens it: shown while the pointer is between `from` and `to`. */
type Opener = {
	readonly pos: number;
	readonly level: number;
	readonly name: string;
	readonly folded: boolean;
	readonly left: number;
	readonly top: number;
	readonly side: number;
	readonly from: number;
	readonly to: number;
};

/** What is drawn, in the frame's own pixels. */
type Drawn = {
	readonly left: number;
	readonly width: number;
	readonly shapes: readonly Shape[];
	readonly openers: readonly Opener[];
};

/** The brackets of `editor`'s document near what `scroller` shows of it, as laid out in `frame`; none before it is. */
function measured(editor: DocEditor, frame: HTMLElement, scroller: HTMLElement): Drawn | undefined {
	const { view } = editor;
	const now = foldingOf(view.state);
	const outer = frame.getBoundingClientRect();
	const text = view.dom.getBoundingClientRect();
	if (text.width === 0) return undefined;
	const { lineHeight } = getComputedStyle(view.dom);
	const spans = new Map<number, Span>();
	const spanOf = (index: number): Span => {
		let span = spans.get(index);
		if (span === undefined) {
			const { kind, pos } = now.cells[index]!;
			const dom = view.nodeDOM(pos);
			let { top, bottom } = dom instanceof HTMLElement ? dom.getBoundingClientRect() : outer;
			if (kind === "rule") {
				// A line alone is too thin for a bracket: it takes a line of text's height.
				const middle = (top + bottom) / 2;
				top = middle - Number.parseFloat(lineHeight) / 2;
				bottom = middle + Number.parseFloat(lineHeight) / 2;
			}
			span = { top: Math.round(top - outer.top), bottom: Math.round(bottom - outer.top) - 1 };
			spans.set(index, span);
		}
		return span;
	};
	// In steps, so scrolling a little draws nothing anew.
	const seen = scroller.getBoundingClientRect();
	const step = Math.max(200, Math.round(seen.height / 2));
	const { shapes, sections } = bracketsIn(
		now,
		{
			top: Math.floor((seen.top - outer.top) / step - 2) * step,
			bottom: Math.ceil((seen.bottom - outer.top) / step + 2) * step,
		},
		spanOf,
	);
	const gap = Number.parseFloat(getComputedStyle(frame).getPropertyValue("--doc-gutter-gap"));
	const left = Math.round(text.right - outer.left) + gap;
	const openers = sections.map((index): Opener => {
		const { pos, level } = now.cells[index]!;
		const heading = view.state.doc.nodeAt(pos)!;
		const end = view.coordsAtPos(pos + heading.nodeSize - 1, -1);
		const dom = view.nodeDOM(pos);
		const size = Number.parseFloat(getComputedStyle(dom instanceof HTMLElement ? dom : view.dom).fontSize);
		const { top: from, bottom: to } = spanOf(index);
		return {
			pos,
			level,
			name: heading.textContent,
			folded: now.folded.has(pos),
			...openerAt(
				{ left: end.right - outer.left, top: end.top - outer.top, bottom: end.bottom - outer.top },
				size,
				left + 2,
			),
			from,
			to,
		};
	});
	return { left, width: gutterWidth(now.deepest), shapes, openers };
}

/** How far the gutter reaches past the text in `frame`. */
export function gutterRoom(frame: HTMLElement): number {
	const style = getComputedStyle(frame);
	const size = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0;
	return size("--doc-gutter-gap") + size("--doc-gutter-width");
}

const sameList = <T extends object>(a: readonly T[], b: readonly T[]) =>
	a.length === b.length && a.every((one, index) => sameFields(one, b[index]!));

const sameDrawn = (a: Drawn, b: Drawn) =>
	a.left === b.left && a.width === b.width && sameList(a.shapes, b.shapes) && sameList(a.openers, b.openers);

/** Room kept above and below a heading brought into sight, the bar at the foot under it. */
const ROOM = { top: 24, bottom: 88 };

/** Folds the section of the heading at `pos`, or opens it; a heading that is out of sight then comes into it. */
function fold(editor: DocEditor, pos: number, selected?: Bracket): void {
	const { view } = editor;
	if (!toggleFold(pos, selected)(view.state, view.dispatch)) return;
	const heading = view.nodeDOM(pos);
	if (!(heading instanceof HTMLElement)) return;
	const scroller = scrollerOf(view.dom);
	const seen = scroller.getBoundingClientRect();
	const at = heading.getBoundingClientRect();
	const above = at.top - seen.top - ROOM.top;
	const below = at.bottom - seen.bottom + ROOM.bottom;
	if (above < 0) scroller.scrollTop += above;
	else if (below > 0) scroller.scrollTop += below;
}

const selectedOf = (state: EditorState) => foldingOf(state).selected;
const deepestOf = (state: EditorState) => foldingOf(state).deepest;

/** The gutter (see the file's head) of the page `frame` holds. */
export function Brackets({ frame }: { readonly frame: RefObject<HTMLElement | null> }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const selected = useEditorValue(editor, selectedOf, sameOrNone);
	const deepest = useEditorValue(editor, deepestOf);
	const [drawn, setDrawn] = useState<Drawn>();
	/** The heading on whose line the pointer is. */
	const [near, setNear] = useState<number>();
	const gutter = useRef<HTMLDivElement>(null);
	// The page leaves the gutter its room.
	useLayoutEffect(() => {
		frame.current?.style.setProperty("--doc-gutter-width", `${gutterWidth(deepest)}px`);
	}, [frame, deepest]);
	useLayoutEffect(() => {
		const element = frame.current;
		if (element === null) return;
		const { view } = editor;
		const scroller = scrollerOf(view.dom);
		let last: Drawn | undefined;
		/** The pointer's height in the window, while it is over the page. */
		let pointer: number | undefined;
		let asked: number | undefined;
		const point = () => {
			const y = pointer === undefined ? undefined : pointer - element.getBoundingClientRect().top;
			setNear(y === undefined ? undefined : last?.openers.find(({ from, to }) => y >= from && y <= to)?.pos);
		};
		const look = () => {
			const now = view.isDestroyed ? undefined : measured(editor, element, scroller);
			if (now === undefined) return;
			if (last === undefined || !sameDrawn(last, now)) {
				last = now;
				setDrawn(now);
			}
			point();
		};
		// Drawn before the frame that shows the change is painted.
		const now = () => flushSync(look);
		const soon = () => {
			asked ??= requestAnimationFrame(() => {
				asked = undefined;
				now();
			});
		};
		const move = (event: PointerEvent) => {
			if (event.pointerType === "touch" || event.buttons !== 0) return;
			pointer = event.clientY;
			point();
		};
		// Typing moves what is under the pointer: the box is out of the way until it moves again.
		const leave = () => {
			pointer = undefined;
			setNear(undefined);
		};
		const inGutter = (event: MouseEvent) => gutter.current?.contains(event.target as Node) === true;
		const under = (event: MouseEvent): Bracket | undefined => {
			const box = gutter.current?.getBoundingClientRect();
			const shapes = measured(editor, element, scroller)?.shapes;
			if (box === undefined || shapes === undefined) return undefined;
			const hit = bracketAt(shapes, event.clientX - box.left, event.clientY - box.top);
			return hit === undefined ? undefined : { kind: hit.kind, pos: hit.pos };
		};
		const press = (event: MouseEvent) => {
			if (event.button !== 0) return;
			const inside = inGutter(event);
			// The text keeps the focus and its selection.
			if (inside) event.preventDefault();
			selectBracket(inside ? under(event) : undefined)(view.state, view.dispatch);
		};
		const twice = (event: MouseEvent) => {
			const bracket = inGutter(event) ? under(event) : undefined;
			if (bracket !== undefined) fold(editor, bracket.pos, { kind: "group", pos: bracket.pos });
		};
		look();
		const observer = new ResizeObserver(now);
		observer.observe(view.dom);
		observer.observe(element);
		const unfollow = editor.follow(soon);
		scroller.addEventListener("scroll", soon, { passive: true });
		document.fonts.addEventListener("loadingdone", soon);
		element.addEventListener("pointermove", move);
		element.addEventListener("pointerleave", leave);
		element.addEventListener("mousedown", press);
		element.addEventListener("dblclick", twice);
		view.dom.addEventListener("keydown", leave);
		return () => {
			observer.disconnect();
			unfollow();
			scroller.removeEventListener("scroll", soon);
			document.fonts.removeEventListener("loadingdone", soon);
			element.removeEventListener("pointermove", move);
			element.removeEventListener("pointerleave", leave);
			element.removeEventListener("mousedown", press);
			element.removeEventListener("dblclick", twice);
			view.dom.removeEventListener("keydown", leave);
			if (asked !== undefined) cancelAnimationFrame(asked);
		};
	}, [editor, frame]);
	if (drawn === undefined) return null;
	const { left, width, shapes, openers } = drawn;
	return (
		<>
			<div
				className={styles.gutter}
				data-doc-gutter=""
				ref={gutter}
				style={{ insetInlineStart: `${left}px`, inlineSize: `${width}px` }}
				title={t("gutter")}
			>
				<svg aria-hidden="true" className={styles.brackets}>
					{shapes.map((shape, index) => (
						<Lines
							// biome-ignore lint/suspicious/noArrayIndexKey: keyed by its place, typing before a bracket redraws nothing.
							key={index}
							selected={selected?.kind === shape.kind && selected.pos === shape.pos}
							shape={shape}
						/>
					))}
				</svg>
			</div>
			{openers.map(({ pos, level, name, folded, left, top, side }, index) => {
				const label = t(folded ? "expandSection" : "collapseSection", name);
				return (
					<button
						aria-expanded={!folded}
						aria-label={label}
						className={styles.opener}
						data-doc-opener=""
						data-level={level}
						data-near={near === pos ? "" : undefined}
						// biome-ignore lint/suspicious/noArrayIndexKey: as the brackets.
						key={index}
						onClick={() => fold(editor, pos)}
						onMouseDown={keepFocus}
						style={{
							insetBlockStart: `${top}px`,
							insetInlineStart: `${left}px`,
							inlineSize: `${side}px`,
							blockSize: `${side}px`,
						}}
						title={label}
						type="button"
					>
						<svg aria-hidden="true" viewBox="0 0 100 100">
							<path
								d={folded ? "M28 30 48 50 28 70M52 30 72 50 52 70" : "M30 28 50 48 70 28M30 52 50 72 70 52"}
							/>
						</svg>
					</button>
				);
			})}
		</>
	);
}

/** One bracket. */
function Lines({ shape, selected }: { readonly shape: Shape; readonly selected: boolean }) {
	const { kind, depth, x, top, bottom, code, folded } = shape;
	return (
		<g
			data-code={code ? "" : undefined}
			data-depth={depth}
			data-doc-bracket={kind}
			data-folded={folded ? "" : undefined}
			data-selected={selected ? "" : undefined}
		>
			{selected ? (
				<rect
					className={styles.bracketSelected}
					height={bottom - top + 5}
					rx="2"
					width="7.5"
					x={x - 6}
					y={top - 2}
				/>
			) : null}
			<path d={linesOf(shape)} />
			{folded ? <polygon className={styles.bracketFold} points={foldOf(shape)} /> : null}
		</g>
	);
}
