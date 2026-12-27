// The plugin's texts people read.

import { replyPlugin } from "./plugin.ts";

export const messages = replyPlugin.messages({
	en: {
		replies: "Replies",
		replyMention: "reply to a part of an answer",
		reply: "Reply",
		placeholder: "Reply to Pi",
		add: "Add to message",
		save: "Save changes",
		send: "Send reply",
		edit: "Edit reply",
		remove: "Remove reply",
	},
	de: {
		replies: "Antworten",
		replyMention: "Antwort auf einen Teil einer Antwort",
		reply: "Antworten",
		placeholder: "Pi antworten",
		add: "Zur Nachricht hinzufügen",
		save: "Änderungen speichern",
		send: "Antwort senden",
		edit: "Antwort bearbeiten",
		remove: "Antwort entfernen",
	},
});
