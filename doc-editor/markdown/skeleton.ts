// What a block shows, as text two blocks are compared by: its kinds, its words and their formatting, without how the
// source wrote them (`*` or `_`, `-` or `*`, a table's padding) and without what Markdown can't hold (a space at a
// line's start or end, the formatting of a space). Two blocks of one skeleton read alike.

import type { Mark, Node } from "prosemirror-model";
import { schema } from "./schema.ts";

/** Attributes that say how something was written, not what it shows. */
const WRITING = new Set(["markup", "marker", "tight", "colspan", "rowspan", "colwidth"]);

/** `node`'s skeleton, made once per node. */
export function skeleton(node: Node): string {
	const known = made.get(node);
	if (known !== undefined) return known;
	const text = node.isTextblock ? (node.type.spec.code === true ? node.textContent : lineOf(node)) : blocksOf(node);
	// Only a line of text has a box before it.
	const attrs = node.type === LIST_ITEM && node.firstChild!.type !== PARAGRAPH ? "" : shownAttrs(node);
	const skeleton = `${node.type.name}${attrs}(${text})`;
	made.set(node, skeleton);
	return skeleton;
}

const made = new WeakMap<Node, string>();

/** The skeleton of blocks one after another. */
export function skeletons(nodes: readonly Node[]): string {
	return nodes.map(skeleton).join("\n");
}

function blocksOf(node: Node): string {
	const parts: string[] = [];
	const first = node.firstChild?.type;
	// An item written with only a list in it starts with an empty line of its own.
	if (node.type === LIST_ITEM && (first === BULLET_LIST || first === ORDERED_LIST)) parts.push("paragraph()");
	node.forEach((child) => void parts.push(skeleton(child)));
	return parts.join("\n");
}

function shownAttrs({ attrs }: Node | Mark): string {
	const shown = Object.entries(attrs).filter(([name, value]) => !WRITING.has(name) && value !== null && value !== "");
	return shown.length === 0 ? "" : JSON.stringify(Object.fromEntries(shown));
}

const { soft_break: SOFT_BREAK, code: CODE } = schema.marks;
const {
	paragraph: PARAGRAPH,
	hard_break: HARD_BREAK,
	list_item: LIST_ITEM,
	bullet_list: BULLET_LIST,
	ordered_list: ORDERED_LIST,
} = schema.nodes;

/** A line's words with their formatting, its spaces run together and without any. */
function lineOf(node: Node): string {
	let out = "";
	let marks = "";
	let space = false;
	const add = (shown: string, now: string) => {
		if (space && out !== "" && !out.endsWith("\n")) out += " ";
		space = false;
		if (now !== marks) out += `‹${now}›`;
		marks = now;
		out += shown;
	};
	node.forEach((child) => {
		const now = child.marks
			.filter((mark) => mark.type !== SOFT_BREAK && (child.isText || mark.type !== CODE))
			.map((mark) => mark.type.name + shownAttrs(mark))
			.join();
		if (child.type === HARD_BREAK) {
			space = false;
			out += "\n";
			return;
		}
		if (!child.isText) return add(`«${child.type.name}${shownAttrs(child)}»`, now);
		for (const part of child.text!.split(/([ \t\n]+)/)) {
			if (part === "") continue;
			if (/^[ \t\n]/.test(part)) space = true;
			else add(part, now);
		}
	});
	return out;
}
