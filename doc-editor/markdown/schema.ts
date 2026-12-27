// What a document holds while it is edited: ProseMirror nodes and marks, each with one way to be written as Markdown
// (`serialize.ts`) and read from it (`parse.ts`). An attribute named `markup` (a list's `marker`, a fence, a break)
// keeps how the source wrote a construct, so writing it again changes nothing the person didn't.
//
// No inline `style` attribute is ever set through `setAttribute`: the page's CSP refuses those. A colour is set through
// the element's `style` object.

import { type Attrs, type DOMOutputSpec, type Mark, type MarkSpec, type NodeSpec, Schema } from "prosemirror-model";

/** Where a block's text sits: `null` is the start, as Markdown has it. */
export type Align = "center" | "right" | "justify" | null;

/** The attribute the page's styles and the parser of pasted content know a node by. */
const KIND = "data-doc";

const ALIGNS: ReadonlySet<string> = new Set(["center", "right", "justify"]);

/** A block's alignment as pasted content has it. */
function alignOf(dom: HTMLElement): Align {
	const written = dom.getAttribute("data-align") ?? dom.style?.textAlign ?? dom.getAttribute("align") ?? "";
	return ALIGNS.has(written) ? (written as Align) : null;
}

const aligned = (align: Align) => (align === null ? {} : { "data-align": align });

const nodes = {
	doc: { content: "block+" },
	paragraph: {
		attrs: { align: { default: null } },
		content: "inline*",
		group: "block",
		parseDOM: [{ tag: "p", getAttrs: (dom) => ({ align: alignOf(dom) }) }],
		toDOM: (node) => ["p", aligned(node.attrs.align), 0],
	},
	heading: {
		attrs: { level: { default: 1 }, align: { default: null }, markup: { default: "#" } },
		content: "inline*",
		group: "block",
		defining: true,
		parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
			tag: `h${level}`,
			getAttrs: (dom: HTMLElement) => ({ level, align: alignOf(dom) }),
		})),
		toDOM: (node) => [`h${node.attrs.level}`, aligned(node.attrs.align), 0],
	},
	blockquote: {
		content: "block+",
		group: "block",
		defining: true,
		parseDOM: [{ tag: "blockquote" }],
		toDOM: () => ["blockquote", 0],
	},
	bullet_list: {
		attrs: { marker: { default: "-" }, tight: { default: true } },
		content: "list_item+",
		group: "block",
		parseDOM: [{ tag: "ul" }],
		toDOM: () => ["ul", 0],
	},
	ordered_list: {
		attrs: { start: { default: 1 }, marker: { default: "." }, tight: { default: true } },
		content: "list_item+",
		group: "block",
		parseDOM: [
			{
				tag: "ol",
				getAttrs: (dom) => ({ start: dom.hasAttribute("start") ? Number(dom.getAttribute("start")) : 1 }),
			},
		],
		toDOM: (node) => ["ol", node.attrs.start === 1 ? {} : { start: node.attrs.start }, 0],
	},
	/** `checked`: a task's box, or `null` for an item without one. */
	list_item: {
		attrs: { checked: { default: null } },
		content: "block+",
		defining: true,
		parseDOM: [{ tag: "li", getAttrs: (dom) => ({ checked: checkedOf(dom) }) }],
		toDOM: (node) =>
			node.attrs.checked === null ? ["li", 0] : ["li", { "data-checked": String(node.attrs.checked) }, 0],
	},
	/**
	 * `<details>`: a title a press opens, and what it holds. `open`: whether it is written open. Its blocks are in a body
	 * of their own, so a selection from a toggle into a quote joins blocks with blocks.
	 */
	toggle: {
		attrs: { open: { default: false } },
		content: "toggle_title toggle_body",
		group: "block",
		defining: true,
		isolating: true,
		parseDOM: [{ tag: "details", getAttrs: (dom) => ({ open: dom.hasAttribute("open") }) }],
		toDOM: (node) => ["details", node.attrs.open ? { open: "" } : {}, 0],
	},
	toggle_title: {
		content: "inline*",
		defining: true,
		parseDOM: [{ tag: "summary" }],
		toDOM: () => ["summary", 0],
	},
	toggle_body: {
		content: "block+",
		defining: true,
		parseDOM: [{ tag: `div[${KIND}="toggle-body"]` }],
		toDOM: () => ["div", { [KIND]: "toggle-body" }, 0],
	},
	/** `info`: the fence's info string; `markup`: the fence, or `"    "` for an indented block. */
	code_block: {
		attrs: { info: { default: "" }, markup: { default: "```" } },
		content: "text*",
		marks: "",
		group: "block",
		code: true,
		defining: true,
		parseDOM: [
			{
				tag: "pre",
				preserveWhitespace: "full",
				getAttrs: (dom) => ({ info: dom.getAttribute("data-info") ?? languageOf(dom) }),
			},
		],
		toDOM: (node) => ["pre", { "data-info": node.attrs.info }, ["code", 0]],
	},
	/** A formula on lines of its own, its TeX as its text. `markup`: `$$`, `\[` or a fence's "```math". */
	math_block: {
		attrs: { markup: { default: "$$" } },
		content: "text*",
		marks: "",
		group: "block",
		code: true,
		defining: true,
		parseDOM: [{ tag: `div[${KIND}="math"]`, preserveWhitespace: "full" }],
		toDOM: () => ["div", { [KIND]: "math" }, 0],
	},
	divider: {
		attrs: { markup: { default: "---" } },
		group: "block",
		parseDOM: [{ tag: "hr" }],
		toDOM: () => ["hr"],
	},
	table: {
		content: "table_row+",
		tableRole: "table",
		isolating: true,
		group: "block",
		parseDOM: [{ tag: "table" }],
		toDOM: () => ["table", ["tbody", 0]],
	},
	table_row: {
		content: "(table_cell | table_header)+",
		tableRole: "row",
		parseDOM: [{ tag: "tr" }],
		toDOM: () => ["tr", 0],
	},
	// A Markdown cell holds one line: a paragraph, its breaks written `<br>`.
	table_cell: cell("td", "cell"),
	table_header: cell("th", "header_cell"),
	/** A picture on a line of its own. `width`: in CSS pixels, or `null` for its own size. */
	figure: {
		attrs: {
			src: {},
			alt: { default: "" },
			title: { default: "" },
			width: { default: null },
			markup: { default: "" },
		},
		group: "block",
		draggable: true,
		parseDOM: [{ tag: `figure[${KIND}="picture"]`, getAttrs: pictureOf }],
		toDOM: (node) => ["figure", { [KIND]: "picture", ...pictureData(node.attrs) }],
	},
	/** A video on a line of its own, written as a picture whose address is a video's. */
	video: {
		attrs: {
			src: {},
			alt: { default: "" },
			title: { default: "" },
			width: { default: null },
			markup: { default: "" },
		},
		group: "block",
		draggable: true,
		parseDOM: [{ tag: `figure[${KIND}="video"]`, getAttrs: pictureOf }],
		toDOM: (node) => ["figure", { [KIND]: "video", ...pictureData(node.attrs) }],
	},
	/** The document's headings, listed where it stands (`[TOC]`). */
	contents: {
		attrs: { markup: { default: "[TOC]" } },
		group: "block",
		parseDOM: [{ tag: `nav[${KIND}="contents"]` }],
		toDOM: () => ["nav", { [KIND]: "contents" }],
	},
	/** A footnote's text (`[^1]: …`). */
	footnote: {
		attrs: { label: {} },
		content: "block+",
		group: "block",
		defining: true,
		isolating: true,
		parseDOM: [{ tag: `aside[${KIND}="footnote"]`, getAttrs: labelOf }],
		toDOM: (node) => ["aside", { [KIND]: "footnote", "data-label": node.attrs.label }, 0],
	},
	/** Source shown as written: raw HTML, a comment, a link's definition, front matter. `kind` says which. */
	source: {
		attrs: { kind: { default: "html" } },
		content: "text*",
		marks: "",
		group: "block",
		code: true,
		defining: true,
		parseDOM: [
			{
				tag: `pre[${KIND}="source"]`,
				preserveWhitespace: "full",
				priority: 60,
				getAttrs: (dom) => ({ kind: dom.getAttribute("data-kind") ?? "html" }),
			},
		],
		toDOM: (node) => ["pre", { [KIND]: "source", "data-kind": node.attrs.kind }, 0],
	},
	text: { group: "inline" },
	image: {
		attrs: {
			src: {},
			alt: { default: "" },
			title: { default: "" },
			width: { default: null },
			markup: { default: "" },
		},
		inline: true,
		group: "inline",
		draggable: true,
		parseDOM: [
			{
				tag: "img[src]",
				getAttrs: (dom) => ({
					src: dom.getAttribute("src"),
					alt: dom.getAttribute("alt") ?? "",
					title: dom.getAttribute("title") ?? "",
				}),
			},
			{ tag: `span[${KIND}="picture"]`, getAttrs: pictureOf },
		],
		toDOM: (node) => ["span", { [KIND]: "picture", ...pictureData(node.attrs) }],
	},
	hard_break: {
		attrs: { markup: { default: "\\" } },
		inline: true,
		group: "inline",
		selectable: false,
		linebreakReplacement: true,
		parseDOM: [{ tag: "br" }],
		toDOM: () => ["br"],
	},
	/** A formula in a line of text. `markup`: `$`, `$$`, `\(` or `\[`. */
	math: {
		attrs: { tex: {}, markup: { default: "$" } },
		inline: true,
		group: "inline",
		parseDOM: [{ tag: `span[${KIND}="math"]`, getAttrs: (dom) => ({ tex: dom.getAttribute("data-tex") ?? "" }) }],
		toDOM: (node) => ["span", { [KIND]: "math", "data-tex": node.attrs.tex }, node.attrs.tex],
	},
	footnote_ref: {
		attrs: { label: {} },
		inline: true,
		group: "inline",
		parseDOM: [{ tag: `sup[${KIND}="footnote-ref"]`, priority: 60, getAttrs: labelOf }],
		toDOM: (node) => ["sup", { [KIND]: "footnote-ref", "data-label": node.attrs.label }, node.attrs.label],
	},
	/** A date (`2026-12-25`) with the words it shows as. */
	date: {
		attrs: { iso: {}, label: {} },
		inline: true,
		group: "inline",
		parseDOM: [
			{
				tag: `span[${KIND}="date"]`,
				getAttrs: (dom) => ({ iso: dom.getAttribute("data-iso"), label: dom.textContent ?? "" }),
			},
		],
		toDOM: (node) => ["span", { [KIND]: "date", "data-iso": node.attrs.iso }, node.attrs.label],
	},
	/** One of a few words, picked from a list. */
	dropdown: {
		attrs: { value: {}, options: {} },
		inline: true,
		group: "inline",
		parseDOM: [
			{
				tag: `span[${KIND}="dropdown"]`,
				getAttrs: (dom) => ({
					value: dom.textContent ?? "",
					options: (dom.getAttribute("data-options") ?? "").split("|").filter((option) => option !== ""),
				}),
			},
		],
		toDOM: (node) => [
			"span",
			{ [KIND]: "dropdown", "data-options": (node.attrs.options as readonly string[]).join("|") },
			node.attrs.value,
		],
	},
	/** Raw HTML in a line that the editor has no look for, as written. */
	html: {
		attrs: { source: {} },
		inline: true,
		group: "inline",
		parseDOM: [{ tag: `code[${KIND}="html"]`, priority: 60, getAttrs: (dom) => ({ source: dom.textContent ?? "" }) }],
		toDOM: (node) => ["code", { [KIND]: "html" }, node.attrs.source],
	},
} satisfies Record<string, NodeSpec>;

/** Marks from the outermost to the innermost, as they are written and drawn. */
const marks = {
	/** Text someone suggests adding (`{++…++}`) or removing (`{--…--}`), CriticMarkup's. */
	insertion: {
		inclusive: true,
		excludes: "deletion insertion",
		parseDOM: [{ tag: "ins" }],
		toDOM: () => ["ins", 0],
	},
	deletion: {
		inclusive: false,
		excludes: "deletion insertion",
		parseDOM: [{ tag: "del[data-suggested]", priority: 60 }],
		toDOM: () => ["del", { "data-suggested": "" }, 0],
	},
	/** `markup`: how it was written: "" for `[text](href)`, `<` for `<href>`, `bare`, or a reference's `[label]`. */
	link: {
		attrs: { href: {}, title: { default: "" }, markup: { default: "" } },
		inclusive: false,
		parseDOM: [
			{
				tag: "a[href]",
				getAttrs: (dom) => ({ href: dom.getAttribute("href"), title: dom.getAttribute("title") ?? "" }),
			},
		],
		toDOM: (mark) => ["a", { href: safeHref(mark.attrs.href), title: mark.attrs.title || null, rel: "noopener" }, 0],
	},
	strong: {
		attrs: { markup: { default: "**" } },
		parseDOM: [
			{ tag: "strong" },
			{ tag: "b", getAttrs: (dom) => (dom.style.fontWeight === "normal" ? false : null) },
			{ style: "font-weight", getAttrs: (value) => (/^(bold(er)?|[6-9]\d{2})$/.test(value) ? null : false) },
		],
		toDOM: () => ["strong", 0],
	},
	em: {
		attrs: { markup: { default: "*" } },
		parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }],
		toDOM: () => ["em", 0],
	},
	underline: {
		parseDOM: [{ tag: "u" }, { style: "text-decoration=underline" }],
		toDOM: () => ["u", 0],
	},
	strike: {
		parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }, { style: "text-decoration=line-through" }],
		toDOM: () => ["s", 0],
	},
	/** `color`: `null` for the plain highlight, else its colour. `markup`: `==` or `<mark>`. */
	highlight: {
		attrs: { color: { default: null }, markup: { default: "<mark>" } },
		parseDOM: [{ tag: "mark", getAttrs: (dom) => ({ color: dom.getAttribute("data-color") }) }],
		toDOM: (mark) => coloured("mark", mark, "--doc-mark"),
	},
	color: {
		attrs: { color: {} },
		parseDOM: [{ tag: "span[data-color]", getAttrs: (dom) => ({ color: dom.getAttribute("data-color") }) }],
		toDOM: (mark) => coloured("span", mark, "--doc-ink"),
	},
	superscript: { excludes: "subscript superscript", parseDOM: [{ tag: "sup" }], toDOM: () => ["sup", 0] },
	subscript: { excludes: "subscript superscript", parseDOM: [{ tag: "sub" }], toDOM: () => ["sub", 0] },
	keyboard: { parseDOM: [{ tag: "kbd" }], toDOM: () => ["kbd", 0] },
	small: { parseDOM: [{ tag: "small" }], toDOM: () => ["small", 0] },
	code: { code: true, parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
	/** A space the source writes as a line break: it reads as a space, and stays a line break in the source. */
	soft_break: {
		inclusive: false,
		parseDOM: [{ tag: "span[data-soft-break]" }],
		toDOM: () => ["span", { "data-soft-break": "" }, 0],
	},
} satisfies Record<string, MarkSpec>;

/** The document's schema. */
export const schema = new Schema({ nodes, marks });

/** A table's cell: one line of text, its column's alignment on each of its cells. */
function cell(tag: "td" | "th", tableRole: string): NodeSpec {
	return {
		attrs: {
			colspan: { default: 1 },
			rowspan: { default: 1 },
			colwidth: { default: null },
			align: { default: null },
		},
		content: "paragraph",
		tableRole,
		isolating: true,
		parseDOM: [{ tag, getAttrs: (dom) => ({ align: alignOf(dom) }) }],
		toDOM: (node) => [tag, aligned(node.attrs.align), 0],
	};
}

/** A pasted item's box: this editor's own, or a checkbox at its start. */
function checkedOf(dom: HTMLElement): boolean | null {
	const own = dom.getAttribute("data-checked");
	if (own !== null) return own === "true";
	const box = dom.querySelector<HTMLInputElement>(":scope > input[type=checkbox], :scope > p > input[type=checkbox]");
	return box === null ? null : box.checked;
}

/** A pasted code block's language, from the class highlighters give it. */
function languageOf(dom: HTMLElement): string {
	const classes = `${dom.className} ${dom.querySelector("code")?.className ?? ""}`;
	return /\blang(?:uage)?-([\w+#.-]+)/.exec(classes)?.[1] ?? "";
}

function labelOf(dom: HTMLElement): Attrs {
	return { label: dom.getAttribute("data-label") ?? "1" };
}

function pictureData(attrs: Attrs): Record<string, string | null> {
	return {
		"data-src": attrs.src,
		"data-alt": attrs.alt,
		"data-title": attrs.title || null,
		"data-width": attrs.width === null ? null : String(attrs.width),
	};
}

function pictureOf(dom: HTMLElement): Attrs {
	const width = dom.getAttribute("data-width");
	return {
		src: dom.getAttribute("data-src") ?? "",
		alt: dom.getAttribute("data-alt") ?? "",
		title: dom.getAttribute("data-title") ?? "",
		width: width === null ? null : Number(width),
	};
}

/** `tag` with `mark`'s colour as custom property `property`: through CSSOM, which the page's CSP allows. */
function coloured(tag: string, mark: Mark, property: string): DOMOutputSpec {
	const { color } = mark.attrs as { color: string | null };
	if (color === null) return [tag, 0];
	// The schema draws in a page only: a serializer of its own document has one too (a copy).
	const dom = document.createElement(tag);
	dom.dataset.color = color;
	dom.style.setProperty(property, color);
	return { dom, contentDOM: dom };
}

/**
 * `href` as a link's address in the page: web, mail and phone addresses and places on this page; anything else (a
 * script, a file) is no address, and the link shows its text.
 */
export function safeHref(href: string): string | null {
	const address = href.trim();
	if (address.startsWith("#")) return address;
	return /^(https?:|mailto:|tel:)/i.test(address) ? address : null;
}
