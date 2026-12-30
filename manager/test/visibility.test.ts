import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person } from "@earendil-works/pi-roam/v1/testing";
import { Assistant, ManagerActions } from "../contract.ts";
import { localDate } from "../review.ts";
import { type Call, projectIn, say, sessionIn, syntheticServer } from "./fixture.ts";

it("review and recall recheck project, people, grants, visibility, exclusions and current manager audience", async (test) => {
	let server = await syntheticServer(test);
	try {
		const as = <T>(principal: PiRoamPrincipal, run: (ctx: Call) => Promise<T>) =>
			server.host.root(run, context, { principal });
		const admin = await owner(server, context);
		const project = await as(admin, (ctx) => projectIn(ctx, server.home, "Blue"));
		const other = await as(admin, (ctx) => projectIn(ctx, server.home, "Green"));
		const editor = await person(server, { name: "Editor", in: [project] }, context);
		const reader = await person(server, { name: "Reader", role: "viewer", in: [project] }, context);
		const extra = await person(server, { name: "Other", in: [other] }, context);
		const member = { kind: "person" as const, person: reader.person };
		const guest = { kind: "person" as const, person: extra.person };
		const source = await as(admin, (ctx) => sessionIn(ctx, project, "Release"));
		await as(admin, (ctx) => say(ctx, source, "We decided on marigold for release."));
		const manager = await as(editor, async (ctx) => {
			const actions = await ctx.get(ManagerActions, { project });
			await assert.rejects(actions.review!({}, ctx));
			return actions.enable!({}, ctx);
		});
		const worker = { kind: "worker" as const, session: manager };
		const memory = () =>
			as(worker, async (ctx) => {
				const assistant = await ctx.get(Assistant, { session: manager });
				return (await assistant.memory({}, ctx)).text;
			});
		const evidence = (session: SessionId) =>
			as(worker, async (ctx) => {
				const assistant = await ctx.get(Assistant, { session: manager });
				return (await assistant.evidence({ session, query: "*" }, ctx)).text;
			});
		const review = () => as(editor, async (ctx) => (await ctx.get(ManagerActions, { project })).review!({}, ctx));
		assert.deepEqual(JSON.parse(await memory()).chats, [{ name: "Release", session: source }]);
		const blocked = await as(admin, async (ctx) => {
			const privateId = await sessionIn(ctx, project, "Private", false);
			const archived = await sessionIn(ctx, project, "Archived");
			const excluded = await sessionIn(ctx, project, "Excluded");
			const foreign = await sessionIn(ctx, other, "Foreign");
			const narrower = await sessionIn(ctx, project, "Narrower");
			const wider = await sessionIn(ctx, project, "Wider");
			const custom = await sessionIn(ctx, project, "Override");
			const limited = await sessionIn(ctx, project, "Agent read withheld");
			const different = [privateId, archived, excluded, foreign, narrower, wider, custom, limited, manager];
			await say(ctx, privateId, "This hidden chat must not be read.");
			await say(ctx, narrower, "Restricted contents.");
			await (await ctx.get(Workspace, { workspace: project })).archiveWorkspace!(
				{ workspace: archived, archived: true },
				ctx,
			);
			await (await ctx.get(Workspace, { workspace: narrower })).setRole!({ party: member, role: "none" }, ctx);
			await (await ctx.get(Workspace, { workspace: wider })).setRole!({ party: guest, role: "viewer" }, ctx);
			await (await ctx.get(Workspace, { workspace: custom })).setRole!({ party: member, role: "participant" }, ctx);
			const agents = await ctx.get(ThingsList, { workspace: limited, kind: AgentKind.name, from: "" });
			const thing = (await until(agents.list, () => true, ctx)).rows[0]!.thing;
			await (await ctx.get(Workspace, { workspace: limited })).setRole!({ party: member, thing, role: "none" }, ctx);
			const actions = await ctx.get(ManagerActions, { project });
			await actions.setExcluded!({ session: excluded, excluded: true }, ctx);
			for (const session of [foreign, privateId, archived, manager])
				await assert.rejects(actions.setExcluded!({ session, excluded: true }, ctx));
			return different;
		});
		const replies = await Promise.all([review(), review(), review()]);
		assert.ok(replies.some((reply) => reply.changed === 1));
		assert.ok(replies.every((reply) => !reply.failed));
		const first = JSON.parse(await memory());
		assert.deepEqual(first.chats, [{ name: "Release", session: source }]);
		assert.equal(first.summaries.length, 1);
		const note = first.summaries[0];
		assert.equal(note.session, source);
		assert.equal(note.conversation, "1");
		assert.equal(note.date, localDate(new Date()));
		assert.ok(note.highlights[0].entry > 0);
		assert.equal(note.highlights[0].citation, `Release [${source} / 1 / ${note.highlights[0].entry}]`);
		assert.match(note.highlights[0].text, /marigold/);
		for (const session of blocked) assert.equal(await evidence(session), "No eligible evidence.");
		assert.match(await evidence(source), /marigold/);
		assert.deepEqual(await review(), { changed: 0, failed: false });
		await as(admin, async (ctx) => {
			// Even a human owner who can read the private session cannot fold it into shared memory.
			const actions = await ctx.get(ManagerActions, { project });
			assert.deepEqual(await actions.review!({}, ctx), { changed: 0, failed: false });
		});
		assert.deepEqual(server.errors, []);
		server = await server.restart(context);
		assert.deepEqual(JSON.parse(await memory()), first);
		assert.deepEqual(await review(), { changed: 0, failed: false });
		await as(admin, async (ctx) => {
			const chat = await ctx.get(Workspace, { workspace: source });
			await chat.setName!({ name: "New name" }, ctx);
			await say(ctx, source, "Next: publish the changelog.");
			assert.equal(
				JSON.parse(await memory()).summaries[0].highlights[0].citation,
				`New name [${source} / 1 / ${note.highlights[0].entry}]`,
			);
			assert.doesNotMatch(await memory(), /changelog/);
			assert.match(await evidence(source), /changelog/);
			assert.deepEqual(await review(), { changed: 1, failed: false });
			const updated = JSON.parse(await memory());
			assert.equal(updated.summaries.length, 1);
			assert.equal(updated.summaries[0].messages, 2);
			await chat.setRole!({ party: member, role: "none" }, ctx);
			assert.doesNotMatch(await memory(), /marigold|changelog|New name/);
			assert.equal(await evidence(source), "No eligible evidence.");
			await chat.unsetRole!({ party: member }, ctx);
			const room = await ctx.get(Workspace, { workspace: manager });
			await room.setRole!({ party: guest, role: "viewer" }, ctx);
			await assert.rejects(memory());
			await assert.rejects(evidence(source));
			await room.unsetRole!({ party: guest }, ctx);
			// A2A can read answers even without direct people roles. Only the Manager leaf opts out.
			const network = async (workspace: SessionId) => {
				const list = await ctx.get(ThingsList, { workspace, kind: MessagesKind.name, from: "" });
				return (await until(list.list, () => true, ctx)).rows.findLast((item) => !item.hidden);
			};
			const inherited = await network(source);
			assert.ok(inherited);
			assert.equal(await network(manager), undefined);
			await room.hideThing!({ thing: inherited.thing, shown: true }, ctx);
			await assert.rejects(memory());
			await assert.rejects(evidence(source));
			assert.deepEqual(await review(), { changed: 0, failed: true });
			await room.hideThing!({ thing: inherited.thing, shown: false }, ctx);
			assert.deepEqual(await review(), { changed: 0, failed: false });
			await chat.setPrivate!({ private: true }, ctx);
			assert.doesNotMatch(await memory(), /marigold|changelog|New name/);
			await chat.setPrivate!({ private: false }, ctx);
			assert.match(await memory(), /marigold/);
			const actions = await ctx.get(ManagerActions, { project });
			await actions.setPaused!({ paused: true }, ctx);
			assert.match(await evidence(source), /paused/);
			assert.match(await memory(), /marigold/);
			await actions.setPaused!({ paused: false }, ctx);
			await actions.setExcluded!({ session: source, excluded: true }, ctx);
			assert.doesNotMatch(await memory(), /marigold|New name/);
			await actions.setExcluded!({ session: source, excluded: false }, ctx);
			assert.deepEqual(JSON.parse(await memory()).summaries, []);
		});
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});
