// The diary on a session's worker. Every session's agents hold Pi's one diary, so each gets its tools: in code mode in
// general, as direct tools in the dietary agent's own session, which also gets its instructions in the prompt.
import {
	agentTool,
	arr,
	bool,
	contribute,
	defineFacet,
	described,
	int,
	nul,
	num,
	obj,
	opt,
	str,
	union,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	answered,
	defineTool,
	getThingWith,
	type HarnessTool,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { COACH } from "./coach.ts";
import {
	Day,
	type DiaryId,
	DiaryKind,
	History,
	Kilograms,
	MEAL_FIELDS,
	Meal,
	MealPatch,
	NewReview,
	Profile,
	ProfilePatch,
	Review,
	Weight,
} from "./contract.ts";
import { smallPhoto } from "./photo.ts";
import { dietPlugin } from "./plugin.ts";
import { addDays, averages, dayOf, timeOf, totalsOf, weightTrend } from "./stats.ts";

const named = (verb: string) => agentTool(DiaryKind.name, verb);

export default defineFacet((host) => {
	contribute(host, dietPlugin.id("part"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		thingHarness(self, DiaryKind, (things) => {
			const held = things.at(-1);
			const read = held === undefined ? undefined : withTicks(held.ref, "read");
			if (held === undefined || read === undefined) return {};
			const mine = read.coach.value === (session as string);
			const tools = toolsOf(held.thing);
			return {
				description:
					"The person's diet diary: meals with calories and macros, weight, goals, and diet reviews. " +
					"Read it for anything about their food, nutrition or weight.",
				instructions:
					`Start with \`overview\` (today, recent averages, weight, goals), then \`history\` for the meals of ` +
					"days you name. Meal figures are estimates. Log or change something only when the person asks for it.",
				tools: mine ? tools.map((tool) => ({ ...tool, direct: true }) as unknown as HarnessTool) : tools,
				...(mine ? { prompt: [{ key: "dietary_agent", render: () => COACH }] } : {}),
				again: againWhen([read.coach], (coach) => coach === (session as string)),
			};
		});
	});
});

const TotalsShape = obj({ kcal: num(), protein: num(), carbs: num(), fat: num(), fiber: num() });
const AverageShape = obj({ daysLogged: int(), average: TotalsShape });
const DONE = obj({ done: bool() });
const DAY = "Local day, YYYY-MM-DD";

/** The tools over diary `thing`, each opening it for its call as the agents. */
function toolsOf(thing: DiaryId) {
	return [
		defineTool({
			name: named("overview"),
			description:
				"Reads where the diet stands: the local date and time now, today's meals and totals, daily averages over the " +
				"completed days of the last 7 and 30 (only days with meals count), weight and its 30-day change, the goals " +
				"and personal notes, and the newest review. Grams except `kcal`.",
			parameters: obj({}),
			structuredOutputSchema: obj({
				today: Day,
				time: str(),
				mealsToday: arr(Meal),
				totalsToday: TotalsShape,
				last7Days: AverageShape,
				last30Days: AverageShape,
				weight: obj({ latest: union([Weight, nul()]), change30d: union([num(), nul()]) }),
				profile: Profile,
				review: union([Review, nul()]),
			}),
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered(
					await chord(async (ctx) => {
						const diary = await getThingWith(DiaryKind, thing, "read", ctx);
						const now = new Date();
						const today = dayOf(now);
						const { meals, weights } = await diary.history({ from: addDays(today, -30), to: today }, ctx);
						const mealsToday = meals.filter((meal) => meal.day === today);
						return {
							today,
							time: timeOf(now),
							mealsToday,
							totalsToday: totalsOf(mealsToday),
							last7Days: averages(meals, addDays(today, -7), addDays(today, -1)),
							last30Days: averages(meals, addDays(today, -30), addDays(today, -1)),
							// Live state also has a weigh-in older than 30 days.
							weight: weightTrend(weights.length === 0 ? diary.weights.value : weights),
							profile: diary.profile.value,
							review: diary.review.value,
						};
					}, context),
				),
		}),
		defineTool({
			name: named("history"),
			description:
				"Reads the meals and weigh-ins from day `from` to day `to`, both included, newest first. `cut`: more than " +
				"1000 matched; ask for fewer days.",
			parameters: obj({ from: described(Day, DAY), to: described(Day, DAY) }),
			structuredOutputSchema: History,
			replay: "safe",
			execute: async (range, _api, context) =>
				answered(
					await chord(
						async (ctx) => (await getThingWith(DiaryKind, thing, "read", ctx)).history(range, ctx),
						context,
					),
				),
		}),
		defineTool({
			name: named("log_meal"),
			description:
				"Logs one meal the person ate, with your estimate of its nutrition for the portion eaten (totals of the whole " +
				"meal, grams except `kcal`). Answers the meal, its `id` for a correction, and whether the photo was kept.",
			parameters: obj({
				day: opt(described(Day, `${DAY}; today when left out`)),
				time: opt(described(MEAL_FIELDS.time, "Local time eaten, HH:MM; now when left out")),
				type: MEAL_FIELDS.type,
				name: described(MEAL_FIELDS.name, "A short name of the meal"),
				items: described(MEAL_FIELDS.items, "Each food with its portion and calories"),
				kcal: MEAL_FIELDS.kcal,
				protein: MEAL_FIELDS.protein,
				carbs: MEAL_FIELDS.carbs,
				fat: MEAL_FIELDS.fat,
				fiber: MEAL_FIELDS.fiber,
				note: opt(described(MEAL_FIELDS.note, "What the estimate assumes")),
				photo: opt(
					described(str({ min: 1, max: 4_000 }), "Full path of the meal's photo (a file mention's `path`)"),
				),
			}),
			structuredOutputSchema: obj({ meal: Meal, photoProblem: opt(str()) }),
			execute: async ({ photo, note, day, time, ...rest }, api, context) => {
				const now = new Date();
				const small = photo === undefined ? undefined : await smallPhoto(api.env, photo, context);
				const meal = await chord(
					async (ctx) =>
						(await getThingWith(DiaryKind, thing, "log", ctx)).logMeal(
							{
								...rest,
								day: day ?? dayOf(now),
								time: time ?? timeOf(now),
								note: note ?? "",
								...(small?.kind === "jpeg" ? { photo: small.base64 } : {}),
							},
							ctx,
						),
					context,
				);
				return answered({ meal, ...(small?.kind === "problem" ? { photoProblem: small.why } : {}) });
			},
		}),
		defineTool({
			name: named("update_meal"),
			description:
				"Corrects a logged meal (`id` from overview, history or log_meal): only the fields given change. When the " +
				"foods or portions change, give the new `items` and the new totals together.",
			parameters: MealPatch,
			structuredOutputSchema: obj({ meal: Meal }),
			execute: async (patch, _api, context) =>
				answered({
					meal: await chord(
						async (ctx) => (await getThingWith(DiaryKind, thing, "log", ctx)).updateMeal(patch, ctx),
						context,
					),
				}),
		}),
		defineTool({
			name: named("delete_meal"),
			description:
				"Deletes a logged meal and its photo (`id` from overview or history). `done`: false if there was none.",
			parameters: obj({ id: str() }),
			structuredOutputSchema: DONE,
			execute: async (args, _api, context) =>
				answered({
					done: await chord(
						async (ctx) => (await getThingWith(DiaryKind, thing, "log", ctx)).deleteMeal(args, ctx),
						context,
					),
				}),
		}),
		defineTool({
			name: named("log_weight"),
			description: "Logs a weigh-in in kilograms; one per day, a second one replaces the first.",
			parameters: obj({ day: opt(described(Day, `${DAY}; today when left out`)), kg: Kilograms }),
			structuredOutputSchema: DONE,
			execute: async ({ day, kg }, _api, context) => {
				await chord(
					async (ctx) =>
						(await getThingWith(DiaryKind, thing, "log", ctx)).logWeight(
							{ day: day ?? dayOf(new Date()), kg },
							ctx,
						),
					context,
				);
				return answered({ done: true });
			},
		}),
		defineTool({
			name: named("delete_weight"),
			description: "Deletes the weigh-in of `day`. `done`: false if there was none.",
			parameters: obj({ day: described(Day, DAY) }),
			structuredOutputSchema: DONE,
			execute: async (args, _api, context) =>
				answered({
					done: await chord(
						async (ctx) => (await getThingWith(DiaryKind, thing, "log", ctx)).deleteWeight(args, ctx),
						context,
					),
				}),
		}),
		defineTool({
			name: named("set_profile"),
			description:
				"Changes the person's profile and goals: only the fields given change, `null` clears one. Targets are per day, " +
				"grams except `kcalTarget`. `notes` (allergies, preferences, conditions) is replaced whole: keep what still holds.",
			parameters: ProfilePatch,
			structuredOutputSchema: obj({ profile: Profile }),
			execute: async (patch, _api, context) =>
				answered({
					profile: await chord(
						async (ctx) => (await getThingWith(DiaryKind, thing, "log", ctx)).setProfile(patch, ctx),
						context,
					),
				}),
		}),
		defineTool({
			name: named("save_review"),
			description:
				"Saves a review of the days `from` to `to` for the person's Diet page, in place of the last one shown: " +
				"`summary` in two to four plain sentences, `suggestions` as short, concrete steps, the most useful first. " +
				"Plain text, no Markdown.",
			parameters: NewReview,
			structuredOutputSchema: DONE,
			execute: async (review, _api, context) => {
				await chord(
					async (ctx) => (await getThingWith(DiaryKind, thing, "log", ctx)).saveReview(review, ctx),
					context,
				);
				return answered({ done: true });
			},
		}),
	];
}
