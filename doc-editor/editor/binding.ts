// The editor's document bound to the document's live text (`TextSession`, the base's: everyone's edits merge there, by
// character). The person's edits become changes of the Markdown at once (`written`); others' changes of the Markdown,
// an agent's or another person's, become changes of the editor's document (`read`), outside the person's undo history.
//
// While the person composes a character (an input method: Chinese, Japanese, an accent), a change of the document would
// break the composition, so others' changes wait until it ends; what the person types meanwhile is made to the text as
// it is, others' changes included (`rebased`).

import type { Node } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import type { OpenText } from "../live-text.ts";
import { type Change, changed, rebased, wordChangesBetween } from "../markdown/diff.ts";
import { type Definitions, parseMarkdown } from "../markdown/parse.ts";
import { schema } from "../markdown/schema.ts";
import { Writer } from "../markdown/serialize.ts";
import { type Pieces, SourceMap, sizeOf } from "../markdown/source.ts";
import { applied, read, rebound, written } from "../markdown/update.ts";
import { type ReadText, readText } from "./line-breaks.ts";

/** Marks the transactions that bring others' changes: they are not the person's edits. */
export const OUTSIDE = "yren.doc-editor.outside";

type Session = OpenText["session"];

/** The live text a document is edited as (see the file's head). */
export class Binding {
	readonly #session: Session;
	#view: EditorView | undefined;
	/** The source of the document shown, and its text. */
	#source: Pieces;
	#text: string;
	#live: ReadText;
	#writer: Writer;
	#map: SourceMap | undefined;
	/** Others' changes came during a composition: taken once it ends. */
	#waiting = false;

	constructor(session: Session) {
		this.#session = session;
		this.#live = readText(session.text.toString());
		this.#text = this.#live.text;
		const parsed = parseMarkdown(this.#text);
		this.#source = parsed;
		this.#writer = new Writer(parsed.definitions);
	}

	/** The document the text reads as, for the editor's first state. */
	document(): Node {
		return schema.nodes.doc.create(
			null,
			this.#source.pieces.flatMap(({ nodes }) => nodes),
		);
	}

	/** Shows others' changes in `view` from now on; answers the end. */
	attach(view: EditorView): () => void {
		this.#view = view;
		this.#source = rebound(this.#source, view.state.doc);
		// What changed since the first state was read.
		this.outside();
		return () => {
			this.#view = undefined;
		};
	}

	/** The Markdown now, as the document shows it. */
	get text(): string {
		return this.#text;
	}

	/** Writes blocks as this document's Markdown. */
	get writer(): Writer {
		return this.#writer;
	}

	/** The places of the document shown in its Markdown. */
	get map(): SourceMap {
		this.#map ??= new SourceMap(this.#source);
		return this.#map;
	}

	/**
	 * The lines that are a title's subtitle: a paragraph right under a `#` heading, without the empty line that would
	 * part them. Only the Markdown says so.
	 */
	get subtitles(): readonly { readonly from: number; readonly to: number }[] {
		const { pieces, gaps } = this.#source;
		const found: { from: number; to: number }[] = [];
		let from = 0;
		pieces.forEach(({ nodes }, index) => {
			const to = from + sizeOf(nodes);
			const title = pieces[index - 1]?.nodes.at(-1);
			if (
				title?.type === schema.nodes.heading &&
				title.attrs.level === 1 &&
				title.attrs.markup === "#" &&
				nodes.length === 1 &&
				nodes[0]!.type === schema.nodes.paragraph &&
				nodes[0]!.content.size > 0 &&
				gaps[index]!.split("\n").length === 2
			)
				found.push({ from, to });
			from = to;
		});
		return found;
	}

	/** Position `pm` of the document as an offset of the live text (`SourceMap.toSource`). */
	toLive(pm: number, side: 1 | -1): number {
		const at = this.#live.toLive(Math.min(this.#text.length, this.map.toSource(pm, side)));
		if (!this.#waiting) return at;
		// The text went on during a composition: the place in it is the document's, moved by what came.
		const [moved] = rebased([{ from: at, to: at, insert: "" }], this.#ahead());
		return moved!.from;
	}

	/** Offset `at` of the live text as a position of the document. */
	fromLive(at: number, side: 1 | -1): number {
		return this.map.toDocument(this.#live.fromLive(at), side);
	}

	/** The person's edit: `doc` is the document now. */
	edited(doc: Node): void {
		const { source, changes } = written(this.#source, doc.children, this.#writer);
		this.#source = source;
		this.#map = undefined;
		if (changes.length === 0) return;
		const live = changes.map(({ from, to, insert }) => ({
			from: this.#live.toLive(from),
			to: this.#live.toLive(to),
			insert,
		}));
		const ahead = this.#waiting ? this.#ahead() : [];
		this.#text = changed(this.#text, changes);
		this.#session.edit(changeSet(ahead.length === 0 ? live : rebased(live, ahead)));
		if (this.#waiting) {
			// The document's own text, without what waits.
			this.#live = readText(this.#text);
			return;
		}
		this.#live = readText(this.#session.text.toString());
		// Something of it wasn't taken as it was, or a definition changed what references show: read again.
		if (this.#live.text !== this.#text || this.#definitionsChanged()) queueMicrotask(() => this.outside(true));
	}

	/** Takes the text as the session has it now: others' changes, or a correction of the person's own. */
	outside(again = false): void {
		const view = this.#view;
		if (view === undefined) return;
		if (view.composing) {
			this.#waiting = true;
			return;
		}
		this.#waiting = false;
		const live = readText(this.#session.text.toString());
		if (live.text === this.#text && !again) {
			this.#live = live;
			return;
		}
		const parsed = parseMarkdown(live.text);
		const same = sameDefinitions(parsed.definitions, this.#writer.definitions);
		const { source, runs } = read(this.#source, parsed, same);
		this.#text = live.text;
		this.#live = live;
		if (!same) this.#writer = new Writer(parsed.definitions);
		this.#source = source;
		this.#map = undefined;
		const tr = applied(view.state.tr, runs);
		if (tr.docChanged) {
			view.dispatch(outsideOf(tr));
			this.#source = rebound(source, view.state.doc);
			this.#map = undefined;
		}
	}

	/** A composition ended: what others changed meanwhile is taken. */
	composed(): void {
		if (this.#waiting) this.outside();
	}

	/** What others changed since the document's text was last read. */
	#ahead(): Change[] {
		return wordChangesBetween(this.#text, this.#session.text.toString());
	}

	/** Whether the document defines its references' links otherwise than its links were read with. */
	#definitionsChanged(): boolean {
		const written = this.#source.pieces.filter(
			({ nodes: [node] }) => node?.type === schema.nodes.source && node.attrs.kind === "definition",
		);
		if (written.length === 0 && this.#writer.definitions.size === 0) return false;
		return !sameDefinitions(
			parseMarkdown(written.map(({ text }) => text).join("\n\n")).definitions,
			this.#writer.definitions,
		);
	}
}

/** `tr` as others' change: no step of the person's undo history. */
function outsideOf(tr: Transaction): Transaction {
	return tr.setMeta(OUTSIDE, true).setMeta("addToHistory", false);
}

function sameDefinitions(a: Definitions, b: Definitions): boolean {
	if (a === b) return true;
	if (a.size !== b.size) return false;
	return [...a].every(([label, { href, title }]) => {
		const other = b.get(label);
		return other !== undefined && other.href === href && other.title === title;
	});
}

/**
 * `changes` as the session takes an editor's edits. The base's own change sets are CodeMirror's, whose copy the page
 * keeps to itself; the session reads an edit through `iterChanges` alone, and the rest only to correct one it couldn't
 * take, which this editor does by reading the text again (`edited`).
 */
function changeSet(changes: readonly Change[]): Parameters<Session["edit"]>[0] {
	const nothing = { iterChanges: () => {} };
	const set = {
		iterChanges: (
			each: (fromA: number, toA: number, fromB: number, toB: number, inserted: { toString(): string }) => void,
		) => {
			let shift = 0;
			for (const { from, to, insert } of changes) {
				each(from, to, from + shift, from + shift + insert.length, { toString: () => insert });
				shift += insert.length - (to - from);
			}
		},
		invert: () => ({ compose: () => nothing }),
		apply: <T>(text: T) => text,
	};
	// SAFETY: what `TextClient.edit` calls of a change set, as said above.
	return set as unknown as Parameters<Session["edit"]>[0];
}
