// The sessions with an open request (a question, an approval) the signed-in person can answer, read as the Inbox does.

import { type RequestId, RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

const REVISION = ["revision"] as const;
const PAGE = 100;
const NONE: ReadonlySet<WorkspaceId> = new Set();

export type Asking = {
	readonly sessions: ReadonlySet<WorkspaceId>;
	/** Whether the requests were read. */
	readonly ready: boolean;
	readonly failed: boolean;
	readonly retry: () => void;
};

export function useAsking(): Asking {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const { overlap } = useAction(held);
	const [tries, setTries] = useState(0);
	const [read, setRead] = useState({ sessions: NONE, ready: false, failed: false });

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision or a retry reads again.
	useEffect(() => {
		if (held === undefined || !connected) return;
		let active = true;
		const load = async () => {
			const sessions = new Set<WorkspaceId>();
			let after: RequestId | undefined;
			do {
				const cursor = { limit: PAGE, ...(after === undefined ? {} : { after }) };
				const reply = await overlap((ctx) => held.plain.actionablePage(cursor, ctx));
				if (!active) return;
				// Keep what was known: a failed read is no answer that nobody asks.
				if (reply.kind !== "done") return setRead((was) => ({ ...was, failed: true }));
				for (const { conversation } of reply.value.rows) if (conversation) sessions.add(conversation.session);
				after = reply.value.next;
			} while (after !== undefined);
			setRead({ sessions, ready: true, failed: false });
		};
		queueMicrotask(() => {
			if (active) void load();
		});
		return () => {
			active = false;
		};
	}, [held, revision, connected, overlap, tries]);

	return { ...read, failed: read.failed || hold.kind === "failed", retry: () => setTries((n) => n + 1) };
}
