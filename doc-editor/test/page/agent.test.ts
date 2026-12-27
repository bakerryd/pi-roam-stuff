// A document in a session, its agent on a stand-in model: comments reach the agent as the person's message, and the
// agent's edits show where it made them.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { Stand } from "./stand.ts";

let s: Stand;
let session: WorkspaceId;
before(async () => {
	s = await Stand.start("", { plugins: [TEST_MODEL_PROVIDER] });
	const { server, as } = s.page;
	session = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const provider = await testModelProvider(
			server,
			{ workspace: pi, by: as, script: ["Noted, Sunday the 27th."] },
			ctx,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: as.person } as const;
		return (
			await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: pi, name: "Review", input: { model, location: null }, by },
				ctx,
			)
		).workspace;
	}, context);
});
after(() => s?.close());

it("shows the agent's caret where it edits, by its session's name", async () => {
	await s.show("One line\n\nAnother line\n", session);
	const agent = await s.reached({ kind: "worker", session: sessionOf(session) });
	await agent.edit({ edits: [{ old: "Another", new: "Some other" }] }, context);
	await s.page.browser.wait(`document.querySelector(".doc-caret-name")?.textContent === "Review"`);
	assert.equal(
		await s.evaluate(`document.querySelector(".doc-caret").closest("p").textContent.includes("other")`),
		true,
	);
});

it("sends comments and reactions to the agent, with the words they are on", async () => {
	await s.show("The meeting is on **Sunday** evening.\n\nBring the draft.\n", session);
	await s.select("Sunday");
	await s.click(`[data-doc-tool="comment"]`);
	await s.page.browser.wait(`document.activeElement?.hasAttribute("data-doc-comment-text") === true`);
	await s.type("Which Sunday?");
	await s.key("Enter");
	await s.select("draft");
	await s.click(`[data-doc-tool="react"]`);
	await s.click("[data-doc-panel=react] button");
	await s.page.browser.wait(`document.querySelector("[data-doc-comments-chip]")?.dataset.docCommentsChip === "2"`);
	await s.click("[data-doc-comments-send]");
	await s.page.browser.wait(`document.querySelector("[data-doc-comments-sent]") !== null`);
	await s.page.browser.wait(`document.querySelector(".doc-commented") === null`);
	// The conversation has them, with their words, and the agent's answer.
	await s.page.open(`/at/w/${session}`);
	for (const words of ["Sunday", "Which Sunday?", "draft", "👍", "Noted, Sunday the 27th."])
		await s.page.browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);
});
