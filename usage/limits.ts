// Subscription and credit limits, read from each provider with the sign-ins already on this machine.
// Claude Code's and Codex's sign-ins are only read, never refreshed: rotating them would sign those apps out.
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Meter } from "./contract.ts";

const run = promisify(execFile);
const HOUR = 3_600_000;
const WEEK = 168 * HOUR;

export type Read = { plan: string; meters: Meter[]; notes: string[] };

// biome-ignore lint/suspicious/noExplicitAny: wire input, read field by field.
type Json = any;

async function getJson(url: string, headers: Record<string, string>): Promise<Json> {
	const answer = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
	if (!answer.ok) throw new Error(`${new URL(url).host} answered ${answer.status}`);
	return answer.json();
}

const money = (amount: number) => `$${amount.toFixed(2)}`;
const meter = (label: string, percent: number, resetsAt?: string | number | null, windowMs = 0, value = ""): Meter => ({
	label,
	percent,
	value: value || (percent < 0 ? "" : `${Math.round(percent)}%`),
	resetsAt: resetsAt ? new Date(resetsAt).getTime() : 0,
	windowMs,
});
const words = (key: string) => key.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());

export async function claude(): Promise<Read> {
	const { stdout } = await run("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"], {
		timeout: 20_000,
	}).catch(() => {
		throw new Error("No Claude Code sign-in in the Keychain: run `claude` and sign in.");
	});
	const login = JSON.parse(stdout).claudeAiOauth;
	if (!login?.accessToken || login.expiresAt < Date.now())
		throw new Error("Claude Code's sign-in expired: open `claude` once to renew it.");
	const usage = await getJson("https://api.anthropic.com/api/oauth/usage", {
		authorization: `Bearer ${login.accessToken}`,
		"anthropic-beta": "oauth-2025-04-20",
		"user-agent": "claude-code/2.1.0",
	});

	const meters: Meter[] = [];
	for (const limit of usage.limits ?? []) {
		const scope = limit.scope?.model?.display_name ?? limit.scope?.surface;
		const label =
			limit.kind === "session"
				? "Current session"
				: limit.kind === "weekly_all"
					? "This week"
					: `${words(limit.kind)}${scope ? ` · ${scope}` : ""}`;
		const window = limit.group === "session" ? 5 * HOUR : limit.group === "weekly" ? WEEK : 0;
		meters.push(meter(label, limit.percent_precise ?? limit.percent, limit.resets_at, window));
	}
	// Credits and promotions come as further entries under changing names; show whichever carries an amount or a share.
	const covered = new Set(["five_hour", "seven_day", "extra_usage", "spend"]);
	for (const [key, entry] of Object.entries<Json>(usage)) {
		if (covered.has(key) || !entry || typeof entry !== "object") continue;
		if (usage.limits && /^seven_day_(opus|sonnet)$/.test(key)) continue;
		if (typeof entry.utilization !== "number" && typeof entry.limit_dollars !== "number") continue;
		const dollars =
			typeof entry.limit_dollars === "number"
				? `${money(entry.used_dollars ?? 0)} / ${money(entry.limit_dollars)}`
				: "";
		meters.push(meter(words(key), entry.utilization ?? -1, entry.resets_at, 0, dollars));
	}

	const notes: string[] = [];
	const extra = usage.extra_usage;
	if (extra?.is_enabled) {
		const unit = 10 ** (extra.decimal_places ?? 2);
		const limit = extra.monthly_limit == null ? "no limit" : money(extra.monthly_limit / unit);
		meters.push(
			meter(
				"Extra usage",
				extra.utilization ?? -1,
				null,
				0,
				`${money((extra.used_credits ?? 0) / unit)} / ${limit}`,
			),
		);
	} else notes.push("Extra usage: off");
	const shares: Json[] = usage.seven_day_breakdown?.rows ?? [];
	const used = shares.filter((share) => share.percent > 0);
	if (used.length > 0)
		notes.push(`This week by app: ${used.map((share) => `${share.display_name} ${share.percent}%`).join(" · ")}`);
	return { plan: words(login.subscriptionType ?? ""), meters, notes };
}

export async function codex(): Promise<Read> {
	const home = process.env.CODEX_HOME ?? join(homedir(), ".codex");
	const auth = JSON.parse(
		await readFile(join(home, "auth.json"), "utf8").catch(() => {
			throw new Error("Not signed in to Codex.");
		}),
	);
	if (!auth.tokens?.access_token) throw new Error("Codex uses an API key: it has no plan limits.");
	const usage = await getJson("https://chatgpt.com/backend-api/wham/usage", {
		authorization: `Bearer ${auth.tokens.access_token}`,
		"chatgpt-account-id": auth.tokens.account_id,
		"user-agent": "codex-cli",
	}).catch((error: Error) => {
		if (error.message.endsWith("401")) throw new Error("Codex's sign-in expired: run `codex login` to renew it.");
		throw error;
	});
	const meters: Meter[] = [];
	const add = (name: string, limits: Json) => {
		for (const window of [limits?.primary_window, limits?.secondary_window]) {
			if (!window) continue;
			const length = window.limit_window_seconds * 1000;
			const span = length >= WEEK ? "week" : `${Math.round(length / HOUR)} hours`;
			meters.push(meter(`${name}${span}`, window.used_percent, window.reset_at * 1000, length));
		}
	};
	add("This ", usage.rate_limit);
	for (const more of usage.additional_rate_limits ?? []) add(`${more.limit_name} · `, more.rate_limit);
	const notes = usage.credits?.has_credits ? [`Credits: ${usage.credits.balance}`] : [];
	return { plan: words(usage.plan_type ?? ""), meters, notes };
}

export type Radius = {
	gateway: string;
	principal: string;
	organization: string;
	token: () => Promise<string>;
};

export async function radius(access: Radius | undefined): Promise<Read> {
	if (!access) throw new Error("Not signed in to Radius.");
	const headers = { authorization: `Bearer ${await access.token()}` };
	const base = `${access.gateway}/v1/organizations/${encodeURIComponent(access.organization)}`;
	const [billing, membership, budgets] = await Promise.all([
		getJson(`${base}/billing`, headers),
		getJson(`${base}/billing/membership`, headers).catch(() => undefined),
		getJson(`${base}/budgets/usage`, headers).catch(() => undefined),
	]);
	const meters: Meter[] = [
		meter("Credit balance", -1, null, 0, `${money(billing.balance.available)} available`),
		meter("Charged this month", -1, billing.current_period.ends_at, 0, money(billing.current_period.actual_charged)),
	];
	let plan = "Pay as you go";
	for (const seat of membership?.seats ?? []) {
		if (seat.principal_id !== access.principal || seat.allowance == null) continue;
		const tier = membership.tiers?.find((one: Json) => one.id === seat.tier);
		plan = tier?.label ?? seat.tier;
		const share = seat.allowance > 0 ? (100 * (seat.used ?? 0)) / seat.allowance : 0;
		const value = `${money(seat.used ?? 0)} / ${money(seat.allowance)}`;
		meters.push(meter("Plan allowance", share, membership.membership?.current_period_end, 0, value));
	}
	for (const { budget, limits } of budgets?.overview?.budgets ?? []) {
		if (!budget.enabled) continue;
		for (const limit of limits) {
			for (const [whose, one] of [["per member", limit.perMember] as const, ["shared", limit.shared] as const]) {
				if (!one || one.used == null) continue;
				const value = `${money(one.used)} / ${money(one.limit)}`;
				const share = one.limit > 0 ? (100 * one.used) / one.limit : 100;
				const label = `${budget.name} · ${limit.period.replace("_", " ")} ${whose}`;
				meters.push(meter(label, share, one.resetAt, 0, value));
			}
		}
	}
	return { plan, meters, notes: [] };
}
