// The usage kind on the server: its snapshot, and reading every source again.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccess } from "@earendil-works/pi-roam/v1/server/radius";
import { type Account, Snapshot, UsageKind } from "./contract.ts";
import { claude, codex, type Read, radius } from "./limits.ts";
import { rows } from "./logs.ts";
import { usagePlugin } from "./plugin.ts";

const Last = usagePlugin.thingValue(UsageKind, "snapshot", {
	version: 1,
	schema: Snapshot,
	empty: { at: 0, accounts: [], rows: [] },
});

const FRESH_MS = 60_000;

export default defineFacet((host) => {
	thingServer(host, UsageKind, {
		values: [Last],
		implement: ({ thing, self }) => {
			const last = Last.at(self, thing);
			const access = self.registry(RadiusAccess);
			return {
				snapshot: () => last.value,
				refresh: async (ctx) => {
					const before = last.value.value;
					if (Date.now() - before.at < FRESH_MS) return null;
					// A source that fails keeps what it showed last, with why.
					const account = async (name: string, read: () => Promise<Read>): Promise<Account> => {
						try {
							return { name, at: Date.now(), error: "", ...(await read()) };
						} catch (error) {
							const kept = before.accounts.find((one) => one.name === name);
							const why = error instanceof Error ? error.message : String(error);
							return { name, plan: "", at: 0, meters: [], notes: [], ...kept, error: why };
						}
					};
					const signedIn = access.value;
					const [accounts, used] = await Promise.all([
						Promise.all([
							account("Claude", claude),
							account("Codex", codex),
							account("Radius", () => radius(signedIn && { ...signedIn, token: () => signedIn.token(ctx) })),
						]),
						rows(),
					]);
					await last.update(() => ({ at: Date.now(), accounts, rows: used }), ctx);
					return null;
				},
			};
		},
	});
});
