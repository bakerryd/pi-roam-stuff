// A document's nodes written as Markdown. Each line of text is written as plainly as it can be, then read back
// (`parse.ts`): where it would show otherwise (a `*` that would open emphasis, bold next to punctuation CommonMark
// can't close), it is written again with more escapes, then with HTML tags in place of delimiters, which always hold.
// So what is written always reads as what was edited.

import type { Mark, Node } from "prosemirror-model";
import { chipTarget } from "./chips.ts";
import { formulaAt } from "./dialect.ts";
import { type Definitions, parseMarkdown } from "./parse.ts";
import { schema } from "./schema.ts";
import { skeleton } from "./skeleton.ts";
import { labelKey } from "./text.ts";

const { nodes: NODES, marks: MARKS } = schema;

/** How a line is written: as plainly as it can be, with every character that may mean something escaped, or with tags. */
type Style = "plain" | "escaped" | "tagged";

const STYLES: readonly Style[] = ["plain", "escaped", "tagged"];

/** Where a line of text stands: what may break it, and how a break in it is written. */
type Place = "paragraph" | "heading" | "cell" | "title";

/** Writes blocks as Markdown, its references finding `definitions`. A block is written once while it stays the same. */
export class Writer {
	readonly #definitions: Definitions;
	readonly #written = new WeakMap<Node, string>();

	constructor(definitions: Definitions) {
		this.#definitions = definitions;
	}

	/** The definitions the text's references find. */
	get definitions(): Definitions {
		return this.#definitions;
	}

	/** `nodes` one after another, a blank line between each two. */
	blocks(nodes: readonly Node[]): string {
		return this.#joined(nodes, () => "\n\n");
	}

	/** One block. */
	block(node: Node): string {
		const known = this.#written.get(node);
		if (known !== undefined) return known;
		const text = this.#block(node);
		this.#written.set(node, text);
		return text;
	}

	#joined(nodes: readonly Node[], gap: (before: Node, after: Node) => string): string {
		let text = "";
		let other = false;
		nodes.forEach((node, index) => {
			const before = nodes[index - 1];
			if (before !== undefined) text += gap(before, node);
			// Two lists of a kind in a row would be one: the second takes the other mark.
			other = before !== undefined && isList(node) && before.type === node.type && !other;
			text += other ? this.#list(node, true) : this.block(node);
		});
		return text;
	}

	#block(node: Node): string {
		switch (node.type) {
			case NODES.paragraph:
				return aligned(node, this.#line(node, "paragraph"));
			case NODES.heading:
				return aligned(node, this.#heading(node));
			case NODES.blockquote:
				return prefixed(this.blocks(node.children), "> ", ">");
			case NODES.bullet_list:
			case NODES.ordered_list:
				return this.#list(node, false);
			case NODES.toggle: {
				const [title, body] = node.children;
				const opening = `<details${node.attrs.open ? " open" : ""}>\n<summary>${this.#line(title!, "title")}</summary>`;
				const inside = this.blocks(body!.children);
				return [opening, ...(inside === "" ? [] : [inside]), "</details>"].join("\n\n");
			}
			case NODES.code_block:
				return fenced(node.textContent, String(node.attrs.info), String(node.attrs.markup));
			case NODES.math_block:
				return formula(node.textContent, String(node.attrs.markup));
			case NODES.divider:
			case NODES.contents:
				return String(node.attrs.markup);
			case NODES.table:
				return this.#table(node);
			case NODES.figure:
			case NODES.video:
				return picture(node, "plain");
			case NODES.footnote:
				return `[^${node.attrs.label}]: ${prefixed(this.blocks(node.children), "    ", "").trimStart()}`.replace(
					BLANK_END,
					"",
				);
			default:
				return node.textContent;
		}
	}

	#heading(node: Node): string {
		const line = this.#line(node, "heading");
		const level = Number(node.attrs.level);
		if (node.attrs.markup === "=" && level <= 2 && line.trim() !== "")
			return `${line}\n${level === 1 ? "===" : "---"}`;
		return `${"#".repeat(level)} ${line}`;
	}

	#list(node: Node, other: boolean): string {
		const ordered = node.type === NODES.ordered_list;
		const mark = listMark(String(node.attrs.marker), ordered, other);
		const tight = node.attrs.tight === true;
		return node.children
			.map((item, index) => {
				const opening = ordered ? `${Number(node.attrs.start) + index}${mark} ` : `${mark} `;
				// A box stands before a line of text only.
				const task = item.attrs.checked !== null && item.firstChild!.type === NODES.paragraph;
				const box = !task ? "" : item.attrs.checked ? "[x] " : "[ ] ";
				const inside = this.#joined(item.children, (before, after) =>
					tight && follows(before, after) ? "\n" : "\n\n",
				);
				return opening + box + prefixed(inside, " ".repeat(opening.length), "").trimStart();
			})
			.join(tight ? "\n" : "\n\n")
			.replace(BLANK_END, "");
	}

	#table(node: Node): string {
		const [head, ...body] = node.children;
		const rows = [head!, ...body].map((row) => row.children.map((cell) => this.#line(cell.firstChild!, "cell")));
		const rule = head!.children.map(({ attrs }) =>
			attrs.align === "center" ? ":---:" : attrs.align === "right" ? "---:" : "---",
		);
		return [rows[0]!, rule, ...rows.slice(1)].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
	}

	/** A line of text, in the plainest style that reads back as it. */
	#line(node: Node, place: Place): string {
		const known = this.#written.get(node);
		// A paragraph's own text has no wrapper, as a line of any place but a cell or a title (written otherwise).
		if (known !== undefined && place === "paragraph" && node.attrs.align === null) return known;
		if (node.childCount === 0) return "";
		const wanted = skeleton(plainBlock(node, place));
		let line = "";
		for (const style of place === "title" ? STYLES.slice(2) : STYLES) {
			line = lineText(node, place, style, this.#definitions);
			if (this.#reads(line, place) === wanted) break;
		}
		return line;
	}

	/** The skeleton of `line` read in `place`. */
	#reads(line: string, place: Place): string | undefined {
		const text =
			place === "heading"
				? `# ${line}`
				: place === "cell"
					? `| ${line} |\n| --- |`
					: place === "title"
						? `<details>\n<summary>${line}</summary>\n\n</details>`
						: line;
		const { pieces } = parseMarkdown(text, this.#definitions);
		const [piece] = pieces;
		if (pieces.length !== 1 || piece!.nodes.length !== 1) return undefined;
		const [read] = piece!.nodes;
		return skeleton(read!);
	}
}

/** `node`'s line as the block `#reads` reads it as. */
function plainBlock(node: Node, place: Place): Node {
	switch (place) {
		case "heading":
			return NODES.heading.create({ level: 1 }, node.content);
		case "cell":
			return NODES.table.create(
				null,
				NODES.table_row.create(null, NODES.table_header.create(null, NODES.paragraph.create(null, node.content))),
			);
		case "title":
			return NODES.toggle.create(null, [node, NODES.toggle_body.create(null, NODES.paragraph.create())]);
		default:
			return NODES.paragraph.create(null, node.content);
	}
}

/** Blank lines at the end: they would be the document's, not an item's. */
const BLANK_END = /(?:\n[ \t]*)+$/;

const isList = (node: Node) => node.type === NODES.bullet_list || node.type === NODES.ordered_list;

/** A list's mark: its own, or the kind's other one. */
function listMark(own: string, ordered: boolean, other: boolean): string {
	if (ordered) return (own === ")") !== other ? ")" : ".";
	if (!other) return own;
	return own === "-" ? "*" : "-";
}

/**
 * Whether `after` may stand on the line right after `before` in a tight list's item: a list after the item's line, but
 * one starting with an empty item (`-` under a line makes it a heading) or counting from another number than 1, which
 * CommonMark reads as more of that line.
 */
function follows(before: Node, after: Node): boolean {
	if (before.type !== NODES.paragraph || before.childCount === 0 || !isList(after)) return false;
	if (after.type === NODES.ordered_list && after.attrs.start !== 1) return false;
	const first = after.firstChild!;
	return first.attrs.checked !== null || first.firstChild!.childCount > 0;
}

/** `text` with `prefix` before each line, `blank` in place of it before an empty one. */
function prefixed(text: string, prefix: string, blank: string): string {
	return text
		.split("\n")
		.map((line) => (line === "" ? blank : prefix + line))
		.join("\n");
}

function aligned(node: Node, text: string): string {
	return node.attrs.align === null ? text : `<div align="${node.attrs.align}">\n\n${text}\n\n</div>`;
}

/** Code between fences longer than any run of the fence's character in it. */
function fenced(code: string, info: string, markup: string): string {
	const char = markup.startsWith("~") || info.includes("`") ? "~" : "`";
	const longest = Math.max(0, ...(code.match(char === "~" ? /~+/g : /`+/g) ?? []).map((run) => run.length));
	const own = /^(`{3,}|~{3,})$/.test(markup) && markup.startsWith(char) ? markup.length : 3;
	const fence = char.repeat(Math.max(own, longest + 1, 3));
	return `${fence}${info}\n${code === "" ? "" : `${code}\n`}${fence}`;
}

/** A formula on lines of its own: a fence where its own delimiters can't hold it (blank, or a blank line in it). */
function formula(tex: string, markup: string): string {
	if (/math$/.test(markup) || tex.trim() === "" || /\n[ \t]*\n/.test(tex) || tex.includes("$$"))
		return fenced(tex, "math", markup.replace(/math$/, ""));
	return markup === "\\[" ? `\\[\n${tex}\n\\]` : `$$\n${tex}\n$$`;
}

/** A picture or a video. */
function picture(node: Node, style: Style): string {
	const { src, alt, title, width, markup } = node.attrs as Record<"src" | "alt" | "title" | "markup", string> & {
		width: number | null;
	};
	if (markup === "<img>") {
		const attributes = [
			["src", src],
			["alt", alt],
			["title", title],
			["width", width === null ? "" : String(width)],
		] as const;
		const written = attributes.filter(([name, value]) => value !== "" || name === "alt");
		return `<img ${written.map(([name, value]) => `${name}="${attribute(value)}"`).join(" ")}>`;
	}
	const described = bracketed(alt.replace(/[\\`*_<>&$~={]/g, "\\$&")).replace(/\n+/g, " ");
	const words = `${described}${width === null ? "" : `|${width}`}`;
	if (markup !== "" && style === "plain") return `![${words}]${markup === "[" ? "" : markup}`;
	return `![${words}](${destination(src, title)})`;
}

const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

/** A link's address and title, as they stand between its parentheses. */
function destination(href: string, title: string): string {
	const literal = href.replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\").replace(/&(?=#?\w+;)/g, "\\&");
	const bare = literal !== "" && !/[\s<>]/.test(literal) && balanced(literal);
	const address = bare ? literal : `<${literal.replace(/[<>]/g, "\\$&").replace(/\n/g, "%0A")}>`;
	if (title === "") return address;
	const text = title.replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\").replace(/\n+/g, " ");
	return `${address} ${text.includes('"') && !text.includes("'") ? `'${text}'` : `"${text.replaceAll('"', '\\"')}"`}`;
}

/** Whether `text`'s parentheses pair up. */
function balanced(text: string): boolean {
	let depth = 0;
	for (const char of text) {
		if (char === "(") depth++;
		else if (char === ")" && --depth < 0) return false;
	}
	return depth === 0;
}

/** A stretch of a line with its marks: some text, or a node of its own. */
type Unit = { readonly node: Node; readonly text: string | undefined; marks: readonly Mark[] };

const sameMarks = (a: readonly Mark[], b: readonly Mark[]) =>
	a.length === b.length && a.every((mark, at) => mark.eq(b[at]!));

/** Marks written as delimiters around text, which can't have a space inside their ends. */
const DELIMITED = [MARKS.strong, MARKS.em, MARKS.strike, MARKS.highlight];

/** `node`'s line as units, each of spaces or of none, the spaces at a delimited mark's ends out of it. */
function unitsOf(node: Node): Unit[] {
	const units: Unit[] = [];
	node.forEach((child) => {
		// Only text is code: a picture or a formula among it stays itself.
		const marks = child.isText ? child.marks : child.marks.filter((mark) => mark.type !== MARKS.code);
		if (!child.isText) return void units.push({ node: child, text: undefined, marks });
		const last = units.at(-1);
		if (marks.some((mark) => mark.type === MARKS.code)) {
			// Code next to code is one stretch, a line break its source has in it a space.
			const own = marks.filter((mark) => mark.type !== MARKS.soft_break);
			if (last?.text !== undefined && sameMarks(last.marks, own))
				units[units.length - 1] = { ...last, text: last.text + child.text! };
			else units.push({ node: child, text: child.text!, marks: own });
			return;
		}
		for (const text of child.text!.split(/(^\s+|\s+$)/)) if (text !== "") units.push({ node: child, text, marks });
	});
	const blank = (unit: Unit) =>
		(unit.text !== undefined && unit.text.trim() === "") || unit.node.type === NODES.hard_break;
	for (const type of DELIMITED) {
		const has = (unit: Unit | undefined) => unit?.marks.some((mark) => mark.type === type);
		const drop = (unit: Unit) => {
			unit.marks = unit.marks.filter((mark) => mark.type !== type);
		};
		for (let at = 0; at < units.length; at++)
			if (has(units[at]) && !has(units[at - 1]) && blank(units[at]!)) drop(units[at]!);
		for (let at = units.length - 1; at >= 0; at--)
			if (has(units[at]) && !has(units[at + 1]) && blank(units[at]!)) drop(units[at]!);
	}
	return units;
}

/** `node`'s line written in `style`. */
function lineText(node: Node, place: Place, style: Style, definitions: Definitions): string {
	const units = unitsOf(node);
	const tagged = style === "tagged";
	let out = "";
	let open: { readonly mark: Mark; readonly closing: string }[] = [];
	const closeTo = (count: number) => {
		while (open.length > count) out += open.pop()!.closing;
	};
	units.forEach((unit, index) => {
		const code = unit.marks.find((mark) => mark.type === MARKS.code);
		const wanted = unit.marks.filter((mark) => mark.type !== MARKS.code && mark.type !== MARKS.soft_break);
		let kept = 0;
		while (kept < open.length && open[kept]!.mark.isInSet(wanted)) kept++;
		closeTo(kept);
		// The marks that go on longest are the outermost, so as few as can be are closed and opened again.
		const lasts = (mark: Mark) => {
			let end = index;
			while (end < units.length && mark.isInSet(units[end]!.marks)) end++;
			return end;
		};
		const opening = wanted
			.filter((mark) => !open.some((one) => one.mark.eq(mark)))
			.map((mark, rank) => ({ mark, rank, end: lasts(mark) }))
			.sort((a, b) => b.end - a.end || a.rank - b.rank);
		for (const { mark, end } of opening) {
			const written = around(mark, units.slice(index, end), tagged, style);
			out += written[0];
			open = [...open, { mark, closing: written[1] }];
		}
		const inLink = open.some(({ mark }) => mark.type === MARKS.link);
		const bare = open.some(
			({ mark, closing }) => mark.type === MARKS.link && closing === (mark.attrs.markup === "<" ? ">" : ""),
		);
		if (unit.text === undefined) out += atomText(unit.node, place, style, index === units.length - 1);
		else if (code !== undefined)
			out += place === "title" ? `<code>${entities(unit.text)}</code>` : codeText(unit.text, place);
		else if (
			unit.node.marks.some((mark) => mark.type === MARKS.soft_break) &&
			unit.text === " " &&
			place === "paragraph"
		)
			out += "\n";
		else if (bare) out += unit.text;
		else
			out += escaped(unit.text, {
				place,
				style,
				inLink,
				definitions,
				before: out.at(-1) ?? "",
				after: nextChar(units, index),
			});
	});
	closeTo(0);
	return place === "title" ? out : lineStarts(out, place);
}

/** The character written after unit `index`: code's backtick, `""` at the end or before a node of its own. */
function nextChar(units: readonly Unit[], index: number): string {
	const next = units[index + 1];
	if (next?.marks.some((mark) => mark.type === MARKS.code) === true) return "`";
	return next?.text?.[0] ?? "";
}

/** What `mark` writes before and after `units`, the ones it holds. */
function around(mark: Mark, units: readonly Unit[], tagged: boolean, style: Style): readonly [string, string] {
	const { attrs } = mark;
	switch (mark.type) {
		case MARKS.insertion:
			return ["{++", "++}"];
		case MARKS.deletion:
			return ["{--", "--}"];
		case MARKS.strong:
			return tagged ? ["<strong>", "</strong>"] : attrs.markup === "__" ? ["__", "__"] : ["**", "**"];
		case MARKS.em:
			return tagged ? ["<em>", "</em>"] : attrs.markup === "_" ? ["_", "_"] : ["*", "*"];
		case MARKS.strike:
			return tagged ? ["<del>", "</del>"] : ["~~", "~~"];
		case MARKS.highlight:
			if (attrs.color !== null) return [`<mark style="background: ${attrs.color}">`, "</mark>"];
			return tagged || attrs.markup !== "==" ? ["<mark>", "</mark>"] : ["==", "=="];
		case MARKS.color:
			return [`<span style="color: ${attrs.color}">`, "</span>"];
		case MARKS.underline:
			return ["<u>", "</u>"];
		case MARKS.superscript:
			return ["<sup>", "</sup>"];
		case MARKS.subscript:
			return ["<sub>", "</sub>"];
		case MARKS.keyboard:
			return ["<kbd>", "</kbd>"];
		case MARKS.small:
			return ["<small>", "</small>"];
		default:
			return linkText(mark, units, tagged, style);
	}
}

function linkText(mark: Mark, units: readonly Unit[], tagged: boolean, style: Style): readonly [string, string] {
	const { href, title, markup } = mark.attrs as Record<"href" | "title" | "markup", string>;
	const words = units.every(({ text, marks }) => text !== undefined && marks.length === 1)
		? units.map(({ text }) => text).join("")
		: undefined;
	if (words !== undefined && title === "" && !tagged && style === "plain") {
		if (markup === "<" && (href === words || href === `mailto:${words}`)) return ["<", ">"];
		// An address on its own is a link by itself.
		if ((markup === "bare" || markup === "") && isAddress(words) && addressOf(words) === href) return ["", ""];
	}
	if (tagged) return [`<a href="${attribute(href)}"${title === "" ? "" : ` title="${attribute(title)}"`}>`, "</a>"];
	if (markup.startsWith("[") && style === "plain") return ["[", `]${markup === "[" ? "" : markup}`];
	return ["[", `](${destination(href, title)})`];
}

/** Whether `words` alone are a link to a Markdown reader: a web address or a mail address, whole. */
export function isAddress(words: string): boolean {
	return (
		/^(?:https?:\/\/[^\s<>]*[^\s<>.,:;!?'"*_~()[\]]|www\.[\w-]+\.[^\s<>]*[^\s<>.,:;!?'"*_~()[\]])$/.test(words) ||
		/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(words)
	);
}

/** The address a link written as `words` alone goes to. */
export function addressOf(words: string): string {
	if (/^https?:/i.test(words)) return words;
	return words.includes("@") && !words.includes("/") ? `mailto:${words}` : `https://${words}`;
}

/** Code between backticks, more of them than any run in it. */
function codeText(code: string, place: Place): string {
	const runs = new Set((code.match(/`+/g) ?? []).map((run) => run.length));
	let count = 1;
	while (runs.has(count)) count++;
	const fence = "`".repeat(count);
	const pad = /^`|`$|^ [\s\S]*[^ ][\s\S]* $/.test(code) ? " " : "";
	const written = place === "cell" ? code.replaceAll("|", "\\|") : code;
	return fence + pad + written + pad + fence;
}

/** A node in a line, not text. `last`: nothing follows it. */
function atomText(node: Node, place: Place, style: Style, last: boolean): string {
	switch (node.type) {
		case NODES.hard_break: {
			const markup = String(node.attrs.markup);
			// Only a paragraph has a next line; at its end, a break is a tag.
			if (place !== "paragraph" || last || markup.startsWith("<")) return "<br>";
			return `${markup}\n`;
		}
		case NODES.math: {
			const tex = String(node.attrs.tex).replace(/\s*\n\s*/g, " ");
			const own = String(node.attrs.markup);
			// Beside a digit or another formula, a dollar closes nothing: TeX's parentheses do.
			const opening = own === "$" && style !== "plain" && /[\p{L}\p{N}]/u.test(tex) ? "\\(" : own;
			const closing = opening === "\\(" ? "\\)" : opening === "\\[" ? "\\]" : opening;
			return opening + (place === "cell" ? tex.replaceAll("|", "\\|") : tex) + closing;
		}
		case NODES.footnote_ref:
			return `[^${node.attrs.label}]`;
		case NODES.image:
			return picture(node, style);
		case NODES.date:
		case NODES.dropdown: {
			const { href, title } = chipTarget(node);
			const words = String(node.type === NODES.date ? node.attrs.label : node.attrs.value);
			const written = `[${bracketed(words.replace(/[\\*_`<&$~={]/g, "\\$&"))}](${destination(href, title)})`;
			return place === "cell" ? written.replaceAll("|", "\\|") : written;
		}
		default:
			return String(node.attrs.source ?? "");
	}
}

type Escaping = {
	readonly place: Place;
	readonly style: Style;
	readonly inLink: boolean;
	readonly definitions: Definitions;
	/** The characters written before and after. */
	readonly before: string;
	readonly after: string;
};

/**
 * Every character Markdown may read as more than itself inside a line. Never `]`: `\[x\]` is a formula, and an escaped
 * `[` leaves it nothing to close.
 */
const SPECIAL = /[\\`*_{}[<>~=$&|!:@+]/g;

/** `text` with its brackets as references: inside a link's text, where they would end it. */
const bracketed = (text: string) => text.replaceAll("[", "&#91;").replaceAll("]", "&#93;");

const WORD = /[\p{L}\p{N}]/u;

/** `text` so it reads as itself: only where a character could mean something, or (not `plain`) wherever it may. */
function escaped(text: string, escaping: Escaping): string {
	const { place, style, inLink, definitions, before, after } = escaping;
	// A backtick right before code would be one of its backticks, escaped or not.
	if (text.endsWith("`") && after === "`" && place !== "title")
		return `${escaped(text.slice(0, -1), { ...escaping, after: "&" })}&#96;`;
	const flat = text.replace(/\s*\n\s*/g, " ");
	if (place === "title") return entities(flat);
	if (style !== "plain") {
		// `www.` starts an address as `https:` does.
		const all = (text: string, special: RegExp) =>
			text.replace(special, "\\$&").replace(/(?<=www)\.(?=[\w-])/gi, "\\.");
		return inLink ? bracketed(all(flat, /[\\`*_{}<>~=$&|!:@+]/g)) : all(flat, SPECIAL);
	}
	let out = "";
	for (let at = 0; at < flat.length; at++) {
		const char = flat[at]!;
		const prev = flat[at - 1] ?? before;
		const next = flat[at + 1] ?? after;
		const special = means(char, prev, next, flat.slice(at), { place, inLink, definitions });
		out += !special ? char : inLink && (char === "[" || char === "]") ? bracketed(char) : `\\${char}`;
	}
	return out;
}

/** Whether `char`, between `prev` and `next` and starting `rest`, would read as Markdown. */
function means(
	char: string,
	prev: string,
	next: string,
	rest: string,
	{ place, inLink, definitions }: Pick<Escaping, "place" | "inLink" | "definitions">,
): boolean {
	switch (char) {
		case "\\":
			return next === "" || /[!-/:-@[-`{-~]/.test(next);
		case "`":
			return true;
		case "*":
			return !(isSpace(prev) && isSpace(next));
		case "_":
			return !(isSpace(prev) && isSpace(next)) && !(WORD.test(prev) && WORD.test(next));
		case "~":
			return next === "~" || prev === "~";
		case "=":
			return next === "=" || prev === "=";
		case "[":
			if (inLink || /^\[\^[^\s\]]+\]/.test(rest) || /^\[[^\]]*\][([]/.test(rest)) return true;
			return definitions.has(labelKey(/^\[([^\]]*)\]/.exec(rest)?.[1] ?? "\n"));
		case "]":
			return inLink;
		case "<":
			return /[A-Za-z/!?]/.test(next);
		case "&":
			return /^&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i.test(rest);
		case "$":
			return formulaAt(rest) !== undefined;
		case "{":
			return /^\{(?:\+\+|--|~~|>>|==)/.test(rest);
		case "|":
			return place === "cell";
		case ":":
			// What would be a web address by itself, where the text has no link.
			return /^:\/\/\S/.test(rest) && /[a-z]/i.test(prev);
		case ".":
			return /w/i.test(prev) && /^\.[\w-]+\./.test(rest);
		case "@":
			return /[\w.+-]/.test(prev) && /^@[\w-]+\.[\w-]/.test(rest);
		default:
			return false;
	}
}

const isSpace = (char: string) => char === "" || /\s/.test(char);

/** `text` as HTML writes it, with what Markdown would read in it as references too: a toggle's title holds both. */
function entities(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replace(/[\\`*_{}[\]~=$|]|:(?=\/\/)|(?<=\w)@(?=\w)|(?<=www)\./gi, (char) => `&#${char.charCodeAt(0)};`);
}

/** `text`'s lines so none starts a block of another kind: a list, a heading, a quote, a rule, a fence. */
function lineStarts(text: string, place: Place): string {
	if (place === "cell") return text.trim();
	if (place === "heading") {
		// A heading's closing `#`s don't show.
		return text.replace(/(^|\s)(#+\s*)$/, "$1\\$2").trimStart();
	}
	const lines = text.split("\n");
	return lines
		.map((line, index) => {
			const start = line.trimStart();
			// A line may only end in the two spaces of a break where another follows it.
			const own = index === lines.length - 1 || !/ {2,}$/.test(start) ? start : `${start.trimEnd()}  `;
			if (/^(#{1,6}(\s|$)|>|[-+*](\s|$)|~~~|\|)/.test(own)) return `\\${own}`;
			if (/^(?:(?:-\s*){3,}|(?:_\s*){3,}|(?:\*\s*){3,}|=+|-+)\s*$/.test(own)) return `\\${own}`;
			if (/^\$\$/.test(own) && index >= 0 && formulaAt(own) === undefined) return `\\${own}`;
			if (/^\[[^\]]+\]:/.test(own) || /^\[(?:toc|\[_?toc_?\])\]\s*$/i.test(own) || /^\[[ xX]\](\s|$)/.test(own))
				return `\\${own}`;
			return own.replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2");
		})
		.join("\n");
}
