// Separate because this case waits for the actual one-minute managed wake, without mocking timers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { Assistant, ManagerActions } from "../contract.ts";
import { localDate } from "../review.ts";
import { Book } from "../store.ts";
import { localNoon, projectIn, say, sessionIn, syntheticServer } from "./fixture.ts";

it("an opt-in after startup is reviewed by the next real wake without a manual run, model or restart", async (test) => {
	localNoon(test);
	const server = await syntheticServer(test);
	try {
		const principal = await owner(server, context);
		const { project, manager, source } = await server.host.root(
			async (ctx) => {
				const project = await projectIn(ctx, server.home, "Automatic");
				const source = await sessionIn(ctx, project, "Roadmap");
				await say(ctx, source, "Agreed on an autumn release.");
				const manager = await (await ctx.get(ManagerActions, { project })).enable!({}, ctx);
				return { project, manager, source };
			},
			context,
			{ principal },
		);
		await server.host.root(async (ctx) => {
			const book = await ctx.get(Book, {});
			const today = localDate(new Date());
			assert.equal(book.projects.value.find((row) => row.project === project)?.last, "");
			await until(
				book.projects,
				(rows) => rows.some((row) => row.project === project && row.last === today),
				withAbortSignal(AbortSignal.timeout(90_000), ctx),
			);
		}, context);
		await server.host.root(
			async (ctx) => {
				const result = await (await ctx.get(Assistant, { session: manager })).memory({}, ctx);
				const notes = JSON.parse(result.text).summaries;
				assert.equal(notes.length, 1);
				assert.equal(notes[0].session, source);
				assert.match(notes[0].highlights[0].text, /autumn/);
			},
			context,
			{ principal: { kind: "worker", session: manager } },
		);
		assert.deepEqual(server.errors, []);
	} finally {
		await server.close(context);
	}
});
