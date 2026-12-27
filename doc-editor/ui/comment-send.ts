// Sending comments to the agent of the session the document lives in (the document kind's own `send`): once the
// person's edits are the owner's, each comment names its stretch as the owner's text has it, and the server quotes that
// text itself. Refused because the owner named the text's characters anew meanwhile (`textMoved`), they are placed
// again and sent once more.

import { type Context, isChordError, thingsMessages } from "@earendil-works/pi-roam/v1";
import type { DocumentComment, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { type Access, messageOf } from "@earendil-works/pi-roam/v1/web";
import type { OpenText } from "../live-text.ts";
import type { DraftComment, DraftComments } from "./comment-drafts.ts";

type Session = OpenText["session"];

/** A document's Read, with which comments are sent. */
export type Reading = Access<typeof DocumentKind.contract, "read">;

/**
 * What to keep of `comment`'s anchor by the owner's text: the anchor named anew, `null` once every character of it is
 * deleted there, `undefined` while that can't be told.
 */
export function settledAnchor(session: Session, comment: DraftComment): DraftComment["anchor"] | undefined {
	if (comment.anchor === null) return null;
	const range = session.committedRangeOf(comment.anchor);
	if (range.kind === "range") return range.anchor;
	return range.kind === "deleted" ? null : undefined;
}

/** Sends `drafts` through `read`, the anchors as `current` holds them once the edits are the owner's. */
export async function sendComments(
	read: Reading,
	session: Session,
	drafts: DraftComments,
	current: () => DraftComments | null,
	ctx: Context,
): Promise<null> {
	await session.flush();
	const placed = (): DocumentComment[] => {
		const now = current();
		return (now?.requestId === drafts.requestId ? now : drafts).comments.map((comment) => {
			const anchor = settledAnchor(session, comment) ?? comment.anchor;
			return anchor === null ? { text: comment.text } : { anchor, text: comment.text };
		});
	};
	const first = placed();
	try {
		return await read.send({ comments: first, requestId: drafts.requestId }, ctx);
	} catch (error) {
		if (!isTextMoved(error)) throw error;
		const again = placed();
		if (again.every((comment, index) => comment.anchor === first[index]!.anchor)) throw error;
		return read.send({ comments: again, requestId: drafts.requestId }, ctx);
	}
}

function isTextMoved(error: unknown): boolean {
	if (!isChordError(error) || error.code !== "invalid") return false;
	const message = messageOf(error);
	return message?.namespace === thingsMessages.namespace && message.key === "textMoved";
}
