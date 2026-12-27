// The diary on the server: what Log writes and Read sees, and what the store refuses.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type DiaryId, DiaryKind } from "../contract.ts";
import { dietPlugin } from "../plugin.ts";
import dietServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LUNCH = {
	day: "2026-01-05",
	time: "12:30",
	type: "lunch",
	name: "Chicken rice",
	items: [{ name: "Chicken", portion: "150 g", kcal: 250 }],
	kcal: 650,
	protein: 45,
	carbs: 70,
	fat: 18,
	fiber: 4,
	note: "",
} as const;

let k: KindServer<typeof DiaryKind>;
let diary: DiaryId;
beforeEach(async () => {
	k = await kindServer({ name: dietPlugin.name, root: ROOT, server: dietServer }, DiaryKind, context);
	const one = await k.host.get(OneThing, { kind: DiaryKind.name }, context);
	diary = (await until(one.thing, (thing) => thing !== "", within("the seeded diary", context))) as DiaryId;
});
afterEach(() => k.close());

const asRole = async (role: "viewer" | "participant", fn: Parameters<typeof k.holding>[3]) => {
	const ann = await k.person("Ann");
	await k.role(k.pi, diary, { kind: "person", person: ann.person }, role);
	await k.holding(ann, k.pi, diary, fn);
};

it("logs, corrects and deletes a meal with its photo", async () => {
	await asRole("participant", async (ref, ctx) => {
		const meal = await ref.logMeal!({ ...LUNCH, items: [...LUNCH.items], photo: "aGk=" }, ctx);
		assert.equal(meal.photo, true);
		assert.equal(await ref.photo!({ id: meal.id }, ctx), "aGk=");
		await until(ref.meals!, (meals) => meals.length === 1, within("the meal", ctx));
		const fixed = await ref.updateMeal!({ id: meal.id, kcal: 700, time: "13:00" }, ctx);
		assert.deepEqual([fixed.kcal, fixed.day, fixed.time, fixed.protein], [700, "2026-01-05", "13:00", 45]);
		assert.equal(await ref.deleteMeal!({ id: meal.id }, ctx), true);
		assert.equal(await ref.photo!({ id: meal.id }, ctx), null);
		assert.equal(await ref.deleteMeal!({ id: meal.id }, ctx), false);
	});
});

it("reads a range with both ends, newest first", async () => {
	await asRole("participant", async (ref, ctx) => {
		for (const day of ["2026-01-04", "2026-01-05", "2026-01-06", "2026-01-07"]) {
			await ref.logMeal!({ ...LUNCH, items: [], day, time: "23:59" }, ctx);
			await ref.logWeight!({ day, kg: 79.5 }, ctx);
		}
		const found = await ref.history!({ from: "2026-01-05", to: "2026-01-06" }, ctx);
		assert.deepEqual(
			found.meals.map(({ day }) => day),
			["2026-01-06", "2026-01-05"],
		);
		assert.deepEqual(
			found.weights.map(({ day }) => day),
			["2026-01-06", "2026-01-05"],
		);
		assert.equal(found.cut, false);
	});
});

it("keeps one weight a day and merges the profile", async () => {
	await asRole("participant", async (ref, ctx) => {
		await ref.logWeight!({ day: "2026-01-05", kg: 80 }, ctx);
		await ref.logWeight!({ day: "2026-01-05", kg: 79.5 }, ctx);
		await until(ref.weights!, (w) => w.length === 1 && w[0]!.kg === 79.5, within("the weight", ctx));
		await ref.setProfile!({ goalKg: 75, notes: "No nuts" }, ctx);
		const profile = await ref.setProfile!({ kcalTarget: 2100, goalKg: null }, ctx);
		assert.deepEqual([profile.goalKg, profile.kcalTarget, profile.notes], [null, 2100, "No nuts"]);
	});
});

it("refuses a day no calendar has", async () => {
	await asRole("participant", async (ref, ctx) => {
		await assert.rejects(ref.logWeight!({ day: "2026-02-30", kg: 80 }, ctx));
	});
});

it("lets a Viewer read and not write", async () => {
	await asRole("viewer", async (ref) => {
		assert.ok(ref.history !== undefined);
		assert.equal(ref.logMeal, undefined);
		assert.equal(ref.setCoach, undefined);
	});
});
