// A document's cells, and the groups its headings and items make of them.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Node } from "prosemirror-model";
import { type Cells, cellsOf, sectionsOf } from "../editor/cells.ts";
import { parseMarkdown } from "../markdown/parse.ts";
import { schema } from "../markdown/schema.ts";
import { markdownText, random } from "./random.ts";

const docOf = (text: string): Node =>
	schema.nodes.doc.create(
		null,
		parseMarkdown(text).pieces.flatMap(({ nodes }) => nodes),
	);

/** Each cell as its kind, level and depth, with the words it shows. */
function said(doc: Node, { cells }: Cells): string[] {
	return cells.map(({ kind, level, depth, pos }) => {
		const words = doc.nodeAt(pos)!.textContent.split("\n", 1)[0]!;
		return `${kind}${kind === "heading" || kind === "item" ? level : ""}@${depth} ${words}`.trimEnd();
	});
}

/** Each group as its first and last cells' words, with its depth. */
function grouped(doc: Node, { cells, groups }: Cells): string[] {
	const words = (index: number) => doc.nodeAt(cells[index]!.pos)!.textContent;
	return groups.map(({ head, last, depth }) => `${depth}: ${words(head)} – ${words(last)}`);
}

describe("cells", () => {
	it("nest under headings up to the next of their level or above", () => {
		const doc = docOf(
			"# Parent\n\nBody\n\n## Child\n\nNested body\n\n### Deep\n\nDeepest\n\n## Second\n\n# Next\n\nVisible",
		);
		const cells = cellsOf(doc);
		assert.deepEqual(said(doc, cells), [
			"heading1@1 Parent",
			"text@1 Body",
			"heading2@2 Child",
			"text@2 Nested body",
			"heading3@3 Deep",
			"text@3 Deepest",
			// Nothing stands under it: it heads no group.
			"heading2@1 Second",
			"heading1@1 Next",
			"text@1 Visible",
		]);
		assert.deepEqual(grouped(doc, cells), [
			"0: Parent – Second",
			"1: Child – Deepest",
			"2: Deep – Deepest",
			"0: Next – Visible",
		]);
		assert.equal(cells.deepest, 3);
	});

	it("make an item's deeper items its group", () => {
		const doc = docOf("- one\n- two\n  - inner\n    - innermost\n  - other\n- three\n\nAfter");
		const cells = cellsOf(doc);
		assert.deepEqual(said(doc, cells), [
			"item0@0 one",
			"item0@1 two",
			"item1@2 inner",
			"item2@2 innermost",
			"item1@1 other",
			"item0@0 three",
			"text@0 After",
		]);
		assert.deepEqual(grouped(doc, cells), ["0: two – other", "1: inner – innermost"]);
	});

	it("are one for a quote, a table, a toggle or a piece of code, and none for an empty line", () => {
		const doc = docOf(
			"> # Quoted\n>\n> words\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n```js\n# Not a heading\n```\n\n---\n\n<details>\n<summary>More</summary>\n\n## Inside\n\n</details>",
		);
		const spaced = schema.nodes.doc.create(null, [...doc.children, schema.nodes.paragraph.create()]);
		assert.deepEqual(
			cellsOf(spaced).cells.map(({ kind, depth }) => `${kind}@${depth}`),
			["text@0", "text@0", "code@0", "rule@0", "text@0"],
		);
		assert.deepEqual(cellsOf(spaced).groups, []);
		assert.deepEqual(sectionsOf(spaced), []);
	});

	it("give an item's other blocks cells of their own", () => {
		const doc = docOf("- one\n\n  more of it\n\n  ```js\n  code\n  ```\n\n- two");
		assert.deepEqual(said(doc, cellsOf(doc)), ["item0@0 one", "text@0 more of it", "code@0 code", "item0@0 two"]);
	});

	it("are grouped as iA-Writer groups them, in any document", () => {
		for (let seed = 0; seed < 300; seed++) {
			const doc = docOf(markdownText(random(seed)));
			const { cells, groups, deepest } = cellsOf(doc);
			// `SectionFolding::rebuild`, as it is written there.
			const rank = (index: number) => {
				const { kind, level } = cells[index]!;
				return kind === "heading" ? level : kind === "item" ? 10 + level : 100;
			};
			const expected: { head: number; last: number }[] = [];
			const depths = cells.map(() => 0);
			for (let head = 0; head < cells.length; head++) {
				if (rank(head) >= 100) continue;
				let last = head;
				while (
					last + 1 < cells.length &&
					rank(last + 1) > rank(head) &&
					(cells[head]!.kind === "heading" || cells[last + 1]!.kind === "item")
				)
					last++;
				if (last === head) continue;
				expected.push({ head, last });
				for (let index = head; index <= last; index++) depths[index]!++;
			}
			assert.deepEqual(
				groups.map(({ head, last }) => ({ head, last })),
				expected,
				`seed ${seed}`,
			);
			assert.deepEqual(
				cells.map(({ depth }) => depth),
				depths,
				`seed ${seed}`,
			);
			for (const { head, depth } of groups) assert.equal(depth, cells[head]!.depth - 1, `seed ${seed}`);
			assert.equal(deepest, Math.max(0, ...depths), `seed ${seed}`);
			for (const { pos, block } of cells) assert.equal(doc.resolve(pos).index(0), block, `seed ${seed}`);
		}
	});
});

describe("sections", () => {
	it("reach to the next heading of their level or above, or the document's end", () => {
		const doc = docOf("intro\n\n## A\n\na\n\n#### B\n\nb\n\n### C\n\nc\n\n# D\n\nd");
		assert.deepEqual(
			sectionsOf(doc).map(({ pos, block, end }) => [doc.nodeAt(pos)!.textContent, block, end]),
			[
				["A", 1, 7],
				["B", 3, 5],
				["C", 5, 7],
				["D", 7, 9],
			],
		);
	});
});
