import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ids, owner, person } from "@earendil-works/pi-roam/v1/testing";
import { Assistant, ManagerActions } from "../contract.ts";
import { due, localDate, retryAt } from "../review.ts";
import { sweep } from "../service.ts";
import { type Binding, Book } from "../store.ts";
import { type Call, localNoon, projectIn, say, sessionIn, syntheticServer } from "./fixture.ts";

it("09:00 local, one civil day, no catch-up loop, no paused or unfinished setup, bounded retries", async () => {
	const binding: Binding = {
		project: ids.workspace("project"),
		person: ids.person("alex"),
		session: ids.session("shared"),
		revision: 0,
		paused: false,
		excluded: [],
		last: "2026-01-01",
		failures: 0,
		retryAt: 0,
	};
	const calls: WorkspaceId[] = [];
	const tick = (date: Date) =>
		sweep(
			[
				{ ...binding, project: ids.workspace("unbound"), session: null },
				{ ...binding, project: ids.workspace("paused"), paused: true },
				binding,
			],
			date,
			async (project) => {
				calls.push(project);
				binding.last = localDate(date);
			},
		);
	await tick(new Date(2026, 10, 1, 8, 59, 59));
	assert.equal(calls.length, 0);
	await tick(new Date(2026, 10, 1, 9));
	assert.equal(binding.last, "2026-11-01");
	await tick(new Date(2026, 10, 1, 23, 59));
	await tick(new Date(2026, 9, 31, 10));
	assert.deepEqual(calls, [binding.project]);
	await tick(new Date(2027, 0, 1, 17, 30));
	assert.deepEqual(calls, [binding.project, binding.project]);
	const start = new Date(2027, 0, 2, 10).getTime();
	for (const [index, minutes] of [5, 10, 20, 40, 60, 60].entries()) {
		binding.retryAt = retryAt(index + 1, start);
		assert.equal(binding.retryAt, start + minutes * 60_000);
		assert.equal(due(binding, new Date(binding.retryAt - 1)), false);
		assert.equal(due(binding, new Date(binding.retryAt)), true);
	}
	binding.last = localDate(new Date(start));
	assert.equal(due(binding, new Date(binding.retryAt)), false);
	assert.equal(due({ ...binding, failures: 1 }, new Date(binding.retryAt)), true);
});

it("the real managed onLive sweep resumes on a fresh server, checks opt-in authority and persists retry and success", async (test) => {
	localNoon(test);
	assert.ok(new Date().getHours() >= 9);
	let server = await syntheticServer(test);
	try {
		const admin = await owner(server, context);
		const as = <T>(principal: PiRoamPrincipal, run: (ctx: Call) => Promise<T>) =>
			server.host.root(run, context, { principal });
		const project = (name: string) => as(admin, (ctx) => projectIn(ctx, server.home, name));
		const lost = await project("Lost editor");
		const daily = await project("Daily");
		const paused = await project("Paused");
		const off = await project("Never opted in");
		const editor = await person(server, { name: "Reviewer", in: [lost] }, context);
		const enable = (id: WorkspaceId, actor = admin) =>
			as(actor, async (ctx) => (await ctx.get(ManagerActions, { project: id })).enable!({}, ctx));
		await enable(lost, editor);
		await enable(paused);
		const manager = await enable(daily);
		const source = await as(admin, async (ctx) => {
			const revoked = await ctx.get(Workspace, { workspace: lost });
			await revoked.setRole!({ party: { kind: "person", person: editor.person }, role: "viewer" }, ctx);
			await (await ctx.get(ManagerActions, { project: paused })).setPaused!({ paused: true }, ctx);
			const source = await sessionIn(ctx, daily, "Changelog");
			await say(ctx, source, "Completed a synthetic rollout.");
			return source;
		});
		const memory = () =>
			as({ kind: "worker", session: manager }, async (ctx) => {
				const assistant = await ctx.get(Assistant, { session: manager });
				return (await assistant.memory({}, ctx)).text;
			});
		const status = (ready: (rows: Binding[]) => boolean) =>
			server.host.root(
				async (ctx) =>
					until((await ctx.get(Book, {})).projects, ready, withAbortSignal(AbortSignal.timeout(25_000), ctx)),
				context,
			);
		assert.deepEqual(JSON.parse(await memory()).summaries, []);
		assert.deepEqual(server.errors, []);
		server = await server.restart(context);
		const rows = await status((rows) => !!rows.find((row) => row.project === daily)?.last);
		const retry = rows.find((row) => row.project === lost)!;
		assert.equal(retry.failures, 1);
		assert.equal(retry.last, "");
		assert.ok(retry.retryAt > Date.now());
		assert.equal(rows.find((row) => row.project === paused)?.last, "");
		assert.ok(!rows.some((row) => row.project === off));
		assert.equal(rows.find((row) => row.project === daily)?.last, localDate(new Date()));
		assert.match(await memory(), /synthetic rollout/);
		await as(admin, (ctx) => say(ctx, source, "Decided on kiwi."));
		// One more pending project lets the test wait for the next startup pass to finish without sleeps.
		await as(admin, async (ctx) =>
			(await ctx.get(ManagerActions, { project: paused })).setPaused!({ paused: false }, ctx),
		);
		assert.deepEqual(server.errors, []);
		server = await server.restart(context);
		const after = await status((rows) => !!rows.find((row) => row.project === paused)?.last);
		assert.deepEqual(
			after.find((row) => row.project === lost),
			retry,
		);
		assert.doesNotMatch(await memory(), /kiwi/);
		await as(admin, async (ctx) => {
			const actions = await ctx.get(ManagerActions, { project: lost });
			await actions.setPaused!({ paused: true }, ctx);
			await actions.setPaused!({ paused: false }, ctx);
			assert.deepEqual(await actions.review!({}, ctx), { changed: 0, failed: false });
		});
		const fixed = (await status((rows) => !!rows.find((row) => row.project === lost)?.last)).find(
			(row) => row.project === lost,
		)!;
		assert.equal(fixed.person, admin.person);
		assert.equal(fixed.retryAt, 0);
		assert.equal(fixed.failures, 0);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});
