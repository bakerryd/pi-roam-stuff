// The document's headings at its left edge: a mark each, the one being read lit; pointing at them, or a press, lists
// them by name, and a name goes to its heading.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EditorState } from "prosemirror-state";
import { useEffect, useState } from "react";
import { foldingOf } from "../editor/folding.ts";
import { messages } from "../messages.ts";
import styles from "./doc.module.css";
import { useEditor, useEditorValue } from "./editor-state.ts";
import { headingsOf } from "./link.tsx";
import { scrollerOf } from "./selection-bar.tsx";
import { keepFocus } from "./tools.tsx";

type Headings = ReturnType<typeof headingsOf>;

const sameHeadings = (a: Headings, b: Headings) =>
	a.length === b.length &&
	a.every(
		({ pos, level, text }, index) => pos === b[index]!.pos && level === b[index]!.level && text === b[index]!.text,
	);

/** The most marks drawn: with more headings, the lesser ones get none. */
const MARKS_MAX = 60;

/** `headings`' indices with a mark: those of the most levels that fit. */
function marked(headings: Headings): readonly number[] {
	const all = headings.map((_, index) => index);
	for (let level = 6; level > 1 && all.length > MARKS_MAX; level--) {
		const shown = all.filter((index) => headings[index]!.level <= level);
		if (shown.length > 0 && shown.length <= MARKS_MAX) return shown;
	}
	return all.slice(0, MARKS_MAX);
}

export function Outline() {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const headings = useEditorValue(editor, headingsOf as (state: EditorState) => Headings, sameHeadings);
	const reading = useReading(headings);
	const [open, setOpen] = useState(false);
	if (headings.length < 2) return null;
	const marks = marked(headings);
	const least = Math.min(...headings.map(({ level }) => level));
	return (
		<nav
			aria-label={t("outline")}
			className={styles.outline}
			data-doc-outline=""
			data-open={open ? "" : undefined}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
			}}
			onMouseDown={keepFocus}
			onMouseLeave={() => setOpen(false)}
		>
			<button
				aria-expanded={open}
				aria-label={t("outline")}
				className={styles.marks}
				onClick={() => setOpen(true)}
				onMouseEnter={() => setOpen(true)}
				type="button"
			>
				{marks.map((index, at) => (
					<span
						className={styles.mark}
						data-level={headings[index]!.level - least}
						data-reading={
							index <= reading && (marks[at + 1] ?? Number.POSITIVE_INFINITY) > reading ? "" : undefined
						}
						key={index}
					/>
				))}
			</button>
			{open ? (
				<div className={styles.outlineList}>
					{headings.map(({ pos, level, text }, index) => (
						<button
							className={styles.outlineItem}
							data-level={level - least}
							data-reading={index === reading ? "" : undefined}
							// biome-ignore lint/suspicious/noArrayIndexKey: a heading is the one at its place; keyed by it, typing before it redraws nothing.
							key={index}
							onClick={() => editor.goTo(pos)}
							type="button"
						>
							{text}
						</button>
					))}
				</div>
			) : null}
		</nav>
	);
}

const foldsOf = (state: EditorState) => foldingOf(state).folded.size;

/** The index of the last heading above the reader's place, followed as the page scrolls and its sections fold. */
function useReading(headings: Headings): number {
	const editor = useEditor();
	const folds = useEditorValue(editor, foldsOf);
	const [reading, setReading] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a section folded or opened moves the headings after it.
	useEffect(() => {
		const { view } = editor;
		const scroller = scrollerOf(view.dom);
		let frame: number | undefined;
		const look = () => {
			frame = undefined;
			if (view.isDestroyed) return;
			const line = scroller.getBoundingClientRect().top + 120;
			let last = 0;
			headings.forEach(({ pos }, index) => {
				const dom = view.nodeDOM(pos);
				// One folded away under another is nowhere on the page.
				if (!(dom instanceof HTMLElement) || dom.getClientRects().length === 0) return;
				if (dom.getBoundingClientRect().top <= line) last = index;
			});
			setReading(last);
		};
		const soon = () => {
			frame ??= requestAnimationFrame(look);
		};
		soon();
		scroller.addEventListener("scroll", soon, { passive: true });
		return () => {
			scroller.removeEventListener("scroll", soon);
			if (frame !== undefined) cancelAnimationFrame(frame);
		};
	}, [editor, headings, folds]);
	return reading;
}
