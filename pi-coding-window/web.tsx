import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { windowMessages } from "./messages.ts";
import { WindowComposer } from "./start-composer.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, windowMessages.translations);
	self.contribute(Components, [componentOf(StartComposer, WindowComposer, { replaces: true })]);
});
