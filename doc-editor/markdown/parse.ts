// A document's Markdown read into its nodes (`schema.ts`), with where each stretch of them stands in the source
// (`source.ts`). What the editor has no look for is kept as source and shown as written: nothing a document holds is
// ever lost or rewritten by opening it.
//
// Two things read otherwise than a Markdown renderer reads them, so typing shows what was typed: spaces at a line's end
// stay, and blank lines beyond the one that parts two blocks are empty paragraphs (two line breaks each), which other
// renderers don't show.

import { Fragment, type Mark, type Node, type NodeType } from "prosemirror-model";
import { chipOf } from "./chips.ts";
import { blockTokens, inlineTokens, type Token } from "./dialect.ts";
import { alignOpening, closes, markOfTag, opens, type Tag, tagOf, toggleOpening } from "./html.ts";
import { type Align, schema } from "./schema.ts";
import type { Piece, Pieces, Stretch } from "./source.ts";
import { decodedReference, isVideo, labelKey, unescaped } from "./text.ts";

/** The link reference definitions of a text, by label. */
export type Definitions = ReadonlyMap<string, { readonly href: string; readonly title: string }>;

/** A Markdown text read: its pieces, and the definitions its references found. */
export type Parsed = Pieces & { readonly definitions: Definitions };

/** A node and its stretches, their positions counted from the node's start, their sources from the text's. */
type Built = { readonly node: Node; readonly stretches: readonly Stretch[] };

/** A run of a line of text: its node and its source. */
type Run = { readonly node: Node; readonly src: number; readonly length: number; readonly exact: boolean };

/** Blocks that stand on one stretch of the source. */
type Group = { readonly built: readonly Built[]; readonly from: number; readonly to: number };

const NO_DEFINITIONS: Definitions = new Map();

/** `text` read, its references finding `known`'s definitions beside its own. */
export function parseMarkdown(text: string, known: Definitions = NO_DEFINITIONS): Parsed {
	const tokens = blockTokens(text);
	const definitions = definitionsIn(text, tokens, known);
	const reader = new Reader(text, definitions);
	const pieces: Piece[] = [];
	const gaps: string[] = [];
	const add = (gap: string, piece: Piece) => {
		gaps.push(gap);
		pieces.push(piece);
	};
	let at = 0;
	const groups = reader.groups(tokens);
	groups.forEach(({ built, from, to }, index) => {
		const parts = index === 0 ? leadingGap(text.slice(0, from)) : innerGap(text.slice(at, from));
		for (const part of parts.slice(0, -1)) add(part, emptyPiece());
		const stretches: Stretch[] = [];
		let pm = 0;
		for (const { node, stretches: own } of built) {
			for (const stretch of own) stretches.push({ ...stretch, pm: stretch.pm + pm, src: stretch.src - from });
			pm += node.nodeSize;
		}
		add(parts.at(-1)!, { nodes: built.map(({ node }) => node), text: text.slice(from, to), stretches });
		at = to;
	});
	const rest = trailingGap(text.slice(at), groups.length === 0);
	for (const part of rest.slice(0, -1)) add(part, emptyPiece());
	gaps.push(rest.at(-1)!);
	return { pieces, gaps, definitions };
}

/** An empty paragraph's piece: nothing in the source, where the blank lines around it meet. */
export function emptyPiece(node: Node = schema.nodes.paragraph.create()): Piece {
	return { nodes: [node], text: "", stretches: [{ pm: 1, size: 0, src: 0, length: 0, exact: true }] };
}

/** `gap` cut after each of its line breaks numbered in `after` (from 1), so an empty paragraph stands at each cut. */
function cutAfter(gap: string, after: readonly number[]): string[] {
	const parts: string[] = [];
	let count = 0;
	let start = 0;
	let next = 0;
	for (let at = 0; at < gap.length && next < after.length; at++) {
		if (gap[at] !== "\n") continue;
		count++;
		if (count !== after[next]) continue;
		parts.push(gap.slice(start, at + 1));
		start = at + 1;
		next++;
	}
	parts.push(gap.slice(start));
	return parts;
}

const breaksIn = (gap: string) => gap.split("\n").length - 1;

/** The blank lines between two blocks: two line breaks part them, each two more are an empty paragraph. */
function innerGap(gap: string): string[] {
	const empty = Math.max(0, Math.floor((breaksIn(gap) - 2) / 2));
	return cutAfter(
		gap,
		Array.from({ length: empty }, (_, index) => 2 * (index + 1)),
	);
}

/** The blank lines before the first block: each two line breaks are an empty paragraph. */
function leadingGap(gap: string): string[] {
	const count = breaksIn(gap);
	const odd = count % 2;
	const empty = (count - odd) / 2;
	const cuts = cutAfter(
		gap,
		Array.from({ length: empty }, (_, index) => odd + 2 * index).filter((at) => at > 0),
	);
	return odd === 0 && empty > 0 ? ["", ...cuts] : cuts;
}

/** What follows the last block: a line break ends the text, each two before it are an empty paragraph. */
function trailingGap(gap: string, alone: boolean): string[] {
	const cuts = cutAfter(
		gap,
		Array.from({ length: Math.floor(breaksIn(gap) / 2) }, (_, index) => 2 * (index + 1)),
	);
	// A text without a block is an empty paragraph, and one more for each two line breaks.
	return alone ? ["", ...cuts] : cuts;
}

/** `text`'s link reference definitions, its blocks' among them, with `known`. */
function definitionsIn(text: string, tokens: readonly Token[], known: Definitions): Definitions {
	const found = new Map<string, { href: string; title: string }>();
	const visit = (token: Token) => {
		if (token.name !== "LinkReference") {
			// Only blocks hold definitions: a paragraph's constructs needn't be looked through.
			if (token.name !== "Paragraph") for (const child of token.children) visit(child);
			return;
		}
		const part = (name: string) => token.children.find((child) => child.name === name);
		const label = part("LinkLabel");
		const url = part("URL");
		if (label === undefined || url === undefined) return;
		const key = labelKey(text.slice(label.from + 1, label.to - 1));
		const title = part("LinkTitle");
		// The first definition of a label counts.
		if (found.has(key)) return;
		found.set(key, {
			href: addressIn(text.slice(url.from, url.to)),
			title: title === undefined ? "" : unescaped(text.slice(title.from + 1, title.to - 1)),
		});
	};
	for (const token of tokens) visit(token);
	if (found.size === 0) return known;
	return known.size === 0 ? found : new Map([...known, ...found]);
}

/** A link's address as its source writes it: `<…>` or bare, escapes read. */
function addressIn(raw: string): string {
	return unescaped(raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw);
}

const isBlank = (char: string | undefined) => char === " " || char === "\t";

/** Reads the blocks and lines of one text. */
class Reader {
	readonly #text: string;
	readonly #definitions: Definitions;

	constructor(text: string, definitions: Definitions) {
		this.#text = text;
		this.#definitions = definitions;
	}

	#slice(token: Token): string {
		return this.#text.slice(token.from, token.to);
	}

	/** `tokens`' blocks, each on its stretch of the source; HTML wrappers with what they hold as one. */
	groups(tokens: readonly Token[]): Group[] {
		const groups: Group[] = [];
		for (let index = 0; index < tokens.length; index++) {
			const token = tokens[index]!;
			if (token.name === "QuoteMark" || token.name === "ListMark" || token.name === "FootnoteMark") continue;
			const wrapper = token.name === "HTMLBlock" ? this.#wrapper(tokens, index) : undefined;
			if (wrapper !== undefined) {
				groups.push(wrapper.group);
				index = wrapper.end;
				continue;
			}
			groups.push({ built: [this.#block(token)], from: this.#lineStart(token.from), to: token.to });
		}
		return groups;
	}

	/** Where the spaces before `at` in its line start: a block's own, or its next lines would stand further in than it. */
	#lineStart(at: number): number {
		let start = at;
		while (isBlank(this.#text[start - 1])) start--;
		return start === 0 || this.#text[start - 1] === "\n" ? start : at;
	}

	/** The blocks of `tokens` inside another block, blank lines beyond the one between two of them as paragraphs. */
	#inner(tokens: readonly Token[]): Built[] {
		const groups = this.groups(tokens);
		return groups.flatMap(({ built, from }, index) => {
			const before = groups[index - 1];
			return before === undefined
				? built
				: [...this.#empties(before.to, innerGap(this.#text.slice(before.to, from))), ...built];
		});
	}

	/** The empty paragraphs between the parts of a gap starting at `from`. */
	#empties(from: number, parts: readonly string[]): Built[] {
		let at = from;
		return parts.slice(0, -1).map((part) => {
			at += part.length;
			return textblock(schema.nodes.paragraph, null, [], at);
		});
	}

	/** The toggle or aligned blocks opened at `index` of `tokens`, with the index of the block closing them. */
	#wrapper(tokens: readonly Token[], index: number): { readonly group: Group; readonly end: number } | undefined {
		const token = tokens[index]!;
		const raw = this.#slice(token);
		const toggle = toggleOpening(raw);
		const align = toggle === undefined ? alignOpening(raw) : undefined;
		const name = toggle === undefined ? align?.name : "details";
		if (name === undefined) return undefined;
		let depth = 1;
		let end = index;
		while (depth > 0) {
			end++;
			const next = tokens[end];
			if (next === undefined) return undefined;
			if (next.name !== "HTMLBlock") continue;
			const written = this.#slice(next);
			if (closes(written, name)) depth--;
			else if (opens(written, name)) depth++;
		}
		const span = { from: token.from, to: tokens[end]!.to, closing: tokens[end]!.from };
		if (toggle !== undefined) {
			const titleAt = token.from + toggle.at;
			const runs = this.#line(inlineTokens(toggle.title, titleAt), titleAt, titleAt + toggle.title.length);
			const title = textblock(schema.nodes.toggle_title, null, runs, titleAt);
			const inner = tokens.slice(index + 1, end);
			const blocks = this.#inner(inner);
			// The blank lines after its opening line and before its closing one are its own too.
			const gap = (from: number, to: number) => this.#empties(from, innerGap(this.#text.slice(from, to)));
			const first = inner[0]?.from ?? span.closing;
			const lead = gap(token.to, first);
			const trail = inner.length === 0 ? [] : gap(inner.at(-1)!.to, span.closing);
			const all = [...lead, ...blocks, ...trail];
			const body = wrap(
				schema.nodes.toggle_body,
				null,
				all.length === 0 ? [textblock(schema.nodes.paragraph, null, [], token.to)] : all,
			);
			return { group: { built: [wrap(schema.nodes.toggle, { open: toggle.open }, [title, body])], ...span }, end };
		}
		// Alignment is a paragraph's or a heading's own: a wrapper around anything else stays source.
		const { paragraph, heading } = schema.nodes;
		const inside = this.#inner(tokens.slice(index + 1, end));
		if (inside.length === 0 || inside.some(({ node }) => node.type !== paragraph && node.type !== heading))
			return undefined;
		const built = inside.map(({ node, stretches }) => ({
			node: node.type.create({ ...node.attrs, align: align!.align satisfies Align }, node.content),
			stretches,
		}));
		return { group: { built, ...span }, end };
	}

	#block(token: Token): Built {
		const { nodes } = schema;
		const { from, to, children } = token;
		const raw = this.#slice(token);
		switch (token.name) {
			case "Paragraph":
				return this.#paragraph(token);
			case "ATXHeading1":
			case "ATXHeading2":
			case "ATXHeading3":
			case "ATXHeading4":
			case "ATXHeading5":
			case "ATXHeading6": {
				const [mark, ...rest] = children;
				const closing = rest.at(-1)?.name === "HeaderMark" ? rest.pop() : undefined;
				let start = mark!.to;
				if (isBlank(this.#text[start])) start++;
				while (start < to && isBlank(this.#text[start]) && this.#text.slice(start, to).trim() !== "") start++;
				let end = closing?.from ?? to;
				if (closing !== undefined) while (end > start && isBlank(this.#text[end - 1])) end--;
				const attrs = { level: Number(token.name.at(-1)), markup: "#" };
				return textblock(nodes.heading, attrs, this.#line(rest, start, Math.max(start, end)), start);
			}
			case "SetextHeading1":
			case "SetextHeading2": {
				const underline = children.at(-1)!;
				let end = underline.from;
				while (end > from && /\s/.test(this.#text[end - 1]!)) end--;
				const attrs = { level: Number(token.name.at(-1)), markup: "=" };
				return textblock(nodes.heading, attrs, this.#line(children.slice(0, -1), from, end), from);
			}
			case "Blockquote": {
				const inside = this.#inner(children);
				if (inside.length === 0) return wrap(nodes.blockquote, null, [textblock(nodes.paragraph, null, [], to)]);
				// Quote marks after its last block: each two lines of them are an empty paragraph.
				const last = children.findLast(({ name }) => name !== "QuoteMark")!.to;
				const trail = this.#empties(last, trailingGap(this.#text.slice(last, to), false));
				return wrap(nodes.blockquote, null, [...inside, ...trail]);
			}
			case "BulletList":
			case "OrderedList":
				return this.#list(token);
			case "FencedCode": {
				const info = children.find(({ name }) => name === "CodeInfo");
				const [fence] = children;
				const written = info === undefined ? "" : this.#slice(info);
				const markup = this.#slice(fence!);
				const lineEnd = this.#text.indexOf("\n", from);
				const start = lineEnd < 0 || lineEnd >= to ? to : lineEnd + 1;
				const code = this.#code(children, start);
				if (written === "math") return textblock(nodes.math_block, { markup: `${markup}math` }, code, start);
				return textblock(nodes.code_block, { info: written, markup }, code, start);
			}
			case "CodeBlock":
				return textblock(nodes.code_block, { info: "", markup: "    " }, this.#code(children, from), from);
			case "HorizontalRule":
				return atom(nodes.divider.create({ markup: raw.trim() }), token);
			case "FormulaBlock": {
				// Its delimiters stand on lines of their own, or beside it with spaces between.
				const lines = this.#lines(from + 2, to - 2, from);
				const outer = cut(lines, /^[ \t]*\n/, /\n$/);
				const tex = lines.length === 1 ? cut(lines, /^\s+/, /\s+$/) : cut(outer, /^$/, /\n[ \t]*$/);
				return textblock(nodes.math_block, { markup: raw.slice(0, 2) }, tex, from + 2);
			}
			case "Footnote": {
				const [mark] = children;
				const inside = this.#inner(children);
				const label = this.#text.slice(mark!.from + 2, mark!.to - 2);
				const empty = () => [textblock(nodes.paragraph, null, [], mark!.to)];
				return wrap(nodes.footnote, { label }, inside.length === 0 ? empty() : inside);
			}
			case "Table":
				return this.#table(token);
			case "LinkReference":
				return this.#source(token, "definition");
			case "FrontMatter":
				return this.#source(token, "frontmatter");
			case "CommentBlock":
				return this.#source(token, "comment");
			case "HTMLBlock": {
				const tag = tagOf(raw.trim());
				if (tag?.name === "br" && tag.kind === "void") {
					const runs = this.#line(
						[{ name: "HTMLTag", from, to: from + raw.trim().length, children: [] }],
						from,
						to,
					);
					return textblock(nodes.paragraph, null, runs, from);
				}
				if (tag?.name === "img" && tag.kind === "void") {
					const picture = pictureOfTag(tag);
					if (picture !== undefined) return atom(pictureBlock(picture.attrs), token);
				}
				return this.#source(token, /^<!--/.test(raw) ? "comment" : "html");
			}
			default:
				return this.#source(token, "html");
		}
	}

	/** A block kept as source. */
	#source(token: Token, kind: string): Built {
		return textblock(schema.nodes.source, { kind }, this.#lines(token.from, token.to, token.from), token.from);
	}

	#paragraph(token: Token): Built {
		const { nodes } = schema;
		const raw = this.#slice(token);
		if (/^\s*(\[TOC\]|\[\[_?TOC_?\]\])\s*$/i.test(raw))
			return atom(nodes.contents.create({ markup: raw.trim() }), token);
		const runs = this.#line(token.children, token.from, token.to);
		const [only] = runs;
		if (runs.length === 1 && only!.node.type === nodes.image && only!.node.marks.length === 0)
			return atom(pictureBlock(only!.node.attrs), token);
		return textblock(nodes.paragraph, null, runs, token.from);
	}

	#list(token: Token): Built {
		const { nodes } = schema;
		const items = token.children.filter(({ name }) => name === "ListItem");
		const blank = (from: number, to: number) => breaksIn(this.#text.slice(from, to)) > 1;
		const loose = items.some((item, index) => {
			const before = items[index - 1];
			if (before !== undefined && blank(before.to, item.from)) return true;
			const blocks = item.children.filter(({ name }) => name !== "ListMark" && name !== "QuoteMark");
			return blocks.some((block, at) => at > 0 && blank(blocks[at - 1]!.to, block.from));
		});
		const mark = this.#slice(items[0]!.children.find(({ name }) => name === "ListMark")!);
		const built = items.map((item) => this.#item(item));
		if (token.name === "BulletList") return wrap(nodes.bullet_list, { marker: mark, tight: !loose }, built);
		const attrs = { start: Number.parseInt(mark, 10), marker: mark.at(-1), tight: !loose };
		return wrap(nodes.ordered_list, attrs, built);
	}

	#item(item: Token): Built {
		const { nodes } = schema;
		const mark = item.children.find(({ name }) => name === "ListMark")!;
		// Where the item's text starts: a space after its mark, where the caret stands in an empty one.
		const start = isBlank(this.#text[mark.to]) ? mark.to + 1 : mark.to;
		const [first, ...rest] = item.children.filter(({ name }) => name !== "ListMark" && name !== "QuoteMark");
		if (first?.name !== "Task") {
			const inside = first === undefined ? [] : this.#inner([first, ...rest]);
			const type = inside[0]?.node.type;
			// Every item starts with a line of its own, also one written with only a list in it.
			const bare = type === undefined || type === nodes.bullet_list || type === nodes.ordered_list;
			const line = bare ? [textblock(nodes.paragraph, null, [], start)] : [];
			return wrap(nodes.list_item, { checked: null }, [...line, ...inside]);
		}
		const [box, ...text] = first.children;
		const textAt = Math.min(first.to, box!.to + 1);
		const line = textblock(nodes.paragraph, null, this.#line(text, textAt, first.to), textAt);
		const inside = this.#inner(rest);
		return wrap(nodes.list_item, { checked: /x/i.test(this.#slice(box!)) }, [line, ...inside]);
	}

	#table(token: Token): Built {
		const { nodes } = schema;
		const rows = token.children.filter(({ name }) => name === "TableHeader" || name === "TableRow");
		const delimiter = token.children.find(({ name }) => name === "TableDelimiter");
		const aligns = delimiter === undefined ? [] : alignsOf(this.#slice(delimiter));
		const width = Math.max(1, aligns.length);
		const built = rows.map((row) => {
			const cells = this.#cells(row);
			const type = row.name === "TableHeader" ? nodes.table_header : nodes.table_cell;
			return wrap(
				nodes.table_row,
				null,
				Array.from({ length: width }, (_, column) => {
					const cell = cells[column] ?? { from: row.to, to: row.to, children: [] };
					const line = new Line(this.#text, true);
					this.#into(line, cell.children, cell.from, cell.to, []);
					return wrap(type, { align: aligns[column] ?? null }, [
						textblock(nodes.paragraph, null, line.runs, cell.from),
					]);
				}),
			);
		});
		return wrap(nodes.table, null, built);
	}

	/** A row's cells: what its pipes part, without the spaces around; an empty one stands a space after its pipe. */
	#cells(row: Token): { readonly from: number; readonly to: number; readonly children: readonly Token[] }[] {
		const pipes = row.children.filter(({ name }) => name === "TableDelimiter").map(({ from }) => from);
		const written = (from: number, to: number) => this.#text.slice(from, to).trim() !== "";
		const edges = [row.from - 1, ...pipes, row.to];
		// A pipe at the row's start or end parts nothing.
		if (pipes.length > 0 && !written(row.from, pipes[0]!)) edges.shift();
		if (pipes.length > 0 && !written(pipes.at(-1)! + 1, row.to)) edges.pop();
		return edges.slice(0, -1).map((edge, index) => {
			let from = edge + 1;
			let to = edges[index + 1]!;
			if (!written(from, to)) {
				if (isBlank(this.#text[from]) && from < to) from++;
				return { from, to: from, children: [] };
			}
			while (isBlank(this.#text[from])) from++;
			while (isBlank(this.#text[to - 1])) to--;
			const cell = row.children.find(({ name, from: at }) => name === "TableCell" && at >= from && at < to);
			return { from, to, children: cell?.children ?? [] };
		});
	}

	/** A code block's text: its lines as Lezer places them, without the marks of the blocks around it. */
	#code(tokens: readonly Token[], from: number): Run[] {
		return tokens
			.filter(({ name, to }) => name === "CodeText" && to > from)
			.map((token) => plain(this.#text, token.from, token.to))
			.filter((run) => run !== undefined);
	}

	/**
	 * The source from `from` to `to` as text, line by line, without the marks of the blocks around it (as far in as
	 * `start` stands in its line).
	 */
	#lines(from: number, to: number, start: number): Run[] {
		const column = start - (this.#text.lastIndexOf("\n", start - 1) + 1);
		const runs: Run[] = [];
		let at = from;
		while (at < to) {
			const end = this.#text.indexOf("\n", at);
			const next = end < 0 || end >= to ? to : end + 1;
			const run = plain(this.#text, at, next);
			if (run !== undefined) runs.push(run);
			at = next;
			for (let skipped = 0; skipped < column && at < to && /[ \t>]/.test(this.#text[at]!); skipped++) at++;
		}
		return runs;
	}

	/** The runs of the line of text from `from` to `to`, whose constructs are `tokens`. */
	#line(tokens: readonly Token[], from: number, to: number): readonly Run[] {
		const line = new Line(this.#text, false);
		this.#into(line, tokens, from, to, []);
		return line.runs;
	}

	/** Adds the text from `from` to `to` with its constructs `tokens` to `line`, marked `marks`. */
	#into(line: Line, tokens: readonly Token[], from: number, to: number, marks: readonly Mark[]): void {
		let at = from;
		for (let index = 0; index < tokens.length; index++) {
			const token = tokens[index]!;
			if (token.to <= at || token.from >= to) continue;
			line.text(at, token.from, marks);
			at = token.to;
			if (token.name === "QuoteMark") continue;
			line.begun();
			if (token.name === "HTMLTag") {
				const end = this.#tagged(line, tokens, index, marks);
				index = end;
				at = tokens[end]!.to;
			} else this.#construct(line, token, marks);
		}
		line.text(at, to, marks);
	}

	/** Adds the tag at `index` of `tokens`, with what it holds when it is one of a pair; answers the last it took. */
	#tagged(line: Line, tokens: readonly Token[], index: number, marks: readonly Mark[]): number {
		const token = tokens[index]!;
		const raw = this.#slice(token);
		const tag = tagOf(raw);
		if (tag?.name === "br" && tag.kind === "void") {
			line.whole(schema.nodes.hard_break.create({ markup: raw }, null, marks), token);
			return index;
		}
		const picture = tag?.name === "img" && tag.kind === "void" ? pictureOfTag(tag) : undefined;
		if (picture !== undefined) {
			line.whole(picture.mark(marks), token);
			return index;
		}
		const mark = tag?.kind === "open" ? markOfTag(tag) : undefined;
		const end = mark === undefined ? -1 : this.#closing(tokens, index, tag!.name);
		if (mark === undefined || end < 0) {
			line.whole(schema.nodes.html.create({ source: raw }, null, marks), token);
			return index;
		}
		this.#into(line, tokens.slice(index + 1, end), token.to, tokens[end]!.from, mark.addToSet(marks));
		return end;
	}

	/** The index of the tag closing the `name` opened at `index` of `tokens`, or -1. */
	#closing(tokens: readonly Token[], index: number, name: string): number {
		let depth = 1;
		for (let at = index + 1; at < tokens.length; at++) {
			if (tokens[at]!.name !== "HTMLTag") continue;
			const tag = tagOf(this.#slice(tokens[at]!));
			if (tag?.name !== name || tag.kind === "void") continue;
			depth += tag.kind === "open" ? 1 : -1;
			if (depth === 0) return at;
		}
		return -1;
	}

	#construct(line: Line, token: Token, marks: readonly Mark[]): void {
		const { marks: types, nodes } = schema;
		const raw = this.#slice(token);
		const { children, from, to } = token;
		/** Adds what stands between `token`'s own marks named `name`, marked `mark` too. */
		const between = (name: string, mark: Mark) => {
			const inner = children.filter((child) => child.name !== name);
			const own = children.filter((child) => child.name === name);
			const start = own[0]?.from === from ? own[0].to : from;
			const last = own.at(-1);
			this.#into(
				line,
				inner,
				start,
				last !== undefined && last.to === to && last.from >= start ? last.from : to,
				mark.addToSet(marks),
			);
		};
		switch (token.name) {
			case "StrongEmphasis":
				return between("EmphasisMark", types.strong.create({ markup: raw.slice(0, 2) }));
			case "Emphasis":
				return between("EmphasisMark", types.em.create({ markup: raw[0] }));
			case "Strikethrough":
				return between("StrikethroughMark", types.strike.create());
			case "Highlight":
				return between("HighlightMark", types.highlight.create({ markup: "==" }));
			case "Insertion":
				return between("CriticMark", types.insertion.create());
			case "Deletion":
				return between("CriticMark", types.deletion.create());
			case "Substitution":
				return this.#into(line, children, from, to, marks);
			case "InlineCode":
				return this.#inlineCode(line, token, types.code.create().addToSet(marks));
			case "Formula": {
				const opening = raw.startsWith("$$") ? "$$" : raw.startsWith("$") ? "$" : raw.slice(0, 2);
				const tex = raw.slice(opening.length, -opening.length);
				const read = line.inCell ? tex.replaceAll("\\|", "|") : tex;
				return line.whole(nodes.math.create({ tex: read, markup: opening }, null, marks), token);
			}
			case "FootnoteReference":
				return line.whole(nodes.footnote_ref.create({ label: raw.slice(2, -1) }, null, marks), token);
			case "Escape":
				return line.decoded(raw.slice(1), token, marks);
			case "Entity": {
				const decoded = decodedReference(raw);
				if (decoded === undefined || /[\n\r]/.test(decoded)) return line.text(from, to, marks);
				return line.decoded(decoded, token, marks);
			}
			case "HardBreak": {
				line.whole(nodes.hard_break.create({ markup: raw.startsWith("\\") ? "\\" : "  " }, null, marks), token);
				line.ended();
				return;
			}
			case "Link":
				return this.#link(line, token, marks);
			case "Image":
				return this.#image(line, token, marks);
			case "Autolink": {
				const url = children.find(({ name }) => name === "URL");
				if (url === undefined) return line.text(from, to, marks);
				const link = types.link.create({ href: hrefOf(this.#slice(url)), markup: "<" });
				return line.text(url.from, url.to, link.addToSet(marks));
			}
			case "URL": {
				// An address in a sentence ends at the sentence's Chinese or Japanese punctuation, as Pi's renderer ends it.
				const end = raw.search(/[\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65“”‘’…—]/);
				const stop = end < 0 ? to : from + end;
				if (stop === from) return line.text(from, to, marks);
				const link = types.link.create({ href: hrefOf(this.#text.slice(from, stop)), markup: "bare" });
				line.text(from, stop, link.addToSet(marks));
				return line.text(stop, to, marks);
			}
			default:
				return line.whole(nodes.html.create({ source: raw }, null, marks), token);
		}
	}

	/** Code in a line: a line break in it is a space, as is one space inside each end when both have one. */
	#inlineCode(line: Line, token: Token, marks: readonly Mark[]): void {
		const own = token.children.filter(({ name }) => name === "CodeMark");
		let from = own[0]!.to;
		let to = own.at(-1)!.from;
		const inner = this.#text.slice(from, to);
		if (/^[ \n][\s\S]*[ \n]$/.test(inner) && inner.trim() !== "") {
			from++;
			to--;
		}
		line.code(from, to, marks);
	}

	/** The definition `token` refers to, by its label or its text, and its label as written. */
	#reference(token: Token, textFrom: number, textTo: number) {
		const label = token.children.find(({ name }) => name === "LinkLabel");
		const written = label === undefined ? "" : this.#text.slice(label.from + 1, label.to - 1);
		const found = this.#definitions.get(labelKey(written === "" ? this.#text.slice(textFrom, textTo) : written));
		return found === undefined ? undefined : { ...found, markup: this.#text.slice(textTo + 1, token.to) || "[" };
	}

	#link(line: Line, token: Token, marks: readonly Mark[]): void {
		const { children, from, to } = token;
		const opening = children[0]!;
		const closing = children.find(
			({ name, from: at }) => name === "LinkMark" && at > opening.from && this.#text[at] === "]",
		)!;
		const inner = children.filter((child) => child.from >= opening.to && child.to <= closing.from);
		const url = children.find((child) => child.name === "URL" && child.from >= closing.to);
		const title = children.find((child) => child.name === "LinkTitle" && child.from >= closing.to);
		const written = this.#text[closing.to] === "(" && to > closing.to;
		const target = written
			? {
					href: url === undefined ? "" : addressIn(this.#slice(url)),
					title: title === undefined ? "" : unescaped(this.#slice(title).slice(1, -1)),
					markup: "",
				}
			: this.#reference(token, opening.to, closing.from);
		if (target === undefined) {
			// No definition: what looks like a reference is text, its constructs still read.
			line.text(from, opening.to, marks);
			this.#into(line, inner, opening.to, closing.from, marks);
			return line.text(closing.from, to, marks);
		}
		const chip =
			target.markup === "" ? chipOf(target, unescaped(this.#text.slice(opening.to, closing.from))) : undefined;
		if (chip !== undefined) return line.whole(chip.mark(marks), token);
		// A link without words has nothing to show: its source is.
		if (closing.from === opening.to)
			return line.whole(schema.nodes.html.create({ source: this.#slice(token) }, null, marks), token);
		this.#into(line, inner, opening.to, closing.from, schema.marks.link.create(target).addToSet(marks));
	}

	#image(line: Line, token: Token, marks: readonly Mark[]): void {
		const { children } = token;
		const opening = children[0]!;
		const closing = children.find(
			({ name, from: at }) => name === "LinkMark" && at > opening.from && this.#text[at] === "]",
		)!;
		const url = children.find((child) => child.name === "URL" && child.from >= closing.to);
		const title = children.find((child) => child.name === "LinkTitle" && child.from >= closing.to);
		const target =
			this.#text[closing.to] === "(" && token.to > closing.to
				? {
						href: url === undefined ? "" : addressIn(this.#slice(url)),
						title: title === undefined ? "" : unescaped(this.#slice(title).slice(1, -1)),
						markup: "",
					}
				: this.#reference(token, opening.to, closing.from);
		if (target === undefined) return line.text(token.from, token.to, marks);
		const inner = children.filter((child) => child.from >= opening.to && child.to <= closing.from);
		const words = new Line(this.#text, line.inCell);
		this.#into(words, inner, opening.to, closing.from, []);
		const described = words.runs.map(({ node }) => node.textContent).join("");
		const sized = /^([\s\S]*)\|(\d{1,5})$/.exec(described);
		const attrs = {
			src: target.href,
			alt: sized?.[1] ?? described,
			title: target.title,
			width: sized === null ? null : Number(sized[2]),
			markup: target.markup,
		};
		line.whole(schema.nodes.image.create(attrs, null, marks), token);
	}
}

/** A line of text being read: its runs in order. */
class Line {
	readonly runs: Run[] = [];
	/** Whether it is a table cell's: a `\|` in code or a formula there is a pipe. */
	readonly inCell: boolean;
	readonly #text: string;
	/** Right after a line break: the spaces that follow don't show. */
	#starting = false;

	constructor(text: string, inCell: boolean) {
		this.#text = text;
		this.inCell = inCell;
	}

	/** Something that isn't text follows: the line's start is past. */
	begun(): void {
		this.#starting = false;
	}

	/** A line break came: the next line starts. */
	ended(): void {
		this.#starting = true;
	}

	/** Adds the source from `from` to `to` as text, its line breaks as spaces (`soft_break`). */
	text(from: number, to: number, marks: readonly Mark[]): void {
		let at = from;
		while (at < to) {
			if (this.#starting) {
				while (at < to && isBlank(this.#text[at])) at++;
				if (at === to) return;
				this.#starting = false;
			}
			const newline = this.#text.indexOf("\n", at);
			if (newline < 0 || newline >= to) return this.#plain(at, to, marks);
			let end = newline;
			while (end > at && isBlank(this.#text[end - 1])) end--;
			this.#plain(at, end, marks);
			const soft = schema.marks.soft_break.create().addToSet(marks);
			this.runs.push({ node: schema.text(" ", soft), src: newline, length: 1, exact: true });
			at = newline + 1;
			this.#starting = true;
		}
	}

	/** Adds the source from `from` to `to` as code. */
	code(from: number, to: number, marks: readonly Mark[]): void {
		let at = from;
		while (at < to) {
			const char = this.#text[at]!;
			if (char === "\n") {
				this.runs.push({ node: schema.text(" ", marks), src: at, length: 1, exact: true });
				at++;
				while (at < to && /[ \t>]/.test(this.#text[at]!)) at++;
				continue;
			}
			if (this.inCell && char === "\\" && this.#text[at + 1] === "|") {
				this.runs.push({ node: schema.text("|", marks), src: at, length: 2, exact: false });
				at += 2;
				continue;
			}
			let end = at + 1;
			while (end < to && this.#text[end] !== "\n" && !(this.inCell && this.#text.startsWith("\\|", end))) end++;
			this.#plain(at, end, marks);
			at = end;
		}
	}

	#plain(from: number, to: number, marks: readonly Mark[]): void {
		const run = plain(this.#text, from, to, marks);
		if (run !== undefined) this.runs.push(run);
	}

	/** Adds `shown`, what `token` stands for. */
	decoded(shown: string, token: Token, marks: readonly Mark[]): void {
		this.runs.push({ node: schema.text(shown, marks), src: token.from, length: token.to - token.from, exact: false });
	}

	/** Adds `node`, made of all of `token`. */
	whole(node: Node, token: Token): void {
		this.runs.push({ node, src: token.from, length: token.to - token.from, exact: false });
	}
}

/** `text` from `from` to `to` as it is, `undefined` for none. */
function plain(text: string, from: number, to: number, marks: readonly Mark[] = []): Run | undefined {
	if (to <= from) return undefined;
	return { node: schema.text(text.slice(from, to), marks), src: from, length: to - from, exact: true };
}

/** Exact `runs` without what matches `before` at their start and `after` at their end. */
function cut(runs: readonly Run[], before: RegExp, after: RegExp): Run[] {
	const kept = [...runs];
	const first = kept[0];
	const lead = first === undefined ? 0 : (before.exec(first.node.text!)?.[0].length ?? 0);
	if (lead > 0) {
		const text = first!.node.text!.slice(lead);
		if (text === "") kept.shift();
		else kept[0] = { node: schema.text(text), src: first!.src + lead, length: text.length, exact: true };
	}
	const last = kept.at(-1);
	const trail = last === undefined ? 0 : (after.exec(last.node.text!)?.[0].length ?? 0);
	if (trail > 0) {
		const text = last!.node.text!.slice(0, -trail);
		if (text === "") kept.pop();
		else kept[kept.length - 1] = { node: schema.text(text), src: last!.src, length: text.length, exact: true };
	}
	return kept;
}

/** A block of text made of `runs`; one of none stands at `emptyAt` in the source. */
function textblock(type: NodeType, attrs: object | null, runs: readonly Run[], emptyAt: number): Built {
	const stretches: Stretch[] = [];
	let pm = 1;
	for (const { node, src, length, exact } of runs) {
		const size = node.nodeSize;
		const last = stretches.at(-1);
		if (last?.exact === true && exact && last.src + last.length === src)
			stretches[stretches.length - 1] = { ...last, size: last.size + size, length: last.length + length };
		else stretches.push({ pm, size, src, length, exact });
		pm += size;
	}
	if (runs.length === 0) stretches.push({ pm: 1, size: 0, src: emptyAt, length: 0, exact: true });
	return { node: type.create(attrs, Fragment.fromArray(runs.map(({ node }) => node))), stretches };
}

/** A block without text, made of all of `token`. */
function atom(node: Node, { from, to }: Token): Built {
	return { node, stretches: [{ pm: 0, size: 1, src: from, length: to - from, exact: false }] };
}

/** A block of blocks. */
function wrap(type: NodeType, attrs: object | null, children: readonly Built[]): Built {
	const stretches: Stretch[] = [];
	let pm = 1;
	for (const child of children) {
		for (const stretch of child.stretches) stretches.push({ ...stretch, pm: stretch.pm + pm });
		pm += child.node.nodeSize;
	}
	return {
		node: type.create(
			attrs,
			children.map(({ node }) => node),
		),
		stretches,
	};
}

/** A delimiter row's alignments. */
function alignsOf(row: string): Align[] {
	return row
		.trim()
		.replace(/^\||\|$/g, "")
		.split("|")
		.map((cell) => {
			const written = cell.trim();
			if (!written.endsWith(":")) return null;
			return written.startsWith(":") ? "center" : "right";
		});
}

/** An address in a sentence as a link's: a scheme or `mailto:` before one written without. */
function hrefOf(written: string): string {
	if (/^[a-z][a-z0-9+.-]*:/i.test(written)) return written;
	return written.includes("@") && !written.includes("/") ? `mailto:${written}` : `https://${written}`;
}

/** A picture or a video of its own line, with a picture's attributes. */
export function pictureBlock(attrs: Record<string, unknown>): Node {
	const type = isVideo(String(attrs.src)) ? schema.nodes.video : schema.nodes.figure;
	return type.create(attrs);
}

/** An `<img>`'s picture, `undefined` without an address. */
function pictureOfTag(tag: Tag): Node | undefined {
	const src = tag.attributes.get("src");
	if (src === undefined || src === "") return undefined;
	const width = /^\d{1,5}$/.exec(tag.attributes.get("width") ?? "")?.[0];
	return schema.nodes.image.create({
		src: unescaped(src),
		alt: unescaped(tag.attributes.get("alt") ?? ""),
		title: unescaped(tag.attributes.get("title") ?? ""),
		width: width === undefined ? null : Number(width),
		markup: "<img>",
	});
}
