// The diary's figures, one computation for the page and the agents: a day's totals, averages over the logged days, the
// weight's change. Days are local calendar days as `YYYY-MM-DD`, compared as text. Pure.
import type { Meal, Weight } from "./contract.ts";

export type Totals = {
	readonly kcal: number;
	readonly protein: number;
	readonly carbs: number;
	readonly fat: number;
	readonly fiber: number;
};

const NONE: Totals = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
const KEYS = ["kcal", "protein", "carbs", "fat", "fiber"] as const;

const two = (n: number) => String(n).padStart(2, "0");

/** The local day of `date`. */
export const dayOf = (date: Date): string => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** The local time of `date`, `HH:MM`. */
export const timeOf = (date: Date): string => `${two(date.getHours())}:${two(date.getMinutes())}`;

/** `day` as a local date, at noon: adding days never meets a clock change. */
export const dateOf = (day: string): Date => new Date(`${day}T12:00:00`);

/** The day `count` days after `day` (before it when negative). */
export function addDays(day: string, count: number): string {
	const date = dateOf(day);
	date.setDate(date.getDate() + count);
	return dayOf(date);
}

/** Whether `day` names a real calendar day. */
export const isDay = (day: string): boolean => !Number.isNaN(dateOf(day).getTime()) && dayOf(dateOf(day)) === day;

const mapTotals = (each: (key: (typeof KEYS)[number]) => number): Totals =>
	Object.fromEntries(KEYS.map((key) => [key, Math.round(each(key) * 10) / 10])) as Totals;

/** The sum of `meals`. */
export const totalsOf = (meals: readonly Meal[]): Totals =>
	mapTotals((key) => meals.reduce((sum, meal) => sum + meal[key], 0));

/** `meals` by day. */
export function byDay(meals: readonly Meal[]): ReadonlyMap<string, readonly Meal[]> {
	const days = new Map<string, Meal[]>();
	for (const meal of meals) {
		const day = days.get(meal.day);
		if (day === undefined) days.set(meal.day, [meal]);
		else day.push(meal);
	}
	return days;
}

/** A day's average over the days of `from`..`to` that have a meal: a day nobody logged says nothing about eating. */
export function averages(
	meals: readonly Meal[],
	from: string,
	to: string,
): { readonly daysLogged: number; readonly average: Totals } {
	const days = [...byDay(meals.filter((meal) => meal.day >= from && meal.day <= to)).values()].map(totalsOf);
	if (days.length === 0) return { daysLogged: 0, average: NONE };
	return { daysLogged: days.length, average: mapTotals((key) => days.reduce((s, d) => s + d[key], 0) / days.length) };
}

export type WeightTrend = {
	readonly latest: Weight | null;
	/** The change since the first weigh-in of the last 30 days; `null` with fewer than two in them. */
	readonly change30d: number | null;
};

/** The newest weigh-in and how it moved over 30 days. `weights` in any order. */
export function weightTrend(weights: readonly Weight[]): WeightTrend {
	const sorted = [...weights].sort((a, b) => (a.day < b.day ? -1 : 1));
	const latest = sorted.at(-1);
	if (latest === undefined) return { latest: null, change30d: null };
	const first = sorted.find((weight) => weight.day >= addDays(latest.day, -30))!;
	return { latest, change30d: first === latest ? null : Math.round((latest.kg - first.kg) * 10) / 10 };
}
