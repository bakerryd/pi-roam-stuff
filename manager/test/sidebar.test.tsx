import assert from "node:assert/strict";
import { it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, targetPath } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { ManagerActions, ManagerCard, type Panel } from "../contract.ts";
import managerWeb, { activeProject, focusManager, ProjectManager } from "../web.tsx";

const pi = ids.workspace("pi");
const project = ids.workspace("blue");
const session = ids.session("bound");
const sibling = ids.session("release");
const person = ids.person("alex");
const home = { kind: Pi.name, workspace: pi, name: "Root", present: true, opensWith: null };
const blue = { ...home, kind: Project.name, workspace: project, name: "Blue" };
const release = { ...home, kind: SessionWorkspace.name, workspace: sibling, name: "Release" };
const ready = { kind: "ready", session, paused: false, last: "", failed: false } as const;

it("the project menu only focuses a visible Coding project, and a sibling selects its parent", async () => {
	const row: RailRow = {
		kind: "workspace",
		workspace: project,
		workspaceKind: Project.name,
		name: "Blue",
		path: [pi, project],
		presence: { kind: "present", attention: "none", touchedAt: ids.epochMs(0), summary: null, marks: {} },
		access: undefined,
	};
	const opened: unknown[] = [];
	const links = {
		open: (target: unknown) => {
			opened.push(target);
		},
	};
	assert.ok(focusManager.appliesTo!(row));
	await focusManager.run(row, context, links);
	await focusManager.run({ ...row, workspaceKind: SessionWorkspace.name }, context, links);
	await focusManager.run({ ...row, presence: { kind: "inert" } }, context, links);
	assert.deepEqual(opened, [{ kind: "workspace", workspace: project }]);
	assert.equal(activeProject([home]), undefined);
	assert.equal(activeProject([home, release]), undefined);
	assert.equal(activeProject([home, { ...blue, present: false }, release]), undefined);
	assert.equal(activeProject([home, blue, release]), blue);
});

function controls(edit: boolean, initial: Panel) {
	const panel = standInValue<Panel>(initial);
	const changes: string[] = [];
	const serve: StandIn["serve"] = (host) => {
		host.serve(ManagerCard, (_, _principal, _admission, self) => ({ panel: panel.watch(self) }), {
			admit: () => constant(allow({ session })),
		});
		host.serve(
			ManagerActions,
			({ project: id }) => ({
				async enable() {
					assert.equal(id, project);
					changes.push("enable");
					panel.set(ready);
					return session;
				},
				async open() {
					changes.push("open");
					return session;
				},
				async setPaused({ paused }) {
					changes.push(paused ? "pause" : "resume");
					panel.set({ ...ready, paused });
					return null;
				},
				async setExcluded(choice) {
					assert.equal(choice.session, sibling);
					changes.push(choice.excluded ? "exclude" : "include");
					panel.set({ ...ready, excluded: choice.excluded });
					return null;
				},
				async review() {
					changes.push("review");
					return { changed: 2, failed: false };
				},
			}),
			{ admit: () => constant(allow({ person, granted: edit ? ["manage" as const] : [] })) },
		);
	};
	return { serve, panel, changes };
}

function Page() {
	return <PageView current page={usePageView()} />;
}

async function opened(fixture: StandIn, root = false) {
	return pageStandIns(
		{
			as: { person, name: "Alex" },
			tree: {
				...home,
				children: [{ ...blue, children: [{ ...release }, { ...release, workspace: session, name: "Team" }] }],
			},
			workspaceKinds: [Project, SessionWorkspace],
			serve: [fixture],
			facets: [{ name: "yren.manager", facet: managerWeb }],
			builtIns: ["things", "chrome", "preferences", "layout", "coding", "transcript", "mentions"],
			address: targetPath(
				root ? [pi] : [pi, project],
				{ kind: "workspace", workspace: root ? pi : project },
				{ kind: "app", app: CodingApp },
			),
		},
		context,
	);
}

it("the shipped project menu focuses Blue without global pinning or implicit setup", async () => {
	const fixture = controls(true, ready);
	const page = await opened(fixture, true);
	try {
		page.render(<Page />);
		const actions = await page.screen.findByRole("button", { name: "Actions for Blue" });
		assert.ok(page.screen.queryByRole("button", { name: "Open Manager" }) === null);
		await page.user.click(actions);
		await page.user.click(await page.screen.findByText("Manager controls"));
		await page.screen.findByRole("button", { name: "Open Manager" });
		assert.match(page.history.url, /blue/);
		assert.deepEqual(fixture.changes, []);
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("the real Coding rail shows this project's fixed first entry, and opt-in navigates once", async () => {
	const fixture = controls(true, { kind: "off" });
	const page = await opened(fixture);
	try {
		page.render(<Page />);
		const button = await page.screen.findByRole("button", { name: "Enable Manager" });
		assert.equal(
			document.querySelector("[data-coding-browse]")?.firstElementChild?.getAttribute("data-coding-section"),
			"yren.manager.project",
		);
		assert.ok(button.closest('[aria-label="Blue · Manager"]'));
		assert.deepEqual(fixture.changes, []);
		await page.user.click(button);
		await waitFor(() => assert.match(page.history.url, /bound/));
		const open = await page.screen.findByRole("button", { name: "Open Manager" });
		assert.ok(open.closest('[aria-label="Blue · Manager"]'));
		assert.deepEqual(fixture.changes, ["enable"]);
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("review, exclude, pause and resume update live; Open always resolves the stable session", async () => {
	const fixture = controls(true, { ...ready, excluded: false });
	const page = await opened(fixture);
	try {
		page.render(<ProjectManager project={project} name="Blue" current={sibling} />);
		const click = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
		await click("Review settings");
		await click("Review now");
		await page.screen.findByText("Chats summarized: 2");
		await click("Exclude this chat");
		await click("Include this chat");
		await click("Pause reviews");
		await page.screen.findByText("Reviews paused");
		assert.ok(page.screen.queryByRole("button", { name: "Review now" }) === null);
		await click("Resume reviews");
		await click("Open Manager");
		await waitFor(() => assert.match(page.history.url, /bound/));
		assert.deepEqual(fixture.changes, ["review", "exclude", "include", "pause", "resume", "open"]);
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

it("a viewer gets Open only, disappearing on loss of access", async () => {
	const fixture = controls(false, ready);
	const page = await opened(fixture);
	try {
		page.render(<ProjectManager project={project} name="Blue" current={project} />);
		await page.screen.findByRole("button", { name: "Open Manager" });
		assert.equal(page.screen.getAllByRole("button").length, 1);
		fixture.panel.set({ kind: "unavailable" });
		await waitFor(() => assert.ok(page.screen.queryByRole("button") === null));
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});
