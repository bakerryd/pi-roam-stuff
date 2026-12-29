import { pathLinksPlugin } from "./plugin.ts";

export const messages = pathLinksPlugin.messages({
	en: {
		title: "Pi Path Links",
		note: "Agents can check a path on the conversation’s machine and return a file or folder shortcut. The tool does not read file contents.",
		hidden: "Path shortcuts are unavailable to agents here and below.",
		format: "Check and format paths",
	},
	de: {
		title: "Pi Path Links",
		note: "Agenten können einen Pfad auf dem Rechner der Unterhaltung prüfen und eine Datei oder einen Ordner verlinken. Das Werkzeug liest keine Dateiinhalte.",
		hidden: "Pfadlinks sind für Agenten hier und darunter nicht verfügbar.",
		format: "Pfade prüfen und formatieren",
	},
});
