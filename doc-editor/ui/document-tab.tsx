// A tab of a pane layout, as Pi's own draws it (its `tab-bar.tsx`), with Rename… first in a document's menu. A
// replacement of the tab gets the tab's model and never the built-in one, so every tab is drawn here: a change of Pi's
// tab is to be followed.

import { IconButton, Tabs } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	CloseIcon,
	ContextMenu,
	DraftIcon,
	RowSheet,
	useMessages,
	usePopup,
	useTargetNames,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { messages as layoutMessages, type PaneId, type PaneTabProps } from "@earendil-works/pi-roam/v1/web/layout";
import { useMemo, useState } from "react";
import { messages } from "../messages.ts";
import styles from "./document-tab.module.css";

/** The middle mouse button. */
const MIDDLE = 1;

/** What the coding app's pane of a thing is called, before the thing's id. */
const THING_PANE = "thing:";

/** The tab. */
export function DocumentTab({ tab, index, tabs, actions }: PaneTabProps) {
	const { t } = useMessages(layoutMessages);
	const popup = usePopup();
	const { pane, icon: Icon } = tab;
	const document = useDocumentOf(pane);
	const [renaming, setRenaming] = useState(false);
	return (
		<>
			<ContextMenu.Root popup={popup}>
				<ContextMenu.Trigger
					render={
						<span
							{...tab.mark}
							className={styles.tab}
							data-active={tab.active ? "" : undefined}
							data-pane-pending={tab.pending ? "" : undefined}
						/>
					}
				>
					{/* A press, not Tabs' value change: a press on the tab in use still makes its pane the focus. */}
					<Tabs.Tab
						className={styles.tabButton}
						value={pane}
						onAuxClick={(event) => {
							if (event.button === MIDDLE && tab.closable) actions.close([pane]);
						}}
						onClick={() => actions.show(pane)}
						onDoubleClick={() => {
							if (tab.pending) actions.keep(pane);
						}}
						onPointerDown={(event) => actions.drag(pane, event)}
					>
						{Icon === undefined ? null : (
							<span aria-hidden="true" className={styles.icon}>
								<Icon />
							</span>
						)}
						<span className={styles.title} data-pane-title="">
							{tab.title}
						</span>
						{tab.unseen ? <span className={styles.unseenLabel}>, {t("unseen")}</span> : null}
					</Tabs.Tab>
					{tab.closable || tab.unseen ? (
						<span className={styles.trail}>
							{tab.unseen ? <span aria-hidden="true" className={styles.unseen} data-pane-unseen={pane} /> : null}
							{tab.closable ? (
								<IconButton
									aria-label={t("close", tab.title)}
									className={styles.close}
									data-pane-close={pane}
									onClick={() => actions.close([pane])}
								>
									<CloseIcon />
								</IconButton>
							) : null}
						</span>
					) : null}
				</ContextMenu.Trigger>
				<ContextMenu.Portal>
					<ContextMenu.Positioner>
						<ContextMenu.Popup data-pane-menu={pane}>
							{document === undefined ? null : (
								<RenameItem document={document} onRename={() => setRenaming(true)} />
							)}
							{closeItems(index, tabs).map((item) => (
								<ContextMenu.Item
									disabled={item.disabled}
									key={item.label}
									onClick={() => actions.close(item.closes())}
								>
									{t(item.label)}
								</ContextMenu.Item>
							))}
						</ContextMenu.Popup>
					</ContextMenu.Positioner>
				</ContextMenu.Portal>
			</ContextMenu.Root>
			{renaming && document !== undefined ? (
				<RenameSheet document={document} onClose={() => setRenaming(false)} />
			) : null}
		</>
	);
}

type Document = NonNullable<ReturnType<typeof useDocumentOf>>;

/** The document pane `pane` shows, `undefined` for any other pane. */
function useDocumentOf(pane: PaneId) {
	const things = useMemo(
		() => (pane.startsWith(THING_PANE) ? [pane.slice(THING_PANE.length) as ThingId] : []),
		[pane],
	);
	const row = useTargetNames({ things }).things.get(things[0]!);
	return row?.kind === DocumentKind.name ? row : undefined;
}

/** The place's Rename, held while the caller shows: a document is renamed where it lives. */
function useRename({ workspace }: Document) {
	const held = useWorkspace(workspace, NO_READ);
	return { loading: held.kind === "loading", rename: held.kind === "ready" ? held.held.can.rename : undefined };
}

const NO_READ = [] as const;

/** Rename…, for whoever may; off until that is known. */
function RenameItem({ document, onRename }: { readonly document: Document; readonly onRename: () => void }) {
	const { t } = useMessages(messages);
	const { loading, rename } = useRename(document);
	if (!loading && rename === undefined) return null;
	return (
		<>
			<ContextMenu.Item data-doc-tab-rename="" disabled={loading} onClick={onRename}>
				{t("rename")}
			</ContextMenu.Item>
			<ContextMenu.Separator />
		</>
	);
}

/** The name as a field: Enter or leaving it saves, Escape leaves it as it was, a refusal shows under it. */
function RenameSheet({ document, onClose }: { readonly document: Document; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { rename } = useRename(document);
	return (
		<RowSheet
			data={{ "data-doc-rename": "" }}
			Icon={DraftIcon}
			line={t("kindTitle")}
			onClose={onClose}
			onRename={
				rename === undefined ? undefined : (name, ctx) => rename.renameThing({ thing: document.thing, name }, ctx)
			}
			rename="only"
			title={document.name}
		>
			{() => null}
		</RowSheet>
	);
}

type Band = PaneTabProps["tabs"];

/** The menu's ways to close, as Pi's own tab has them; what each closes is found at its click. */
function closeItems(index: number, tabs: Band) {
	const tab = tabs[index]!;
	const closable = (of: Band): readonly PaneId[] => of.flatMap((each) => (each.closable ? [each.pane] : []));
	const close = { label: "closeTab", disabled: !tab.closable, closes: () => [tab.pane] as readonly PaneId[] } as const;
	if (tabs.length === 1) return [close];
	const right = tabs.slice(index + 1);
	return [
		close,
		{ label: "closeOthers", disabled: false, closes: () => closable(tabs.filter((other) => other !== tab)) },
		{ label: "closeRight", disabled: !right.some((other) => other.closable), closes: () => closable(right) },
		{ label: "closeAll", disabled: false, closes: () => closable(tabs) },
	] as const;
}
