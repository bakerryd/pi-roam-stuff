// The plugin's web facet: the document kind's page entry, drawn by this editor. The view keeps the built-in one's id,
// so tabs and addresses made with it open here. Also the tab of every pane, for a document's Rename….

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DocumentKind, DocumentView } from "@earendil-works/pi-roam/v1/markdown-documents";
import { Components, componentOf, DraftIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { PaneTab } from "@earendil-works/pi-roam/v1/web/layout";
import { messages } from "./messages.ts";
import { DocumentTab } from "./ui/document-tab.tsx";
import { DOCUMENT_READ, DocumentScreen } from "./ui/document-view.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, DocumentKind, {
		title: messages.message("kindTitle"),
		icon: DraftIcon,
		views: [
			{
				id: DocumentView,
				title: messages.message("view"),
				area: "main",
				component: DocumentScreen,
				read: DOCUMENT_READ,
				// Drawing it again drops the scroll and the undo history: another tab shown keeps it.
				keepMounted: true,
			},
		],
	});
	self.contribute(Components, [componentOf(PaneTab, DocumentTab, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});
