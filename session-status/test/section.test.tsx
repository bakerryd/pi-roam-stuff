// The groups on page stand-ins: a plain link stands in for the sidebar's own row.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	RequestInbox,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/pi-roam/v1/testing/page";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { messages } from "../messages.ts";
import { StatusSection } from "../section.tsx";
import { UnseenSessions, WorkingSessions } from "../selections.ts";

const pi = ids.workspace("pi");
const [busy, blocked, done, old] = ["busy", "blocked", "done", "old"].map((name) => ids.workspace(name)) as [
	WorkspaceId,
	WorkspaceId,
	WorkspaceId,
	WorkspaceId,
];

// Not `web.tsx`: the registry it adds to is the coding plugin's, which stand-ins don't load.
const texts = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

const rows = defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(RailRowView, ({ row }: { row: RailRow }) => <a href="/">{row.name}</a>)]);
});

/** The person's Inbox: an open request from each of `sessions`. */
const inbox = (sessions: readonly WorkspaceId[]): StandIn => ({
	serve: (host) =>
		host.serve(
			RequestInbox,
			() => ({
				revision: constant("1"),
				count: async () => sessions.length,
				page: async () => ({ rows: [] }),
				// Cast: the section reads only the asking session.
				actionablePage: async () => ({ rows: sessions.map((session) => ({ conversation: { session } })) as never }),
			}),
			{ admit: () => constant(allow({})) },
		),
});
let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

const session = (workspace: WorkspaceId, attention: "none" | "working", answeredAt: number) => ({
	workspace,
	kind: SessionWorkspace.name,
	name: workspace,
	facts: { attention, summary: { run: attention === "working" ? "busy" : "idle", busy: 0, answeredAt, main: "1" } },
});

async function open(
	asking: readonly WorkspaceId[],
	working: readonly WorkspaceId[],
	finished: readonly WorkspaceId[] = [],
) {
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [
				{ name: "yren.session-status", facet: texts },
				{ name: "test.rows", facet: rows },
			],
			serve: [inbox(asking)],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					session(busy, "working", 0),
					session(blocked, "working", 0),
					session(done, "none", 5),
					session(old, "none", 5),
				],
			},
			selections: [
				{ selection: WorkingSessions, workspace: pi, rows: working },
				{ selection: UnseenSessions, workspace: pi, rows: finished },
			],
		},
		context,
	);
	// Cast: only the stand-in row takes the model, and reads nothing of it.
	page.render(<StatusSection model={{} as RailModel} root={pi} />);
	return page;
}

const shown = (group: string) =>
	[...document.querySelectorAll(`[data-session-status="${group}"] a`)].map((link) => link.textContent);

it("shows runs in Working, and only sessions with an open request in Waiting", async () => {
	const on = await open([blocked, old], [busy, blocked]);
	await waitFor(() => assert.deepEqual(shown("waiting"), [blocked, old]));
	assert.deepEqual(shown("working"), [busy]);
	on.screen.getByText("Working");
	on.screen.getByText("Waiting");
	assert.deepEqual(on.errors, []);
});

it("folds a group's sessions away and brings them back", async () => {
	const on = await open([], [busy]);
	await waitFor(() => assert.deepEqual(shown("working"), [busy]));
	const folder = on.screen.getByRole("button", { name: "Working" });
	folder.click();
	await waitFor(() => assert.deepEqual(shown("working"), []));
	folder.click();
	await waitFor(() => assert.deepEqual(shown("working"), [busy]));
});

it("keeps every group when nothing works or waits", async () => {
	const on = await open([], []);
	await waitFor(() => assert.equal(on.screen.getAllByText("None").length, 3));
	on.screen.getByText("Working");
	on.screen.getByText("Waiting");
});

it("shows a finished session in Done, unless it asks something", async () => {
	await open([old], [busy], [busy, done, old]);
	await waitFor(() => assert.deepEqual(shown("waiting"), [old]));
	assert.deepEqual(shown("done"), [done]);
});
