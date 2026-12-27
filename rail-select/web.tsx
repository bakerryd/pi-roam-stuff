// An "Edit" button in the coding sidebar: while editing, a click on a session or project row selects it instead of
// opening it, and the selection is archived or moved together. The built-in rows stay as they are: the clicks are
// caught on the rail and the marks are CSS over the rows' `data-coding-row` attribute. Rows also move by drag (`drag.tsx`).

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ArchiveIcon,
	ArrowUpwardIcon,
	CheckIcon,
	ChevronRightIcon,
	ChoiceRow,
	EditIcon,
	ErrorLine,
	FolderIcon,
	MoveUpIcon,
	RowList,
	SheetFrame,
	useAction,
	useLinks,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useDialog, useMove } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DragMove } from "./drag.tsx";
import { useMarks } from "./marks.ts";
import { railSelectPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "header", part: railSelectPlugin.id("edit"), order: 3, component: SelectSection },
	]);
});

/** What a selected row allows, and its calls. */
type Handle = {
	readonly id: WorkspaceId;
	readonly name: string;
	readonly parent: WorkspaceId;
	readonly archive: Call | undefined;
	readonly move: ((to: WorkspaceId, ctx: Parameters<Call>[0]) => Promise<void>) | undefined;
};
type Call = Parameters<ReturnType<typeof useAction>["run"]>[0];
type Report = (id: WorkspaceId, handle: Handle | undefined) => void;

function SelectSection({ root }: { readonly root: WorkspaceId }) {
	const [editing, setEditing] = useState(false);
	const [selected, setSelected] = useState<ReadonlySet<WorkspaceId>>(new Set());
	const [handles, setHandles] = useState<ReadonlyMap<WorkspaceId, Handle>>(new Map());
	const [moving, setMoving] = useState(false);
	const [busy, setBusy] = useState(false);
	const [errors, setErrors] = useState<readonly string[]>([]);
	const action = useAction();
	const links = useLinks();
	const anchor = useRef<HTMLDivElement>(null);

	const report = useCallback<Report>((id, handle) => {
		setHandles((was) => {
			const next = new Map(was);
			if (handle === undefined) next.delete(id);
			else next.set(id, handle);
			return next;
		});
	}, []);

	useEffect(() => {
		const rail = anchor.current?.closest("[data-coding-rail]");
		if (!editing || !rail) return;
		const click = (event: Event) => {
			const row = (event.target as Element).closest("a[data-coding-row]");
			const id = row?.getAttribute("data-coding-row") as WorkspaceId | null | undefined;
			if (!id) return;
			event.preventDefault();
			event.stopPropagation();
			setErrors([]);
			setSelected((was) => {
				const next = new Set(was);
				if (!next.delete(id)) next.add(id);
				return next;
			});
		};
		rail.addEventListener("click", click, true);
		return () => rail.removeEventListener("click", click, true);
	}, [editing]);

	const done = () => {
		setEditing(false);
		setSelected(new Set());
		setErrors([]);
		setMoving(false);
	};

	// A row whose parent is selected too goes along with it.
	const chosen = [...selected].flatMap((id) => handles.get(id) ?? []).filter((each) => !selected.has(each.parent));
	const loaded = selected.size > 0 && [...selected].every((id) => handles.has(id));

	/** Runs one call per row, one after the other; a refused one stays selected, with its reason. */
	const each = async (callOf: (handle: Handle) => Call) => {
		setBusy(true);
		setErrors([]);
		const failed: string[] = [];
		const gone: WorkspaceId[] = [];
		for (const handle of chosen) {
			const answer = await action.run(callOf(handle));
			if (answer.kind === "done") gone.push(handle.id);
			else if (answer.kind === "failed") failed.push(`${handle.name}: ${answer.error}`);
		}
		setSelected((was) => new Set([...was].filter((id) => !gone.includes(id))));
		setErrors(failed);
		setBusy(false);
	};

	const archive = () => {
		// An archived page that is open would read "Not available": go to the place above it first.
		const rail = anchor.current?.closest("[data-coding-rail]");
		const open = rail?.querySelector('a[data-coding-row][aria-current="page"]')?.getAttribute("data-coding-row");
		const leaving = chosen.find((handle) => handle.id === open);
		if (leaving) links.open({ kind: "workspace", workspace: leaving.parent });
		void each((handle) => (ctx) => handle.archive?.(ctx));
	};

	useMarks(editing ? marksOf(selected) : undefined);

	return (
		<Stack align="stretch" gap="small" ref={anchor}>
			<Button
				hierarchy="tertiary"
				iconStart={editing ? <CheckIcon /> : <EditIcon />}
				onClick={editing ? done : () => setEditing(true)}
			>
				{editing ? "Done" : "Edit"}
			</Button>
			<DragMove anchor={anchor} />
			{editing ? (
				<>
					<Text>{selected.size === 0 ? "Click sessions or projects to select" : `${selected.size} selected`}</Text>
					<Button
						disabled={busy || !loaded || chosen.some((handle) => !handle.archive)}
						hierarchy="tertiary"
						iconStart={<ArchiveIcon />}
						onClick={archive}
					>
						Archive
					</Button>
					<Button
						disabled={busy || !loaded || chosen.some((handle) => !handle.move)}
						hierarchy="tertiary"
						iconStart={<MoveUpIcon />}
						onClick={() => setMoving(true)}
					>
						Move…
					</Button>
					{errors.map((error) => (
						<ErrorLine key={error} text={error} />
					))}
					{[...selected].map((id) => (
						<Selected id={id} key={id} report={report} />
					))}
				</>
			) : null}
			{moving ? (
				<MoveSheet
					count={chosen.length}
					moved={selected}
					onClose={() => setMoving(false)}
					onPick={(to) => {
						setMoving(false);
						void each((handle) => async (ctx) => {
							if (handle.parent !== to) await handle.move?.(to, ctx);
						});
					}}
					start={root}
				/>
			) : null}
		</Stack>
	);
}

/** A check box before each row's name, ticked and filled on the selected ones. */
function marksOf(selected: ReadonlySet<WorkspaceId>): string {
	const name = "[data-coding-row-name]::before";
	const box = `[data-coding-rail] a[data-coding-row] ${name} {
	content: "";
	display: inline-block;
	box-sizing: border-box;
	width: 1.1em;
	height: 1.1em;
	margin-inline-end: 0.5em;
	border: 1.5px solid currentColor;
	border-radius: 0.25em;
	vertical-align: -0.2em;
	text-align: center;
	line-height: 0.9em;
	font-weight: 700;
}`;
	const ticked = [...selected].map((id) => {
		const row = `[data-coding-rail] a[data-coding-row=${JSON.stringify(id)}]`;
		return `${row} { outline: 2px solid currentColor; outline-offset: -2px; }
${row} ${name} { content: "✓"; background: currentColor; -webkit-text-fill-color: Canvas; }`;
	});
	return [box, ...ticked].join("\n");
}

const INFO = ["info"] as const;

/** Holds one selected workspace and the one above it, and reports what may be done with it. Draws nothing. */
function Selected({ id, report }: { readonly id: WorkspaceId; readonly report: Report }) {
	const own = useWorkspace(id, INFO);
	const info = own.kind === "ready" ? own.held.data.info : undefined;
	if (own.kind !== "ready" || !info || info.parent === null) return null;
	return (
		<Loaded
			id={id}
			kind={info.kind}
			name={info.name}
			parent={info.parent}
			report={report}
			shares={own.held.can.share !== undefined}
		/>
	);
}

function Loaded({
	id,
	kind,
	name,
	parent,
	shares,
	report,
}: {
	readonly id: WorkspaceId;
	readonly kind: Parameters<typeof useMove>[0]["kind"];
	readonly name: string;
	readonly parent: WorkspaceId;
	readonly shares: boolean;
	readonly report: Report;
}) {
	const above = useWorkspace(parent, INFO);
	const may = above.kind === "ready" ? above.held.can.move : undefined;
	const mover = useMove(
		useMemo(() => ({ moving: "workspace", parent, workspace: id, kind }) as const, [parent, id, kind]),
	);
	const ready = above.kind !== "loading";
	useEffect(() => {
		if (!ready) return;
		report(id, {
			id,
			name,
			parent,
			archive: may ? (ctx) => may.archiveWorkspace({ workspace: id, archived: true }, ctx) : undefined,
			move: may && shares ? (to, ctx) => mover.move(to, ctx) : undefined,
		});
	}, [ready, id, name, parent, may, shares, mover, report]);
	useEffect(() => () => report(id, undefined), [id, report]);
	return null;
}

const LEVEL = ["info", "children"] as const;

/** Picks the destination, a level at a time. */
function MoveSheet({
	start,
	moved,
	count,
	onPick,
	onClose,
}: {
	readonly start: WorkspaceId;
	readonly moved: ReadonlySet<WorkspaceId>;
	readonly count: number;
	readonly onPick: (to: WorkspaceId) => void;
	readonly onClose: () => void;
}) {
	const { sheet, open } = useDialog(onClose);
	const [level, setLevel] = useState(start);
	const held = useWorkspace(level ?? PI_WORKSPACE, LEVEL);
	const ready = held.kind === "ready" ? held.held : undefined;
	const info = ready?.data.info;
	const rows = ready?.data.children?.rows.filter((row) => !row.leaf && !moved.has(row.workspace));
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={`Move ${count} ${count === 1 ? "item" : "items"}`}>
			<Stack align="stretch" gap="medium">
				<Text>People and inherited things that don't reach the destination are lost by the move.</Text>
				{held.kind === "failed" ? <ErrorLine text={held.error} /> : null}
				{info ? (
					<RowList>
						{info.parent === null ? null : (
							<ChoiceRow
								Icon={ArrowUpwardIcon}
								name="Up"
								onChoose={() => setLevel(info.parent as WorkspaceId)}
							/>
						)}
						<ChoiceRow
							disabled={ready?.can.move === undefined}
							Icon={CheckIcon}
							name={`Move here: ${info.parent === null ? "Global" : info.name}`}
							onChoose={() => onPick(info.workspace)}
						/>
						{rows?.map((row) => (
							<ChoiceRow
								end={<ChevronRightIcon />}
								Icon={FolderIcon}
								key={row.workspace}
								name={row.name}
								onChoose={() => setLevel(row.workspace)}
							/>
						))}
					</RowList>
				) : null}
			</Stack>
		</SheetFrame>
	);
}
