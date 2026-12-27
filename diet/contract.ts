// The diary kind (`yren.diet.diary`): one per Pi, seeded when the plugin registers. It holds the meals, the weights, the
// goals, the newest review and which session is the dietary agent. Read sees them; Log changes them and includes Read.
// Agents reach it from any session (they are Participants on what comes down from Pi). Data only: every facet imports it.
import {
	arr,
	bool,
	type IdOf,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { dietPlugin } from "./plugin.ts";

/** A local calendar day, `YYYY-MM-DD`. */
export const Day = str({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" });
/** A local time of day, `HH:MM`. */
export const Time = str({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" });

export const MealType = oneOf("breakfast", "lunch", "dinner", "snack", "drink");
export type MealType = Static<typeof MealType>;

/** One food in a meal. */
export const FoodItem = obj({
	name: str({ min: 1, max: 200 }),
	portion: str({ max: 200 }),
	kcal: num({ min: 0, max: 10_000 }),
});

const kcal = num({ min: 0, max: 20_000 });
const grams = num({ min: 0, max: 2_000 });

/** What a meal says, all of it estimated by the agent that logged it. */
export const MEAL_FIELDS = {
	day: Day,
	time: Time,
	type: MealType,
	name: str({ min: 1, max: 200 }),
	items: arr(FoodItem, { max: 50 }),
	kcal,
	protein: grams,
	carbs: grams,
	fat: grams,
	fiber: grams,
	/** Assumptions behind the estimate, or what the person said about the meal; may be empty. */
	note: str({ max: 2_000 }),
};

export const Meal = obj({ id: str({ min: 1, max: 100 }), ...MEAL_FIELDS, photo: bool() });
export type Meal = Static<typeof Meal>;

/** A picture's bytes as base64 JPEG, small (the worker shrinks it). */
export const Photo = str({ max: 1_500_000 });

export const NewMeal = obj({ ...MEAL_FIELDS, photo: opt(Photo) });
export const MealPatch = obj({
	id: str({ min: 1, max: 100 }),
	day: opt(MEAL_FIELDS.day),
	time: opt(MEAL_FIELDS.time),
	type: opt(MEAL_FIELDS.type),
	name: opt(MEAL_FIELDS.name),
	items: opt(MEAL_FIELDS.items),
	kcal: opt(kcal),
	protein: opt(grams),
	carbs: opt(grams),
	fat: opt(grams),
	fiber: opt(grams),
	note: opt(MEAL_FIELDS.note),
});

/** A weigh-in: one per day, the day's last one. */
export const Kilograms = num({ min: 20, max: 500 });
export const Weight = obj({ day: Day, kg: Kilograms });
export type Weight = Static<typeof Weight>;

const PROFILE_FIELDS = {
	heightCm: union([num({ min: 50, max: 260 }), nul()]),
	birthYear: union([int({ min: 1900, max: 2100 }), nul()]),
	sex: union([oneOf("female", "male"), nul()]),
	activity: union([oneOf("sedentary", "light", "moderate", "active", "very active"), nul()]),
	goalKg: union([num({ min: 20, max: 500 }), nul()]),
	kcalTarget: union([num({ min: 500, max: 10_000 }), nul()]),
	proteinTarget: union([num({ min: 0, max: 1_000 }), nul()]),
	carbsTarget: union([num({ min: 0, max: 2_000 }), nul()]),
	fatTarget: union([num({ min: 0, max: 1_000 }), nul()]),
	fiberTarget: union([num({ min: 0, max: 300 }), nul()]),
	/** Allergies, dislikes, conditions, goals in words. */
	notes: str({ max: 4_000 }),
};

/** The person's goals and what the estimates need of them; `null`: not said. */
export const Profile = obj(PROFILE_FIELDS);
export type Profile = Static<typeof Profile>;

export const ProfilePatch = obj({
	heightCm: opt(PROFILE_FIELDS.heightCm),
	birthYear: opt(PROFILE_FIELDS.birthYear),
	sex: opt(PROFILE_FIELDS.sex),
	activity: opt(PROFILE_FIELDS.activity),
	goalKg: opt(PROFILE_FIELDS.goalKg),
	kcalTarget: opt(PROFILE_FIELDS.kcalTarget),
	proteinTarget: opt(PROFILE_FIELDS.proteinTarget),
	carbsTarget: opt(PROFILE_FIELDS.carbsTarget),
	fatTarget: opt(PROFILE_FIELDS.fatTarget),
	fiberTarget: opt(PROFILE_FIELDS.fiberTarget),
	notes: opt(PROFILE_FIELDS.notes),
});

export const NO_PROFILE: Profile = {
	heightCm: null,
	birthYear: null,
	sex: null,
	activity: null,
	goalKg: null,
	kcalTarget: null,
	proteinTarget: null,
	carbsTarget: null,
	fatTarget: null,
	fiberTarget: null,
	notes: "",
};

/** What a review says of the days it covers. */
const REVIEW_FIELDS = {
	from: Day,
	to: Day,
	summary: str({ min: 1, max: 4_000 }),
	suggestions: arr(str({ min: 1, max: 1_000 }), { min: 1, max: 10 }),
};
export const NewReview = obj(REVIEW_FIELDS);
export const Review = obj({ at: int(), ...REVIEW_FIELDS });
export type Review = Static<typeof Review>;

/** Days asked for, both ends included. */
export const Range = obj({ from: Day, to: Day });
export const History = obj({ meals: arr(Meal), weights: arr(Weight), cut: bool() });

/** How many of the newest meals and weigh-ins the page holds live; older ones come with `history`. */
export const LIVE_MEALS = 400;
export const LIVE_WEIGHTS = 800;
/** The most meals one `history` answers. */
export const HISTORY_MAX = 1_000;

export const DiaryView = dietPlugin.view("diary");
export const DietApp = dietPlugin.app("app");

export const DiaryKind = dietPlugin.thing("diary", {
	version: 1,
	state: {
		meals: arr(Meal),
		weights: arr(Weight),
		profile: Profile,
		review: union([Review, nul()]),
		/** The dietary agent's session; `""` until the person starts it. */
		coach: str(),
	},
	methods: {
		history: method(Range, History),
		photo: method(obj({ id: str() }), union([Photo, nul()])),
		logMeal: method(NewMeal, Meal),
		updateMeal: method(MealPatch, Meal),
		deleteMeal: method(obj({ id: str() }), bool()),
		logWeight: method(Weight),
		deleteWeight: method(obj({ day: Day }), bool()),
		setProfile: method(ProfilePatch, Profile),
		saveReview: method(NewReview),
		setCoach: method(obj({ session: str({ max: 200 }) })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["meals", "weights", "profile", "review", "coach", "history", "photo"],
			atLeast: viewer,
		},
		log: {
			label: messages.message("tickLog"),
			gives: [
				"read",
				"logMeal",
				"updateMeal",
				"deleteMeal",
				"logWeight",
				"deleteWeight",
				"setProfile",
				"saveReview",
			],
			atLeast: participant,
		},
		manage: { label: messages.message("tickManage"), for: "people", gives: ["setCoach"], atLeast: participant },
	},
	seed: { name: "Diet diary", input: {} },
});

export type DiaryId = IdOf<typeof DiaryKind>;
export const DiaryId = str<DiaryId>();
