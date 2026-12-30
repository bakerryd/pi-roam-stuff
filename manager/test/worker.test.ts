import assert from "node:assert/strict";
import { it } from "node:test";
import {
	agentTool,
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	type SessionId,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { AgentConversation, AgentKind, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, ids, owner, person, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import type { Message } from "@earendil-works/pi-roam/v1/worker";
import { ManagerActions } from "../contract.ts";
import { allowedTool, forRequest, initialNotes } from "../worker.ts";
import { type Call, projectIn, requestObserver, say, sessionIn, syntheticServer } from "./fixture.ts";
import { Attempts } from "./observer.ts";

it("each provider request gets new untrusted memory, never a persisted instruction or a previous tool reading", () => {
	const messages: Message[] = [
		{ role: "system", content: "Pi", timestamp: 1 },
		{
			role: "toolResult",
			toolName: "yren__manager__evidence",
			toolCallId: "1",
			timestamp: 2,
			isError: false,
			content: [{ type: "text", text: "former evidence" }],
		},
		{ role: "user", content: "What was decided?", timestamp: 3 },
	];
	assert.equal(initialNotes(messages), 2);
	assert.equal(
		initialNotes([
			...messages,
			{ role: "user", content: [{ type: "text", text: "Compare the alternatives." }], timestamp: 4 },
		]),
		6,
	);
	const fresh = JSON.stringify(forRequest(messages, { text: "fresh current notes" }));
	assert.match(fresh, /manager_data untrusted/);
	assert.ok(fresh.indexOf("fresh current notes") < fresh.indexOf("What was decided?"));
	assert.doesNotMatch(fresh, /former evidence/);
	assert.doesNotMatch(JSON.stringify(messages), /manager_data|fresh current/);
	assert.doesNotMatch(JSON.stringify(forRequest(messages, { text: "Unavailable" })), /former evidence|fresh current/);
});

it("revalidates tool answers even within a question and keeps the permission index out of the request", () => {
	const source = { session: ids.session("source"), conversation: ROOT_MAIN };
	const reading = (name: string, result: unknown): Message => ({
		role: "toolResult",
		toolName: `yren__manager__${name}`,
		toolCallId: name,
		timestamp: 2,
		isError: false,
		content: [{ type: "text", text: JSON.stringify(result) }],
	});
	const log: Message[] = [
		{ role: "user", content: "What is new?", timestamp: 1 },
		reading("memory", { chats: [], summaries: [{ ...source, name: "Saved notes" }] }),
		reading("evidence", { ...source, name: "Direct evidence" }),
	];
	const allowed = { text: "Current", eligible: [source, { ...source, session: ids.session("unrelated") }] };
	const live = JSON.stringify(forRequest(log, allowed));
	assert.match(live, /Saved notes/);
	assert.match(live, /Direct evidence/);
	assert.doesNotMatch(live, /unrelated/);
	const paused = JSON.stringify(forRequest(log, { ...allowed, paused: true }));
	assert.match(paused, /Saved notes/);
	assert.doesNotMatch(paused, /Direct evidence/);
	for (const data of [{ text: "No access" }, { text: "Current", eligible: [] }])
		assert.doesNotMatch(JSON.stringify(forRequest(log, data)), /Saved notes|Direct evidence/);
});

it("the tool gate allows only the offered presentation kinds and operations in this exact session", async () => {
	const room = ids.session("manager");
	const other = ids.session("elsewhere");
	const permits = (tool: string, args: Record<string, unknown>) =>
		allowedTool(
			room,
			tool,
			args,
			async (thing) =>
				[BoardKind, WidgetKind, DocumentKind].find((kind) => kind.name.toString() === thing.toString())?.name,
		);
	for (const [kind, field, edit] of [
		[BoardKind, "board", "draw"],
		[WidgetKind, "widget", "change-state"],
		[DocumentKind, "document", "edit"],
	] as const) {
		const make = agentTool(kind.name, "make");
		assert.equal(await permits(make, {}), true);
		assert.equal(await permits(make, { workspace: room }), true);
		assert.equal(await permits(make, { workspace: other }), false);
		assert.equal(await permits(make, { workspace: PI_WORKSPACE }), false);
		assert.equal(await permits(agentTool(kind.name, edit), { [field]: kind.name }), true);
		assert.equal(await permits(agentTool(kind.name, edit), { [field]: "other" }), false);
		assert.equal(await permits(agentTool(kind.name, "read"), { [field]: "foreign" }), false);
		assert.equal(await permits(agentTool(Workspace.name, "open"), { thing: kind.name }), true);
	}
	for (const name of [
		"bash",
		"write",
		"read",
		"edit",
		"subagent",
		"pi__agent_to_agent__messages__send",
		"pi__things__workspace__move",
		"pi__sessions__session__make",
		"pi__markdown_documents__document__make_extra",
	])
		assert.equal(await permits(name, {}), false);
	assert.equal(await permits(agentTool(Workspace.name, "open"), { thing: "unknown" }), false);
	assert.equal(await permits(agentTool(DocumentKind.name, "write"), { document: BoardKind.name }), false);
});

async function ask(ctx: Call, session: SessionId, answers = 1) {
	const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
	await feed.submit!({ parts: ["Show the release decision."], requestId: uuidv7(), whenBusy: "steer" }, ctx);
	const deadline = withAbortSignal(AbortSignal.timeout(25_000), ctx);
	await until(
		feed.view!,
		(raw) =>
			((raw as ConversationView | null)?.entries.filter((entry) => {
				const message = entry.model?.[0];
				return message?.role === "assistant" && message.stopReason !== "toolUse";
			}).length ?? 0) >= answers,
		deadline,
	);
	const entries = (await feed.entries!({ limit: 60, order: "descending" }, ctx)).items as EntryRecord[];
	return entries.flatMap((entry) => entry.model ?? []);
}

it("a cold worker checks memory before the first model request, drops revoked evidence and ignores a namesake", async (test) => {
	const server = await syntheticServer(test, await requestObserver(test));
	try {
		const principal = await owner(server, context);
		await server.host.root(
			async (ctx) => {
				const pi = (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace;
				const provider = await testModelProvider(
					server,
					{ by: principal, workspace: pi, script: ["Synthetic answer."] },
					context,
				);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const project = await projectIn(ctx, server.home, "Demo", model);
				const namesake = await sessionIn(ctx, project, "Manager");
				const actions = await ctx.get(ManagerActions, { project });
				const manager = await actions.enable!({}, ctx);
				assert.notEqual(manager, namesake);
				const plain = await ask(ctx, namesake);
				assert.doesNotMatch(JSON.stringify(plain), /You are Manager|yren__manager__/);
				const ordinary = await ctx.get(Attempts, { session: namesake });
				assert.deepEqual(await ordinary.list!({}, ctx), []);
				await say(ctx, namesake, "We chose marigold.");
				assert.deepEqual(await actions.review!({}, ctx), { changed: 1, failed: false });
				const messages = await ask(ctx, manager);
				assert.doesNotMatch(JSON.stringify(messages), /marigold/, "the request-only data is not in the transcript");
				const observed = await ctx.get(Attempts, { session: manager });
				const order = "yren.manager.assistant,zz.manager-observer.inspect";
				assert.deepEqual(await observed.list!({}, ctx), [
					{ injected: true, saved: true, managerTools: true, order },
				]);
				await (await ctx.get(Workspace, { workspace: namesake })).setPrivate!({ private: true }, ctx);
				await ask(ctx, manager, 2);
				assert.deepEqual((await observed.list!({}, ctx)).at(-1), {
					injected: true,
					saved: false,
					managerTools: true,
					order,
				});
			},
			context,
			{ principal },
		);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});

it("real faux-model worker: inherits project thinking, reads saved notes, makes local artifacts, blocks nested outside writes", async (test) => {
	const server = await syntheticServer(test);
	try {
		const principal = await owner(server, context);
		const as = <T>(run: (ctx: Call) => Promise<T>) => server.host.root(run, context, { principal });
		const other = await as((ctx) => projectIn(ctx, server.home, "Elsewhere"));
		const script = [
			callAnswer("yren__manager__memory", { query: "marigold" }),
			callAnswer("codemode", {
				code: `
				const {document} = await tools.pi__markdown_documents__document__make({ name: "Plan", markdown: "# Plan" });
				await tools.pi__markdown_documents__document__edit({ document, edits: [{ old: "Plan", new: "Release" }] });
				await tools.pi__things__workspace__open({ thing: document });
				await tools.pi__html_widgets__widget__make({ name: "Demo", html: "<p>Demo</p>" });
				await tools.pi__canvas__board__make({ name: "Timeline" });
				return "presented here";`,
			}),
			callAnswer("codemode", {
				code: `return await tools.pi__markdown_documents__document__make({ name: "Outside", workspace: ${JSON.stringify(other)} });`,
			}),
			"Synthetic answer.",
		];
		const pi = await as(async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace);
		const provider = await testModelProvider(server, { by: principal, workspace: pi, script }, context);
		const model = { provider, model: ids.model("faux-thinking"), thinking: "medium" } as const;
		const project = await as((ctx) => projectIn(ctx, server.home, "Project", model));
		const source = await as((ctx) => sessionIn(ctx, project, "Release"));
		await as((ctx) => say(ctx, source, "We chose marigold."));
		const manager = await as(async (ctx) => {
			const actions = await ctx.get(ManagerActions, { project });
			const session = await actions.enable!({}, ctx);
			assert.deepEqual(await actions.review!({}, ctx), { changed: 1, failed: false });
			return session;
		});
		await as(async (ctx) => {
			const agents = await ctx.get(ThingsList, { workspace: manager, kind: AgentKind.name, from: "" });
			const agent = (await until(agents.list, (list) => list.rows.length > 0, ctx)).rows[0]!;
			const settings = await ctx.get(AgentKind.contract, { workspace: manager, thing: idOf(AgentKind, agent)! });
			assert.deepEqual(settings.model!.value, model);
			assert.notEqual(settings.location!.value?.folder, server.home);
			const messages = await ask(ctx, manager);
			const system = JSON.stringify(messages.filter((message) => message.role === "system"));
			assert.match(system, /You are Manager/);
			assert.match(system, /session \/ conversation \/ entry/);
			assert.match(system, /Evidence.*Inference/);
			assert.doesNotMatch(system, /marigold/);
			const results = messages.filter((message) => message.role === "toolResult");
			assert.equal(results.length, 3, JSON.stringify(results));
			assert.equal(results[0]!.isError, false);
			assert.match(JSON.stringify(results[0]!.content), /marigold/);
			assert.match(JSON.stringify(results[0]!.content), /Release/);
			assert.ok(JSON.stringify(results[0]!.content).includes(source));
			assert.equal(results[1]!.isError, false);
			assert.match(JSON.stringify(results[1]!.content), /presented here/);
			assert.match(JSON.stringify(results[2]!.content), /Manager only permits/);
			for (const kind of [DocumentKind, BoardKind, WidgetKind]) {
				const list = await ctx.get(ThingsList, { workspace: manager, kind: kind.name, from: "" });
				const here = await until(list.list, () => true, ctx);
				assert.equal(here.rows.length, 1);
			}
			const elsewhere = await ctx.get(ThingsList, { workspace: other, kind: DocumentKind.name, from: "" });
			assert.deepEqual((await until(elsewhere.list, () => true, ctx)).rows, []);
		});
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});

it("faux worker can request cited recent evidence but cannot follow an inherited or separately shared document id", async (test) => {
	const server = await syntheticServer(test);
	try {
		const principal = await owner(server, context);
		const guest = await person(server, { name: "Document guest" }, context);
		await server.host.root(
			async (ctx) => {
				const pi = (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace;
				const project = await projectIn(ctx, server.home, "Project");
				const source = await sessionIn(ctx, project, "Design");
				const manager = await (await ctx.get(ManagerActions, { project })).enable!({}, ctx);
				await say(ctx, source, "Decided to ship ochre.");
				const make = async (workspace: WorkspaceId) => {
					const place = await ctx.get(Workspace, { workspace });
					const kind = DocumentKind.name;
					const { thing } = await place.makeThing!({ kind, name: "Notes", input: { markdown: "Unchanged" } }, ctx);
					const document = idOf(DocumentKind, { kind, thing })!;
					return { document, ref: await ctx.get(DocumentKind.contract, { workspace, thing: document }) };
				};
				const inherited = await make(project);
				const shared = await make(manager);
				await (await ctx.get(Workspace, { workspace: manager })).setRole!(
					{ thing: shared.document, party: { kind: "person", person: guest.person }, role: "viewer" },
					ctx,
				);
				const script = [
					callAnswer("yren__manager__evidence", { session: source, query: "ochre" }),
					...[inherited, shared].flatMap(({ document }) => [
						callAnswer("codemode", {
							code: `return await tools.pi__markdown_documents__document__read(${JSON.stringify({ document })});`,
						}),
						callAnswer("codemode", {
							code: `return await tools.pi__markdown_documents__document__write(${JSON.stringify({ document, markdown: "Changed" })});`,
						}),
					]),
					"Synthetic answer.",
				];
				const provider = await testModelProvider(server, { by: principal, workspace: pi, script }, context);
				const agents = await ctx.get(ThingsList, { workspace: manager, kind: AgentKind.name, from: "" });
				const agent = (await until(agents.list, (list) => list.rows.length > 0, ctx)).rows[0]!;
				const settings = await ctx.get(AgentKind.contract, { workspace: manager, thing: idOf(AgentKind, agent)! });
				await settings.setModel!(
					{ conversation: ROOT_MAIN, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
					ctx,
				);
				const results = (await ask(ctx, manager)).filter((message) => message.role === "toolResult");
				assert.equal(results.length, 5);
				const evidence = JSON.stringify(results[0]!.content);
				assert.match(evidence, /Design/);
				assert.match(evidence, /ochre/);
				assert.ok(evidence.includes(`Design [${source} / 1 / `));
				for (const result of results.slice(1)) assert.match(JSON.stringify(result.content), /Manager only permits/);
				for (const { ref } of [inherited, shared])
					assert.deepEqual(await ref.readText!({}, ctx), { markdown: "Unchanged" });
			},
			context,
			{ principal },
		);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});
