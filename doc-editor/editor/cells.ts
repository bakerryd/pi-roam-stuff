// The document as a notebook's cells: what the gutter brackets (`ui/brackets.tsx`) and what a heading folds
// (`folding.ts`). A cell is one of the document's own blocks (a whole quote, table or toggle is one), or a block of a
// list's item; an empty line is none. A heading groups the cells up to the next heading of its level or above, an item
// the deeper items right after it.

import type { Node } from "prosemirror-model";
import { schema } from "../markdown/schema.ts";
import { isList } from "./blocks.ts";

const { nodes: N } = schema;

export type CellKind = "heading" | "text" | "code" | "item" | "rule";

type Block = {
	readonly kind: CellKind;
	/** A heading's level; how many lists are around an item's own; else 0. */
	readonly level: number;
	/** Where the block it shows starts: an item's first one. */
	readonly pos: number;
	/** Which of the document's own blocks it is, or is in. */
	readonly block: number;
};

/** A cell; `depth`: how many groups hold it, the one it heads among them. */
export type Cell = Block & { readonly depth: number };

/** A run of cells, by their indices, under its first; `depth`: how many groups hold it. */
export type Group = { readonly head: number; readonly last: number; readonly depth: number };

/** A document's cells and groups, in its order; `deepest`: the most groups around one cell. */
export type Cells = {
	readonly cells: readonly Cell[];
	readonly groups: readonly Group[];
	readonly deepest: number;
};

/** What a heading at `pos` stands over: the document's own blocks after its own (`block`), up to `end`. */
export type Section = { readonly pos: number; readonly block: number; readonly end: number };

/** The cells of `doc` and the groups they make. */
export function cellsOf(doc: Node): Cells {
	const blocks = blocksOf(doc);
	const lasts = blocks.map((_, index) => index);
	const around: number[] = [];
	const open: number[] = [];
	blocks.forEach((block, index) => {
		while (open.length > 0 && !holds(blocks[open.at(-1)!]!, block)) open.pop();
		for (const head of open) lasts[head] = index;
		around.push(open.length);
		if (rankOf(block) < LAST) open.push(index);
	});
	let deepest = 0;
	const cells = blocks.map((block, index) => {
		const depth = around[index]! + (lasts[index]! > index ? 1 : 0);
		deepest = Math.max(deepest, depth);
		return { ...block, depth };
	});
	return {
		cells,
		groups: lasts.flatMap((last, head) => (last > head ? [{ head, last, depth: around[head]! }] : [])),
		deepest,
	};
}

/** The sections of `doc`'s own headings, in its order: an outer one before those in it. */
export function sectionsOf(doc: Node): readonly Section[] {
	const sections: { pos: number; block: number; end: number }[] = [];
	const open: { readonly level: number; readonly section: { end: number } }[] = [];
	doc.forEach((node, pos, block) => {
		if (node.type !== N.heading) return;
		const { level } = node.attrs as { level: number };
		while (open.length > 0 && open.at(-1)!.level >= level) open.pop()!.section.end = block;
		const section = { pos, block, end: doc.childCount };
		sections.push(section);
		open.push({ level, section });
	});
	return sections;
}

/** The rank of what heads no group. */
const LAST = 100;

const rankOf = ({ kind, level }: Block) => (kind === "heading" ? level : kind === "item" ? 10 + level : LAST);

/** Whether the group `head` heads goes on with `next`. */
const holds = (head: Block, next: Block) =>
	rankOf(next) > rankOf(head) && (head.kind === "heading" || next.kind === "item");

function blocksOf(doc: Node): Block[] {
	const found: Block[] = [];
	doc.forEach((node, pos, block) => {
		if (isList(node)) addItems(found, node, pos, block, 0);
		else if (node.type === N.heading) found.push({ kind: "heading", level: node.attrs.level, pos, block });
		else addBlock(found, node, pos, block);
	});
	return found;
}

function addItems(found: Block[], list: Node, at: number, block: number, level: number): void {
	list.forEach((item, offset) => {
		item.forEach((node, inner, index) => {
			const pos = at + 1 + offset + 1 + inner;
			if (isList(node)) addItems(found, node, pos, block, level + 1);
			else if (index === 0) found.push({ kind: "item", level, pos, block });
			else addBlock(found, node, pos, block);
		});
	});
}

function addBlock(found: Block[], node: Node, pos: number, block: number): void {
	if (node.type === N.paragraph && node.content.size === 0) return;
	const kind = node.type === N.code_block ? "code" : node.type === N.divider ? "rule" : "text";
	found.push({ kind, level: 0, pos, block });
}
