// The editor's keys. Each command that doesn't apply leaves the key to the next, and the last to the browser or to Pi's
// own shortcuts (Mod-k adds a link while words are selected, else opens Pi's command menu).

import {
	baseKeymap,
	chainCommands,
	createParagraphNear,
	exitCode,
	joinBackward,
	liftEmptyBlock,
	newlineInCode,
	selectNodeBackward,
	splitBlock,
	toggleMark,
} from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import { undoInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { type Command, type Plugin, Selection, TextSelection } from "prosemirror-state";
import { schema } from "../markdown/schema.ts";
import {
	depthOf,
	indentItem,
	leaveItem,
	lineAfterLast,
	moveBlock,
	outdentItem,
	plainLine,
	setLineStyle,
	splitItem,
	toggleList,
} from "./blocks.ts";
import { openAtEnd, pastFolded, unfoldAll } from "./folding.ts";
import { isInTable, nextCell, previousCell } from "./tables.ts";
import { codeFence, linkBefore } from "./typing.ts";

const { nodes: N, marks: M } = schema;

/** What the view does at a key a command alone can't: open the link's form, start a comment. */
export type KeyActions = { readonly link: () => boolean; readonly comment: () => boolean };

/** A line break that stays in its paragraph; in code, a line of it. */
const breakLine: Command = (state, dispatch) => {
	const { $from } = state.selection;
	if ($from.parent.type.spec.code === true) return newlineInCode(state, dispatch);
	if (!$from.parent.inlineContent) return false;
	dispatch?.(state.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView());
	return true;
};

/** Enter in a cell: a line break, as a cell is one line of Markdown. */
const breakInCell: Command = (state, dispatch, view) => isInTable(state) && breakLine(state, dispatch, view);

/** Enter in a toggle's title: into what it holds. */
const intoToggle: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
	if ($from.parent.type !== N.toggle_title) return false;
	if (dispatch === undefined) return true;
	const { tr } = state;
	if (!empty) tr.deleteSelection();
	const at = tr.selection.$from;
	const rest = at.parent.slice(at.parentOffset).content;
	const body = at.after() + 1;
	if (rest.size > 0) tr.delete(at.pos, at.end());
	const start = tr.mapping.map(body);
	const first = tr.doc.resolve(start).nodeAfter;
	// An empty first line takes the caret; else a new one before what is there.
	if (rest.size > 0 || first?.type !== N.paragraph || first.content.size > 0)
		tr.insert(start, N.paragraph.create(null, rest));
	dispatch(tr.setSelection(TextSelection.create(tr.doc, start + 1)).scrollIntoView());
	return true;
};

/** Backspace at the start of what a toggle holds: the caret goes to its title, and an empty only line stays. */
const outOfToggle: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
	if (!empty || $from.parentOffset > 0) return false;
	const body = depthOf($from, (node) => node.type === N.toggle_body);
	if (body === undefined || $from.pos !== $from.start(body) + ($from.depth - body)) return false;
	dispatch?.(state.tr.setSelection(Selection.near(state.doc.resolve($from.before(body)), -1)).scrollIntoView());
	return true;
};

/** Backspace in an empty toggle's empty title: a line of text in its place. */
const removeToggle: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
	if (!empty || $from.parent.type !== N.toggle_title || $from.parentOffset > 0) return false;
	const toggle = $from.node(-1);
	const at = $from.before(-1);
	const body = toggle.lastChild!;
	const title = N.paragraph.create(null, toggle.firstChild!.content);
	const only = body.childCount === 1 && body.firstChild!.type === N.paragraph && body.firstChild!.content.size === 0;
	const tr = state.tr.replaceWith(at, at + toggle.nodeSize, [title, ...(only ? [] : body.children)]);
	dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
	return true;
};

/** Tab where it means nothing else: two spaces in code, nothing in text (the focus stays). */
const tab: Command = (state, dispatch) => {
	const { $from } = state.selection;
	if ($from.parent.type.spec.code === true) dispatch?.(state.tr.insertText("  ").scrollIntoView());
	return true;
};

/** `command` only while something is selected. */
const onSelection =
	(command: () => boolean): Command =>
	(state) =>
		!state.selection.empty && command();

/** The editor's keymaps, the nearest first. */
export function keys(actions: KeyActions): Plugin[] {
	const own: Record<string, Command> = {
		Enter: chainCommands(
			codeFence,
			linkBefore,
			newlineInCode,
			breakInCell,
			intoToggle,
			splitItem,
			createParagraphNear,
			liftEmptyBlock,
			splitBlock,
		),
		"Shift-Enter": breakLine,
		"Mod-Enter": chainCommands(exitCode, toggleTask),
		Backspace: chainCommands(
			undoInputRule,
			removeToggle,
			outOfToggle,
			plainLine,
			leaveItem,
			joinBackward,
			selectNodeBackward,
		),
		Delete: openAtEnd,
		"Mod-Delete": openAtEnd,
		Tab: chainCommands(nextCell, indentItem, tab),
		"Shift-Tab": chainCommands(previousCell, outdentItem, () => true),
		ArrowDown: chainCommands(pastFolded("down"), lineAfterLast),
		ArrowUp: pastFolded("up"),
		ArrowLeft: pastFolded("left"),
		ArrowRight: pastFolded("right"),
		"Mod-z": undo,
		"Shift-Mod-z": redo,
		"Mod-y": redo,
		"Mod-b": toggleMark(M.strong),
		"Mod-i": toggleMark(M.em),
		"Mod-u": toggleMark(M.underline),
		"Mod-e": toggleMark(M.code),
		"Shift-Mod-e": unfoldAll,
		"Shift-Mod-x": toggleMark(M.strike),
		"Shift-Mod-h": toggleMark(M.highlight),
		"Mod-.": toggleMark(M.superscript),
		"Mod-,": toggleMark(M.subscript),
		"Mod-k": onSelection(actions.link),
		"Alt-Mod-m": onSelection(actions.comment),
		"Shift-Mod-7": toggleList("ordered"),
		"Shift-Mod-8": toggleList("bullet"),
		"Shift-Mod-9": toggleList("task"),
		"Alt-ArrowUp": moveBlock("up"),
		"Alt-ArrowDown": moveBlock("down"),
		"Alt-Mod-0": setLineStyle("body"),
	};
	for (const level of [1, 2, 3, 4] as const) own[`Alt-Mod-${level}`] = setLineStyle(level);
	// A heading by its number of `#`. Control on a Mac too: ⇧⌘3 to ⇧⌘5 are its screenshots.
	for (const level of [1, 2, 3, 4, 5, 6] as const) own[`Ctrl-Shift-${level}`] = setLineStyle(level);
	return [keymap(own), keymap(baseKeymap)];
}

/** Ticks or unticks the box of the item the caret is in. */
const toggleTask: Command = (state, dispatch) => {
	const { $from } = state.selection;
	const depth = depthOf($from, (node) => node.type === N.list_item);
	if (depth === undefined || $from.node(depth).attrs.checked === null) return false;
	dispatch?.(state.tr.setNodeAttribute($from.before(depth), "checked", !$from.node(depth).attrs.checked));
	return true;
};
