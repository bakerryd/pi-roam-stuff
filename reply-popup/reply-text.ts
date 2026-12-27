// A reply's texts: its chip's label, and what the agent reads of it.

import type { ReplySubject } from "./contract.ts";

/** The longest label: a chip shows far less, and the agent reads the whole reply in the mention's block. */
const LABEL_MAX = 120;

/** The first `max` characters of `text`, with "…" when cut; never half of a surrogate pair. */
export function cut(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

/** `reply` on one line, as its chip says it. */
export function labelOf(reply: string): string {
	return cut(reply.replace(/\s+/g, " ").trim(), LABEL_MAX);
}

/** `text` as a Markdown quote. */
function quoted(text: string): string {
	return text
		.split("\n")
		.map((line) => (line === "" ? ">" : `> ${line}`))
		.join("\n");
}

/** A reply sent as a message of its own: the words as a quote, then the reply. */
export function messageOf({ quote, reply }: ReplySubject): string {
	return `${quoted(quote)}\n\n${reply}`;
}

/** A reply's mention as the agent reads it; the reply first, so a cut takes the end of the quote. */
export function expansionOf({ quote, reply }: ReplySubject): string {
	return `The person's reply:\n${reply}\n\nIt is about these words of an earlier answer of yours:\n${quoted(quote)}`;
}
