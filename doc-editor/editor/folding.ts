// Sections folded away under their headings, for this reader alone: the document doesn't know of it, so the undo history
// and the Markdown don't either. A fold is its heading's, wherever edits move it; one inside another stays as it was
// while the outer one is folded. Which of the gutter's brackets is selected is kept here too: edits move it alike.
//
// A caret is never out of sight. Folding a section takes it to the heading; a selection put in what is folded (from the
// outline, by an undo, by a line begun under the heading) opens the sections around it.

import {
	AllSelection,
	type Command,
	type EditorState,
	NodeSelection,
	Plugin,
	PluginKey,
	Selection,
	TextSelection,
	type Transaction,
} from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "../markdown/schema.ts";
import { OUTSIDE } from "./binding.ts";
import { type Cells, cellsOf, type Section, sectionsOf } from "./cells.ts";

const { nodes: N } = schema;

/** A bracket of the gutter: a cell's own or that of the group it heads, the cell by the place of its block. */
export type Bracket = { readonly kind: "cell" | "group"; readonly pos: number };

/** A document's cells, and what this reader made of them. */
export type Folding = Cells & {
	readonly sections: readonly Section[];
	/** The headings whose sections are folded, by their places. */
	readonly folded: ReadonlySet<number>;
	/** The document's own blocks not shown, by their indices. */
	readonly hidden: ReadonlySet<number>;
	readonly selected: Bracket | undefined;
	readonly decorations: DecorationSet;
};

/** What a transaction makes of the folds, given whole, and of the bracket selected (`null`: none is). */
type Change = { readonly folded?: ReadonlySet<number>; readonly selected: Bracket | null };

const key = new PluginKey<Folding>("doc-editor-folding");

export const folding = new Plugin<Folding>({
	key,
	state: {
		init: (_config, { doc }) => shown(doc, cellsOf(doc), sectionsOf(doc), new Set(), undefined),
		apply(tr, now, _before, { doc, selection }) {
			const change = tr.getMeta(key) as Change | undefined;
			if (change === undefined && !tr.docChanged && !tr.selectionSet) return now;
			const cells = tr.docChanged ? cellsOf(doc) : now;
			const sections = tr.docChanged ? sectionsOf(doc) : now.sections;
			const kept = change?.folded ?? (tr.docChanged ? moved(now.folded, tr) : now.folded);
			const folded = opened(kept, sections, selection);
			const selected =
				change !== undefined
					? (change.selected ?? undefined)
					: tr.docChanged
						? movedBracket(now.selected, tr, cells)
						: now.selected;
			if (!tr.docChanged && folded === now.folded) return selected === now.selected ? now : { ...now, selected };
			return shown(doc, cells, sections, folded, selected);
		},
	},
	props: { decorations: (state) => key.getState(state)?.decorations },
});

/** The cells and folds of `state`'s document. */
export const foldingOf = (state: EditorState): Folding => key.getState(state)!;

function shown(
	doc: EditorState["doc"],
	{ cells, groups, deepest }: Cells,
	sections: readonly Section[],
	folded: ReadonlySet<number>,
	selected: Bracket | undefined,
): Folding {
	const hidden = new Set<number>();
	for (const { pos, block, end } of sections)
		if (folded.has(pos)) for (let index = block + 1; index < end; index++) hidden.add(index);
	const away: Decoration[] = [];
	if (hidden.size > 0)
		doc.forEach((node, pos, index) => {
			if (hidden.has(index)) away.push(Decoration.node(pos, pos + node.nodeSize, { class: "doc-folded" }));
		});
	const decorations = away.length === 0 ? DecorationSet.empty : DecorationSet.create(doc, away);
	return { cells, groups, deepest, sections, folded, hidden, selected, decorations };
}

/** Where the headings at `places` stand after `tr`; one that is gone, or is a line of text now, folds nothing. */
function moved(places: ReadonlySet<number>, tr: Transaction): ReadonlySet<number> {
	if (places.size === 0) return places;
	const now = new Set<number>();
	for (const pos of places) {
		// The place just inside a heading outlives a change of its level. What is typed there goes after it, what is
		// split off there before.
		for (const side of [1, -1]) {
			const $at = tr.doc.resolve(tr.mapping.map(pos + 1, side));
			if ($at.depth !== 1 || $at.parent.type !== N.heading || $at.parentOffset > 0) continue;
			now.add($at.before(1));
			break;
		}
	}
	return now;
}

/** The bracket `selected` after `tr`: the person's own edit leaves none selected. */
function movedBracket(selected: Bracket | undefined, tr: Transaction, { cells }: Cells): Bracket | undefined {
	if (selected === undefined || tr.getMeta(OUTSIDE) !== true) return undefined;
	const { pos, deleted } = tr.mapping.mapResult(selected.pos);
	return deleted || !cells.some((cell) => cell.pos === pos) ? undefined : { ...selected, pos };
}

/** The document's own blocks that `selection` ends in; none while it is all of the document. */
function endsOf(selection: Selection): readonly number[] {
	if (selection instanceof AllSelection) return [];
	const { $from, $to } = selection;
	const last = $from.doc.childCount - 1;
	const from = Math.min($from.index(0), last);
	return selection instanceof NodeSelection ? [from] : [from, Math.min($to.index(0), last)];
}

/** The sections `folded` folds that `selection` ends in, the outermost first. */
function over(folded: ReadonlySet<number>, sections: readonly Section[], selection: Selection): readonly Section[] {
	if (folded.size === 0) return [];
	const ends = endsOf(selection);
	return sections.filter(({ pos, block, end }) => folded.has(pos) && ends.some((at) => at > block && at < end));
}

/** `folded` without the sections `selection` ends in. */
function opened(folded: ReadonlySet<number>, sections: readonly Section[], selection: Selection): ReadonlySet<number> {
	const around = over(folded, sections, selection);
	if (around.length === 0) return folded;
	const left = new Set(folded);
	for (const { pos } of around) left.delete(pos);
	return left;
}

/** `state` with `folded` folded and `selected` selected, the caret at the heading that would put it out of sight. */
function folds(state: EditorState, folded: ReadonlySet<number>, selected: Bracket | null = null): Transaction {
	const { doc, tr, selection } = state;
	// The outermost one's heading is in sight: nothing is folded over it.
	const heading = over(folded, foldingOf(state).sections, selection)[0];
	if (heading !== undefined)
		tr.setSelection(TextSelection.create(doc, heading.pos + doc.nodeAt(heading.pos)!.nodeSize - 1));
	return change(tr, { folded, selected });
}

const change = (tr: Transaction, to: Change) => tr.setMeta(key, to).setMeta("addToHistory", false);

/** Whether the cell at `pos` is a heading that has something to fold. */
export function foldable({ cells, groups }: Folding, pos: number): boolean {
	return groups.some(({ head }) => cells[head]!.pos === pos && cells[head]!.kind === "heading");
}

/** Folds the section of the heading at `pos`, or opens it, and selects `selected`. */
export function toggleFold(pos: number, selected: Bracket | null = null): Command {
	return (state, dispatch) => {
		const now = foldingOf(state);
		if (!foldable(now, pos)) return false;
		const folded = new Set(now.folded);
		if (!folded.delete(pos)) folded.add(pos);
		dispatch?.(folds(state, folded, selected));
		return true;
	};
}

/** Folds the section of every heading. */
export const foldAll: Command = (state, dispatch) => {
	const { cells, groups, folded, sections } = foldingOf(state);
	const open = groups.some(({ head }) => cells[head]!.kind === "heading" && !folded.has(cells[head]!.pos));
	if (open) dispatch?.(folds(state, new Set(sections.map(({ pos }) => pos))));
	return open;
};

/** Opens every section. */
export const unfoldAll: Command = (state, dispatch) => {
	if (foldingOf(state).folded.size === 0) return false;
	dispatch?.(folds(state, new Set()));
	return true;
};

/** Selects `bracket` in the gutter, or none. */
export function selectBracket(bracket: Bracket | undefined): Command {
	return (state, dispatch) => {
		const { selected } = foldingOf(state);
		if (selected?.kind === bracket?.kind && selected?.pos === bracket?.pos) return false;
		dispatch?.(change(state.tr, { selected: bracket ?? null }));
		return true;
	};
}

/** Whether the caret is at the end of a heading with its section folded. */
function atFolded(state: EditorState): boolean {
	const { $head, empty } = state.selection;
	return (
		empty &&
		$head.depth === 1 &&
		$head.parentOffset === $head.parent.content.size &&
		foldingOf(state).folded.has($head.before(1)) &&
		foldingOf(state).hidden.has($head.index(0) + 1)
	);
}

/** Delete at a folded heading's end: its section opens, as what the key would take is out of sight. */
export const openAtEnd: Command = (state, dispatch) => {
	if (!atFolded(state)) return false;
	const folded = new Set(foldingOf(state).folded);
	folded.delete(state.selection.$head.before(1));
	dispatch?.(folds(state, folded));
	return true;
};

/**
 * An arrow out of a line beside a folded section. The browser steps over words out of sight by itself, but a picture or
 * a divider there would be selected: the caret goes past it.
 */
export function pastFolded(axis: "up" | "down" | "left" | "right"): Command {
	const side = axis === "down" || axis === "right" ? 1 : -1;
	return (state, dispatch, view) => {
		const { $head, empty } = state.selection;
		const { hidden } = foldingOf(state);
		let next = $head.index(0) + side;
		if (!empty || $head.depth !== 1 || !hidden.has(next) || view?.endOfTextblock(axis) !== true) return false;
		const beside = Selection.findFrom(state.doc.resolve(side === 1 ? $head.after(1) : $head.before(1)), side);
		if (!(beside instanceof NodeSelection)) return false;
		while (hidden.has(next)) next += side;
		const edge = state.doc.resolve($head.posAtIndex(side === 1 ? next : next + 1, 0));
		const to = Selection.findFrom(edge, side);
		if (to !== null) dispatch?.(state.tr.setSelection(to).scrollIntoView());
		return true;
	};
}
