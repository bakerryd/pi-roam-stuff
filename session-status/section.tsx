// The Working, Waiting and Done groups. Rows are the sidebar's own (`RailRowView`), so a click opens the session and the row
// menu works. A group with no sessions stays and says so.

import { Button, SideNavigation, Text } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	BoltIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	type PagedHold,
	ReplyIcon,
	TaskAltIcon,
	useAction,
	useMessages,
	useSelection,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, type CSSProperties, type ReactNode, useId, useMemo, useState } from "react";
import { useAsking } from "./asking.ts";
import { messages } from "./messages.ts";
import { statusPlugin } from "./plugin.ts";
import styles from "./section.module.css";
import { isDone, UnseenSessions, WorkingSessions } from "./selections.ts";

type SessionRow = Pick<
	SelectionRow<WorkspaceId>,
	"row" | "kind" | "name" | "parent" | "touchedAt" | "attention" | "summary" | "marks"
>;

/** One list for the app's life, not one per page visited. */
const SCREEN = statusPlugin.id("rail");
const NO_ROWS: readonly SessionRow[] = [];
/** A folder's rows stand one level in. A custom property: CSSProperties has no field for it. */
const NESTED = { "--rail-depth": 1 } as CSSProperties;

/** Whether a folder is open, kept on this device. */
function useFold(name: string): readonly [boolean, () => void] {
	const key = `${statusPlugin.id(name)}.folded`;
	const [open, setOpen] = useState(() => localStorage.getItem(key) !== "true");
	const toggle = () => {
		localStorage.setItem(key, String(open));
		setOpen(!open);
	};
	return [open, toggle];
}

export function StatusSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const working = useSelection(WorkingSessions, { workspace: root, screen: SCREEN });
	const done = useSelection(UnseenSessions, { workspace: root, screen: SCREEN });
	const asking = useAsking();
	// A session asking the person something waits, even while its run goes on.
	const notAsking = (list: PagedHold<SessionRow>) =>
		(list.kind === "ready" ? list.rows : NO_ROWS).filter((row) => !asking.sessions.has(row.row));
	const running = notAsking(working);
	const finished = notAsking(done).filter(isDone);
	const waiting = [...asking.sessions];
	return (
		<>
			<Group
				empty={working.kind === "ready" && running.length === 0}
				list={working}
				Icon={BoltIcon}
				name="working"
				title={t("working")}
			>
				{running.map((row) => (
					<SessionItem key={row.row} model={model} row={row} />
				))}
			</Group>
			<Group
				empty={asking.ready && !asking.failed && waiting.length === 0}
				Icon={ReplyIcon}
				name="waiting"
				title={t("waiting")}
			>
				{waiting.map((session) => (
					<WaitingItem key={session} model={model} session={session} />
				))}
				{asking.failed ? (
					<SideNavigation.Item>
						<ErrorLine text={t("requestsFailed")} />
						<Button hierarchy="tertiary" onClick={asking.retry}>
							{t("retry")}
						</Button>
					</SideNavigation.Item>
				) : null}
			</Group>
			<Group
				empty={done.kind === "ready" && finished.length === 0}
				Icon={TaskAltIcon}
				list={done}
				name="done"
				title={t("done")}
			>
				{finished.map((row) => (
					<SessionItem key={row.row} model={model} row={row} />
				))}
			</Group>
		</>
	);
}

function Group({
	Icon,
	name,
	title,
	list,
	empty,
	children,
}: {
	readonly Icon: ComponentType;
	readonly name: string;
	readonly title: string;
	readonly list?: PagedHold<SessionRow>;
	readonly empty: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const label = useId();
	const [open, toggle] = useFold(name);
	const more = list?.kind === "ready" && list.moreAfter ? <More more={list.more} /> : null;
	// A guest may not list the sessions here.
	if (list?.kind === "unavailable") return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-session-status={name}>
			<SideNavigation.Group aria-labelledby={label} className={styles.group} role="group">
				<button aria-expanded={open} className={styles.folder} onClick={toggle} type="button">
					<span aria-hidden className={styles.icon}>
						<Icon />
					</span>
					<span className={styles.name} id={label}>
						{title}
					</span>
					<span aria-hidden className={styles.chevron}>
						<KeyboardArrowDownIcon />
					</span>
				</button>
				{list?.kind === "failed" ? <ErrorLine text={list.error} /> : null}
				{open ? (
					<div style={NESTED}>
						{empty && more === null ? <Text className={styles.none}>{t("none")}</Text> : null}
						<SideNavigation.List>
							{children}
							{more}
						</SideNavigation.List>
					</div>
				) : null}
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

function More({ more }: { readonly more: Extract<PagedHold<SessionRow>, { kind: "ready" }>["more"] }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<SideNavigation.Item>
			<Button hierarchy="tertiary" onClick={() => action.run(more)}>
				{t("more")}
			</Button>
			<ErrorLine text={action.error} />
		</SideNavigation.Item>
	);
}

function SessionItem({ row, model }: { readonly row: SessionRow; readonly model: RailModel }) {
	const railRow = useMemo(() => railRowOf(row), [row]);
	return (
		<SideNavigation.Item data-session-status-item={row.row}>
			<RailRowView model={model} row={railRow} />
		</SideNavigation.Item>
	);
}

const FACTS = ["info", "activity"] as const;

/** A session with an open request, read by itself: it may be running or not. */
function WaitingItem({ session, model }: { readonly session: WorkspaceId; readonly model: RailModel }) {
	const hold = useWorkspace(session, FACTS);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const info = data?.info;
	const activity = data?.activity;
	const row = useMemo<SessionRow | undefined>(() => {
		if (!info || !activity || info.parent === null) return undefined;
		const { touchedAt, summary } = activity;
		return {
			row: session,
			kind: info.kind,
			name: info.name,
			parent: info.parent,
			touchedAt,
			// A blocked run still counts as working: its row would show the working mark.
			attention: "needs-you",
			summary,
			marks: {},
		};
	}, [session, info, activity]);
	return row === undefined ? null : <SessionItem model={model} row={row} />;
}

/** A session's sidebar row, made as Pinned makes its own. */
function railRowOf({ row, kind, name, parent, touchedAt, attention, summary, marks }: SessionRow): RailRow {
	return {
		kind: "workspace",
		workspace: row,
		workspaceKind: kind,
		name,
		path: [parent, row],
		presence: { kind: "present", touchedAt, attention, summary, marks },
		access: undefined,
	};
}
