// A reply to some words of an answer, as a mention type: the composer holds it as a chip, its draft, undo and sends
// handle it as any mention, and the worker gives the agent the words and the reply.

import { obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { replyPlugin } from "./plugin.ts";

/** The longest quote and the longest reply kept, in characters. */
export const TEXT_MAX = 8_000;

/** What a reply names: the answer's words it is about (plain text) and what the person says to them. */
export const ReplySubject = obj({ quote: str({ min: 1, max: TEXT_MAX }), reply: str({ min: 1, max: TEXT_MAX }) });

/** What a reply names (see `ReplySubject`). */
export type ReplySubject = Static<typeof ReplySubject>;

/** The mention type of replies. */
export const ReplyMention = defineMentionType(replyPlugin.id("reply"), ReplySubject);
