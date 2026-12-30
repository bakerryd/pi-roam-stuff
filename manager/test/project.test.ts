import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person } from "@earendil-works/pi-roam/v1/testing";
import { Assistant, ManagerActions, ManagerCard } from "../contract.ts";
import { type Call, projectIn, syntheticServer } from "./fixture.ts";

it("one Pi session per opted-in project, live Make/Read, stable across concurrent calls, renames and reload", async (test) => {
	let server = await syntheticServer(test);
	try {
		const member = await owner(server, context);
		const as = <T>(principal: PiRoamPrincipal, run: (ctx: Call) => Promise<T>) =>
			server.host.root(run, context, { principal });
		const project = await as(member, (ctx) => projectIn(ctx, server.home, "Blue"));
		const other = await as(member, (ctx) => projectIn(ctx, server.home, "Green"));
		const reader = await person(server, { name: "Reader", in: [project], role: "viewer" }, context);
		const editor = await person(server, { name: "Editor", in: [project] }, context);
		const outsider = await person(server, { name: "Outside" }, context);
		const enable = (id: WorkspaceId, who = member) =>
			as(who, async (ctx) => {
				const actions = await ctx.get(ManagerActions, { project: id });
				const allowed = withTicks(actions, "manage");
				assert.ok(allowed, "an editor has the Manager controls");
				return allowed.enable({}, ctx);
			});
		await assert.rejects(enable(PI_WORKSPACE));
		await assert.rejects(as(outsider, (ctx) => ctx.get(ManagerActions, { project })));
		const ids = await as(reader, async (ctx) => {
			const actions = await ctx.get(ManagerActions, { project });
			assert.equal(actions.enable, undefined);
			assert.equal(actions.review, undefined);
			const card = await ctx.get(ManagerCard, { project, current: project });
			const watched = await card.panel.watch(ctx);
			try {
				assert.equal(watched.value.kind, "off");
				const replies = await Promise.all(
					Array.from({ length: 6 }, (_, i) => enable(project, i % 2 ? member : editor)),
				);
				const panel = await until(
					card.panel,
					(value) => value.kind === "ready",
					withAbortSignal(AbortSignal.timeout(5_000), ctx),
				);
				assert.ok(panel.kind === "ready" && panel.session === replies[0]);
				return replies;
			} finally {
				await watched.stop();
			}
		});
		const manager = ids[0]!;
		assert.equal(new Set(ids).size, 1);
		await assert.rejects(enable(manager));
		await as(reader, async (ctx) => {
			const actions = await ctx.get(ManagerActions, { project });
			assert.equal(await actions.open({}, ctx), manager);
			const card = await ctx.get(ManagerCard, { project, current: project });
			assert.equal((await until(card.panel, () => true, ctx)).kind, "ready");
			const here = await ctx.get(Workspace, { workspace: project });
			const listed = await here.children.watch(ctx);
			try {
				assert.deepEqual(
					listed.value.rows.map((child) => child.workspace),
					[manager],
				);
			} finally {
				await listed.stop();
			}
		});
		await as(member, async (ctx) => {
			const card = await ctx.get(ManagerCard, { project: other, current: other });
			assert.equal((await until(card.panel, () => true, ctx)).kind, "off");
			const workspace = await ctx.get(Workspace, { workspace: project });
			const own = await ctx.get(Workspace, { workspace: manager });
			assert.equal(own.info.value.parent, project);
			assert.equal(own.info.value.kind, SessionWorkspace.name);
			const info = own.info.value;
			assert.ok(info.present && !info.private);
			await own.setName!({ name: "A team name" }, ctx);
			await workspace.setName!({ name: "Renamed" }, ctx);
		});
		assert.equal(await enable(project), manager);
		const green = await enable(other);
		assert.notEqual(green, manager);
		await assert.rejects(as(member, (ctx) => ctx.get(Assistant, { session: manager })));
		await assert.rejects(as({ kind: "worker", session: green }, (ctx) => ctx.get(Assistant, { session: manager })));
		await as(member, async (ctx) => {
			const actions = await ctx.get(ManagerActions, { project });
			await actions.setPaused!({ paused: true }, ctx);
			await assert.rejects(actions.review!({}, ctx));
		});
		assert.deepEqual(server.errors, []);
		server = await server.restart(context);
		assert.equal(await enable(project), manager);
		assert.equal(await enable(project, editor), manager);
		assert.equal(await enable(other), green);
		await as(reader, async (ctx) => {
			const card = await ctx.get(ManagerCard, { project, current: project });
			const value = await until(card.panel, () => true, ctx);
			assert.ok(value.kind === "ready" && value.paused);
			const actions = await ctx.get(ManagerActions, { project });
			await as(member, async (admin) => {
				const own = await admin.get(Workspace, { workspace: manager });
				await own.setPrivate!({ private: true }, admin);
			});
			await until(card.panel, (panel) => panel.kind === "unavailable", ctx);
			await assert.rejects(actions.open({}, ctx));
			await assert.rejects(enable(project));
		});
		await as(member, async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: project });
			const sibling = await place.makeWorkspace!(
				{ kind: SessionWorkspace.name, name: "Manager", input: { shared: true } },
				ctx,
			);
			const session = sessionOf(sibling.workspace);
			await as({ kind: "worker", session }, async (worker) => {
				const assistant = await worker.get(Assistant, { session });
				assert.equal(assistant.bound.value, false);
				await assert.rejects(assistant.memory({}, worker));
			});
		});
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});
