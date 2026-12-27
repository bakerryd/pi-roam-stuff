// Footnotes' numbers: by the order their references come in, whatever their labels, shown on the reference and on the
// note (`data-number`). And a new footnote: the next number not taken, its note after the others, the caret in it.

import type { Node } from "prosemirror-model";
import { type Command, Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../markdown/schema.ts";

const { nodes: N } = schema;

const key = new PluginKey<DecorationSet>("doc-editor-footnotes");

export const footnotes = new Plugin<DecorationSet>({
	key,
	state: {
		init: (_config, { doc }) => numbered(doc),
		apply: (tr, set, _before, { doc }) => (tr.docChanged ? numbered(doc) : set),
	},
	props: { decorations: (state) => key.getState(state) },
});

function numbered(doc: Node): DecorationSet {
	const numbers = new Map<string, number>();
	const marks: Decoration[] = [];
	const notes: { readonly pos: number; readonly size: number; readonly label: string }[] = [];
	doc.descendants((node, pos) => {
		if (node.type === N.footnote) notes.push({ pos, size: node.nodeSize, label: node.attrs.label });
		if (node.type !== N.footnote_ref) return true;
		const { label } = node.attrs;
		if (!numbers.has(label)) numbers.set(label, numbers.size + 1);
		marks.push(Decoration.node(pos, pos + node.nodeSize, { "data-number": String(numbers.get(label)) }));
		return false;
	});
	for (const { pos, size, label } of notes)
		marks.push(Decoration.node(pos, pos + size, { "data-number": String(numbers.get(label) ?? label) }));
	return marks.length === 0 ? DecorationSet.empty : DecorationSet.create(doc, marks);
}

/** Puts a new footnote where the caret is, and the caret in its note. */
export const insertFootnote: Command = (state, dispatch) => {
	const { $to } = state.selection;
	if (!$to.parent.inlineContent || $to.parent.type.spec.code === true) return false;
	for (let depth = $to.depth; depth > 0; depth--) if ($to.node(depth).type === N.footnote) return false;
	if (dispatch === undefined) return true;
	const labels = new Set<string>();
	state.doc.descendants((node) => {
		if (node.type === N.footnote || node.type === N.footnote_ref) labels.add(node.attrs.label);
	});
	let next = 1;
	while (labels.has(String(next))) next++;
	const label = String(next);
	const tr = state.tr.insert($to.pos, N.footnote_ref.create({ label }));
	// Notes stand together: after the last one, else at the document's end.
	let at = tr.doc.content.size;
	let offset = 0;
	tr.doc.forEach((node) => {
		offset += node.nodeSize;
		if (node.type === N.footnote) at = offset;
	});
	tr.insert(at, N.footnote.create({ label }, N.paragraph.create()));
	dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView());
	return true;
};
