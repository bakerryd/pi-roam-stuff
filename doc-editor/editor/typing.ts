// What typing makes: Markdown typed by hand becomes what it writes (`## ` a heading, `- ` a list, `**bold**` bold), and
// a web address a link once a space follows it, so whoever knows Markdown types it and nobody has to see it.

import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from "prosemirror-inputrules";
import type { Attrs, MarkType } from "prosemirror-model";
import { type Command, type EditorState, Selection, TextSelection, type Transaction } from "prosemirror-state";
import { formulaAt } from "../markdown/dialect.ts";
import { schema } from "../markdown/schema.ts";
import { addressOf, isAddress } from "../markdown/serialize.ts";

const { nodes: N, marks: M } = schema;

const inCode = (state: EditorState) =>
	state.selection.$from.parent.type.spec.code === true || M.code.isInSet(state.selection.$from.marks()) !== undefined;

/**
 * A delimiter typed after some words with the same one before them marks them `type`, both delimiters gone. `pattern`
 * catches what stands before the first delimiter, that delimiter, and the words.
 */
function markRule(pattern: RegExp, type: MarkType, attrs: Attrs | null = null): InputRule {
	return new InputRule(pattern, (state, match, start, end) => {
		if (inCode(state)) return null;
		const [, before, delimiter, words] = match;
		const opening = start + before!.length;
		const from = opening + delimiter!.length;
		// The closing delimiter's last character is being typed: only those before it are in the document.
		return state.tr
			.delete(from + words!.length, end)
			.delete(opening, from)
			.addMark(opening, opening + words!.length, type.create(attrs))
			.removeStoredMark(type);
	});
}

/** A box typed at a line's start (`[ ]`) puts one before it. */
const taskRule = new InputRule(/^\[([ xX]?)\]\s$/, (state, match, start, end) => {
	const { $from } = state.selection;
	if ($from.parent.type !== N.paragraph) return null;
	const checked = /x/i.test(match[1]!);
	const { tr } = state;
	tr.delete(start, end);
	const item = $from.depth > 1 ? $from.node(-1) : undefined;
	if (item?.type === N.list_item && $from.index(-1) === 0)
		return tr.setNodeAttribute($from.before(-1), "checked", checked);
	const range = tr.doc.resolve(start).blockRange();
	if (range === null) return null;
	return tr.wrap(range, [{ type: N.bullet_list }, { type: N.list_item, attrs: { checked } }]);
});

/** `---` on a line of its own is a divider, the caret on a line after it. */
const dividerRule = new InputRule(/^(?:---|\*\*\*|___)$/, (state, _match, start, end) => {
	const { $from } = state.selection;
	if ($from.parent.type !== N.paragraph || $from.parent.content.size !== end - start) return null;
	const parent = $from.node(-1);
	const index = $from.index(-1);
	if (!parent.canReplaceWith(index, index + 1, N.divider)) return null;
	const at = $from.before();
	const tr = state.tr.replaceWith(at, $from.after(), [N.divider.create(), N.paragraph.create()]);
	return tr.setSelection(TextSelection.create(tr.doc, at + 2));
});

/** `$x^2$` is a formula, but not a price (`$5 and $`). */
const formulaRule = new InputRule(/\$([^$\s](?:[^$\n]*[^$\s])?)\$$/, (state, match, start, end) => {
	if (inCode(state) || formulaAt(match[0]) === undefined) return null;
	return state.tr.replaceWith(start, end, N.math.create({ tex: match[1] }));
});

/** An address before a space (or a line's end) is a link. */
const linkRule = new InputRule(/(?:^|\s)(\S+)(\s)$/, (state, match, _start, end) => {
	const tr = linked(state, end, match[1]!);
	return tr === undefined ? null : tr.insertText(match[2]!, end).removeStoredMark(M.link);
});

/** `state`'s words ending at `end` as a link to the address they are; `undefined` for any others. */
function linked(state: EditorState, end: number, written: string): Transaction | undefined {
	const words = written.replace(/[.,:;!?'")\]]+$/, "");
	if (!isAddress(words) || inCode(state)) return undefined;
	const from = end - written.length;
	const to = from + words.length;
	if (state.doc.rangeHasMark(from, to, M.link)) return undefined;
	return state.tr.addMark(from, to, M.link.create({ href: addressOf(words), markup: "bare" }));
}

/** Enter after an address: a link, then the new line. */
export const linkBefore: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
	if (!empty || !$from.parent.inlineContent || $from.parentOffset === 0) return false;
	const written = /(?:^|\s)(\S+)$/.exec($from.parent.textBetween(0, $from.parentOffset, "\n", "\ufffc"))?.[1];
	const tr = written === undefined ? undefined : linked(state, $from.pos, written);
	if (tr !== undefined) dispatch?.(tr);
	// The line is still to be split.
	return false;
};

/** Enter after "```js" on a line of its own: a code block in that language. */
export const codeFence: Command = (state, dispatch) => {
	const { $from, empty } = state.selection;
	if (!empty || $from.parent.type !== N.paragraph) return false;
	const found = /^(`{3,}|~{3,})\s*([\w+#.-]*)$/.exec($from.parent.textContent);
	if (found === null || $from.parentOffset !== $from.parent.content.size) return false;
	const [, markup, info] = found;
	const block = info === "math" ? N.math_block.create() : N.code_block.create({ info, markup });
	const tr = state.tr.replaceWith($from.before(), $from.after(), block);
	dispatch?.(tr.setSelection(Selection.near(tr.doc.resolve($from.before() + 1))).scrollIntoView());
	return true;
};

export const typing = inputRules({
	rules: [
		textblockTypeInputRule(/^(#{1,6})\s$/, N.heading, (match) => ({ level: match[1]!.length })),
		wrappingInputRule(/^\s*>\s$/, N.blockquote),
		wrappingInputRule(
			/^\s*([-+*])\s$/,
			N.bullet_list,
			(match) => ({ marker: match[1] }),
			() => true,
		),
		wrappingInputRule(
			/^(\d{1,9})([.)])\s$/,
			N.ordered_list,
			(match) => ({ start: Number(match[1]), marker: match[2] }),
			(match, node) => node.childCount + Number(node.attrs.start) === Number(match[1]),
		),
		taskRule,
		dividerRule,
		textblockTypeInputRule(/^`{3,}([\w+#.-]*)\s$/, N.code_block, (match) => ({ info: match[1] })),
		textblockTypeInputRule(/^\$\$\s$/, N.math_block),
		markRule(/(^|[^*\\])(\*\*)([^*\s](?:[^*]*[^*\s])?)\*\*$/, M.strong),
		markRule(/(^|[^_\w\\])(__)([^_\s](?:[^_]*[^_\s])?)__$/, M.strong),
		markRule(/(^|[^*\\])(\*)([^*\s](?:[^*]*[^*\s])?)\*$/, M.em),
		markRule(/(^|[^_\w\\])(_)([^_\s](?:[^_]*[^_\s])?)_$/, M.em),
		markRule(/(^|[^~\\])(~~)([^~\s](?:[^~]*[^~\s])?)~~$/, M.strike),
		markRule(/(^|[^=\\])(==)([^=\s](?:[^=]*[^=\s])?)==$/, M.highlight, { markup: "==" }),
		markRule(/(^|[^`\\])(`)([^`]+)`$/, M.code),
		formulaRule,
		linkRule,
	],
});
