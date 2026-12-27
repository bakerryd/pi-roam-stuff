// The diet plugin on the page: the diary's view, the app that shows it, its texts.
import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, MonitoringIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { DiaryKind, DiaryView, DietApp } from "./contract.ts";
import { DIARY_READ, DiaryScreen } from "./diary-view.tsx";
import { DietAppView, dietRoute } from "./diet-app.tsx";
import { messages } from "./messages.ts";

type CardText =
	| "cardOverview"
	| "cardHistory"
	| "cardLogMeal"
	| "cardUpdateMeal"
	| "cardDeleteMeal"
	| "cardLogWeight"
	| "cardProfile"
	| "cardReview";

export default defineFacet((_host, self) => {
	thingPage(self, DiaryKind, {
		title: messages.message("kindTitle"),
		icon: MonitoringIcon,
		views: [
			{
				id: DiaryView,
				title: messages.message("view"),
				area: "main",
				component: DiaryScreen,
				read: DIARY_READ,
				keepMounted: true,
			},
		],
	});
	appView(self, {
		id: DietApp,
		title: messages.message("app"),
		icon: MonitoringIcon,
		component: DietAppView,
		route: dietRoute,
	});
	const card = (verb: string, kind: "read" | "edit", said: CardText) =>
		toolCard(self, agentTool(DiaryKind.name, verb), {
			describe: () => ({ kind, verb: messages.message(said), object: undefined }),
		});
	card("overview", "read", "cardOverview");
	card("history", "read", "cardHistory");
	card("update_meal", "edit", "cardUpdateMeal");
	card("delete_meal", "edit", "cardDeleteMeal");
	card("log_weight", "edit", "cardLogWeight");
	card("set_profile", "edit", "cardProfile");
	card("save_review", "edit", "cardReview");
	card("log_meal", "edit", "cardLogMeal");
	self.contribute(Translations, messages.translations);
});
