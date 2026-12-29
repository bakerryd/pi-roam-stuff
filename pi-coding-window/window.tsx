// Before a view is chosen there is one permanent tab and no session layout to persist.
import { IconButton, Tabs } from "@earendil-works/elanor-react";
import { messages } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	Menu,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { SessionStripView, type SessionTabEntry } from "@earendil-works/pi-roam/v1/web/coding";
import { type PaneId, PaneLayout, paneTree } from "@earendil-works/pi-roam/v1/web/layout";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useRef } from "react";
import styles from "./window.module.css";

const CHAT = "transcript" as PaneId;
const tree = paneTree([CHAT]);
const unchanged = () => {};

type Actions = { readonly disabled: boolean; readonly open: (part: string) => void };

export function DraftWindow({ children, ...actions }: Actions & { readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const parts = useRegistry(SessionParts);
	const area = useRef<HTMLDivElement>(null);
	const title = t("chat");
	// The same view providers, order and localized titles as a session. No session-owned things yet.
	const entries: SessionTabEntry[] = [];
	for (const entry of parts ?? []) {
		if (entry.slot === "side" && entry.opens === "menu") {
			entries.push({ part: entry.part, title: text(entry.title), icon: entry.icon });
		}
	}
	if (narrow) {
		return (
			<Tabs.Root className={styles.window} data-pi-coding-window="" ref={area} value={CHAT}>
				<div inert={actions.disabled}>
					<SessionStripView
						tabs={{
							area,
							views: [
								{
									pane: CHAT,
									kind: "transcript",
									title,
									icon: undefined,
									unseen: false,
									closable: false,
									pending: false,
									shown: true,
								},
							],
							shown: CHAT,
							show: unchanged,
							close: unchanged,
							keep: unchanged,
							entries,
							things: { kind: "ready", rows: [] },
							make: undefined,
							open: (pick) => {
								if (!actions.disabled && pick.kind === "part") actions.open(pick.part);
							},
						}}
					/>
				</div>
				<Tabs.Panel className={styles.body} keepMounted value={CHAT}>
					{children}
				</Tabs.Panel>
			</Tabs.Root>
		);
	}
	return (
		<div className={styles.window} data-pi-coding-window="">
			<PaneLayout
				extendIntoTitleBar
				focused={CHAT}
				groupEnd={
					entries.length === 0 ? undefined : (group) => <AddView group={group} entries={entries} {...actions} />
				}
				onChange={unchanged}
				onClose={unchanged}
				onFocus={unchanged}
				panes={[{ pane: CHAT, title, closable: false, content: <div className={styles.body}>{children}</div> }]}
				tree={tree}
			/>
		</div>
	);
}

/** Showing or dismissing this menu never starts a session. Only choosing an entry does. */
function AddView({
	group,
	entries,
	disabled,
	open,
}: Actions & { readonly group: string; readonly entries: readonly SessionTabEntry[] }) {
	const { t } = useMessages(messages);
	return (
		<Menu.Root>
			<Menu.Trigger
				disabled={disabled}
				render={<IconButton aria-label={t("addView")} data-coding-add={group} hierarchy="tertiary" />}
			>
				<AddIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup className={styles.menu} data-coding-add-menu="">
						{entries.map(({ icon: Icon, part, title }) => (
							<Menu.Item data-coding-add-item={part} icon={<Icon />} key={part} onClick={() => open(part)}>
								{title}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
