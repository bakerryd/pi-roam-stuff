// The dashboard drawn in the command menu: each account's limits, then tokens and cost per model.
import { Button, SearchDialog, Stack, Strong, Text } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useMessages, useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { type CSSProperties, useEffect, useState } from "react";
import { type Account, type Meter, type Row, type Snapshot, UsageKind } from "./contract.ts";
import { messages } from "./messages.ts";

const INFO = ["info"] as const;
const READ = ["snapshot"] as const;

export function Dashboard() {
	const { t } = useMessages(messages);
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	if (info?.present) return <InPi pi={info.workspace} />;
	return <Note text={pi.kind === "loading" ? t("loading") : t("unavailable")} />;
}

const Note = ({ text }: { readonly text: string }) => <SearchDialog.Message role="status">{text}</SearchDialog.Message>;

function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const listed = useThings(pi, { kind: UsageKind });
	const row = listed.kind === "ready" ? listed.rows[0] : undefined;
	const hold = useThing(UsageKind, pi, row === undefined ? undefined : idOf(UsageKind, row), READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const read = held?.can.read;
	const refresh = () => {
		if (read) action.run((ctx) => read.refresh(ctx));
	};
	// Once, when the dashboard can first read.
	const ready = read !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: only the first time it can.
	useEffect(refresh, [ready]);
	if (!held) return <Note text={hold.kind === "failed" ? hold.error : t("loading")} />;
	const snapshot: Snapshot = held.data.snapshot;
	if (snapshot.at === 0) return <Note text={action.error || t("loading")} />;
	return (
		<div style={{ padding: "8px 16px 16px", display: "flex", flexDirection: "column", gap: 20 }}>
			<Stack direction="row" gap="small" align="center">
				<Text>
					Updated {clock(snapshot.at)}
					{action.pending ? " · reading…" : ""}
				</Text>
				<Button density="compact" hierarchy="secondary" pending={action.pending} onClick={refresh}>
					{t("refresh")}
				</Button>
			</Stack>
			{action.error && <Text>{action.error}</Text>}
			{snapshot.accounts.map((account) => (
				<Limits key={account.name} account={account} />
			))}
			<Models rows={snapshot.rows} />
		</div>
	);
}

const faint: CSSProperties = { opacity: 0.6, fontSize: "0.85em" };
const track = "color-mix(in srgb, currentColor 14%, transparent)";
const fill = "#2b7fe0";

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const when = (at: number) =>
	new Date(at).toLocaleString([], {
		...(at - Date.now() > 6 * 86_400_000 ? { month: "short", day: "numeric" } : { weekday: "short" }),
		hour: "numeric",
		minute: "2-digit",
	});

function Limits({ account }: { readonly account: Account }) {
	return (
		<section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
			<div>
				<Strong>{account.name}</Strong> <span style={faint}>{account.plan}</span>
			</div>
			{account.error && (
				<div style={faint}>
					{account.error}
					{account.at > 0 && ` Showing ${when(account.at)}.`}
				</div>
			)}
			{account.meters.map((meter) => (
				<Bar key={meter.label} meter={meter} />
			))}
			{account.notes.map((note) => (
				<div key={note} style={faint}>
					{note}
				</div>
			))}
		</section>
	);
}

/** Where in its window a limit is now, as the marker on its bar says it. */
function now({ resetsAt, windowMs }: Meter): { share: number; text: string } | undefined {
	const left = resetsAt - Date.now();
	if (!windowMs || !resetsAt || left < 0 || left > windowMs) return undefined;
	const gone = windowMs - left;
	const days = windowMs / 86_400_000;
	const text =
		days >= 2
			? `Now: day ${Math.ceil(gone / 86_400_000)} of ${Math.round(days)}`
			: `Now: ${Math.floor(gone / 3_600_000)} hr ${Math.floor((gone % 3_600_000) / 60_000)} min of ${Math.round(windowMs / 3_600_000)} hr`;
	return { share: (100 * gone) / windowMs, text };
}

function Bar({ meter }: { readonly meter: Meter }) {
	const marker = now(meter);
	return (
		<div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 3fr) auto", gap: 12 }}>
			<div>
				<div>{meter.label}</div>
				{meter.resetsAt > 0 && <div style={faint}>Resets {when(meter.resetsAt)}</div>}
			</div>
			<div style={{ paddingTop: 6 }}>
				{meter.percent >= 0 && (
					<div style={{ position: "relative", height: 7, borderRadius: 4, background: track }}>
						<div
							style={{
								width: `${Math.min(100, meter.percent)}%`,
								height: "100%",
								borderRadius: 4,
								background: meter.percent >= 90 ? "#e5534b" : meter.percent >= 75 ? "#d29922" : fill,
							}}
						/>
						{marker && (
							<div
								style={{
									position: "absolute",
									left: `${marker.share}%`,
									top: -4,
									width: 2,
									height: 15,
									background: "currentColor",
								}}
							/>
						)}
					</div>
				)}
				{marker && <div style={{ ...faint, textAlign: "right", marginTop: 4 }}>{marker.text}</div>}
			</div>
			<div style={{ textAlign: "right", minWidth: 48 }}>{meter.value}</div>
		</div>
	);
}

const PERIODS = [
	{ days: 1, title: "Today" },
	{ days: 7, title: "7 days" },
	{ days: 30, title: "30 days" },
];

const dayBefore = (back: number) => {
	const date = new Date();
	date.setDate(date.getDate() - back);
	return date.toLocaleDateString("sv-SE");
};
const count = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const tokens = (row: Row) => row.input + row.output + row.cacheRead + row.cacheWrite;

type Total = Row & { total: number };

function Models({ rows }: { readonly rows: readonly Row[] }) {
	const [days, setDays] = useState(7);
	const query = useCommandMenuQuery().trim().toLowerCase();
	const matching = rows.filter((row) => `${row.app} ${row.model}`.toLowerCase().includes(query));
	const since = dayBefore(days - 1);
	const models = new Map<string, Total>();
	for (const row of matching) {
		if (row.day < since) continue;
		const key = `${row.app} ${row.model}`;
		const sum = models.get(key);
		if (!sum) models.set(key, { ...row, total: tokens(row) });
		else {
			sum.calls += row.calls;
			sum.input += row.input;
			sum.output += row.output;
			sum.cacheRead += row.cacheRead;
			sum.cacheWrite += row.cacheWrite;
			sum.total += tokens(row);
			if (row.cost >= 0) sum.cost = Math.max(sum.cost, 0) + row.cost;
		}
	}
	const list = [...models.values()].sort((a, b) => b.total - a.total);
	const most = Math.max(1, ...list.map((one) => one.total));
	const sum = list.reduce((n, one) => n + one.total, 0);
	const cost = list.reduce((n, one) => n + Math.max(0, one.cost), 0);

	const daily = Array.from({ length: 30 }, (_, i) => {
		const day = dayBefore(29 - i);
		return { day, total: matching.reduce((n, row) => (row.day === day ? n + tokens(row) : n), 0) };
	});
	const peak = Math.max(1, ...daily.map((one) => one.total));

	return (
		<section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
			<Strong>Model usage</Strong>
			<div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 48 }}>
				{daily.map((one) => (
					<div
						key={one.day}
						title={`${one.day}: ${count(one.total)} tokens`}
						style={{
							flex: 1,
							height: `${Math.max(3, (100 * one.total) / peak)}%`,
							background: one.total === 0 ? track : fill,
							opacity: one.day >= since ? 1 : 0.35,
							borderRadius: 2,
						}}
					/>
				))}
			</div>
			<Stack direction="row" gap="small" align="center">
				{PERIODS.map((period) => (
					<Button
						key={period.days}
						density="compact"
						hierarchy={days === period.days ? "primary" : "secondary"}
						onClick={() => setDays(period.days)}
					>
						{period.title}
					</Button>
				))}
				<Text>
					{count(sum)} tokens · ${cost.toFixed(2)}
				</Text>
			</Stack>
			{list.map((one) => (
				<div key={`${one.app} ${one.model}`}>
					<div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
						<span>
							{one.model} <span style={faint}>{one.app}</span>
						</span>
						<span>
							{count(one.total)}
							{one.cost >= 0 && ` · $${one.cost.toFixed(2)}`}
						</span>
					</div>
					<div style={{ height: 4, borderRadius: 2, background: track, margin: "3px 0" }}>
						<div
							style={{
								width: `${(100 * one.total) / most}%`,
								height: "100%",
								background: fill,
								borderRadius: 2,
							}}
						/>
					</div>
					<div style={faint}>
						{one.calls} calls · in {count(one.input)} · out {count(one.output)} · cache read{" "}
						{count(one.cacheRead)} · cache write {count(one.cacheWrite)}
					</div>
				</div>
			))}
			{list.length === 0 && <div style={faint}>No use in this period.</div>}
			<div style={faint}>
				Read from this machine's Pi, pi, Claude Code and Codex history. Cost is at API list prices, where recorded;
				a subscription doesn't charge it. Type to filter by model or app.
			</div>
		</section>
	);
}
