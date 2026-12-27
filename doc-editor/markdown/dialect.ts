// The Markdown a document is written in, as Lezer reads it: CommonMark with GitHub's tables, tasks, strikethrough and
// addresses, and what Pi's own renderer (Elanor's Markdown) reads beside them: formulas (`$…$`, `\(…\)`, `$$…$$`,
// `\[…\]`) and emphasis next to Chinese, Japanese and Korean punctuation. Beside those: footnotes, `==highlight==`, and
// CriticMarkup's suggestions (`{++…++}`, `{--…--}`, `{~~old~>new~~}`). Lezer gives every construct and every mark its
// exact place in the source, which is what lets the editor change only what a person changed.

import type { SyntaxNode } from "@lezer/common";
import {
	Autolink,
	type BlockContext,
	parser as commonmark,
	type DelimiterType,
	type InlineContext,
	type Line,
	type MarkdownConfig,
	type MarkdownParser,
	Table,
	TaskList,
} from "@lezer/markdown";

/** Unicode punctuation and symbols, as CommonMark reads a delimiter's neighbours. */
const PUNCTUATION = /[\p{P}\p{S}]/u;

/** Chinese, Japanese and Korean characters, their punctuation and the full-width forms. */
const CJK =
	/[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Hangul}\p{Script_Extensions=Bopomofo}\u3000-\u303f\uff00-\uffef]/u;

const SPACE = /^$|\s/;

/** The character before `at` in `cx`, whole (a surrogate pair's two halves). */
function before(cx: InlineContext, at: number): string {
	const pair = cx.slice(at - 2, at);
	return /^[\ud800-\udbff][\udc00-\udfff]$/.test(pair) ? pair : cx.slice(at - 1, at);
}

/** The character after `at` in `cx`, whole. */
function after(cx: InlineContext, at: number): string {
	const pair = cx.slice(at, at + 2);
	return /^[\ud800-\udbff][\udc00-\udfff]$/.test(pair) ? pair : cx.slice(at, at + 1);
}

/**
 * Whether a run of delimiters from `start` to `end` can open and close, by CommonMark's flanking rules, with
 * punctuation of a CJK script read as a letter is (markdown-cjk-friendly's rule, which Pi's renderer follows): in
 * `**重要。**然后` the run after the full stop closes.
 */
export function flanking(cx: InlineContext, start: number, end: number): { left: boolean; right: boolean } {
	const prev = before(cx, start);
	const next = after(cx, end);
	const spaceBefore = SPACE.test(prev);
	const spaceAfter = SPACE.test(next);
	const marksBefore = PUNCTUATION.test(prev) && !CJK.test(prev);
	const marksAfter = PUNCTUATION.test(next) && !CJK.test(next);
	const cjkBefore = CJK.test(prev);
	const cjkAfter = CJK.test(next);
	return {
		left: !spaceAfter && (!marksAfter || spaceBefore || marksBefore || cjkBefore),
		right: !spaceBefore && (!marksBefore || spaceAfter || marksAfter || cjkAfter),
	};
}

/**
 * Lezer's own delimiter types of `*` and `_` runs: what makes a matched run `Emphasis` or `StrongEmphasis` by its
 * length. The package keeps them to itself, so they are read once off the delimiters its own rule adds.
 */
const EMPHASIS: { star: DelimiterType; underscore: DelimiterType } = (() => {
	const seen: DelimiterType[] = [];
	const spy: MarkdownConfig = {
		parseInline: [
			{
				name: "Spy",
				before: "Escape",
				parse: (cx, _next, at) => {
					for (let index = 0; ; index++) {
						const delimiter = delimiterAt(cx, index);
						if (delimiter === undefined) break;
						if (delimiter !== null && !seen.includes(delimiter)) seen.push(delimiter);
					}
					return at < 0 ? at : -1;
				},
			},
		],
	};
	commonmark.configure(spy).parse("*a _b c");
	const [star, underscore] = seen;
	if (star === undefined || underscore === undefined) throw new Error("doc-editor: Lezer's emphasis rule changed");
	return { star, underscore };
})();

/** The type of the delimiter at `index` of `cx`'s parts; `null` for an element there, `undefined` past the last. */
function delimiterAt(cx: InlineContext, index: number): DelimiterType | null | undefined {
	// SAFETY: `parts` is what `getDelimiterAt` reads; only its length is not public.
	if (index >= (cx as unknown as { readonly parts: readonly unknown[] }).parts.length) return undefined;
	return cx.getDelimiterAt(index)?.type ?? null;
}

const STAR = 42;
const UNDERSCORE = 95;
const TILDE = 126;
const EQUALS = 61;
const DOLLAR = 36;
const BACKSLASH = 92;
const BRACE = 123;
const BRACKET = 91;

/** `*` and `_` with `flanking`'s rules in place of Lezer's. */
const Emphasis: MarkdownConfig = {
	remove: ["Emphasis"],
	parseInline: [
		{
			name: "CjkEmphasis",
			parse(cx, next, start) {
				if (next !== STAR && next !== UNDERSCORE) return -1;
				let end = start + 1;
				while (cx.char(end) === next) end++;
				const { left, right } = flanking(cx, start, end);
				const star = next === STAR;
				const prev = before(cx, start);
				const following = after(cx, end);
				const open = left && (star || !right || PUNCTUATION.test(prev));
				const close = right && (star || !left || PUNCTUATION.test(following));
				return cx.addDelimiter(star ? EMPHASIS.star : EMPHASIS.underscore, start, end, open, close);
			},
		},
	],
};

const StrikeDelimiter: DelimiterType = { resolve: "Strikethrough", mark: "StrikethroughMark" };
const HighlightDelimiter: DelimiterType = { resolve: "Highlight", mark: "HighlightMark" };

/** A pair of characters around text: `~~struck~~`, `==highlighted==`; a third in a row makes them text. */
function doubled(code: number, delimiter: DelimiterType) {
	return (cx: InlineContext, next: number, start: number): number => {
		if (next !== code || cx.char(start + 1) !== code) return -1;
		if (cx.char(start + 2) === code || cx.char(start - 1) === code) {
			let end = start + 2;
			while (cx.char(end) === code) end++;
			// A run of three or more: text, all of it, so no part of it opens anything.
			return cx.char(start - 1) === code ? -1 : cx.addDelimiter({}, start, end, false, false);
		}
		const { left, right } = flanking(cx, start, start + 2);
		return cx.addDelimiter(delimiter, start, start + 2, left, right);
	};
}

const Doubled: MarkdownConfig = {
	defineNodes: ["Strikethrough", "StrikethroughMark", "Highlight", "HighlightMark"],
	parseInline: [
		{ name: "Strikethrough", parse: doubled(TILDE, StrikeDelimiter), after: "CjkEmphasis" },
		{ name: "Highlight", parse: doubled(EQUALS, HighlightDelimiter), after: "CjkEmphasis" },
	],
};

const InsertionDelimiter: DelimiterType = { resolve: "Insertion", mark: "CriticMark" };
const DeletionDelimiter: DelimiterType = { resolve: "Deletion", mark: "CriticMark" };

/**
 * CriticMarkup: a suggested insertion, deletion and substitution. A comment (`{>>…<<}`) is raw source, and a highlight
 * (`{==…==}`) reads as its `==`.
 */
const Critic: MarkdownConfig = {
	defineNodes: ["Insertion", "Deletion", "CriticMark", "Substitution", "CriticComment"],
	parseInline: [
		{
			name: "Critic",
			before: "Escape",
			parse(cx, next, start) {
				if (next === BRACE) {
					const opening = cx.slice(start, start + 3);
					if (opening === "{++") return cx.addDelimiter(InsertionDelimiter, start, start + 3, true, false);
					if (opening === "{--") return cx.addDelimiter(DeletionDelimiter, start, start + 3, true, false);
					if (opening === "{>>") {
						const end = cx.slice(start, cx.end).indexOf("<<}");
						return end < 0 ? -1 : cx.addElement(cx.elt("CriticComment", start, start + end + 3));
					}
					if (opening === "{~~") return substitution(cx, start);
					return -1;
				}
				const closing = cx.slice(start, start + 3);
				if (closing === "++}") return cx.addDelimiter(InsertionDelimiter, start, start + 3, false, true);
				if (closing === "--}") return cx.addDelimiter(DeletionDelimiter, start, start + 3, false, true);
				return -1;
			},
		},
	],
};

/** `{~~old~>new~~}` from `start`: a deletion then an insertion, each side read as text with its own marks. */
function substitution(cx: InlineContext, start: number): number {
	const source = cx.slice(start, cx.end);
	const middle = source.indexOf("~>");
	const end = middle < 0 ? -1 : source.indexOf("~~}", middle);
	if (end < 0) return -1;
	const at = (offset: number) => start + offset;
	const inner = (from: number, to: number) => cx.parser.parseInline(source.slice(from, to), at(from));
	return cx.addElement(
		cx.elt("Substitution", start, at(end + 3), [
			cx.elt("Deletion", start, at(middle), [cx.elt("CriticMark", start, at(3)), ...inner(3, middle)]),
			cx.elt("Insertion", at(middle), at(end + 3), [
				cx.elt("CriticMark", at(middle), at(middle + 2)),
				...inner(middle + 2, end),
				cx.elt("CriticMark", at(end), at(end + 3)),
			]),
		]),
	);
}

const FORMULAS = [
	{ opening: "$$", closing: "$$" },
	{ opening: "\\(", closing: "\\)" },
	{ opening: "\\[", closing: "\\]" },
	{ opening: "$", closing: "$" },
] as const;

/** How far ahead a formula's end is looked for. */
const FORMULA_MAX = 10_000;

/** TeX has a letter, a digit or a command: anything else between `\(` and `\)` is escaped brackets. */
const TEX_LIKE = /[\p{L}\p{N}]|\\[A-Za-z]/u;

/** The index of `closing` in `source` from `from` on, not after a backslash; -1 without one. */
function unescaped(source: string, closing: string, from: number): number {
	for (let at = source.indexOf(closing, from); at >= 0; at = source.indexOf(closing, at + 1)) {
		let slashes = 0;
		while (source[at - 1 - slashes] === "\\") slashes++;
		if (slashes % 2 === 0) return at;
	}
	return -1;
}

/**
 * The formula `source` starts with, by Elanor's rules: on one line, not blank, and `$…$` neither a price (`$5 and $6`)
 * nor a shell variable (`$HOME/$USER`).
 */
export function formulaAt(source: string): { opening: string; tex: string; length: number } | undefined {
	const delimiter = FORMULAS.find(({ opening }) => source.startsWith(opening));
	if (delimiter === undefined) return undefined;
	const { opening, closing } = delimiter;
	const end = unescaped(source.slice(0, FORMULA_MAX), closing, opening.length);
	if (end < 0) return undefined;
	const tex = source.slice(opening.length, end);
	if (tex.trim() === "" || tex.includes("\n")) return undefined;
	if (opening === "$") {
		const rest = source.slice(end + 1);
		if (/^\s|\s$/.test(tex) || /^\d/.test(rest) || tex.includes("`")) return undefined;
		if (/^[A-Z_][A-Z0-9_]*[^A-Za-z0-9_\s]?$/.test(tex) && /^[A-Za-z_]/.test(rest)) return undefined;
	}
	if (opening.startsWith("\\") && !TEX_LIKE.test(tex)) return undefined;
	return { opening, tex, length: end + closing.length };
}

const Formulas: MarkdownConfig = {
	defineNodes: ["Formula", "FormulaMark", { name: "FormulaBlock", block: true }],
	parseInline: [
		{
			name: "Formula",
			before: "Escape",
			parse(cx, next, start) {
				if (next !== DOLLAR && next !== BACKSLASH) return -1;
				// Inside a run of `$`, the run's start decided.
				if (next === DOLLAR && cx.char(start - 1) === DOLLAR) return -1;
				const found = formulaAt(cx.slice(start, Math.min(cx.end, start + FORMULA_MAX)));
				if (found === undefined) return -1;
				return cx.addElement(cx.elt("Formula", start, start + found.length));
			},
		},
	],
	parseBlock: [
		{
			name: "FormulaBlock",
			before: "FencedCode",
			parse: formulaBlock,
			endLeaf: (cx, line) => formulaLines(cx, line) !== undefined,
		},
	],
};

/** What a line opening a formula on lines of its own starts and ends with. */
function formulaOpening(line: Line): { opening: string; closing: string } | undefined {
	if (line.indent >= line.baseIndent + 4) return undefined;
	const text = line.text.slice(line.pos);
	if (text.startsWith("$$")) return { opening: "$$", closing: "$$" };
	return text.startsWith("\\[") ? { opening: "\\[", closing: "\\]" } : undefined;
}

/**
 * How many lines after `line` the formula it opens ends on, its closing delimiter ending that line, without a blank
 * line between; `undefined` where there is no such end: then its delimiters are text.
 */
function formulaLines(cx: BlockContext, line: Line): number | undefined {
	const delimiters = formulaOpening(line);
	if (delimiters === undefined) return undefined;
	const { opening, closing } = delimiters;
	const first = line.text.slice(line.pos + opening.length);
	const single = first.trimEnd();
	if (single.endsWith(closing) && single.length > closing.length) {
		const tex = single.slice(0, -closing.length);
		return TEX_LIKE.test(tex) && !tex.includes(closing) ? 0 : undefined;
	}
	const input = inputOf(cx);
	const lines = input.read(cx.lineStart, Math.min(input.length, cx.lineStart + FORMULA_MAX)).split("\n");
	const last = lines.findIndex((text, index) => index > 0 && text.trimEnd().endsWith(closing));
	if (last < 0 || lines.slice(1, last).some((text) => /^[\s>]*$/.test(text))) return undefined;
	const tex = [first, ...lines.slice(1, last), lines[last]!.trimEnd().slice(0, -closing.length)].join("\n");
	return TEX_LIKE.test(tex) ? last : undefined;
}

/** A formula on lines of its own (`formulaLines`). */
function formulaBlock(cx: BlockContext, line: Line): boolean {
	const lines = formulaLines(cx, line);
	if (lines === undefined) return false;
	const start = cx.lineStart + line.pos;
	const depth = cx.depth;
	const marks = [];
	for (let index = 0; index < lines; index++) {
		// A quote or a list that ended before the formula did.
		if (!cx.nextLine() || depthOf(line) < depth) break;
		marks.push(...line.markers);
	}
	const end = cx.lineStart + line.text.trimEnd().length;
	cx.nextLine();
	cx.addElement(cx.elt("FormulaBlock", start, end, marks));
	return true;
}

/** How many of the blocks around it `line` still stands in. */
function depthOf(line: Line): number {
	// SAFETY: Lezer's own block parsers read `depth` for this; its types leave it out.
	return (line as unknown as { readonly depth: number }).depth;
}

/** What starts an HTML block and what ends it (a blank line where none is named), as CommonMark has them. */
const HTML_BLOCKS: readonly { readonly start: RegExp; readonly end?: RegExp; readonly name?: string }[] = [
	{ start: /^<(?:script|pre|style|textarea)(?:\s|>|$)/i, end: /<\/(?:script|pre|style|textarea)>/i },
	{ start: /^<!--/, end: /-->/, name: "CommentBlock" },
	{ start: /^<\?/, end: /\?>/, name: "ProcessingInstructionBlock" },
	{ start: /^<![A-Z]/, end: />/ },
	{ start: /^<!\[CDATA\[/, end: /\]\]>/ },
	{
		start: /^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i,
	},
	{
		start: /^(?:<\/[a-z][\w-]*\s*>|<[a-z][\w-]*(?:\s+[a-z:_][\w.-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>)\s*$/i,
	},
];

/**
 * HTML blocks as Lezer reads them, but in a quote too: its own rule looks for the blank line that ends one in the whole
 * line, where the quote's `>` stands.
 */
const HtmlBlocks: MarkdownConfig = {
	remove: ["HTMLBlock"],
	parseBlock: [
		{
			name: "HtmlBlock",
			before: "SetextHeading",
			parse(cx, line) {
				if (line.next !== 60 || line.indent >= line.baseIndent + 4) return false;
				const rest = line.text.slice(line.pos);
				const block = HTML_BLOCKS.find(({ start }) => start.test(rest));
				if (block === undefined) return false;
				const from = cx.lineStart + line.pos;
				const depth = cx.depth;
				const marks = [];
				let to = cx.lineStart + line.text.length;
				let ended = block.end?.test(rest) === true;
				let more = cx.nextLine();
				while (!ended && more && depthOf(line) >= depth && (block.end !== undefined || line.next >= 0)) {
					marks.push(...line.markers);
					to = cx.lineStart + line.text.length;
					ended = block.end?.test(line.text) === true;
					more = cx.nextLine();
				}
				cx.addElement(cx.elt(block.name ?? "HTMLBlock", from, to, marks));
				return true;
			},
		},
	],
};

/** Footnotes: `[^label]` in a line, and `[^label]: …` with the indented lines after it. */
const Footnotes: MarkdownConfig = {
	defineNodes: [
		"FootnoteReference",
		"FootnoteMark",
		{
			name: "Footnote",
			block: true,
			composite(_cx, line) {
				if (line.next < 0) return true;
				if (line.indent < line.baseIndent + 4) return false;
				line.moveBaseColumn(line.baseIndent + 4);
				return true;
			},
		},
	],
	parseInline: [
		{
			name: "FootnoteReference",
			before: "Link",
			parse(cx, next, start) {
				if (next !== BRACKET) return -1;
				const found = /^\[\^([^\s\]^]{1,200})\]/.exec(cx.slice(start, Math.min(cx.end, start + 204)));
				return found === null ? -1 : cx.addElement(cx.elt("FootnoteReference", start, start + found[0].length));
			},
		},
	],
	parseBlock: [
		{
			name: "Footnote",
			before: "LinkReference",
			parse(cx, line) {
				if (line.next !== BRACKET || line.indent >= line.baseIndent + 4) return false;
				const found = /^\[\^([^\s\]^]{1,200})\]:[ \t]*/.exec(line.text.slice(line.pos));
				if (found === null) return false;
				const start = cx.lineStart + line.pos;
				cx.startComposite("Footnote", line.pos);
				line.moveBase(line.pos + found[0].length);
				cx.addElement(cx.elt("FootnoteMark", start, start + found[0].trimEnd().length));
				return null;
			},
			endLeaf: (_cx, line) => line.next === BRACKET && /^\[\^[^\s\]^]{1,200}\]:/.test(line.text.slice(line.pos)),
		},
	],
};

/** Front matter: YAML between `---` lines at the text's very start. */
const FrontMatter: MarkdownConfig = {
	defineNodes: [{ name: "FrontMatter", block: true }],
	parseBlock: [
		{
			name: "FrontMatter",
			before: "HorizontalRule",
			parse(cx, line) {
				if (cx.lineStart !== 0 || line.text.trimEnd() !== "---") return false;
				const ahead = inputOf(cx);
				const found = FRONT_MATTER.exec(ahead.read(0, Math.min(ahead.length, FRONT_MATTER_MAX)));
				if (found === null) return false;
				const end = found[1]!.length;
				while (cx.lineStart + line.text.length < end) if (!cx.nextLine()) break;
				cx.nextLine();
				cx.addElement(cx.elt("FrontMatter", 0, end));
				return true;
			},
		},
	],
};

const FRONT_MATTER_MAX = 20_000;

/** The fences and at least one `key:` between them: `---` alone is a divider. */
const FRONT_MATTER = /^(---[ \t]*\n(?:[^\n]*\n)*?[\w-]+:[^\n]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*)(?=\n|$)/;

/** The text `cx` parses, to read ahead of its line. */
function inputOf(cx: BlockContext): { readonly length: number; read(from: number, to: number): string } {
	// SAFETY: `input` is Lezer's own view of the text it parses, not in its types.
	return (cx as unknown as { readonly input: { readonly length: number; read(a: number, b: number): string } }).input;
}

/** The document's Markdown parser. */
export const markdownParser: MarkdownParser = commonmark.configure([
	Table,
	TaskList,
	Autolink,
	Emphasis,
	Doubled,
	Critic,
	HtmlBlocks,
	Formulas,
	Footnotes,
	FrontMatter,
]);

/** A construct of the source: its Lezer node's name, its place, and the constructs in it. */
export type Token = {
	readonly name: string;
	readonly from: number;
	readonly to: number;
	readonly children: readonly Token[];
};

/** `text`'s blocks. */
export function blockTokens(text: string): readonly Token[] {
	return tokenOf(markdownParser.parse(text).topNode).children;
}

function tokenOf(node: SyntaxNode): Token {
	const children: Token[] = [];
	for (let child = node.firstChild; child !== null; child = child.nextSibling) children.push(tokenOf(child));
	return { name: node.name, from: node.from, to: node.to, children };
}

/** The constructs of `text`, read as a line of text whatever it starts with, their places counted from `offset`. */
export function inlineTokens(text: string, offset: number): readonly Token[] {
	return markdownParser.parseInline(text, offset).map(elementToken);
}

type InlineElement = { readonly type: number; readonly from: number; readonly to: number };

function elementToken(element: InlineElement): Token {
	// SAFETY: an element keeps its own elements in `children`, which its type leaves out.
	const { children } = element as InlineElement & { readonly children: readonly InlineElement[] };
	const name = markdownParser.nodeSet.types[element.type]!.name;
	return { name, from: element.from, to: element.to, children: children.map(elementToken) };
}
