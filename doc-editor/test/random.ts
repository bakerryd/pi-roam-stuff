// What the Markdown tests make at random, the same for the same seed: documents of the editor's nodes, texts that look
// like Markdown, and edits of a document as a person makes them.

import { joinBackward, setBlockType, splitBlock, toggleMark, wrapIn } from "prosemirror-commands";
import type { Mark, Node } from "prosemirror-model";
import { wrapInList } from "prosemirror-schema-list";
import { type Command, type EditorState, TextSelection, type Transaction } from "prosemirror-state";
import { schema } from "../markdown/schema.ts";

export type Random = {
	(): number;
	int(max: number): number;
	pick<T>(from: readonly T[]): T;
	chance(of: number): boolean;
};

/** Numbers from 0 to 1 that are the same for the same `seed` (mulberry32). */
export function random(seed: number): Random {
	let state = seed >>> 0;
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const int = (max: number) => Math.floor(next() * max);
	return Object.assign(next, {
		int,
		pick: <T>(from: readonly T[]) => from[int(from.length)]!,
		chance: (of: number) => next() < of,
	});
}

const WORDS =
	"alpha beta gamma 重要。 然后 snake_case 2*3 a*b [x] (y) <b> #1 1. - + > | ~~ == $5 $x$ `t` \\ & &amp; https://e.com www.a.io a@b.co “q” é 👍 ! {++ ++} __init__ * _ :-) [ ] ^ % C:\\dir i.e. ... --- ***".split(
		" ",
	);

const { nodes: N, marks: M } = schema;

const inlineMarks = (r: Random): Mark[] => {
	const marks: Mark[] = [];
	if (r.chance(0.12)) marks.push(M.strong.create());
	if (r.chance(0.12)) marks.push(M.em.create());
	if (r.chance(0.06)) marks.push(M.strike.create());
	if (r.chance(0.05)) marks.push(M.underline.create());
	if (r.chance(0.05)) marks.push(M.highlight.create({ color: r.chance(0.5) ? null : "#ffd400" }));
	if (r.chance(0.04)) marks.push(M.color.create({ color: "#d44c47" }));
	if (r.chance(0.07))
		marks.push(
			M.link.create({ href: r.pick(["https://e.com/a(b)c", "https://e.com/x y", "#here", "mailto:a@b.co"]) }),
		);
	if (r.chance(0.03)) marks.push(r.chance(0.5) ? M.insertion.create() : M.deletion.create());
	if (r.chance(0.06)) return [M.code.create()];
	return marks;
};

/** A line's content: words with marks, and now and then a node. */
export function line(r: Random, length = 1 + r.int(5), plain = false): Node[] {
	const nodes: Node[] = [];
	for (let i = 0; i < length; i++) {
		const text = Array.from({ length: 1 + r.int(4) }, () => r.pick(WORDS)).join(" ");
		const marks = inlineMarks(r).reduce<readonly Mark[]>((set, mark) => mark.addToSet(set), []);
		nodes.push(schema.text((r.chance(0.6) && i > 0 ? " " : "") + text, marks));
		if (plain || !r.chance(0.12)) continue;
		nodes.push(
			r.pick([
				() => N.hard_break.create(),
				() => N.math.create({ tex: "x_1 + 2" }),
				() => N.footnote_ref.create({ label: "1" }),
				() => N.date.create({ iso: "2026-12-25", label: "Dec 25, 2026" }),
				() => N.dropdown.create({ value: "To do", options: ["To do", "Done"] }),
				() => N.image.create({ src: "a b.png", alt: "p" }),
			])(),
		);
	}
	const last = nodes.at(-1)!;
	if (last.type === N.hard_break) nodes.push(schema.text("end"));
	return nodes;
}

const paragraph = (r: Random) => N.paragraph.create({ align: r.chance(0.05) ? "center" : null }, line(r));

const item = (r: Random, depth: number, task: boolean): Node =>
	N.list_item.create({ checked: task ? r.chance(0.5) : null }, [
		N.paragraph.create(null, line(r)),
		...(depth > 0 && r.chance(0.3) ? [list(r, depth - 1)] : []),
		...(r.chance(0.08) ? [N.paragraph.create(null, line(r))] : []),
	]);

function list(r: Random, depth: number): Node {
	const items = (task: boolean) => Array.from({ length: 1 + r.int(4) }, () => item(r, depth, task));
	if (r.chance(0.35)) return N.ordered_list.create({ start: r.chance(0.8) ? 1 : 1 + r.int(12) }, items(false));
	return N.bullet_list.create({ marker: r.pick(["-", "*", "+"]) }, items(r.chance(0.3)));
}

function table(r: Random): Node {
	const width = 1 + r.int(4);
	const aligns = Array.from({ length: width }, () => r.pick([null, null, "center", "right"]));
	const row = (type: typeof N.table_cell) =>
		N.table_row.create(
			null,
			aligns.map((align) =>
				type.create({ align }, N.paragraph.create(null, r.chance(0.2) ? [] : line(r, 1 + r.int(2)))),
			),
		);
	return N.table.create(null, [row(N.table_header), ...Array.from({ length: r.int(4) }, () => row(N.table_cell))]);
}

const CODE = ["const a = 1;\n\nb", "```\ninside\n```", "  indented", "", "~~~", "a\n"];

/** One block. */
export function block(r: Random, depth = 2): Node {
	return r.pick<() => Node>([
		() => paragraph(r),
		() => paragraph(r),
		() => paragraph(r),
		() => N.heading.create({ level: 1 + r.int(6) }, r.chance(0.05) ? [] : line(r)),
		() => list(r, depth),
		() => list(r, depth),
		() => N.blockquote.create(null, depth > 0 ? blocks(r, 1 + r.int(2), depth - 1) : paragraph(r)),
		() => N.code_block.create({ info: r.pick(["", "ts", "js title=x"]) }, text(r.pick(CODE))),
		() => N.math_block.create(null, text(r.pick(["x^2", "a\nb", "", "a\n\nb"]))),
		() => N.divider.create(),
		() => table(r),
		() => N.figure.create({ src: "https://e.com/a.png", alt: "A [b]", width: r.chance(0.5) ? 300 : null }),
		() =>
			N.toggle.create({ open: r.chance(0.5) }, [
				N.toggle_title.create(null, line(r, 1 + r.int(2))),
				N.toggle_body.create(null, depth > 0 ? blocks(r, 1 + r.int(2), depth - 1) : N.paragraph.create()),
			]),
		() => N.footnote.create({ label: "1" }, N.paragraph.create(null, line(r))),
	])();
}

const text = (value: string) => (value === "" ? null : schema.text(value));

/** Blocks with no two lists of a kind in a row (they are one list to a person too). */
export function blocks(r: Random, count: number, depth = 2): Node[] {
	const made: Node[] = [];
	while (made.length < count) {
		const next = block(r, depth);
		const before = made.at(-1);
		if (
			before !== undefined &&
			before.type === next.type &&
			(next.type === N.bullet_list || next.type === N.ordered_list)
		)
			continue;
		made.push(next);
	}
	return made;
}

const LINES = [
	"# Heading",
	"## Two ##",
	"text with **bold** and *em*",
	"- item",
	"  - nested",
	"    more",
	"* star",
	"1. one",
	"3) three",
	"> quote",
	"> > deep",
	"| a | b |",
	"|---|:-:|",
	"| 1 | 2 |",
	"```js",
	"```",
	"    code",
	"$$",
	"x = 1",
	"---",
	"===",
	"",
	"",
	"",
	"  ",
	"<details>",
	"<summary>T</summary>",
	"</details>",
	'<div align="center">',
	"</div>",
	"[^1]: note",
	"[ref]: https://e.com",
	"see [ref] and [^1]",
	"![p](a.png)",
	"- [ ] task",
	"- [x] done",
	"a\\",
	"b  ",
	"{++in++} {--out--}",
	"<!-- c -->",
	"[TOC]",
	"\ttab",
	"<u>u</u> <b>x",
	"&copy; \\* \\[",
];

/** A text of lines that look like Markdown, in any order. */
export function markdownText(r: Random, lines = 1 + r.int(14)): string {
	return Array.from({ length: lines }, () => r.pick(LINES)).join("\n") + (r.chance(0.6) ? "\n" : "");
}

/** One edit of `state`'s document as a person makes it, `undefined` where it doesn't apply. */
export function edit(r: Random, state: EditorState): Transaction | undefined {
	const size = state.doc.content.size;
	const at = () => state.doc.resolve(r.int(size + 1));
	const from = at();
	const to = r.chance(0.6) ? from : state.doc.resolve(Math.min(size, from.pos + r.int(12)));
	const selected = state.apply(state.tr.setSelection(TextSelection.between(from, to)));
	const run = (command: Command) => {
		let made: Transaction | undefined;
		command(selected, (tr) => {
			made = tr;
		});
		return made;
	};
	const action = r.int(20);
	if (action < 8)
		return selected.tr.insertText(r.pick(["x", "word", " ", " and ", "*", "_", "1. ", "|", "。", "👍", "\\"]));
	if (action < 11) return selected.selection.empty ? run(joinBackward) : selected.tr.deleteSelection();
	if (action < 13) return run(splitBlock);
	if (action < 16) return run(toggleMark(r.pick([M.strong, M.em, M.code, M.strike, M.underline, M.highlight])));
	if (action === 16) return run(setBlockType(r.pick([N.paragraph, N.heading, N.code_block]) as typeof N.paragraph));
	if (action === 17) return run(wrapInList(r.pick([N.bullet_list, N.ordered_list]) as typeof N.bullet_list));
	if (action === 18) return run(wrapIn(N.blockquote));
	return selected.tr.replaceSelectionWith(N.hard_break.create());
}
