// The diary on the server: its store, and what the one diary is for a caller (the things layer admits; nothing here
// checks one).
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { DiaryKind, LIVE_MEALS, LIVE_WEIGHTS, NO_PROFILE } from "./contract.ts";
import { DietStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, DiaryKind, {
		implement: ({ thing, self }) => {
			const store = self.get(DietStore, {});
			const diary = { diary: thing };
			const read = () => self.liveQuery(store.profiles.one, diary, { first: 1 });
			let row: ReturnType<typeof read> | undefined;
			const settings = () => {
				row ??= read();
				return row;
			};
			return {
				meals: () =>
					self.derive([self.liveQuery(store.meals.newest, diary, { first: LIVE_MEALS })], ([{ rows }]) => rows),
				weights: () =>
					self.derive(
						[self.liveQuery(store.weights.newest, diary, { first: LIVE_WEIGHTS })],
						([{ rows }]) => rows,
					),
				review: () =>
					self.derive(
						[self.liveQuery(store.reviews.newest, diary, { first: 1 })],
						([{ rows }]) => rows[0] ?? null,
					),
				profile: () => self.derive([settings()], ([{ rows }]) => rows[0]?.profile ?? NO_PROFILE),
				coach: () => self.derive([settings()], ([{ rows }]) => rows[0]?.coach ?? ""),
				history: (range, ctx) => store.history({ ...diary, range }, ctx),
				photo: ({ id }, ctx) => store.photo({ ...diary, id }, ctx),
				logMeal: (meal, ctx) => store.logMeal({ ...diary, meal }, ctx),
				updateMeal: (patch, ctx) => store.updateMeal({ ...diary, patch }, ctx),
				deleteMeal: ({ id }, ctx) => store.deleteMeal({ ...diary, id }, ctx),
				logWeight: (weight, ctx) => store.logWeight({ ...diary, weight }, ctx),
				deleteWeight: ({ day }, ctx) => store.deleteWeight({ ...diary, day }, ctx),
				setProfile: (patch, ctx) => store.setProfile({ ...diary, patch }, ctx),
				saveReview: (review, ctx) => store.saveReview({ ...diary, review }, ctx),
				setCoach: ({ session }, ctx) => store.setCoach({ ...diary, session }, ctx),
			};
		},
	});
});
