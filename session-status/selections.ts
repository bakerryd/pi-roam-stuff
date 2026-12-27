// The lists of sessions, kept live by the server and named by the page.

import { anyOf, attention, type EpochMs, marked, type SelectionRow, unread } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { statusPlugin } from "./plugin.ts";

/** `ReadAt` where the person never opened the session. */
const NEVER = 0 as EpochMs;

/** The sessions with a run going on. */
export const WorkingSessions = statusPlugin.selection("working-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: attention("working"),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/**
 * The sessions with an answer the person has not seen, and those they never opened (`unread` alone leaves these out).
 * Conditions nest one level only, so `isDone` does the rest on the page.
 */
export const UnseenSessions = statusPlugin.selection("unseen-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(unread(ReadAt, SessionSummary.field("answeredAt")), marked(ReadAt, NEVER)),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Whether an unseen session finished: no run going on or failed, and an answer given. */
export function isDone({ attention, summary }: Pick<SelectionRow, "attention" | "summary">): boolean {
	const answered = summary?.answeredAt;
	return attention === "none" && typeof answered === "number" && answered > 0;
}
