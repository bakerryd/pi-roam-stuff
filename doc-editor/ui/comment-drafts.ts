// A person's comments on a document not sent yet, kept on their device per document: each its stretch of the live text
// (an anchor: its characters' ids, so it moves with the edits around it and inside it; `null` once every character of
// it was deleted, for good), the words it is on, and what it says. They go together to the session's agent, under one
// request id made anew whenever they change, so a send tried again after a lost answer is placed once; while one is
// out they don't change.

import { arr, bool, nullable, obj, type Static, str, TextAnchor, uuidv7 } from "@earendil-works/pi-roam/v1";
import { COMMENT_MAX, COMMENTS_MAX, QUOTE_MAX } from "@earendil-works/pi-roam/v1/markdown-documents";
import { docEditorWeb } from "../web-plugin.ts";

const DraftComment = obj({
	anchor: nullable(TextAnchor),
	/** The words it is on: what finds its text again where the anchor can't, and what a deleted one still shows. */
	selected: str({ max: QUOTE_MAX }),
	text: str({ min: 1, max: COMMENT_MAX }),
});

/** A comment not sent yet (see the file's head). */
export type DraftComment = Static<typeof DraftComment>;

const DraftComments = obj({
	requestId: str({ min: 1, max: 160 }),
	sending: bool(),
	comments: arr(DraftComment, { min: 1, max: COMMENTS_MAX }),
});

/** A document's comments not sent yet. */
export type DraftComments = Static<typeof DraftComments>;

/** Each document's comments not sent yet, by its id (`null`: none): the person's own words, given up last. */
export const CommentDrafts = docEditorWeb.pageSlot<DraftComments | null>("comments", {
	initial: null,
	stored: { version: 1, schema: nullable(DraftComments), evict: "last" },
});

/** `comments` as drafts of a send of their own; `null` for none. */
export function draftsOf(comments: readonly DraftComment[]): DraftComments | null {
	return comments.length === 0 ? null : { requestId: uuidv7(), sending: false, comments: [...comments] };
}

/** `words` cut to what a draft keeps, never between a surrogate pair's halves. */
export function keptWords(words: string): string {
	if (words.length <= QUOTE_MAX) return words;
	const code = words.charCodeAt(QUOTE_MAX);
	return words.slice(0, code >= 0xdc00 && code <= 0xdfff ? QUOTE_MAX - 1 : QUOTE_MAX);
}
