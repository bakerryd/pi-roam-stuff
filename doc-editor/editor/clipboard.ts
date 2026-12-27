// The clipboard: plain text pasted into the document is read as the Markdown it may be, and what is copied out of it is
// Markdown as plain text (one line of it just its words), beside the HTML other editors take.

import { Fragment, Slice } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { parseMarkdown } from "../markdown/parse.ts";
import { schema } from "../markdown/schema.ts";
import { addressOf, isAddress, type Writer } from "../markdown/serialize.ts";

const { nodes: N, marks: M } = schema;

/** Pasted `text` as what it says in Markdown; `plain` (pasted without formatting): its lines as they are. */
export function pastedText(text: string, plain: boolean): Slice {
	const clean = text.replace(/\r\n?/g, "\n");
	if (plain) {
		const lines = clean.split(/\n+/).map((line) => N.paragraph.create(null, line === "" ? null : schema.text(line)));
		return Slice.maxOpen(Fragment.fromArray(lines));
	}
	const nodes = parseMarkdown(clean.replace(/^\n+|\n+$/g, "")).pieces.flatMap((piece) => piece.nodes);
	return Slice.maxOpen(Fragment.fromArray(nodes), true);
}

/** A copied stretch as text: Markdown, or one line's words as they are. */
export function copiedText(slice: Slice, writer: Writer): string {
	const { content } = slice;
	const only = content.childCount === 1 ? content.firstChild! : undefined;
	if (only?.isTextblock === true || content.firstChild?.isInline === true)
		return content.textBetween(0, content.size, "\n", (leaf) =>
			leaf.type === N.hard_break ? "\n" : leaf.textContent,
		);
	try {
		return writer.blocks(content.content);
	} catch {
		// A part of a table's row stands alone in no document.
		return content.textBetween(0, content.size, "\n");
	}
}

/** What else the clipboard's `data` asks for than its HTML: code editors give theirs as coloured HTML, their text as it is. */
export function handlePaste(view: EditorView, data: DataTransfer, plain: boolean): boolean {
	const text = data.getData("text/plain");
	const { state } = view;
	const linked = plain ? undefined : linkedSelection(state, text.trim());
	if (linked !== undefined) {
		view.dispatch(linked);
		return true;
	}
	if (state.selection.$from.parent.type.spec.code === true) return false;
	if (plain || !data.types.includes("vscode-editor-data") || text === "") return false;
	view.dispatch(state.tr.replaceSelection(pastedText(text, false)).scrollIntoView().setMeta("paste", true));
	return true;
}

/** An address pasted over some words makes them a link to it. */
function linkedSelection(state: EditorState, address: string) {
	const { from, to, empty, $from, $to } = state.selection;
	if (empty || !$from.sameParent($to) || !isAddress(address) || $from.parent.type.spec.marks === "") return undefined;
	if ($from.parent.type.spec.code === true) return undefined;
	return state.tr.addMark(from, to, M.link.create({ href: addressOf(address) })).scrollIntoView();
}
