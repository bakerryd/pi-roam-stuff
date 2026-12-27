// The usage kind (`yren.usage.dashboard`): one in Pi, holding the last snapshot of limits and token use.
// Admins only: it shows the owner's accounts.
import { admin, arr, method, num, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";

/** One limit or figure. `percent` -1: no bar. `resetsAt` 0: unknown. `windowMs` 0: no time marker. */
export const Meter = obj({
	label: str(),
	percent: num(),
	value: str(),
	resetsAt: num(),
	windowMs: num(),
});
export type Meter = Static<typeof Meter>;

/** An account's limits. `at`: when `meters` were read (0: never). `error` "": the last read worked. */
export const Account = obj({
	name: str(),
	plan: str(),
	at: num(),
	error: str(),
	meters: arr(Meter),
	notes: arr(str()),
});
export type Account = Static<typeof Account>;

/** One model's use through one app on one day (local time). `cost` -1: the app records none. */
export const Row = obj({
	day: str(),
	app: str(),
	model: str(),
	calls: num(),
	input: num(),
	output: num(),
	cacheRead: num(),
	cacheWrite: num(),
	cost: num(),
});
export type Row = Static<typeof Row>;

export const Snapshot = obj({ at: num(), accounts: arr(Account), rows: arr(Row) });
export type Snapshot = Static<typeof Snapshot>;

export const UsageKind = usagePlugin.thing("dashboard", {
	version: 1,
	seed: { name: "Usage", input: {} },
	input: obj({}),
	state: { snapshot: Snapshot },
	methods: {
		/** Reads every source again (at most once a minute). */
		refresh: method(),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["snapshot", "refresh"], atLeast: admin },
	},
});
