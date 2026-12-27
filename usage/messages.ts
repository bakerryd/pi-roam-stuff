// The plugin's texts people read.

import { usagePlugin } from "./plugin.ts";

export const messages = usagePlugin.messages({
	en: {
		kindTitle: "Usage",
		tickRead: "See usage",
		command: "Usage dashboard",
		searchTerms: "model limits tokens cost quota Claude Codex Radius",
		refresh: "Refresh",
		loading: "Reading usage…",
		unavailable: "Only this Pi's owner can see usage.",
	},
});
