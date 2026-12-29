// Sections folded under their headings: what is hidden, where folds go as the document is edited, and that nothing of it
// is the document's.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { joinBackward, setBlockType, splitBlock } from "prosemirror-commands";
import { history, redo, undo, undoDepth } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import {
	AllSelection,
	type Command,
	EditorState,
	NodeSelection,
	TextSelection,
	type Transaction,
} from "prosemirror-state";
import { OUTSIDE } from "../editor/binding.ts";
import { foldAll, folding, foldingOf, openAtEnd, selectBracket, toggleFold, unfoldAll } from "../editor/folding.ts";
import { parseMarkdown } from "../markdown/parse.ts";
import { schema } from "../markdown/schema.ts";
import { applied, read, rebound } from "../markdown/update.ts";

const { nodes: N } = schema;

const PARENT = "# Parent\n\nBody\n\n## Child\n\nNested body\n\n# Next\n\nVisible";

/** An editor's state without its page, and what is done to it. */
class Bench {
	state: EditorState;

	constructor(markdown: string) {
		const doc = N.doc.create(
			null,
			parseMarkdown(markdown).pieces.flatMap(({ nodes }) => nodes),
		);
		this.state = EditorState.create({ doc, plugins: [history(), folding] });
	}

	/** Where the block with `words` as its text starts. */
	at(words: string): number {
		let found: number | undefined;
		this.state.doc.descendants((node, pos) => {
			if (found === undefined && node.isTextblock && node.textContent === words) found = pos;
			return found === undefined;
		});
		assert.notEqual(found, undefined, `no block says ${words}`);
		return found!;
	}

	run(command: Command): boolean {
		return command(this.state, (tr) => this.take(tr));
	}

	take(tr: Transaction): void {
		this.state = this.state.apply(tr);
	}

	/** Puts the caret `offset` characters into the block with `words`. */
	caret(words: string, offset = 0): void {
		this.take(this.state.tr.setSelection(TextSelection.create(this.state.doc, this.at(words) + 1 + offset)));
	}

	fold(words: string): void {
		assert.ok(this.run(toggleFold(this.at(words))), `${words} folds`);
	}

	/** The document's own blocks in sight, by their words. */
	get shown(): string[] {
		const { hidden } = foldingOf(this.state);
		return this.state.doc.children.filter((_, index) => !hidden.has(index)).map(wordsOf);
	}

	get folded(): string[] {
		return [...foldingOf(this.state).folded].map((pos) => this.state.doc.nodeAt(pos)!.textContent);
	}

	/** The words of the block the caret is in. */
	get around(): string {
		return this.state.selection.$head.parent.textContent;
	}
}

const wordsOf = (node: Node) => (node.isAtom ? node.type.name : node.textContent);

describe("folding", () => {
	it("hides a section, and keeps one folded inside it as it was", () => {
		const bench = new Bench(PARENT);
		const { doc } = bench.state;
		bench.fold("Child");
		assert.deepEqual(bench.shown, ["Parent", "Body", "Child", "Next", "Visible"]);
		bench.fold("Parent");
		assert.deepEqual(bench.shown, ["Parent", "Next", "Visible"]);
		bench.fold("Parent");
		assert.deepEqual(bench.shown, ["Parent", "Body", "Child", "Next", "Visible"]);
		bench.fold("Child");
		assert.deepEqual(bench.shown, ["Parent", "Body", "Child", "Nested body", "Next", "Visible"]);
		assert.equal(bench.state.doc, doc, "the document is the same");
		assert.equal(undoDepth(bench.state), 0, "there is nothing to undo");
	});

	it("folds every heading, and opens them all", () => {
		const bench = new Bench(PARENT);
		assert.equal(bench.run(unfoldAll), false);
		assert.ok(bench.run(foldAll));
		assert.deepEqual(bench.folded, ["Parent", "Child", "Next"]);
		assert.deepEqual(bench.shown, ["Parent", "Next"]);
		assert.equal(bench.run(foldAll), false);
		assert.ok(bench.run(unfoldAll));
		assert.deepEqual(bench.folded, []);
		assert.equal(bench.shown.length, 6);
	});

	it("has nothing to fold in a heading over nothing, a quote's heading or code", () => {
		const bench = new Bench("# Empty\n\n# Full\n\n> ## Quoted\n>\n> words\n\n```\n# Comment\n```");
		assert.equal(bench.run(toggleFold(bench.at("Empty"))), false);
		assert.equal(bench.run(toggleFold(bench.at("Quoted"))), false);
		assert.equal(bench.run(toggleFold(bench.at("# Comment"))), false);
		bench.fold("Full");
		assert.deepEqual(bench.shown, ["Empty", "Full"]);
	});
});

describe("a caret", () => {
	it("goes to the heading in sight that folds it away", () => {
		const bench = new Bench(PARENT);
		bench.caret("Nested body", 3);
		bench.run(foldAll);
		assert.equal(bench.around, "Parent");
		assert.deepEqual(bench.folded, ["Parent", "Child", "Next"]);
	});

	it("stays where it is in sight", () => {
		const bench = new Bench(PARENT);
		bench.caret("Visible", 3);
		const { from } = bench.state.selection;
		bench.fold("Parent");
		assert.equal(bench.state.selection.from, from);
	});

	it("put in what is folded opens the sections around it, and no other", () => {
		const bench = new Bench(PARENT);
		bench.run(foldAll);
		bench.caret("Nested body");
		assert.deepEqual(bench.folded, ["Next"]);
		bench.run(foldAll);
		bench.caret("Child");
		assert.deepEqual(bench.folded, ["Child", "Next"]);
	});

	it("opens what is folded for a picture selected there, but not as all is selected", () => {
		const bench = new Bench("# One\n\ntext\n\n---\n\n# Two\n\nmore");
		bench.run(foldAll);
		bench.take(bench.state.tr.setSelection(new AllSelection(bench.state.doc)));
		assert.deepEqual(bench.shown, ["One", "Two"]);
		let line = -1;
		bench.state.doc.forEach((node, pos) => {
			if (node.type === N.divider) line = pos;
		});
		bench.take(bench.state.tr.setSelection(NodeSelection.create(bench.state.doc, line)));
		assert.deepEqual(bench.shown, ["One", "text", "divider", "Two"]);
	});

	it("opens a section for a line begun under its heading, and for a key that would take what is hidden", () => {
		const bench = new Bench(PARENT);
		bench.fold("Parent");
		bench.caret("Parent", "Parent".length);
		bench.run(splitBlock);
		assert.deepEqual(bench.shown, ["Parent", "", "Body", "Child", "Nested body", "Next", "Visible"]);

		const other = new Bench(PARENT);
		other.fold("Parent");
		assert.equal(other.run(openAtEnd), false, "the caret isn't there");
		other.caret("Parent", "Parent".length);
		assert.deepEqual(other.folded, ["Parent"], "a caret at the heading leaves it folded");
		assert.ok(other.run(openAtEnd));
		assert.deepEqual(other.folded, []);
		assert.equal(other.run(openAtEnd), false, "the next press takes it");
	});
});

describe("edits", () => {
	it("move a fold with its heading", () => {
		const bench = new Bench(PARENT);
		bench.fold("Child");
		bench.fold("Next");
		const check = (note: string) => assert.deepEqual(bench.folded, ["Child", "Next"], note);
		bench.take(bench.state.tr.insert(0, N.paragraph.create(null, schema.text("Above"))));
		check("a line above");
		bench.run(undo);
		check("undone");
		bench.run(redo);
		check("done again");
		// Typed at the heading's start and end, its words selected and typed over, its level changed.
		const at = bench.at("Child");
		bench.take(bench.state.tr.insertText("A ", at + 1));
		assert.deepEqual(bench.folded, ["A Child", "Next"]);
		bench.take(bench.state.tr.insertText("!", at + 1 + "A Child".length));
		assert.deepEqual(bench.folded, ["A Child!", "Next"]);
		bench.take(bench.state.tr.insertText("Child", at + 1, at + 1 + "A Child!".length));
		check("typed over");
		bench.take(bench.state.tr.setNodeMarkup(at, undefined, { level: 3 }));
		check("another level");
		assert.deepEqual(bench.shown, ["Above", "Parent", "Body", "Child", "Next"]);
	});

	it("keep the fold with the words when a heading is split at its start, and drop it as the heading goes", () => {
		const bench = new Bench(PARENT);
		bench.fold("Next");
		bench.caret("Next");
		bench.run(splitBlock);
		assert.deepEqual(bench.folded, ["Next"]);
		bench.run(undo);
		assert.deepEqual(bench.folded, ["Next"]);
		bench.caret("Next");
		bench.run(setBlockType(N.paragraph));
		assert.deepEqual(bench.folded, []);
		assert.ok(bench.shown.includes("Visible"));

		const joined = new Bench("# One\n\n# Two\n\nunder two");
		joined.fold("Two");
		joined.caret("Two");
		joined.run(joinBackward);
		assert.deepEqual(joined.shown, ["OneTwo", "under two"], "the heading above wasn't folded");

		const gone = new Bench(PARENT);
		gone.fold("Parent");
		gone.take(gone.state.tr.delete(0, gone.at("Body")));
		assert.deepEqual(gone.shown, ["Body", "Child", "Nested body", "Next", "Visible"]);
	});

	it("open a section when they put the caret under it", () => {
		const bench = new Bench(PARENT);
		bench.fold("Parent");
		bench.caret("Next");
		// The heading becomes a line of what is folded.
		bench.run(setBlockType(N.paragraph));
		assert.deepEqual(bench.folded, []);
	});

	it("of others keep what is folded", () => {
		const bench = new Bench(PARENT);
		bench.fold("Parent");
		bench.caret("Visible", 2);
		const before = parseMarkdown(PARENT);
		const after = parseMarkdown(
			PARENT.replace("# Parent", "Intro\n\n# Parent").replace("Nested body", "Nested, more"),
		);
		const { runs } = read(rebound(before, bench.state.doc), after, true);
		bench.take(applied(bench.state.tr, runs).setMeta(OUTSIDE, true).setMeta("addToHistory", false));
		assert.deepEqual(bench.folded, ["Parent"]);
		assert.deepEqual(bench.shown, ["Intro", "Parent", "Next", "Visible"]);
		assert.ok(bench.state.doc.textContent.includes("Nested, more"));
		assert.equal(undoDepth(bench.state), 0);
	});
});

describe("a bracket", () => {
	it("stays selected through others' edits and not through the person's own", () => {
		const bench = new Bench(PARENT);
		const pos = bench.at("Child");
		assert.ok(bench.run(selectBracket({ kind: "group", pos })));
		assert.equal(bench.run(selectBracket({ kind: "group", pos })), false);
		assert.equal(undoDepth(bench.state), 0);
		const line = N.paragraph.create(null, schema.text("Above"));
		bench.take(bench.state.tr.insert(0, line).setMeta(OUTSIDE, true));
		assert.deepEqual(foldingOf(bench.state).selected, { kind: "group", pos: bench.at("Child") });
		bench.take(bench.state.tr.insertText("x", 1));
		assert.equal(foldingOf(bench.state).selected, undefined);
	});

	it("is selected as its section folds, and cleared by a fold from elsewhere", () => {
		const bench = new Bench(PARENT);
		const pos = bench.at("Child");
		bench.run(toggleFold(pos, { kind: "group", pos }));
		assert.deepEqual(foldingOf(bench.state).selected, { kind: "group", pos });
		assert.deepEqual(bench.folded, ["Child"]);
		bench.run(toggleFold(pos));
		assert.equal(foldingOf(bench.state).selected, undefined);
		assert.deepEqual(bench.folded, []);
	});
});
