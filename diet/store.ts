// The diary's store: meals, their photos, weigh-ins, the profile with the dietary agent's session, and reviews, each
// keyed by the diary first. Server code only: the things layer admits its callers.
import {
	and,
	arr,
	bool,
	eq,
	type FacetHost,
	gte,
	int,
	invalid,
	json,
	lte,
	method,
	nul,
	num,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import {
	DiaryId,
	FoodItem,
	HISTORY_MAX,
	History,
	Meal,
	MealPatch,
	type MealType,
	NewMeal,
	NewReview,
	NO_PROFILE,
	Photo,
	Profile,
	ProfilePatch,
	Range,
	Review,
	Weight,
} from "./contract.ts";
import { dietPlugin } from "./plugin.ts";
import { isDay } from "./stats.ts";

const diary = { diary: DiaryId };

export const DietStore = dietPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		meals: queries(Meal, { newest: obj(diary) }),
		weights: queries(Weight, { newest: obj(diary) }),
		profiles: queries(obj({ profile: Profile, coach: str() }), { one: obj(diary) }),
		reviews: queries(Review, { newest: obj(diary) }),
		history: method(obj({ ...diary, range: Range }), History),
		photo: method(obj({ ...diary, id: str() }), union([Photo, nul()])),
		logMeal: method(obj({ ...diary, meal: NewMeal }), Meal),
		updateMeal: method(obj({ ...diary, patch: MealPatch }), Meal),
		deleteMeal: method(obj({ ...diary, id: str() }), bool()),
		logWeight: method(obj({ ...diary, weight: Weight })),
		deleteWeight: method(obj({ ...diary, day: str() }), bool()),
		setProfile: method(obj({ ...diary, patch: ProfilePatch }), Profile),
		saveReview: method(obj({ ...diary, review: NewReview })),
		setCoach: method(obj({ ...diary, session: str() })),
	},
});

/** `at` is `<day>T<time>`: text whose order is the order the meals were eaten in. */
const Meals = dietPlugin.table("meals", {
	version: 1,
	columns: {
		diary: DiaryId,
		id: str(),
		at: str(),
		type: str<MealType>(),
		name: str(),
		items: json(arr(FoodItem), { version: 1 }),
		kcal: num(),
		protein: num(),
		carbs: num(),
		fat: num(),
		fiber: num(),
		note: str(),
		photo: bool(),
	},
	key: ["diary", "id"],
	indexes: { by_at: ["diary", "at", "id"] },
});

const Photos = dietPlugin.table("photos", {
	version: 1,
	columns: { diary: DiaryId, meal: str(), jpeg: str() },
	key: ["diary", "meal"],
});

const Weights = dietPlugin.table("weights", {
	version: 1,
	columns: { diary: DiaryId, day: str(), kg: num() },
	key: ["diary", "day"],
});

const Profiles = dietPlugin.table("profiles", {
	version: 1,
	columns: { diary: DiaryId, profile: json(Profile, { version: 1 }), coach: str() },
	key: ["diary"],
});

const Reviews = dietPlugin.table("reviews", {
	version: 1,
	columns: { diary: DiaryId, at: int(), review: json(NewReview, { version: 1 }) },
	key: ["diary", "at"],
});

type MealRow = Omit<Meal, "day" | "time"> & { readonly at: string };

const mealOf = ({ id, at, type, name, items, kcal, protein, carbs, fat, fiber, note, photo }: MealRow): Meal => ({
	id,
	day: at.slice(0, 10),
	time: at.slice(11),
	type,
	name,
	items,
	kcal,
	protein,
	carbs,
	fat,
	fiber,
	note,
	photo,
});

/** Refuses a day that matches the pattern and names no day (February 30th). */
function checkDay(day: string): void {
	if (!isDay(day)) throw invalid("args", `diet: ${day} is no calendar day`);
}

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DietStore, (_params, self) => {
		const meals = self.table(Meals);
		const photos = self.table(Photos);
		const weights = self.table(Weights);
		const profiles = self.table(Profiles);
		const reviews = self.table(Reviews);
		return {
			meals: self.queries(
				meals,
				{ map: mealOf },
				{
					newest: ({ diary }: { diary: DiaryId }) =>
						query(Meals)
							.where((row) => eq(row.diary, diary))
							.orderBy((row) => row.at, "desc"),
				},
			),
			weights: self.queries(
				weights,
				{ map: ({ day, kg }) => ({ day, kg }) },
				{
					newest: ({ diary }: { diary: DiaryId }) =>
						query(Weights)
							.where((row) => eq(row.diary, diary))
							.orderBy((row) => row.day, "desc"),
				},
			),
			profiles: self.queries(
				profiles,
				{ map: ({ profile, coach }) => ({ profile, coach }) },
				{ one: ({ diary }: { diary: DiaryId }) => query(Profiles).where((row) => eq(row.diary, diary)) },
			),
			reviews: self.queries(
				reviews,
				{ map: ({ at, review }) => ({ at, ...review }) },
				{
					newest: ({ diary }: { diary: DiaryId }) =>
						query(Reviews)
							.where((row) => eq(row.diary, diary))
							.orderBy((row) => row.at, "desc"),
				},
			),
			history: ({ diary, range }, ctx) =>
				self.tx(async (tx) => {
					const ofMeals = query(Meals)
						.where((row) => and(eq(row.diary, diary), gte(row.at, range.from), lte(row.at, `${range.to}T99`)))
						.orderBy((row) => row.at, "desc");
					const ofWeights = query(Weights)
						.where((row) => and(eq(row.diary, diary), gte(row.day, range.from), lte(row.day, range.to)))
						.orderBy((row) => row.day, "desc");
					const foundMeals = (await tx.page(meals, ofMeals, HISTORY_MAX)).items;
					const foundWeights = (await tx.page(weights, ofWeights, HISTORY_MAX)).items;
					return {
						meals: foundMeals.map(mealOf),
						weights: foundWeights.map(({ day, kg }) => ({ day, kg })),
						cut: foundMeals.length === HISTORY_MAX || foundWeights.length === HISTORY_MAX,
					};
				}, ctx),
			photo: ({ diary, id }, ctx) =>
				self.tx(async (tx) => (await tx.get(photos, { diary, meal: id }))?.jpeg ?? null, ctx),
			logMeal: ({ diary, meal: { photo, day, time, ...rest } }, ctx) =>
				self.tx(async (tx) => {
					checkDay(day);
					const row = { ...rest, id: uuidv7(), at: `${day}T${time}`, photo: photo !== undefined };
					tx.put(meals, { diary, ...row });
					if (photo !== undefined) tx.put(photos, { diary, meal: row.id, jpeg: photo });
					return mealOf(row);
				}, ctx),
			updateMeal: ({ diary, patch: { id, day, time, ...rest } }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(meals, { diary, id });
					if (row === undefined) throw invalid("args", `diet: no meal ${id}`);
					if (day !== undefined) checkDay(day);
					const next = { ...row, ...rest, at: `${day ?? row.at.slice(0, 10)}T${time ?? row.at.slice(11)}` };
					tx.put(meals, next);
					return mealOf(next);
				}, ctx),
			deleteMeal: ({ diary, id }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(meals, { diary, id })) === undefined) return false;
					tx.delete(meals, { diary, id });
					tx.delete(photos, { diary, meal: id });
					return true;
				}, ctx),
			logWeight: ({ diary, weight: { day, kg } }, ctx) =>
				self.tx(async (tx) => {
					checkDay(day);
					tx.put(weights, { diary, day, kg });
					return null;
				}, ctx),
			deleteWeight: ({ diary, day }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(weights, { diary, day })) === undefined) return false;
					tx.delete(weights, { diary, day });
					return true;
				}, ctx),
			setProfile: ({ diary, patch }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(profiles, { diary });
					const profile = { ...NO_PROFILE, ...row?.profile, ...patch };
					tx.put(profiles, { diary, profile, coach: row?.coach ?? "" });
					return profile;
				}, ctx),
			saveReview: ({ diary, review }, ctx) =>
				self.tx(async (tx) => {
					checkDay(review.from);
					checkDay(review.to);
					tx.put(reviews, { diary, at: Date.now(), review });
					return null;
				}, ctx),
			setCoach: ({ diary, session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(profiles, { diary });
					tx.put(profiles, { diary, profile: row?.profile ?? NO_PROFILE, coach: session });
					return null;
				}, ctx),
		};
	});
}
