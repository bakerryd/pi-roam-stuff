// The usage plugin on the page: the Cmd+K command opening the dashboard in the menu.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, type Command, command, pageHold, thingPage, useCommand } from "@earendil-works/pi-roam/v1/web";
import { UsageKind } from "./contract.ts";
import { Dashboard } from "./dashboard.tsx";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";

const ShowUsage: Command = {
	id: usagePlugin.id("show"),
	title: messages.message("command"),
	searchTerms: [messages.message("searchTerms")],
	priority: 1,
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, UsageKind, { title: messages.message("kindTitle"), icon: AddIcon, views: [] });
	command(self, ShowUsage);
	pageHold(self, function UsageCommandHold() {
		useCommand(ShowUsage, () => ({ page: <Dashboard /> }));
		return null;
	});
});
