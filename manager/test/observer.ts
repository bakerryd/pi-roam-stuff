// Test-only, shipped to a temporary worker alongside the unmodified plugin. Observe the request after Manager's
// hook, keeping only booleans and hook order. No writes to the transcript or request and no extra agent tool.
import {
	arr,
	bool,
	contribute,
	defineFacet,
	method,
	obj,
	plugin,
	Session,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import {
	admitBySessionAccess,
	defineExtension,
	type Extension,
	GenerationTask,
	hook,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";

const observer = plugin("zz.manager-observer");
export const Attempts = observer.remote("attempts", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		list: method(obj({}), arr(obj({ injected: bool(), saved: bool(), managerTools: bool(), order: str() }))),
	},
	ticks: { read: { gives: ["list"] } },
});

export default defineFacet((host) => {
	const samples: { injected: boolean; saved: boolean; managerTools: boolean; order: string }[] = [];
	host.serve(Attempts, () => ({ list: async () => [...samples] }), { admit: admitBySessionAccess(Attempts) });
	// A static contribution precedes the session's bound extensions. Append once, after the Manager hook.
	contribute(host, observer.id("probe"), (self) => {
		const installed = self.writable<readonly Extension[]>([]);
		const inspect = defineExtension({
			name: observer.id("inspect"),
			hooks: [
				hook(GenerationTask, {
					async beforeRequest({ messages }, api, context) {
						const question = JSON.stringify(messages.findLast((item) => item.role === "user")?.content);
						const tools = messages.flatMap((item) => (item.role === "system" ? (item.toolsAdded ?? []) : []));
						samples.push({
							injected: question?.includes("<manager_data") ?? false,
							saved: question?.includes("marigold") ?? false,
							managerTools: tools.some((tool) => tool.name === "yren__manager__memory"),
							order: (await api.agent(context)).extensions
								.filter((item) => item.name.includes("manager"))
								.map((item) => item.name)
								.join(","),
						});
						return undefined;
					},
				}),
			],
		});
		self.on(self.registry(HarnessPlugins), ({ value }) => {
			if (value.has("yren.manager.assistant") && !installed.value.length) installed.set([inspect]);
		});
		self.contribute(HarnessPlugins, installed);
	});
});
