// What the editor draws over the document that isn't in it: others' carets and selections, the words comments are
// about, the selection while a form has the focus, code's colours, files on their way, which lines are subtitles, and
// the words an empty line shows. Each is a set of its own, given whole by a transaction's meta and carried along by
// every edit until then.

import type { Node } from "prosemirror-model";
import { type EditorState, Plugin, PluginKey, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { schema } from "../markdown/schema.ts";

const { nodes: N } = schema;

/** A set of decorations given whole. */
class Layer {
	readonly key: PluginKey<DecorationSet>;
	readonly plugin: Plugin<DecorationSet>;

	constructor(name: string) {
		const key = new PluginKey<DecorationSet>(name);
		this.key = key;
		this.plugin = new Plugin<DecorationSet>({
			key,
			state: {
				init: () => DecorationSet.empty,
				apply: (tr, set) => {
					const given = tr.getMeta(key) as readonly Decoration[] | undefined;
					return given === undefined ? set.map(tr.mapping, tr.doc) : DecorationSet.create(tr.doc, [...given]);
				},
			},
			props: { decorations: (state) => key.getState(state) },
		});
	}

	/** `tr` giving the layer `decorations`. */
	set(tr: Transaction, decorations: readonly Decoration[]): Transaction {
		return tr.setMeta(this.key, decorations).setMeta("addToHistory", false);
	}

	/** Shows `decorations` in `view`, unless it shows none and is given none. */
	show(view: EditorView, decorations: readonly Decoration[]): void {
		if (decorations.length === 0 && this.key.getState(view.state) === DecorationSet.empty) return;
		view.dispatch(this.set(view.state.tr, decorations));
	}
}

export const carets = new Layer("doc-editor-carets");
export const comments = new Layer("doc-editor-comments");
export const kept = new Layer("doc-editor-kept-selection");
export const subtitles = new Layer("doc-editor-subtitles");

/** How many colours carets take: the design tokens' message senders'. */
export const CARET_COLOURS = 6;

/** Someone's caret and selection. */
export type Caret = { readonly name: string; readonly colour: number; readonly anchor: number; readonly head: number };

/** `shown` as decorations: a selection tinted, a bar with the name over it. */
export function caretDecorations(shown: readonly Caret[], size: number): Decoration[] {
	return shown.flatMap(({ name, colour, anchor, head }) => {
		const from = Math.min(anchor, head);
		const to = Math.min(size, Math.max(anchor, head));
		const bar = Decoration.widget(Math.min(size, head), () => caretBar(name, colour), {
			side: 1,
			key: `caret:${colour}:${name}`,
			ignoreSelection: true,
		});
		if (to <= from) return [bar];
		return [Decoration.inline(from, to, { class: "doc-caret-range", "data-colour": String(colour) }), bar];
	});
}

function caretBar(name: string, colour: number): HTMLElement {
	const bar = document.createElement("span");
	bar.className = "doc-caret";
	bar.dataset.colour = String(colour);
	const label = document.createElement("span");
	label.className = "doc-caret-name";
	label.textContent = name;
	bar.append(label);
	return bar;
}

/** Files being uploaded, each a line where it will stand. */
type Upload = { readonly id: string; readonly pos: number; readonly name: string };
type UploadChange = { readonly add?: Upload; readonly remove?: string };

const uploadsKey = new PluginKey<DecorationSet>("doc-editor-uploads");

export const uploads = new Plugin<DecorationSet>({
	key: uploadsKey,
	state: {
		init: () => DecorationSet.empty,
		apply: (tr, set) => {
			const now = set.map(tr.mapping, tr.doc);
			const change = tr.getMeta(uploadsKey) as UploadChange | undefined;
			if (change?.add !== undefined) {
				const { id, pos, name } = change.add;
				return now.add(tr.doc, [Decoration.widget(pos, () => uploadLine(name), { side: 1, id, key: id })]);
			}
			if (change?.remove === undefined) return now;
			return now.remove(now.find(undefined, undefined, (spec) => spec.id === change.remove));
		},
	},
	props: { decorations: (state) => uploadsKey.getState(state) },
});

export const changeUploads = (tr: Transaction, change: UploadChange) =>
	tr.setMeta(uploadsKey, change).setMeta("addToHistory", false);

/** Where upload `id`'s line stands now, `undefined` once it is gone. */
export function uploadAt(state: EditorState, id: string): number | undefined {
	return uploadsKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id)[0]?.from;
}

function uploadLine(name: string): HTMLElement {
	const line = document.createElement("div");
	line.className = "doc-upload";
	line.textContent = name;
	return line;
}

/** The words shown in empty lines, by the line's kind; `empty` in a document that holds nothing. */
export type Placeholders = {
	readonly empty: string;
	readonly heading: string;
	readonly toggle: string;
	readonly toggleBody: string;
};

export function placeholders(words: () => Placeholders): Plugin {
	return new Plugin({
		props: {
			decorations(state) {
				const shown: Decoration[] = [];
				const add = (pos: number, node: Node, text: string) =>
					shown.push(Decoration.node(pos, pos + node.nodeSize, { class: "doc-empty", "data-placeholder": text }));
				const { doc } = state;
				const only = doc.firstChild!;
				if (doc.childCount === 1 && only.type === N.paragraph && only.content.size === 0)
					add(0, only, words().empty);
				doc.descendants((node, pos, parent) => {
					if (node.type === N.heading && node.content.size === 0) add(pos, node, words().heading);
					if (node.type === N.toggle_title && node.content.size === 0) add(pos, node, words().toggle);
					if (
						parent?.type === N.toggle_body &&
						parent.childCount === 1 &&
						node.type === N.paragraph &&
						node.content.size === 0
					)
						add(pos, node, words().toggleBody);
					return !node.isTextblock;
				});
				return DecorationSet.create(doc, shown);
			},
		},
	});
}

/** A stretch of a code block with its colour, in the block's own offsets. */
export type Coloured = { readonly from: number; readonly to: number; readonly style: string };
type ColourChange = { readonly pos: number; readonly size: number; readonly coloured: readonly Coloured[] };

const coloursKey = new PluginKey<DecorationSet>("doc-editor-colours");

export const colours = new Plugin<DecorationSet>({
	key: coloursKey,
	state: {
		init: () => DecorationSet.empty,
		apply: (tr, set) => {
			let now = set.map(tr.mapping, tr.doc);
			for (const { pos, size, coloured } of (tr.getMeta(coloursKey) as readonly ColourChange[] | undefined) ?? []) {
				now = now.remove(now.find(pos, pos + size));
				now = now.add(
					tr.doc,
					coloured.map(({ from, to, style }) => Decoration.inline(pos + from, pos + to, { style })),
				);
			}
			return now;
		},
	},
	props: { decorations: (state) => coloursKey.getState(state) },
});

/** Colours code blocks, those asked for in one turn in one step. */
export class Painter {
	readonly #view: () => EditorView | undefined;
	#waiting = new Map<() => number | undefined, { readonly code: string; readonly coloured: readonly Coloured[] }>();

	constructor(view: () => EditorView | undefined) {
		this.#view = view;
	}

	/** Colours the block starting at `at()` with `coloured`, as long as it still holds `code`. */
	paint(at: () => number | undefined, code: string, coloured: readonly Coloured[]): void {
		if (this.#waiting.size === 0) queueMicrotask(() => this.#flush());
		this.#waiting.set(at, { code, coloured });
	}

	#flush(): void {
		const waiting = this.#waiting;
		this.#waiting = new Map();
		const view = this.#view();
		if (view === undefined) return;
		const changes: ColourChange[] = [];
		for (const [at, { code, coloured }] of waiting) {
			const pos = at();
			const node = pos === undefined ? null : view.state.doc.nodeAt(pos);
			if (node === null || node.textContent !== code) continue;
			changes.push({ pos: pos! + 1, size: node.content.size, coloured });
		}
		if (changes.length > 0) view.dispatch(view.state.tr.setMeta(coloursKey, changes).setMeta("addToHistory", false));
	}
}
