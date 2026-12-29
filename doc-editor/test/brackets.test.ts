// The gutter's drawing (`ui/bracket-geometry.ts`), without a page: cells of ten rows, two apart.

import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState } from "prosemirror-state";
import { type Folding, folding, foldingOf, toggleFold } from "../editor/folding.ts";
import { parseMarkdown } from "../markdown/parse.ts";
import { schema } from "../markdown/schema.ts";
import {
	bracketAt,
	bracketsIn,
	columnOf,
	foldOf,
	gutterWidth,
	linesOf,
	openerAt,
	type Shape,
} from "../ui/bracket-geometry.ts";

const TEXT = "# Title\n\nWords\n\n## Chapter\n\n```\ncode\n```\n\n- Item\n  - Inner\n\n# Last\n\nWords";

/** The cells and folds of `text`, its headings at `folded` folded, by their number. */
function foldingIn(text: string, ...folded: readonly number[]): Folding {
	const nodes = parseMarkdown(text).pieces.flatMap((piece) => piece.nodes);
	let state = EditorState.create({ doc: schema.nodes.doc.create(null, nodes), plugins: [folding] });
	const headings = foldingOf(state).sections.map(({ pos }) => pos);
	for (const at of folded)
		toggleFold(headings[at]!)(state, (tr) => {
			state = state.apply(tr);
		});
	return foldingOf(state);
}

/** What each cell spans: those shown one under the other. */
function spansOf({ cells, hidden }: Folding) {
	const asked: number[] = [];
	const shown = cells.flatMap(({ block }, index) => (hidden.has(block) ? [] : [index]));
	const spanOf = (index: number) => {
		assert.ok(shown.includes(index), `cell ${index} is folded away: it spans nothing`);
		asked.push(index);
		const top = shown.indexOf(index) * 12;
		return { top, bottom: top + 9 };
	};
	return { asked, spanOf };
}

const EVERYTHING = { top: -1000, bottom: 1000 };

const drawn = (shapes: readonly Shape[]) =>
	shapes.map(({ kind, x, top, bottom, folded }) => `${kind} ${x} ${top}-${bottom}${folded ? " folded" : ""}`);

test("a group's bracket spans its cells, the outermost the farthest from the text, the cells' own the nearest", () => {
	const now = foldingIn(TEXT);
	const { shapes, sections } = bracketsIn(now, EVERYTHING, spansOf(now).spanOf);
	assert.equal(gutterWidth(now.deepest), 39);
	assert.deepEqual(drawn(shapes), [
		// The title, its chapter, the item with one in it, the last title.
		"group 35 0-69",
		"group 26 24-69",
		"group 17 48-69",
		"group 35 72-93",
		"cell 26 0-9",
		"cell 26 12-21",
		"cell 17 24-33",
		"cell 17 36-45",
		"cell 8 48-57",
		"cell 8 60-69",
		"cell 26 72-81",
		"cell 26 84-93",
	]);
	assert.deepEqual(
		shapes.flatMap(({ code }, index) => (code ? [index] : [])),
		[7],
		"the code's bracket says so",
	);
	assert.deepEqual(sections, [0, 2, 6], "every heading can be folded, an item can't");
});

test("a folded group's bracket ends with its heading, and those around it with the last cell shown", () => {
	const inner = foldingIn(TEXT, 1);
	assert.deepEqual(drawn(bracketsIn(inner, EVERYTHING, spansOf(inner).spanOf).shapes), [
		"group 35 0-33",
		"group 26 24-33 folded",
		"group 35 36-57",
		"cell 26 0-9",
		"cell 26 12-21",
		"cell 17 24-33",
		"cell 26 36-45",
		"cell 26 48-57",
	]);
	const outer = foldingIn(TEXT, 1, 0);
	assert.deepEqual(drawn(bracketsIn(outer, EVERYTHING, spansOf(outer).spanOf).shapes), [
		"group 35 0-9 folded",
		"group 35 12-33",
		"cell 26 0-9",
		"cell 26 12-21",
		"cell 26 24-33",
	]);
});

test("only the cells near the reader's place are measured, and a bracket reaching past it ends there", () => {
	const text = `# Long\n\n${Array.from({ length: 4000 }, (_, index) => `Line ${index}`).join("\n\n")}`;
	const now = foldingIn(text);
	const { asked, spanOf } = spansOf(now);
	const view = { top: 24_000, bottom: 24_600 };
	const { shapes, sections } = bracketsIn(now, view, spanOf);
	assert.ok(new Set(asked).size < 100, `${new Set(asked).size} of 4001 cells measured`);
	assert.deepEqual(drawn(shapes.slice(0, 2)), ["group 17 24000-24600", "cell 8 24000-24009"]);
	assert.deepEqual(drawn(shapes.slice(-1)), ["cell 8 24600-24600"]);
	assert.equal(shapes.length, 52);
	assert.deepEqual(sections, [], "its heading is far above");
	// Between two cells: only what is around both.
	assert.deepEqual(drawn(bracketsIn(now, { top: 24_010, bottom: 24_011 }, spanOf).shapes), ["group 17 24010-24011"]);
});

test("a cell that shows nothing has no bracket", () => {
	const now = foldingIn("One\n\nTwo\n\nThree");
	const { shapes } = bracketsIn(now, EVERYTHING, (index) => ({
		top: index * 12,
		bottom: index * 12 + (index === 1 ? -1 : 9),
	}));
	assert.deepEqual(drawn(shapes), ["cell 8 0-9", "cell 8 24-33"]);
});

test("a press near a bracket is on it, a cell's before the group's beside it", () => {
	const now = foldingIn(TEXT);
	const { shapes } = bracketsIn(now, EVERYTHING, spansOf(now).spanOf);
	const at = (x: number, y: number) => drawn([bracketAt(shapes, x, y)].filter((shape) => shape !== undefined))[0];
	assert.equal(at(35, 40), "group 35 0-69");
	assert.equal(at(28.9, 40), "group 35 0-69", "seven before its line");
	assert.equal(at(37.9, 40), "group 35 0-69", "two after it");
	assert.equal(at(38.1, 40), undefined);
	// Column 28 is the title group's and that of its cell: the cell's, while there is one at that height.
	assert.equal(at(28, 5), "cell 26 0-9");
	assert.equal(at(28, 40), "group 35 0-69");
	assert.equal(at(17, 24 - 3), "cell 17 24-33", "three above it");
	assert.equal(at(8, 5), undefined, "nothing is that deep there");
});

test("the lines are Wolfram's: a second tick for a cell, a folded corner for code, a filled foot for what is folded", () => {
	const shape: Shape = { kind: "group", pos: 0, depth: 0, x: 8, top: 10, bottom: 40, code: false, folded: false };
	const [line, top, foot] = ["M8.5 10.5L8.5 40.5", "M3.5 10.5L8.5 10.5", "M4.5 40.5L8.5 40.5"];
	assert.equal(linesOf(shape), `${line}${top}${foot}`);
	assert.equal(linesOf({ ...shape, kind: "cell" }), `${line}${top}M4.5 12.5L8.5 12.5${foot}`);
	assert.equal(
		linesOf({ ...shape, kind: "cell", code: true }),
		`${line}${top}M3.5 11.5L7.5 15.5M4.5 11.5L7.5 14.5M6.5 16.5L6.5 21.5${foot}`,
	);
	assert.equal(linesOf({ ...shape, folded: true }), `${line}${top}`);
	assert.equal(foldOf(shape), "3,35 9,35 9,41");
	assert.equal(columnOf(0, 3) - columnOf(1, 3), 9);
});

test("the box that folds a section follows its heading's size, and stays out of the gutter", () => {
	const end = { left: 100, top: 0, bottom: 52 };
	assert.deepEqual(openerAt(end, 43.36, 600), { left: 113, top: 14, side: 28 });
	assert.deepEqual(openerAt({ ...end, bottom: 23 }, 19.36, 600), { left: 106, top: 5, side: 15 });
	assert.equal(openerAt({ ...end, left: 590 }, 43.36, 600).left, 572, "words that fill the line");
});
