// A document and its Markdown: read without loss, written so it reads the same, and changed only where it was edited.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Node } from "prosemirror-model";
import { EditorState, type Transaction } from "prosemirror-state";
import { tableEditing } from "prosemirror-tables";
import { changed, changesBetween, rebased, wordChangesBetween } from "../markdown/diff.ts";
import { merged } from "../markdown/merge.ts";
import { parseMarkdown } from "../markdown/parse.ts";
import { schema } from "../markdown/schema.ts";
import { Writer } from "../markdown/serialize.ts";
import { skeletons } from "../markdown/skeleton.ts";
import { type Pieces, SourceMap, textOf } from "../markdown/source.ts";
import { applied, read, rebound, written } from "../markdown/update.ts";
import { blocks, edit, markdownText, random } from "./random.ts";

const ROUNDS = Number(process.env.ROUNDS ?? 400);

const nodesOf = ({ pieces }: Pieces) => pieces.flatMap(({ nodes }) => nodes);
const docOf = (nodes: readonly Node[]) => schema.nodes.doc.create(null, nodes);

/** Whether `tr` changed something shown as source: what that reads as is the source's to say. */
function touchesSource(tr: Transaction): boolean {
	return tr.steps.some((step, index) => {
		const doc = tr.docs[index]!;
		let touched = false;
		step.getMap().forEach((from, to) => {
			doc.nodesBetween(Math.max(0, from - 1), Math.min(doc.content.size, to + 1), ({ type }) => {
				touched ||= type === schema.nodes.source;
			});
		});
		return touched;
	});
}

/** Every exact stretch shows the source's own characters. */
function checkStretches(source: Pieces, doc: Node, text: string, note: string): void {
	let pm = 0;
	let src = source.gaps[0]!.length;
	source.pieces.forEach((piece, index) => {
		for (const stretch of piece.stretches) {
			if (!stretch.exact || stretch.size === 0) continue;
			const shown = doc.textBetween(pm + stretch.pm, pm + stretch.pm + stretch.size, "\n", "\ufffc");
			const source = text.slice(src + stretch.src, src + stretch.src + stretch.length).replaceAll("\n", " ");
			assert.equal(shown.replaceAll("\n", " "), source, `${note}: a stretch of ${JSON.stringify(piece.text)}`);
		}
		for (const node of piece.nodes) pm += node.nodeSize;
		src += piece.text.length + source.gaps[index + 1]!.length;
	});
}

describe("reading", () => {
	it("keeps every character of any text", () => {
		for (let seed = 0; seed < ROUNDS * 5; seed++) {
			const text = markdownText(random(seed));
			const parsed = parseMarkdown(text);
			assert.equal(textOf(parsed), text, `seed ${seed}`);
			const doc = docOf(nodesOf(parsed));
			doc.check();
			checkStretches(parsed, doc, text, `seed ${seed}`);
		}
	});

	it("shows blank lines beyond the one between two blocks as empty paragraphs", () => {
		const kinds = (text: string) => nodesOf(parseMarkdown(text)).map((node) => node.textContent);
		assert.deepEqual(kinds("a\n\nb"), ["a", "b"]);
		assert.deepEqual(kinds("a\n\n\nb"), ["a", "b"]);
		assert.deepEqual(kinds("a\n\n\n\nb"), ["a", "", "b"]);
		assert.deepEqual(kinds("a\n\n\n\n\n\nb\n"), ["a", "", "", "b"]);
		assert.deepEqual(kinds("a\n"), ["a"]);
		assert.deepEqual(kinds("a\n\n"), ["a", ""]);
		assert.deepEqual(kinds("\n\na"), ["", "a"]);
		assert.deepEqual(kinds(""), [""]);
		assert.deepEqual(kinds("\n"), [""]);
		assert.deepEqual(kinds("\n\n"), ["", ""]);
	});
});

describe("writing", () => {
	it("writes documents that read the same", () => {
		const writer = new Writer(new Map());
		for (let seed = 0; seed < ROUNDS * 2; seed++) {
			const nodes = blocks(random(seed), 1 + (seed % 4));
			const text = writer.blocks(nodes);
			const again = nodesOf(parseMarkdown(text));
			assert.equal(skeletons(again), skeletons(nodes), `seed ${seed}\n${text}`);
		}
	});
});

describe("editing", () => {
	it("changes the source as the document changed, and nowhere else", () => {
		let kept = 0;
		let made = 0;
		for (let seed = 0; seed < ROUNDS; seed++) {
			const r = random(seed);
			const start = seed % 2 === 0 ? markdownText(r) : `${new Writer(new Map()).blocks(blocks(r, 1 + r.int(4)))}\n`;
			const parsed = parseMarkdown(start);
			const writer = new Writer(parsed.definitions);
			let source: Pieces = parsed;
			let text = start;
			let state = EditorState.create({ doc: docOf(nodesOf(parsed)), plugins: [tableEditing()] });
			let same = true;
			for (let step = 0; step < 12; step++) {
				const tr = edit(r, state);
				if (tr === undefined || !tr.docChanged) continue;
				const note = `seed ${seed}, step ${step}`;
				const before = source.pieces;
				const counts = same && !touchesSource(tr);
				state = state.apply(tr);
				const next = written(source, state.doc.children, writer);
				const after = changed(text, next.changes);
				assert.equal(textOf(next.source), after, `${note}: the changes make the new source`);
				assert.deepEqual(nodesOf(next.source), [...state.doc.children], `${note}: the pieces are the document's`);
				checkStretches(next.source, state.doc, after, note);
				// Pieces of blocks nobody touched keep their source.
				for (const piece of before)
					if (piece.nodes.every((node) => state.doc.children.includes(node)) && piece.text !== "") {
						const now = next.source.pieces.find(({ nodes }) => nodes.includes(piece.nodes[0]!));
						assert.ok(now !== undefined, note);
					}
				same = skeletons(nodesOf(parseMarkdown(after))) === skeletons(state.doc.children);
				if (counts) made++;
				if (counts && same) kept++;
				source = next.source;
				text = after;
			}
		}
		// What Markdown can't hold (an empty line inside a quote's end, a break nobody follows) may read otherwise.
		assert.ok(kept / made > 0.97, `${kept} of ${made} edits read back the same`);
	});

	it("keeps how the source is written where nobody edited", () => {
		const check = (text: string, change: (state: EditorState) => EditorState, wanted: string) => {
			const parsed = parseMarkdown(text);
			const state = change(EditorState.create({ doc: docOf(nodesOf(parsed)) }));
			const { source, changes } = written(parsed, state.doc.children, new Writer(parsed.definitions));
			assert.equal(textOf(source), wanted);
			assert.equal(changed(text, changes), wanted);
			return changes;
		};
		const insert = (at: number, words: string) => (state: EditorState) => state.apply(state.tr.insertText(words, at));
		check("* a\n* b\n\n  c\n", insert(4, "x"), "* ax\n* b\n\n  c\n");
		check("| a   | b |\n|:--|---|\n| 1   | 2 |\n", insert(5, "x"), "| ax   | b |\n|:--|---|\n| 1   | 2 |\n");
		check("Title\n=====\n\n\ntext\n", insert(2, "x"), "Txitle\n=====\n\n\ntext\n");
		check("> [!NOTE]\n> hi _there_ __you__\n", insert(12, "x"), "> [!NOTE]\n> hix _there_ __you__\n");
		const changes = check("one two three\n", insert(5, "x"), "one xtwo three\n");
		assert.deepEqual(changes, [{ from: 4, to: 4, insert: "x" }]);
	});
});

describe("a text changed outside", () => {
	it("changes only the blocks whose source changed", () => {
		for (let seed = 0; seed < ROUNDS; seed++) {
			const r = random(seed + 10_000);
			const parsed = parseMarkdown(markdownText(r, 12));
			let state = EditorState.create({ doc: docOf(nodesOf(parsed)) });
			let source: Pieces = parsed;
			for (let step = 0; step < 4; step++) {
				const lines = textOf(source).split("\n");
				const at = r.int(lines.length + 1);
				lines.splice(at, r.int(3), ...(r.chance(0.7) ? [markdownText(r, 1 + r.int(3)).trimEnd()] : []));
				const text = lines.join("\n");
				const now = read(source, parseMarkdown(text), false);
				state = state.apply(applied(state.tr, now.runs));
				state.doc.check();
				source = rebound(now.source, state.doc);
				const note = `seed ${seed}, step ${step}`;
				assert.equal(textOf(source), text, note);
				assert.equal(skeletons(state.doc.children), skeletons(nodesOf(parseMarkdown(text))), note);
				checkStretches(source, state.doc, text, note);
			}
		}
	});
});

describe("merging", () => {
	it("makes any document of any other", () => {
		for (let seed = 0; seed < ROUNDS; seed++) {
			const r = random(seed + 50_000);
			const was = docOf(blocks(r, 1 + r.int(6)));
			// Another document, or this one with blocks of it changed.
			const other = blocks(r, 1 + r.int(6));
			const is = docOf(
				r.chance(0.5)
					? other
					: was.children
							.flatMap((node, index) => (r.chance(0.6) ? [node] : other.slice(index, index + 1)))
							.concat(other[0]!),
			);
			const { tr } = EditorState.create({ doc: was });
			merged(tr, 0, was.content.size, is.children);
			tr.doc.check();
			assert.ok(tr.doc.eq(is), `seed ${seed}`);
		}
	});

	it("keeps a caret where it is when everything around it is written anew", () => {
		const read = (text: string) => docOf(nodesOf(parseMarkdown(text)));
		const was = read("First para\n\nAlpha beta gamma\n\n- one\n- two\n\nThird\n");
		const is = read("# First **changed** para\n\nAlpha BETA gamma\n\n- zero\n- one!\n- two\n\n3rd\n");
		const { tr } = EditorState.create({ doc: was });
		const at = (doc: Node, words: string) => {
			let found = -1;
			doc.descendants((node, pos) => {
				if (node.isText && node.text!.includes(words)) found = pos + node.text!.indexOf(words) + words.length;
			});
			return found;
		};
		const carets = ["gamma", "First", "one", "two"].map((words) => ({ words, from: at(was, words) }));
		merged(tr, 0, was.content.size, is.children);
		assert.ok(tr.doc.eq(is));
		for (const { words, from } of carets) assert.equal(tr.mapping.map(from, -1), at(is, words), words);
	});
});

describe("places", () => {
	it("maps a selection to the source without the marks around it, and back", () => {
		const text = "# Hi **bold** you\n\n- a `co` &amp; b\n";
		const parsed = parseMarkdown(text);
		const doc = docOf(nodesOf(parsed));
		const map = new SourceMap(parsed);
		const find = (words: string) => {
			let at = -1;
			doc.descendants((node, pos) => {
				if (node.isText && node.text!.includes(words)) at = pos + node.text!.indexOf(words);
			});
			return at;
		};
		for (const words of ["Hi", "bold", "you", "a ", "co", " b"]) {
			const from = find(words);
			const start = map.toSource(from, 1);
			const end = map.toSource(from + words.length, -1);
			assert.equal(text.slice(start, end), words);
			assert.equal(map.toDocument(start, 1), from, words);
			assert.equal(map.toDocument(end, -1), from + words.length, words);
		}
		const amp = find("&");
		assert.equal(text.slice(map.toSource(amp, 1), map.toSource(amp + 1, -1)), "&amp;");
	});
});

describe("differences", () => {
	it("makes one text of the other", () => {
		for (let seed = 0; seed < ROUNDS * 3; seed++) {
			const r = random(seed);
			const a = markdownText(r);
			const b = r.chance(0.5) ? markdownText(r) : a.replace(/item|text|a/g, () => (r.chance(0.5) ? "👍 new" : ""));
			assert.equal(changed(a, changesBetween(a, b)), b);
		}
		assert.deepEqual(changesBetween("a word b", "a **word** b"), [
			{ from: 2, to: 2, insert: "**" },
			{ from: 6, to: 6, insert: "**" },
		]);
		// Two lines' changes stay two, however near.
		assert.deepEqual(changesBetween("nihao\n\nSecond", "\n\n2nd"), [
			{ from: 0, to: 5, insert: "" },
			{ from: 7, to: 11, insert: "2" },
		]);
	});

	it("makes a change where it was made, whatever others changed meanwhile", () => {
		const both = (text: string, other: string, mine: { from: number; to: number; insert: string }) => {
			const now = rebased([mine], wordChangesBetween(text, other));
			return changed(other, now);
		};
		const composed = { from: 5, to: 10, insert: "你好" };
		// Another edit elsewhere, one that took the words themselves away, one that wrote others in their place.
		assert.equal(both("Say: nihao\n\nSecond\n", "Say: nihao\n\n2nd\n", composed), "Say: 你好\n\n2nd\n");
		assert.equal(both("Say: nihao\n\nSecond\n", "Say: \n\n2nd\n", composed), "Say: 你好\n\n2nd\n");
		assert.equal(both("Say: nihao\n", "Say: XYZ\n", composed), "Say: 你好XYZ\n");
		// What another put right before or after stays, and the words beside it.
		assert.equal(both("Say: nihao\n", "Say: and nihao too\n", composed), "Say: and 你好 too\n");
		assert.equal(both("Say: nihao\n", "Tell: nihao\n", composed), "Tell: 你好\n");
		assert.equal(both("我说nihao了", "他说nihao了吗", { from: 2, to: 7, insert: "你好" }), "他说你好了吗");
		assert.equal(both("Saynihao", "Tellnihao", { from: 3, to: 8, insert: "你好" }), "Tell你好");
		for (let seed = 0; seed < ROUNDS * 3; seed++) {
			const r = random(seed + 90_000);
			const text = markdownText(r);
			const other = r.chance(0.5)
				? markdownText(r)
				: text.replace(/item|text|a/g, () => (r.chance(0.5) ? "new" : ""));
			const from = r.int(text.length + 1);
			const to = from + r.int(text.length - from + 1);
			const others = wordChangesBetween(text, other);
			assert.equal(changed(text, others), other, `seed ${seed}`);
			const [now] = rebased([{ from, to, insert: "§" }], others);
			assert.ok(now!.from >= 0 && now!.from <= now!.to && now!.to <= other.length, `seed ${seed}`);
		}
	});
});
