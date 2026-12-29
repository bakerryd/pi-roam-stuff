import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, LinkIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { pathTools, tools } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	switchesPage(self, pathTools, {
		makeRow: CheckRow,
		title: messages.message("title"),
		icon: LinkIcon,
		switches: tools,
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
		labels: { format: { label: messages.message("format") } },
	});
});
