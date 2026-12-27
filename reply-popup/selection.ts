// The words a person selected in an answer, and their highlight while they write a reply (a CSS custom highlight: the
// page's own selection goes to the reply's field, and the answer's DOM stays as React made it).

import { useLayoutEffect } from "react";
import { TEXT_MAX } from "./contract.ts";
import { cut } from "./reply-text.ts";

/** The view around a transcript and its composer, an answer in it, and the row under an answer (the transcript's). */
const VIEW = "[data-attach-drop]";
const ANSWER = "[data-transcript-answer]";
const FOOT = "[data-transcript-answer-foot]";

/** The highlight's name, which `reply.module.css` styles. */
const HIGHLIGHT = "yren-reply-popup";

/** The conversation's view `element` (something in its composer) is in. */
export function viewOf(element: Element | null): Element | null {
	return element?.closest(VIEW) ?? null;
}

/**
 * The page's selection where it starts in an answer of `view`, ended at that answer's last words (a triple click ends
 * in what follows); `undefined` for none, only spaces, or one elsewhere.
 */
export function selectedIn(view: Element | null): Range | undefined {
	const selection = document.getSelection();
	if (view === null || selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
	const range = selection.getRangeAt(0).cloneRange();
	const answer = elementOf(range.startContainer)?.closest(ANSWER);
	// A subagent's view is its own, beside or inside another.
	if (answer === null || answer === undefined || viewOf(answer) !== view) return undefined;
	const foot = answer.querySelector(FOOT);
	if (foot?.contains(range.startContainer)) return undefined;
	if (foot !== null && range.comparePoint(foot, 0) <= 0) range.setEndBefore(foot);
	else if (!answer.contains(range.endContainer)) range.setEnd(answer, answer.childNodes.length);
	return range.toString().trim() === "" ? undefined : range;
}

/** The words of `range` as shown, with their line breaks (the selection's text has them, a range's does not). */
export function wordsOf(range: Range): string {
	const selection = document.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range.cloneRange());
	return cut((selection?.toString() || range.toString()).trim(), TEXT_MAX);
}

/** Highlights `range` while given. */
export function useHighlight(range: Range | undefined): void {
	useLayoutEffect(() => {
		// Feature detection: without custom highlights the popup's quote alone says what it is about.
		if (range === undefined || typeof CSS === "undefined" || !("highlights" in CSS)) return;
		const highlight = new Highlight(range);
		CSS.highlights.set(HIGHLIGHT, highlight);
		return () => {
			if (CSS.highlights.get(HIGHLIGHT) === highlight) CSS.highlights.delete(HIGHLIGHT);
		};
	}, [range]);
}

function elementOf(node: Node): Element | null {
	return node instanceof Element ? node : node.parentElement;
}
