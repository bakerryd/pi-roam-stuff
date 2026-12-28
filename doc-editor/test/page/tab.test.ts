// A document's tab in a session: its menu renames it, for whoever may.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { Stand } from "./stand.ts";

let s: Stand;
before(async () => {
	s = await Stand.start("", { plugins: [TEST_MODEL_PROVIDER] });
	const { server, as } = s.page;
	const session: WorkspaceId = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const provider = await testModelProvider(server, { workspace: pi, by: as, script: [] }, ctx);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: as.person } as const;
		const input = { model, location: null };
		return (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Review", input, by }, ctx))
			.workspace;
	}, context);
	await s.show("Some words\n", session);
	await s.page.open(`/at/w/${session}/-/~thing/${s.document}?app=pi.coding.app`);
	await titled("Test");
});
after(() => s?.close());

const tab = () => `[data-pane-tab="thing:${s.document}"]`;
const FIELD = "[data-doc-rename] input";

/** Waits until the document's tab says `name`. */
const titled = (name: string) =>
	s.page.browser.wait(
		`document.querySelector(${JSON.stringify(`${tab()} [data-pane-title]`)})?.textContent === ${JSON.stringify(name)}`,
	);

/** Opens the tab's menu and picks Rename…, once it may be. */
async function rename(): Promise<void> {
	await s.rightClick(tab());
	await s.page.browser.wait(
		`document.querySelector("[data-doc-tab-rename]:not([data-disabled], [aria-disabled=true])") !== null`,
	);
	await s.click("[data-doc-tab-rename]");
	await s.page.browser.wait(`document.activeElement === document.querySelector(${JSON.stringify(FIELD)})`);
}

it("renames the document from its tab's menu", async () => {
	await rename();
	await s.key("Mod-a");
	await s.type("Travel plan");
	await s.key("Enter");
	await titled("Travel plan");
	await s.page.browser.wait(`document.querySelector("[data-doc-rename]") === null`);
	assert.equal(await s.markdown(), "Some words\n");
});

it("leaves the name as it was at Escape", async () => {
	await rename();
	await s.type("Not this");
	await s.key("Escape");
	await s.page.browser.wait(`document.querySelector("[data-doc-rename]") === null`);
	await titled("Travel plan");
});

it("offers it on documents only, and still closes tabs", async () => {
	const chat = `[data-pane-tab]:not(${tab()})`;
	const pane = await s.evaluate<string>(`document.querySelector(${JSON.stringify(chat)}).dataset.paneTab`);
	const menu = `[data-pane-menu="${pane}"]`;
	await s.rightClick(chat);
	await s.page.browser.wait(`document.querySelector(${JSON.stringify(menu)}) !== null`);
	const offered = `document.querySelector(${JSON.stringify(`${menu} [data-doc-tab-rename]`)}) !== null`;
	assert.equal(await s.evaluate(offered), false);
	await s.key("Escape");
	await s.page.browser.wait(`document.querySelector("[data-pane-menu]") === null`);
	await s.click(`${tab()} [data-pane-close]`);
	await s.page.browser.wait(`document.querySelector(${JSON.stringify(tab())}) === null`);
});
