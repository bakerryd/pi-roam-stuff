// Dragging a session or project row of the coding sidebar onto a project moves it there; onto the Archive fold, open or
// folded, archives it; onto the tree outside every project, moves it to the sidebar's root. The built-in rows are draggable already (their drag carries a mention for the
// composer, which stays): this adds the drop side, read off the rows' `data-coding-*` attributes. A move that takes
// nothing away runs at once; any other asks first.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, SheetFrame, useAction, useLinks, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type MoveRead, useDialog, useMove, useMoveRead } from "@earendil-works/pi-roam/v1/web/kit";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMarks } from "./marks.ts";

/** The Archive as a drop's target: no workspace, so no id. */
const ARCHIVE = Symbol("archive");
type Target = WorkspaceId | typeof ARCHIVE;
/** `shown`: the page shows the dragged row, or something in it. */
type Drop = { readonly workspace: WorkspaceId; readonly to: Target; readonly shown: boolean };
type Done = (error?: string) => void;
type Report = Extract<MoveRead, { readonly kind: "ready" }>["report"];

/** Takes drops on the rail around `anchor`; draws only a refusal or the question before a move that takes things. */
export function DragMove({ anchor }: { readonly anchor: RefObject<HTMLElement | null> }) {
	const [over, setOver] = useState<Target>();
	const [drop, setDrop] = useState<Drop>();
	const [error, setError] = useState<string>();
	const busy = drop !== undefined;

	useEffect(() => {
		const rail = anchor.current?.closest<HTMLElement>("[data-coding-rail]");
		if (!rail || busy) return;
		let source: HTMLElement | undefined;
		const start = (event: DragEvent) => {
			const row = event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-coding-row]") : null;
			source = row !== null && rail.contains(row) ? row : undefined;
			if (source === undefined || event.dataTransfer === null) return;
			// The row's own handler, run before this one, allows only a copy (its mention).
			event.dataTransfer.effectAllowed = "copyMove";
			setError(undefined);
		};
		const move = (event: DragEvent) => {
			const to = source && targetOf(source, event, rail);
			setOver(to);
			if (to === undefined) return;
			event.preventDefault();
			if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "move";
		};
		const dropped = (event: DragEvent) => {
			const to = source && targetOf(source, event, rail);
			if (source === undefined || to === undefined) return;
			event.preventDefault();
			const workspace = source.dataset.codingRow as WorkspaceId;
			setDrop({ workspace, to, shown: isShown(workspace, rail) });
			end();
		};
		// Out of the window; anywhere else in it the next `dragover` says.
		const leave = (event: DragEvent) => {
			if (event.relatedTarget === null) setOver(undefined);
		};
		const end = () => {
			source = undefined;
			setOver(undefined);
		};
		document.addEventListener("dragstart", start);
		document.addEventListener("dragend", end);
		document.addEventListener("dragover", move);
		document.addEventListener("dragleave", leave);
		document.addEventListener("drop", dropped);
		return () => {
			document.removeEventListener("dragstart", start);
			document.removeEventListener("dragend", end);
			document.removeEventListener("dragover", move);
			document.removeEventListener("dragleave", leave);
			document.removeEventListener("drop", dropped);
		};
	}, [anchor, busy]);

	useMarks(over === undefined ? undefined : markOf(over));

	const done = useCallback<Done>((why) => {
		setDrop(undefined);
		setError(why);
	}, []);

	return (
		<>
			{error === undefined ? null : <ErrorLine text={error} />}
			{drop === undefined ? null : <Dropped drop={drop} onDone={done} />}
		</>
	);
}

/** Where a drop of `source` at `event` goes, or `undefined`: nowhere, where it is already, or into itself. */
function targetOf(source: HTMLElement, event: DragEvent, rail: HTMLElement): Target | undefined {
	const under = event.target;
	if (!(under instanceof Element) || !onRail(under, event.clientX, rail)) return undefined;
	const tree = rail.querySelector("[data-coding-places]");
	// Another section (Pinned, a list by status) is a view of sessions, not a place they are in.
	const section = under.closest("[data-coding-section]");
	if (tree === null || (section !== null && !section.contains(tree))) return undefined;
	if (under.closest("[data-coding-archive]") !== null) return ARCHIVE;
	const place = under.closest<HTMLElement>('[data-coding-item-of="place"]');
	const root = tree.querySelector<HTMLElement>("[data-coding-level]");
	const to = place === null ? root?.dataset.codingLevel : place.dataset.codingItem;
	const id = source.dataset.codingRow;
	const intoItself = id !== undefined && under.closest(`[data-coding-item=${JSON.stringify(id)}]`) !== null;
	const from = source.closest<HTMLElement>("[data-coding-level]")?.dataset.codingLevel;
	return to === undefined || to === from || intoItself ? undefined : (to as WorkspaceId);
}

/** Whether the page shows `workspace` or something in it, by the rail's selected row. */
function isShown(workspace: WorkspaceId, rail: HTMLElement): boolean {
	const id = JSON.stringify(workspace);
	const current = '[aria-current="page"]';
	return rail.querySelector(`a[data-coding-row=${id}]${current}, [data-coding-item=${id}] ${current}`) !== null;
}

/** Whether `under` is in the rail's list, or the empty sidebar below it (an element round the rail, at its width). */
function onRail(under: Element, x: number, rail: HTMLElement): boolean {
	if (rail.contains(under)) return under.closest("[data-coding-rail-actions]") === null;
	const { left, right } = rail.getBoundingClientRect();
	return under.contains(rail) && x >= left && x <= right;
}

/** An outline round the project, the Archive, or the whole tree for its root. */
function markOf(to: Target): string {
	const id = to === ARCHIVE ? "" : JSON.stringify(to);
	const target =
		to === ARCHIVE
			? "[data-coding-rail] [data-coding-archive]"
			: `[data-coding-rail] [data-coding-item=${id}], [data-coding-places]:has(> [data-coding-level=${id}])`;
	return `${target} {
	outline: 2px solid currentColor;
	outline-offset: -2px;
	border-radius: 0.375em;
}`;
}

const INFO = ["info"] as const;
/** Only its calls (`can`). */
const NO_DATA = [] as const;

/** Reads where the dropped row is now, then moves or archives it. */
function Dropped({ drop, onDone }: { readonly drop: Drop; readonly onDone: Done }) {
	const own = useWorkspace(drop.workspace, INFO);
	const info = own.kind === "ready" ? own.held.data.info : undefined;
	const why =
		own.kind === "failed" ? own.error : own.kind === "unavailable" ? (own.why ?? "Not available") : undefined;
	useEffect(() => {
		if (why !== undefined) onDone(why);
	}, [why, onDone]);
	if (!info || info.parent === null) return null;
	const { workspace, to, shown } = drop;
	if (to === ARCHIVE)
		return <Archiving name={info.name} onDone={onDone} parent={info.parent} shown={shown} workspace={workspace} />;
	return (
		<Landing kind={info.kind} name={info.name} onDone={onDone} parent={info.parent} to={to} workspace={workspace} />
	);
}

/** Archives the dropped row as its menu's Archive does: at once, undone by Restore. */
function Archiving({
	workspace,
	name,
	parent,
	shown,
	onDone,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly parent: WorkspaceId;
	readonly shown: boolean;
	readonly onDone: Done;
}) {
	const above = useWorkspace(parent, NO_DATA);
	const action = useAction(above.kind === "ready" ? above.held : undefined);
	const links = useLinks();
	const settled = useRef(false);
	useEffect(() => {
		if (settled.current || above.kind === "loading") return;
		settled.current = true;
		if (above.kind === "failed") return onDone(above.error);
		const may = above.kind === "ready" ? above.held.can.move : undefined;
		if (may === undefined) return onDone(`You can't archive ${name}`);
		// An archived page that is open would read "Not available": go to the place above it first.
		if (shown) links.open({ kind: "workspace", workspace: parent });
		void action
			.run((ctx) => may.archiveWorkspace({ workspace, archived: true }, ctx))
			.then((answer) => onDone(answer.kind === "failed" ? answer.error : undefined));
	}, [above, action, links, workspace, name, parent, shown, onDone]);
	return null;
}

function Landing({
	workspace,
	to,
	kind,
	name,
	parent,
	onDone,
}: {
	readonly workspace: WorkspaceId;
	readonly to: WorkspaceId;
	readonly kind: Parameters<typeof useMove>[0]["kind"];
	readonly name: string;
	readonly parent: WorkspaceId;
	readonly onDone: Done;
}) {
	// Where it was at the drop: the move itself changes `parent`.
	const [from] = useState(parent);
	const target = useMemo(
		() => ({ moving: "workspace", parent: from, workspace, kind }) as const,
		[from, workspace, kind],
	);
	const mover = useMove(target);
	const read = useMoveRead(target, from === to ? undefined : to);
	const action = useAction(mover.owner);
	const [report, setReport] = useState<Report>();
	// The report is acted on once: the move it leads to changes it.
	const settled = useRef(false);
	useEffect(() => {
		if (settled.current) return;
		if (from !== to && read.kind === "loading") return;
		settled.current = true;
		if (from === to) onDone();
		else if (read.kind === "failed") onDone(read.error);
		else if (read.kind === "unavailable") onDone(read.why ?? `You can't move ${name}`);
		else if (read.kind === "ready" && !read.takesNothing) setReport(read.report);
		else
			void action
				.run((ctx) => mover.move(to, ctx))
				.then((answer) => onDone(answer.kind === "failed" ? answer.error : undefined));
	}, [from, to, read, action, mover, name, onDone]);
	if (report === undefined) return null;
	return <Question mover={mover} name={name} onDone={onDone} report={report} to={to} />;
}

/** What the move would take away, and Move. */
function Question({
	mover,
	name,
	report,
	to,
	onDone,
}: {
	readonly mover: ReturnType<typeof useMove>;
	readonly name: string;
	readonly report: Report;
	readonly to: WorkspaceId;
	readonly onDone: Done;
}) {
	const close = useCallback(() => onDone(), [onDone]);
	const { sheet, open } = useDialog(close);
	const action = useAction(mover.owner);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={`Move ${name}?`}>
			<Stack align="stretch" gap="medium">
				{linesOf(report).map((line) => (
					<Text key={line}>{line}</Text>
				))}
				<Button
					disabled={action.pending}
					hierarchy="primary"
					onClick={() =>
						action.run(async (ctx) => {
							await mover.move(to, ctx);
							sheet.close();
						})
					}
				>
					Move
				</Button>
				<ErrorLine text={action.error} />
			</Stack>
		</SheetFrame>
	);
}

function linesOf(report: Report): string[] {
	const named = (names: readonly string[], unseen: number) =>
		[...names, ...(unseen > 0 ? [`${unseen} you can't see`] : [])].join(", ");
	const things = named(
		report.things.map((thing) => thing.name),
		report.unseenThings,
	);
	const people = named(
		report.parties.map((party) => (party.unnamed ? "an agent" : party.name)),
		report.unseenParties,
	);
	const choices = report.choices.reduce((sum, choice) => sum + choice.count, 0);
	const uses = report.groupUses.roles + report.groupUses.invites;
	return [
		...(things === "" ? [] : [`No longer available there: ${things}`]),
		...(people === "" ? [] : [`Will lose access: ${people}`]),
		...(choices === 0 ? [] : [`Settings that name something lost, to be picked again: ${choices}`]),
		...(uses === 0 ? [] : [`Group roles and invites removed: ${uses}`]),
	];
}
