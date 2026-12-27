// The little HTML a Markdown document may hold and the editor has a look for: formatting tags in a line (`<u>`,
// `<mark>`, a coloured `<span>`), and the wrappers Markdown has no syntax for (`<details>`, `<div align>`). Read as
// text, never handed to a browser: any other tag stays source, shown as written.

import type { Mark } from "prosemirror-model";
import { schema } from "./schema.ts";
import { unescaped } from "./text.ts";

/** A tag as written: `<name …>`, `</name>` or `<name … />`. */
export type Tag = {
	readonly name: string;
	readonly kind: "open" | "close" | "void";
	readonly attributes: ReadonlyMap<string, string>;
};

const TAG =
	/^<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>$/;
const ATTRIBUTE = /([A-Za-z_:][\w.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const VOID = new Set(["br", "img", "hr", "wbr", "input"]);

/** `raw` as the one tag it is, or `undefined`. */
export function tagOf(raw: string): Tag | undefined {
	const found = TAG.exec(raw);
	if (found === null) return undefined;
	const [, closing, written, list, slash] = found;
	const name = written!.toLowerCase();
	const attributes = new Map<string, string>();
	for (const [, key, double, single, bare] of list!.matchAll(ATTRIBUTE))
		attributes.set(key!.toLowerCase(), double ?? single ?? bare ?? "");
	return { name, kind: closing === "/" ? "close" : slash === "/" || VOID.has(name) ? "void" : "open", attributes };
}

/** A colour as a document may name one: a name, a hex code or a colour function of numbers. */
const COLOUR = /^(#[0-9a-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d\s.,%/]+\)|okl(?:ch|ab)\([\d\s.,%/-]+\))$/i;

/** Property `name` of a `style` attribute, when it is a colour. */
function styleColour(tag: Tag, ...names: readonly string[]): string | undefined {
	for (const declaration of (tag.attributes.get("style") ?? "").split(";")) {
		const colon = declaration.indexOf(":");
		const value = declaration.slice(colon + 1).trim();
		if (colon > 0 && names.includes(declaration.slice(0, colon).trim().toLowerCase()) && COLOUR.test(value))
			return value;
	}
	return undefined;
}

/** The mark a pair of tags stands for, `undefined` for tags shown as written. */
export function markOfTag(tag: Tag): Mark | undefined {
	const { marks } = schema;
	switch (tag.name) {
		case "u":
			return marks.underline.create();
		case "b":
		case "strong":
			return marks.strong.create({ markup: `<${tag.name}>` });
		case "i":
		case "em":
			return marks.em.create({ markup: `<${tag.name}>` });
		case "s":
		case "del":
		case "strike":
			return marks.strike.create();
		case "sup":
			return marks.superscript.create();
		case "sub":
			return marks.subscript.create();
		case "kbd":
			return marks.keyboard.create();
		case "small":
			return marks.small.create();
		case "code":
			return marks.code.create();
		case "a": {
			const href = tag.attributes.get("href");
			if (href === undefined) return undefined;
			return marks.link.create({
				href: unescaped(href),
				title: unescaped(tag.attributes.get("title") ?? ""),
				markup: "",
			});
		}
		case "mark":
			return marks.highlight.create({ color: styleColour(tag, "background", "background-color") ?? null });
		case "span": {
			const ink = styleColour(tag, "color");
			if (ink !== undefined) return marks.color.create({ color: ink });
			const paper = styleColour(tag, "background", "background-color");
			return paper === undefined ? undefined : marks.highlight.create({ color: paper });
		}
		case "font": {
			const color = tag.attributes.get("color") ?? "";
			return COLOUR.test(color) ? marks.color.create({ color }) : undefined;
		}
		default:
			return undefined;
	}
}

/** The `<details>` line and title a toggle's source starts with, and where the title stands in it. */
export function toggleOpening(
	raw: string,
): { readonly open: boolean; readonly title: string; readonly at: number } | undefined {
	// Between the two tags, a quote around them has its `>`.
	const found =
		/^(<details(\s+open(?:=(?:""|"open"|'open'|open))?)?\s*>[\s>]*<summary>)([\s\S]*?)<\/summary>\s*$/i.exec(raw);
	return found === null ? undefined : { open: found[2] !== undefined, title: found[3]!, at: found[1]!.length };
}

/** The alignment a wrapper's opening line gives what it holds, with its tag's name. */
export function alignOpening(
	raw: string,
): { readonly align: "center" | "right" | "justify"; readonly name: string } | undefined {
	const tag = tagOf(raw.trim());
	if (tag?.kind !== "open") return undefined;
	if (tag.name === "center") return { align: "center", name: "center" };
	if (tag.name !== "div" && tag.name !== "p") return undefined;
	const align = tag.attributes.get("align")?.toLowerCase();
	if (align !== "center" && align !== "right" && align !== "justify") return undefined;
	return tag.attributes.size === 1 ? { align, name: tag.name } : undefined;
}

/** Whether `raw` only closes `name`. */
export function closes(raw: string, name: string): boolean {
	const tag = tagOf(raw.trim());
	return tag?.kind === "close" && tag.name === name;
}

/** Whether `raw` starts by opening `name`, with whatever follows. */
export function opens(raw: string, name: string): boolean {
	return new RegExp(`^<${name}(?=[\\s>])`, "i").test(raw);
}
