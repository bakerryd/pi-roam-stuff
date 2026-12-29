// StartComposer replacement adapted locally from Pi Roam 1.10.0's Coding screen.
// Place/model, privacy, pending attachments and first-send handover stay together.
// Only the public v1 contracts are imported; the host does not supply a BuiltIn fallback.

import { Heading, Text } from "@earendil-works/elanor-react";
import {
	awaitWithContext,
	type Context,
	type Makes,
	mayMake,
	PI_WORKSPACE,
	type RolePlaceRow,
	sessionOf,
	type Workspace,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, messages, ProjectView } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	type LocationChoice,
	type LocationChoiceOrNull,
	type SendPart,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	type Held,
	type Hold,
	PiMark,
	useAction,
	useLinks,
	useMessages,
	usePageView,
	useRolePlaces,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { StartComposerProps } from "@earendil-works/pi-roam/v1/web/coding";
import {
	firstOffered,
	ModelCommands,
	ModelPicker,
	type SessionModelsHold,
	useSessionModels,
} from "@earendil-works/pi-roam/v1/web/providers";
import {
	FirstLogin,
	MakeDefaultCommand,
	type NearestDefaults,
	useNearestDefaults,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	Composer,
	type ComposerHandle,
	type HandOver,
	type SendHow,
	TranscriptColumn,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { windowMessages } from "./messages.ts";
import { PlacePicker } from "./place-picker.tsx";
import { type StartLocation, type StartPicks, StartWhere } from "./start-where.tsx";
import styles from "./window.module.css";
import { DraftWindow } from "./window.tsx";

/**
 * What a send starts the session with, as a render knows it: still loading (the place, its rights, its Defaults or the
 * models it gets), refused by the reader's role (the place can't be reached or makes no session for them), refused
 * by an error (its Defaults or its models failed or refused), or ready with the place's Make, the model shown and the
 * location picked.
 */
type StartState =
	| { readonly kind: "waiting" }
	| { readonly kind: "refused"; readonly why: "role" | "error"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly where: WorkspaceId;
			readonly make: MakeTick;
			readonly model: ModelChoice | null;
			readonly location: LocationChoiceOrNull | undefined;
			/** The Defaults the person reads keep sessions Private. */
			readonly private: boolean;
	  };

/** What Make gives on the place's hold. */
type MakeTick = NonNullable<Held<typeof Workspace, readonly []>["can"]["make"]>;

/** Check Make on the selected place. Read info at home to identify the global root. */
const NO_READ = [] as const;
const INFO = ["info"] as const;

const WAITING: StartState = { kind: "waiting" };

/** Keep the composer keyed by its preset, as it is on the built-in start screen. */
export function WindowComposer(props: StartComposerProps) {
	// Keyed by its place: a host placing it at another place starts afresh (Where, its picks, the model), whatever the
	// host keys itself.
	return <StartComposerAt key={props.place} {...props} />;
}

/** The start composer at `place` (see `WindowComposer`). */
function StartComposerAt({ place, onStarted }: StartComposerProps) {
	const { t } = useMessages(messages);
	// The places Where offers: at or below the rail's root; outside the app (a project's view drawn alone), at or
	// below the screen's place.
	const page = usePageView();
	const inCoding = page.kind === "app" && page.app.id === CodingApp;
	const standaloneProject = page.kind === "target" && page.face.kind === "view" && page.face.view === ProjectView;
	const fullPage = onStarted === undefined && (inCoding || standaloneProject);
	// A ~new address at home may start in a subfolder. Match Coding's rail root, not the preset.
	const home = inCoding && page.root === null && page.path.length === 0;
	const pi = useWorkspace(home ? PI_WORKSPACE : undefined, INFO);
	const root = inCoding
		? (page.root ?? page.path[0]?.workspace ?? (pi.kind === "ready" ? pi.held.data.info.workspace : place))
		: place;
	// Where the session is made: the screen's place until the person picks another.
	const [where, setWhere] = useState(place);
	const held = useWorkspace(where, NO_READ);
	// What the reader may make there (Present's): a session only where it offers the session kind.
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const offered = useSessionModels(where, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const nearest = useNearestDefaults(where);
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	// Untouched, the model shows the nearest readable Defaults' one, else the first one the nearest provider offers, and
	// that is what the make sends.
	const [model, setModel] = useState<ModelChoice | null | undefined>(undefined);
	const shownModel = model === undefined ? (defaults?.model ?? firstOffered(models)) : model;
	// Where it works: the location in effect at the chosen place (its Defaults') until the person picks one for this
	// session there; another place starts again from its own.
	const [picked, setPicked] = useState<{ readonly at: WorkspaceId; readonly location: LocationChoice }>();
	const location = picked?.at === where ? picked.location : undefined;
	// Whether a send found no model: the first-login ask shows from then on.
	const [askedModel, setAskedModel] = useState(false);
	const screen = useScreen();
	const { t: windowText } = useMessages(windowMessages);
	const links = useLinks();
	const start = startState(held, makes, nearest, offered, t("cantStartHere"), {
		where,
		model: shownModel,
		location,
	});
	const whenKnown = useWhenKnown(start.kind === "waiting" ? undefined : start);
	const viewAction = useAction();
	const making = useRef(false);
	// A session not made yet has no run to steer or wait for, nor people to chat with: `how` means nothing here. The
	// composer hands the message itself over (`handOver`, always given outside a session): `parts` go unread.
	const send = (_parts: readonly SendPart[], _how: SendHow, context: Context, handOver?: HandOver) =>
		startSession(context, handOver);
	const startSession = async (context: Context, handOver?: HandOver, part?: string) => {
		if (making.current) throw new Error(windowText("busy"));
		making.current = true;
		try {
			await makeSession(context, handOver, part);
		} finally {
			making.current = false;
		}
	};
	const makeSession = async (context: Context, handOver?: HandOver, part?: string) => {
		// The place of this send, as the person saw it when sending; the screen it was sent from.
		const asked = where;
		const closing = screen.current.signal;
		// Closing the screen ends the wait (nothing was made yet): the message goes back with why.
		const known = await whenKnown(withAbortSignal(closing, context)).catch((error: unknown) => {
			throw closing.aborted ? new Error(t("startClosed")) : error;
		});
		if (known.kind === "refused") throw new Error(known.error);
		// The person picked another place while this send waited for the first one's answers.
		if (known.where !== asked) throw new Error(t("cantStartHere"));
		// A session with no model could only fail its first run: the message stays, the first-login ask shows.
		if (part === undefined && known.model === null) {
			setAskedModel(true);
			throw new Error(t("chooseModelFirst"));
		}
		const { workspace } = await known.make.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: t("sessionName"),
				// As the session kind's make form sends them: the model shown, Private as the Defaults the person reads
				// say; else its privacy is the server's read of the Defaults there (never "shared" from a page that may not
				// see them all).
				input: {
					model: known.model,
					...(known.private ? { shared: false } : {}),
					// Left out while untouched: the server then takes the Defaults' preset, as the add sheet's make does.
					...(known.location === undefined ? {} : { location: known.location }),
					// The message about to be sent names the session (target §9, "A session's name").
					nameFromFirstMessage: true,
				},
			},
			part === undefined ? context : withAbortSignal(closing, context),
		);
		// The message goes into it whether the screen still shows or not; the session opens only while it does.
		const session = sessionOf(workspace);
		handOver?.(session);
		if (closing.aborted) return;
		if (onStarted === undefined) {
			links.open(
				{ kind: "workspace", workspace: session },
				part === undefined ? undefined : { kind: "app", app: CodingApp, piece: ["~side", part] },
			);
		} else onStarted(session);
	};
	// The location shown: the person's pick here, else the Defaults' (`null`: a scratch folder on This device).
	const shownLocation = location === undefined ? defaults?.location : location;
	// The folder the completions read there: a scratch folder has none yet (`null`: This device's home).
	const shownFolder =
		shownLocation?.kind === "folder" ? shownLocation.location : shownLocation === undefined ? undefined : null;
	// Where it works, in the sentence, once known: the place's default (a pick the same as it too) or the person's pick.
	const sentenceLocation: StartLocation | undefined =
		shownLocation === undefined
			? undefined
			: location === undefined || sameChoice(location, defaults?.location ?? null)
				? { kind: "default", value: shownLocation }
				: { kind: "picked", value: shownLocation, preset: defaults?.location ?? null };
	// A place picked starts at its default location; a folder instead of a project is one at the rail's root.
	const picks = useMemo<StartPicks>(
		() => ({
			onWhere: (place) => {
				setWhere(place);
				setPicked(undefined);
			},
			onLocation: (choice) => setPicked({ at: where, location: choice }),
			onDefault: () => setPicked(undefined),
			onFolder: (choice) => {
				setWhere(root);
				setPicked({ at: root, location: choice });
			},
		}),
		[where, root],
	);
	// Away from where the screen starts over (the rail's root, its Defaults' location): the sentence's × puts both back.
	const reset =
		where === root && sentenceLocation?.kind !== "picked"
			? undefined
			: () => {
					setWhere(root);
					setPicked(undefined);
				};
	const footer = (
		<ModelPicker addProvidersAt={where} models={models} onChange={setModel} value={shownModel} variant="ghost" />
	);
	// Where the composer writes: the chosen place, its completions' files where the session would work there.
	const writes = useMemo(() => ({ workspace: where }), [where]);
	// The composer's handle, for files dropped anywhere on the block.
	const composer = useRef<ComposerHandle>(null);
	const denied = start.kind === "refused" && start.why === "role";
	const content = denied ? (
		<TranscriptColumn>
			<NoStart onWhere={picks.onWhere} root={root} where={where} />
		</TranscriptColumn>
	) : (
		<AttachDrop to={composer}>
			<TranscriptColumn>
				<div className={styles.startComposer} data-coding-start-composer={place}>
					<ModelCommands models={models} onChange={setModel} value={shownModel ?? null} />
					<MakeDefaultCommand models={models} value={shownModel} workspace={where} />
					<div className={styles.startHead}>
						{/* 52px: the start block's placement counts it (`window.module.css`, `.body`). */}
						<PiMark size={52} />
						<Heading level={2}>{t("whatToDo")}</Heading>
						{/* One sentence, "Work in <folder>" or "Work on <place> in <folder>", wrapping between its parts. */}
						<span className={styles.startPlaces} data-coding-start-places="">
							<StartWhere location={sentenceLocation} onReset={reset} picks={picks} root={root} where={where} />
						</span>
						{/* Why no session starts at this place (Where stays, to pick another). */}
						<ErrorLine text={viewAction.error ?? (start.kind === "refused" ? start.error : undefined)} />
					</div>
					{askedModel ? (
						<div className={styles.startLogin} data-coding-start-login="">
							<FirstLogin workspace={where} />
						</div>
					) : null}
					<Composer
						draft={`start/${place}`}
						footer={footer}
						location={shownFolder}
						ref={composer}
						send={send}
						where={writes}
					/>
				</div>
			</TranscriptColumn>
		</AttachDrop>
	);
	// Embedded composers (including project panes) keep their host's start callback and layout.
	if (!fullPage || denied) return content;
	return (
		<DraftWindow
			disabled={viewAction.pending || start.kind === "refused"}
			open={(part) => void viewAction.run((ctx) => startSession(ctx, undefined, part))}
		>
			{content}
		</DraftWindow>
	);
}

/** What `makes` asks the places of: where a session may be made. */
const MAKES_SESSION = { makes: SessionWorkspace } as const;

/** Every place the reader has a role in, whatever they may make there. */
const ANY_PLACE = {} as const;

/**
 * The start screen where the reader's role makes no session at `where` (see the file's head): the mark, why, and what
 * to do instead; Where's place picker, `onWhere` its pick, only while they may start one somewhere at or below `root`.
 * Where they may start one nowhere, the screen at the rail's root has nothing for them: it opens the first of their
 * places below it instead (`firstPlace`), in place of this screen in the history, so Back doesn't come back to it.
 */
function NoStart({
	root,
	where,
	onWhere,
}: {
	readonly root: WorkspaceId;
	readonly where: WorkspaceId;
	readonly onWhere: (place: WorkspaceId) => void;
}) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(root, MAKES_SESSION);
	const elsewhere = places.kind === "ready" && places.rows.length > 0;
	const nowhere = places.kind === "ready" && places.rows.length === 0;
	const shared = useRolePlaces(root, ANY_PLACE);
	const first = nowhere && where === root && shared.kind === "ready" ? firstPlace(shared.rows, root) : undefined;
	const links = useLinks();
	useEffect(() => {
		if (first !== undefined) links.replace({ kind: "workspace", workspace: first });
	}, [first, links]);
	// Nothing drawn while it may still go on to a place: no explanation flashing before it.
	const going = where === root && (places.kind === "loading" || (nowhere && shared.kind === "loading"));
	if (going || first !== undefined) return null;
	return (
		<div className={styles.startComposer} data-coding-start-denied="">
			<div className={styles.startHead}>
				<PiMark size={52} />
				<Heading level={2}>{t("cantStartTitle")}</Heading>
				<Text className={`${styles.quiet} ${styles.startWhy}`} render={<p />}>
					{t("cantStartWhy")}
				</Text>
				{elsewhere ? (
					<>
						<Text className={`${styles.quiet} ${styles.startWhy}`} render={<p />}>
							{t("cantStartElsewhere")}
						</Text>
						<PlacePicker label={t("choosePlace")} onChange={onWhere} root={root} value={where} />
					</>
				) : null}
			</div>
		</div>
	);
}

/**
 * The first of `rows` (places with a role, as `RolePlaces` has them) below `root`, among the topmost ones (a place
 * inside another of them left out: a project shared whole opens as the project), by their path's names; none without
 * one.
 */
function firstPlace(rows: readonly RolePlaceRow[], root: WorkspaceId): WorkspaceId | undefined {
	const below = new Set(rows.filter((row) => row.workspace !== root).map((row) => row.workspace));
	let first: { readonly workspace: WorkspaceId; readonly key: string } | undefined;
	for (const row of rows) {
		if (!below.has(row.workspace)) continue;
		if (row.path.some((step) => step.workspace !== row.workspace && below.has(step.workspace))) continue;
		const key = row.path.map((step) => step.name).join(" › ");
		if (first === undefined || key.localeCompare(first.key) < 0) first = { workspace: row.workspace, key };
	}
	return first?.workspace;
}

/** Whether location choices `a` and `b` are the same (`null`: a scratch folder on This device), field by field. */
function sameChoice(a: LocationChoiceOrNull, b: LocationChoiceOrNull): boolean {
	if (a === null || b === null) return a === b;
	if (a.kind === "scratch") return b.kind === "scratch" && a.machine === b.machine;
	return b.kind === "folder" && a.location.machine === b.location.machine && a.location.folder === b.location.folder;
}

/** The screen's life, one controller per mount: aborted once it closes (see `send`). */
function useScreen(): RefObject<AbortController> {
	const screen = useRef(BEFORE_MOUNT);
	useEffect(() => {
		const open = new AbortController();
		screen.current = open;
		return () => open.abort();
	}, []);
	return screen;
}

/** What the screen is before its first commit: never aborted (no send starts before it). */
const BEFORE_MOUNT = new AbortController();

/**
 * What a send at `where` starts with (see `StartState`): a place refused, failed or making no session for the reader
 * refuses at once, whatever still loads; failed Defaults refuse (their privacy and model are unknown), and so do models
 * refused or failed (nothing would answer); else it waits for what still loads.
 */
function startState(
	held: Hold<typeof Workspace, readonly []>,
	makes: Makes | undefined,
	nearest: NearestDefaults,
	offered: SessionModelsHold,
	cantStart: string,
	chosen: {
		readonly where: WorkspaceId;
		readonly model: ModelChoice | null;
		readonly location: LocationChoiceOrNull | undefined;
	},
): StartState {
	switch (held.kind) {
		case "unavailable":
			return { kind: "refused", why: "role", error: held.why ?? cantStart };
		case "failed":
			return refusedBy(held.error);
		case "loading":
			return nearest.kind === "failed" ? refusedBy(nearest.error) : WAITING;
	}
	const { make, present } = held.held.can;
	const role: StartState = { kind: "refused", why: "role", error: cantStart };
	if (make === undefined || present === undefined) return role;
	if (makes !== undefined && !mayMake(makes, SessionWorkspace)) return role;
	if (nearest.kind === "failed") return refusedBy(nearest.error);
	// The models refused or failed: no model to answer the first message, said rather than waited for.
	if (offered.kind === "failed") return refusedBy(offered.error);
	if (offered.kind === "unavailable") return refusedBy(offered.why);
	if (makes === undefined || nearest.kind === "loading" || offered.kind === "loading") return WAITING;
	return { kind: "ready", ...chosen, make, private: nearest.defaults?.shared === false };
}

/** A start refused by an error, `error` its words. */
function refusedBy(error: string): StartState {
	return { kind: "refused", why: "error", error };
}

/**
 * `value` as the last commit has it, once it is known: a call while it is `undefined` (still loading) waits until a
 * commit knows it; `context`'s end ends the wait.
 */
function useWhenKnown<T>(value: T | undefined): (context: Context) => Promise<T> {
	const latest = useRef(value);
	const waiting = useRef(new Set<() => void>());
	useLayoutEffect(() => {
		latest.current = value;
		if (value !== undefined) for (const wake of [...waiting.current]) wake();
	});
	return useCallback(async (context: Context) => {
		while (latest.current === undefined) {
			const { promise, resolve } = Promise.withResolvers<void>();
			waiting.current.add(resolve);
			try {
				await awaitWithContext(promise, context);
			} finally {
				waiting.current.delete(resolve);
			}
		}
		return latest.current;
	}, []);
}
