import assert from "node:assert/strict";
import { it } from "node:test";
import type { Meal } from "../contract.ts";
import { addDays, averages, isDay, weightTrend } from "../stats.ts";

const meal = (day: string, kcal: number) => ({ day, kcal, protein: 0, carbs: 0, fat: 0, fiber: 0 }) as Meal;

it("averages the logged days only", () => {
	const meals = [meal("2026-01-01", 500), meal("2026-01-01", 1500), meal("2026-01-03", 1000), meal("2026-01-09", 9)];
	const { daysLogged, average } = averages(meals, "2026-01-01", "2026-01-07");
	assert.deepEqual([daysLogged, average.kcal], [2, 1500]);
	assert.equal(averages([], "2026-01-01", "2026-01-07").daysLogged, 0);
});

it("counts days across months and clock changes", () => {
	assert.equal(addDays("2026-03-01", -1), "2026-02-28");
	assert.equal(addDays("2026-03-07", 2), "2026-03-09");
	assert.equal(isDay("2026-02-30"), false);
});

it("compares the weight with the first of its last 30 days", () => {
	const weights = [
		{ day: "2026-02-10", kg: 78.2 },
		{ day: "2026-01-20", kg: 79.5 },
		{ day: "2025-12-01", kg: 85 },
	];
	assert.equal(weightTrend(weights).change30d, -1.3);
	assert.equal(weightTrend(weights.slice(0, 1)).change30d, null);
	assert.equal(weightTrend([]).latest, null);
});
