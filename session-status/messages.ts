import { statusPlugin } from "./plugin.ts";

export const messages = statusPlugin.messages({
	en: {
		working: "Working",
		waiting: "Waiting",
		done: "Done",
		none: "None",
		more: "More",
		requestsFailed: "Couldn't check for open questions.",
		retry: "Try again",
	},
});
