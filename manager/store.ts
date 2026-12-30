import {
	arr,
	bool,
	int,
	json,
	method,
	nul,
	obj,
	PersonId,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Exclusion, Lookup, Reading, ReviewResult } from "./contract.ts";
import { managerPlugin } from "./plugin.ts";

const Actor = { project: WorkspaceId, person: PersonId };
export const Binding = obj({
	...Actor,
	// null is a durable reservation. A lost make response must never cause a second make.
	session: union([SessionId, nul()]),
	revision: int({ min: 0 }),
	paused: bool(),
	excluded: arr(SessionId),
	last: str(),
	failures: int({ min: 0 }),
	retryAt: int({ min: 0 }),
});
export type Binding = Static<typeof Binding>;
export type Enabled = Binding & { session: SessionId };

export const Directory = managerPlugin.document("directory", {
	version: 1,
	schema: obj({ projects: arr(Binding) }),
	initial: () => ({ projects: [] }),
	persist: true,
	checkpointWhen: () => true,
});

const Source = { session: SessionId, conversation: ConversationKey };
const Cursor = obj({ ...Source, through: int({ min: 0 }), checked: str(), touched: int({ min: 0 }) });
export const Highlight = obj({ entry: int({ min: 1 }), label: str(), text: str() });
export type Highlight = Static<typeof Highlight>;
export const Note = obj({
	...Source,
	date: str(),
	through: int({ min: 1 }),
	messages: int({ min: 1 }),
	limited: bool(),
	highlights: arr(Highlight),
});
export type Note = Static<typeof Note>;
const Notebook = obj({ cursors: arr(Cursor), notes: arr(Note) });
export type Notebook = Static<typeof Notebook>;

// No transcript or summary in a followed member. A single row commit advances both memory and watermarks.
export const Notebooks = managerPlugin.table("notebooks", {
	version: 1,
	columns: { project: WorkspaceId, notebook: json(Notebook, { version: 1 }) },
	key: ["project"],
});

// Server-local singleton. The two remote adapters below it supply the person or worker from Pi admission.
export const Book = managerPlugin.local("book", {
	version: 1,
	params: {},
	members: {
		projects: arr(Binding),
		enable: method(obj(Actor), SessionId),
		pause: method(obj({ ...Actor, paused: bool() })),
		exclude: method(obj({ ...Actor, choice: Exclusion })),
		review: method(obj(Actor), ReviewResult),
		lookup: method(obj({ manager: SessionId, live: bool(), filter: Lookup }), Reading),
	},
});
