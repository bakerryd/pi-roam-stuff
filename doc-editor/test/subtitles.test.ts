// Which lines are a title's subtitle: what only the Markdown says, through edits of it.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EditorState } from "prosemirror-state";
import { Binding } from "../editor/binding.ts";
import type { OpenText } from "../live-text.ts";
import { type Change, changed } from "../markdown/diff.ts";

type Edit = Parameters<OpenText["session"]["edit"]>[0];

/** A document of `markdown` whose live text is only here: edited by `edit`, its subtitles' words told by `said`. */
function bound(markdown: string) {
	let text = markdown;
	const session = {
		text: { toString: () => text },
		edit: (edit: Edit) => {
			const changes: Change[] = [];
			edit.iterChanges((from, to, _fromNew, _toNew, insert) => {
				changes.push({ from, to, insert: insert.toString() });
			});
			text = changed(text, changes);
		},
	};
	// SAFETY: all a binding calls of its session while no view shows it.
	const binding = new Binding(session as unknown as OpenText["session"]);
	let state = EditorState.create({ doc: binding.document() });
	return {
		text: () => text,
		said: () => binding.subtitles.map(({ from, to }) => state.doc.textBetween(from, to)),
		edit: (change: (tr: EditorState["tr"]) => EditorState["tr"]) => {
			state = state.apply(change(state.tr));
			binding.edited(state.doc);
		},
	};
}

describe("a subtitle", () => {
	it("is the paragraph right under a title, no empty line between them", () => {
		assert.deepEqual(bound("# Title\nUnder it\n\nText\n").said(), ["Under it"]);
		assert.deepEqual(bound("# Title\nOver two\nlines\n").said(), ["Over two lines"]);
		assert.deepEqual(bound("Text\n\n# One\nFirst\n\n# Two\nSecond").said(), ["First", "Second"]);
	});

	it("is no paragraph after an empty line, under another heading, or anything else under a title", () => {
		for (const text of [
			"# Title\n\nText\n",
			"## Chapter\nText\n",
			"Title\n=====\nText\n",
			"# Title\n- item\n",
			"# Title\n> quote\n",
			"# Title\n",
			"Text\nmore\n",
		])
			assert.deepEqual(bound(text).said(), [], text);
	});

	it("stays one while it, its title or the text around them is edited", () => {
		const { edit, said, text } = bound("Before\n\n# Title\nUnder it\n\nText\n");
		edit((tr) => tr.insertText("Words ", 1));
		assert.deepEqual(said(), ["Under it"]);
		const title = "Words Before".length + 3;
		edit((tr) => tr.insertText("A ", title));
		edit((tr) => tr.insertText("Right ", title + "A Title".length + 2));
		assert.equal(text(), "Words Before\n\n# A Title\nRight Under it\n\nText\n");
		assert.deepEqual(said(), ["Right Under it"]);
		// Split in two, the first line is it.
		edit((tr) => tr.split(title + "A Title".length + 2 + "Right ".length));
		assert.deepEqual(said(), ["Right "]);
	});
});
