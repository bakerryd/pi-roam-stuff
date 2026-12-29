// The notebook gutter's drawing, in pixels, as iA-Writer (and Wolfram before it) draws it: which brackets reach into
// sight, the lines of each, the one under the pointer, and the box after a heading's words that folds its section.
// Nothing here knows of the page: `brackets.tsx` measures it.

import type { Folding } from "../editor/folding.ts";

/** From a bracket to the one around it. */
const STEP = 9;

/** From the outermost bracket to the gutter's edge. */
const EDGE = 4;

/** How far a bracket's ends reach towards the text. */
const TICK = 5;

/** What a cell takes of the page's height: its first and its last row of pixels. */
export type Span = { readonly top: number; readonly bottom: number };

/** A bracket (`Bracket` of `folding.ts`) and where it is drawn, its line at `x` of the gutter. */
export type Shape = Span & {
	readonly kind: "cell" | "group";
	readonly pos: number;
	readonly depth: number;
	readonly x: number;
	readonly code: boolean;
	readonly folded: boolean;
};

/** How wide the gutter of a document is whose cells are in up to `deepest` groups. */
export const gutterWidth = (deepest: number): number => STEP * deepest + 12;

/** The line of a bracket in `depth` groups: the cells' are the nearest to the text, the outermost group's the farthest. */
export const columnOf = (depth: number, deepest: number): number => gutterWidth(deepest) - EDGE - STEP * depth;

/**
 * The brackets that reach into `view`, the groups' first, and the cells there whose sections can be folded. `spanOf`
 * tells what a cell in sight spans; only those near `view` are asked for, and a bracket ends where `view` does.
 */
export function bracketsIn(
	{ cells, groups, deepest, folded, hidden }: Folding,
	view: Span,
	spanOf: (index: number) => Span,
): { readonly shapes: readonly Shape[]; readonly sections: readonly number[] } {
	const shown: number[] = [];
	/** For each cell, the last one shown up to it, as its place in `shown`. */
	const upTo = cells.map(({ block }, index) => (hidden.has(block) ? shown.length : shown.push(index)) - 1);
	const first = firstOf(shown.length, (at) => spanOf(shown[at]!).bottom >= view.top);
	const end = firstOf(shown.length, (at) => spanOf(shown[at]!).top > view.bottom);
	const shapes: Shape[] = [];
	const sections: number[] = [];
	for (const { head, last, depth } of groups) {
		const { kind, pos, block } = cells[head]!;
		const from = upTo[head]!;
		const to = upTo[last]!;
		if (hidden.has(block) || from >= end || to < first) continue;
		if (kind === "heading" && from >= first) sections.push(head);
		shapes.push({
			kind: "group",
			pos,
			depth,
			x: columnOf(depth, deepest),
			top: from < first ? view.top : Math.max(view.top, spanOf(head).top),
			bottom: to >= end ? view.bottom : Math.min(view.bottom, spanOf(shown[to]!).bottom),
			code: false,
			folded: folded.has(pos),
		});
	}
	for (const index of shown.slice(first, end)) {
		const { top, bottom } = spanOf(index);
		// What shows nothing (a suggested line while viewing) has none.
		if (bottom < top) continue;
		const { kind, pos, depth } = cells[index]!;
		shapes.push({
			kind: "cell",
			pos,
			depth,
			x: columnOf(depth, deepest),
			top: Math.max(view.top, top),
			bottom: Math.min(view.bottom, bottom),
			code: kind === "code",
			folded: false,
		});
	}
	return { shapes, sections };
}

/** The first of `count` indices `test` holds for, `count` without one; it holds for all after the first. */
function firstOf(count: number, test: (index: number) => boolean): number {
	let low = 0;
	let high = count;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (test(middle)) high = middle;
		else low = middle + 1;
	}
	return low;
}

/** A bracket's lines as an SVG path, along the middles of their pixels: a cell's has a second tick, or code's folded corner. */
export function linesOf({ kind, x, top, bottom, code, folded }: Shape): string {
	const line = (fromX: number, fromY: number, toX: number, toY: number) =>
		`M${fromX + 0.5} ${fromY + 0.5}L${toX + 0.5} ${toY + 0.5}`;
	const lines = [line(x, top, x, bottom), line(x - TICK, top, x, top)];
	if (code)
		lines.push(
			line(x - TICK, top + 1, x - 1, top + 5),
			line(x - TICK + 1, top + 1, x - 1, top + 4),
			line(x - 2, top + 6, x - 2, Math.max(top + 6, Math.min(bottom - 2, top + 11))),
		);
	else if (kind === "cell") lines.push(line(x - TICK + 1, top + 2, x, top + 2));
	if (!folded) lines.push(line(x - TICK + 1, bottom, x, bottom));
	return lines.join("");
}

/** The sign at the foot of a folded group's bracket: an SVG polygon's points. */
export const foldOf = ({ x, bottom }: Shape): string =>
	`${x - TICK},${bottom - TICK} ${x + 1},${bottom - TICK} ${x + 1},${bottom + 1}`;

/** The bracket at a point of the gutter: near it is enough, and a cell's comes before a group's. */
export function bracketAt(shapes: readonly Shape[], x: number, y: number): Shape | undefined {
	const column = Math.floor(x);
	const row = Math.floor(y);
	const hit = shapes.filter(
		(shape) =>
			column >= shape.x - TICK - 2 && column <= shape.x + 2 && row >= shape.top - 3 && row <= shape.bottom + 3,
	);
	return hit.find(({ kind }) => kind === "cell") ?? hit[0];
}

/** Where a heading's words end: the place after the last one, and the top and bottom of its letters. */
export type End = Span & { readonly left: number };

/** The box after a heading of `size` pixels, no farther than `limit`: a square of `side`. */
export function openerAt(
	end: End,
	size: number,
	limit: number,
): { readonly left: number; readonly top: number; readonly side: number } {
	const side = Math.min(28, Math.max(15, Math.round(size * 0.66)));
	const baseline = end.top + (end.bottom - end.top) * 0.78;
	return {
		left: Math.min(Math.round(end.left + size * 0.3), limit - side),
		top: Math.round(baseline - size * 0.3) - Math.floor(side / 2),
		side,
	};
}
