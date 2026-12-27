// The chips a line of text may hold, written as links so any Markdown reader shows their words: a date
// (`[Dec 25, 2026](#date=2026-12-25)`) and a dropdown, its options in the link's title
// (`[In progress](#select "To do | In progress | Done")`).

import type { Node } from "prosemirror-model";
import { schema } from "./schema.ts";

const DATE = /^#date=(\d{4}-\d{2}-\d{2})$/;
const SELECT = "#select";

/** The chip a link to `href` with `title` showing `words` is, or `undefined`. */
export function chipOf(
	{ href, title }: { readonly href: string; readonly title: string },
	words: string,
): Node | undefined {
	const date = DATE.exec(href);
	if (date !== null) return schema.nodes.date.create({ iso: date[1], label: words });
	if (href !== SELECT) return undefined;
	const options = title
		.split("|")
		.map((option) => option.trim())
		.filter((option) => option !== "");
	return schema.nodes.dropdown.create({ value: words, options });
}

/** A chip's address and title. */
export function chipTarget(chip: Node): { readonly href: string; readonly title: string } {
	if (chip.type === schema.nodes.date) return { href: `#date=${chip.attrs.iso}`, title: "" };
	return { href: SELECT, title: (chip.attrs.options as readonly string[]).join(" | ") };
}
