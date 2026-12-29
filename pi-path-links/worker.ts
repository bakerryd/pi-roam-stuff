import { agentTool, bool, type Context, contribute, defineFacet, invalid, obj, str } from "@earendil-works/pi-roam/v1";
import { conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import { CODEMODE_TOOL_NAME, type ConversationId, defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	HarnessPlugins,
	SessionHarness,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { pathTools, tools } from "./contract.ts";
import { links } from "./links.ts";
import { pathLinksPlugin } from "./plugin.ts";

const format = agentTool(pathTools.name, "format");
const guidance = `When sharing file or folder shortcuts, use ${format} with the exact path on the session machine. For a mapped drive and UNC working folder, first verify the drive's DisplayRoot and use the matching logical share. Return chat verbatim (copyOnly means plain text). In session documents use editor only with yren.doc-editor loaded, otherwise chat. Repeat the chat shortcut in your reply. If a target is unavailable, keep its original path as text and say so. Never substitute a localhost or file:// hyperlink.`;

export function formatTool(locationOf: (id: ConversationId, context: Context) => Promise<Location | undefined>) {
	return defineTool({
		name: format,
		description:
			"Check a file or folder by path (absolute or relative to this conversation) on its machine. Returns chat (inline Markdown), copyOnly, folder and editor (native Markdown only for yren.doc-editor session documents). No file contents read. Use the logical share rather than a mapped drive if the working folder is UNC.",
		parameters: obj({ path: str({ min: 1, max: 4096 }) }),
		structuredOutputSchema: obj({ chat: str(), copyOnly: bool(), folder: bool(), editor: str() }),
		replay: "safe",
		execute: async ({ path }, api, context) => {
			const env = api.env;
			const location = await locationOf(api.conversationId, context);
			if (!env || !location || location.folder !== env.cwd)
				throw invalid("args", "No matching working folder on the conversation machine.");
			if (/[\r\n\0]/.test(path) || /^[a-z]+:\/\//i.test(path))
				throw invalid("args", "Supply a filesystem path, not a URL or multi-line text.");
			const info = await env.fileInfo(path, context);
			if (!info.ok) throw invalid("args", `Cannot check path: ${info.error.code}`);
			if (info.value.kind === "symlink") throw invalid("args", "Use the verified target of the symbolic link.");
			return answered(links(env.cwd, info.value.path, info.value.kind === "directory", location.machine));
		},
	});
}

export default defineFacet((host, self) => {
	switchesTools(self, pathTools, {
		description: "Pi Path Links: check and format file or folder shortcuts for Pi chat and documents.",
		names: tools,
		seed: "Pi Path Links",
	});
	contribute(host, pathLinksPlugin.id("agent"), (part) => {
		const harness = part.registry(SessionHarness);
		switchedTools(part, pathTools, [
			formatTool(async (id, ctx) => harness.value?.location(conversationKey(id), ctx)),
		]);
	});
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: pathLinksPlugin.id("shortcuts"),
			sections: [
				section("pi_path_links", ({ agent }) =>
					agent.tools.some((t) => t.name === CODEMODE_TOOL_NAME) && agent.callable.some((t) => t.name === format)
						? guidance
						: undefined,
				),
			],
		}),
	]);
});
