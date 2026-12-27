import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { messages } from "./messages.ts";
import { statusPlugin } from "./plugin.ts";
import { StatusSection } from "./section.tsx";

export default defineFacet((_host, self) => {
	// Between Pinned (10) and the tree (50).
	self.contribute(CodingRailSections, [
		{ slot: "body", part: statusPlugin.id("groups"), order: 20, component: StatusSection },
	]);
	self.contribute(Translations, messages.translations);
});
