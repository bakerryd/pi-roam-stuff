// Edits as suggestions: taking them all is the edit made at once, refusing them all the document as it was.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { joinBackward, setBlockType, splitBlock } from "prosemirror-commands";
import type { Node } from "prosemirror-model";
import { type Command, EditorState, TextSelection } from "prosemirror-state";
import { toggleList } from "../editor/blocks.ts";
import { settle, suggested, suggestionsOf } from "../editor/suggest.ts";
import { parseMarkdown } from "../markdown/parse.ts";
import { schema } from "../markdown/schema.ts";
import { Writer } from "../markdown/serialize.ts";
import { skeletons } from "../markdown/skeleton.ts";
import { edit, random } from "./random.ts";

const stateOf = (text: string) =>
	EditorState.create({
		doc: schema.nodes.doc.create(
			null,
			parseMarkdown(text).pieces.flatMap(({ nodes }) => nodes),
		),
	});
const written = (doc: Node) => new Writer(new Map()).blocks(doc.children);
const all = (state: EditorState, accept: boolean) => state.apply(settle(state, 0, state.doc.content.size, accept)).doc;

/** `nodes` without the lines that say nothing: taking a removal of all of a line takes the line. */
function saying(nodes: readonly Node[]): Node[] {
	return nodes.flatMap((node) => {
		if (node.isTextblock) return node.textContent.trim() === "" ? [] : [node];
		if (node.isLeaf) return [node];
		const inside = saying(node.children);
		return inside.length === 0 ? [] : [node.type.create(node.attrs, inside)];
	});
}

/** `text`'s state with the caret (or a selection to `to`) where `|` stands in it. */
function at(text: string): EditorState {
	const state = stateOf(text.replaceAll("|", ""));
	const places: number[] = [];
	const marks = stateOf(text);
	marks.doc.descendants((node, pos) => {
		if (!node.isText) return;
		for (let i = 0; i < node.text!.length; i++) if (node.text![i] === "|") places.push(pos + i - places.length);
	});
	return state.apply(state.tr.setSelection(TextSelection.create(state.doc, places[0]!, places[1] ?? places[0]!)));
}

const run = (state: EditorState, command: Command): EditorState => {
	let next = state;
	command(state, (tr) => {
		next = state.apply(suggested(state, tr));
	});
	return next;
};
const typed = (state: EditorState, text: string) => state.apply(suggested(state, state.tr.insertText(text)));
const erased = (state: EditorState) => {
	const { from, to, empty } = state.selection;
	return state.apply(suggested(state, state.tr.delete(empty ? from - 1 : from, to)));
};

describe("suggesting", () => {
	it("marks what is typed and what is removed", () => {
		assert.equal(written(typed(at("one | two"), "x").doc), "one {++x++} two");
		let state = erased(erased(at("one two| three")));
		assert.equal(written(state.doc), "one t{--wo--} three");
		state = typed(state, "o");
		assert.equal(written(state.doc), "one t{++o++}{--wo--} three");
		assert.equal(written(typed(at("a |old| b"), "new").doc), "a {--old--}{++new++} b");
	});

	it("goes on typing in the same suggestion, and takes back its own", () => {
		let state = at("a | b");
		for (const char of "new") state = typed(state, char);
		assert.equal(written(state.doc), "a {++new++} b");
		assert.equal(suggestionsOf(state.doc).length, 1);
		for (let i = 0; i < 3; i++) state = erased(state);
		assert.equal(written(state.doc), "a  b");
	});

	it("splits, joins and changes lines as removals and additions", () => {
		assert.equal(written(run(at("one| two"), splitBlock).doc), "one{-- two--}\n\n{++ two++}");
		assert.equal(written(run(at("one\n\n|two"), joinBackward).doc), "one{++two++}\n\n{--two--}");
		assert.equal(
			written(run(at("on|e"), setBlockType(schema.nodes.heading, { level: 2 })).doc),
			"{--one--}\n\n## {++one++}",
		);
		assert.equal(written(run(at("on|e"), toggleList("bullet")).doc), "{--one--}\n\n- {++one++}");
		assert.equal(suggestionsOf(run(at("one| two"), splitBlock).doc).length, 1);
	});

	it("becomes the edit when taken, and what was before when refused", () => {
		const texts = [
			"one two three\n\nfour **five** six\n\n- a\n- b\n  - c\n\n> quoted text\n\n## Head",
			"para one\n\npara two\n\npara three",
			"1. one\n2. two\n\ntext *with* [link](https://e.com) here",
		];
		let made = 0;
		for (let seed = 0; seed < 4_000; seed++) {
			const r = random(seed);
			const state = stateOf(r.pick(texts));
			const tr = edit(r, state);
			if (tr === undefined || !tr.docChanged || tr.doc.eq(state.doc)) continue;
			const note = `seed ${seed}`;
			const suggestion = suggested(state, tr);
			// Code can't hold a suggestion: making a block code applies at once.
			if (suggestion === tr) {
				assert.ok(
					tr.doc.children.some(({ textContent }, i) => textContent !== state.doc.maybeChild(i)?.textContent) ||
						/code_block/.test(String(tr.doc)),
					note,
				);
				continue;
			}
			const next = state.apply(suggestion);
			next.doc.check();
			assert.equal(
				skeletons(saying(all(next, true).children)),
				skeletons(saying(tr.doc.children)),
				`${note}: taken\n${written(next.doc)}`,
			);
			assert.equal(
				skeletons(saying(all(next, false).children)),
				skeletons(saying(state.doc.children)),
				`${note}: refused\n${written(next.doc)}`,
			);
			made++;
		}
		assert.ok(made > 2_000, `${made} edits`);
	});
});
