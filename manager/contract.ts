import {
	arr,
	bool,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { managerPlugin } from "./plugin.ts";

export const Panel = union([
	obj({ kind: oneOf("off", "unavailable") }),
	obj({
		kind: lit("ready"),
		session: SessionId,
		paused: bool(),
		last: str(),
		failed: bool(),
		// Only for the readable, shared sibling the person is looking at.
		excluded: opt(bool()),
	}),
]);
export type Panel = Static<typeof Panel>;

// A new binding rebuilds the read object, not a concurrent Enable call.
export const ManagerCard = managerPlugin.remote("card", {
	version: 1,
	params: { project: WorkspaceId, current: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({ session: union([SessionId, nul()]) }),
	state: { panel: whileFollowed(Panel) },
});

export const Exclusion = obj({ session: SessionId, excluded: bool() });
export const ReviewResult = obj({ changed: int({ min: 0 }), failed: bool() });
export type ReviewResult = Static<typeof ReviewResult>;

export const ManagerActions = managerPlugin.remote("actions", {
	version: 1,
	params: { project: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: {
		enable: method(obj({}), SessionId),
		open: method(obj({}), SessionId),
		setPaused: method(obj({ paused: bool() })),
		setExcluded: method(Exclusion),
		review: method(obj({}), ReviewResult),
	},
	ticks: { manage: { gives: ["enable", "setPaused", "setExcluded", "review"] } },
});

export const MAX_SUMMARIES = 6;
export const Lookup = obj({
	query: opt(str({ min: 1, max: 120 })),
	session: opt(SessionId),
	limit: opt(int({ min: 1, max: MAX_SUMMARIES })),
});
export type Lookup = Static<typeof Lookup>;
export const EvidenceQuery = obj({ query: str({ min: 1, max: 120 }), session: SessionId });

// Only text goes to the model. The worker checks any earlier tool results against the fresh memory scope.
export const Reading = obj({
	text: str(),
	eligible: opt(arr(obj({ session: SessionId, conversation: ConversationKey }))),
	paused: opt(bool()),
});
export type Reading = Static<typeof Reading>;

// No project, caller, destination or write capability is supplied by the model.
export const Assistant = managerPlugin.remote("assistant", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { bound: bool() },
	methods: {
		memory: method(Lookup, Reading),
		evidence: method(EvidenceQuery, Reading),
	},
});
