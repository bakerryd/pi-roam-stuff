// What an agent gets: any session reads and logs through scripts; the dietary agent's session gets direct tools and
// its instructions. A test server refuses a plugin folder that holds Pi Roam in its own node_modules, so
// `npm run test:agent` runs this on a copy.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type JsonObject } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type DiaryId, DiaryKind } from "../contract.ts";
import { DietStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MEAL = { type: "lunch", name: "Soup", items: [], kcal: 300, protein: 10, carbs: 40, fat: 9, fiber: 6 };

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const call = (name: string, args: JsonObject) =>
	fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" });
const done = fauxAssistantMessage([fauxText("Done.")]);

it("logs and reads from a script in any session", async () => {
	const code =
		`await tools.yren__diet__diary__log_meal(${JSON.stringify(MEAL)}); ` +
		"await tools.yren__diet__diary__log_weight({ kg: 79.5 }); " +
		"const o = await tools.yren__diet__diary__overview({}); " +
		"return [o.totalsToday.kcal, o.weight.latest.kg, o.mealsToday[0].name];";
	h.respond([call("codemode", { code }), done]);
	assert.equal((await h.ask("Log it.", context)).status, "done");
	assert.match(h.results()[0]!.text, /300[\s\S]*79\.5[\s\S]*Soup/);
	assert.ok(![...h.sections().values()].join("\n").includes("dietary agent"));
});

it("gives the dietary agent direct tools and its instructions", async () => {
	await t.host.root(async (ctx) => {
		const diary = (await ctx.get(OneThing, { kind: DiaryKind.name })).thing.value as DiaryId;
		await (await ctx.get(DietStore, {})).setCoach({ diary, session: h.workspace }, ctx);
	}, context);
	await h.restart(context);
	h.respond([call("yren__diet__diary__log_meal", MEAL), done]);
	assert.equal((await h.ask("I had soup.", context)).status, "done");
	assert.match(h.results()[0]!.text, /Soup/);
	assert.ok([...h.sections().values()].join("\n").includes("dietary agent"));
});
