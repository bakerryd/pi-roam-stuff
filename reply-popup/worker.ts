// Replies on a session's worker: what the agent reads of a reply's mention. All of it is in the subject.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { ReplyMention } from "./contract.ts";
import { expansionOf } from "./reply-text.ts";

export default defineFacet((_host, self) => {
	mentionExpander(self, ReplyMention, {
		ids: () => [],
		available: () => ({ kind: "readable" }),
		expand: async (subject) => ({
			kind: "expanded",
			attributes: [],
			content: [{ type: "text", text: expansionOf(subject) }],
		}),
	});
});
