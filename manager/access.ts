import {
	type ChildRow,
	type Context,
	type Ctx,
	callerKeyOf,
	checkValue,
	forbidden,
	type Host,
	isChordError,
	mayMake,
	NO_THING,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	ShareList,
	type ShareRow,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Gives, RolePersons, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	type EntriesPage,
	type EntriesQuery,
	SessionSummary,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import type { Enabled } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
export type ServerHost = Pick<Host<PiRoamPrincipal>, "root">;
export const unavailable = () => forbidden("Manager: this project or its shared Manager is not available.");

export function canManage(place: Reference<typeof Workspace>, project: WorkspaceId): boolean {
	const info = place.info.value;
	return (
		place.state.value.kind === "live" &&
		info.present &&
		info.kind === Project.name &&
		info.workspace === project &&
		place.makeWorkspace !== undefined &&
		mayMake(place.makes?.value ?? [], SessionWorkspace)
	);
}

/** The identity comes from the admitted person or a saved opt-in. Pi checks their live Make again at commit. */
export function asEditor<T>(
	host: ServerHost,
	project: WorkspaceId,
	person: PersonId,
	context: Context,
	run: (place: Reference<typeof Workspace>, caller: Call) => Promise<T>,
) {
	return host.root(
		async (caller) => {
			const place = await caller.get(Workspace, { workspace: project });
			if (!canManage(place, project)) throw unavailable();
			return run(place, caller);
		},
		context,
		{ principal: { kind: "person", person, name: "" } },
	);
}

export async function readable(caller: Call, project: WorkspaceId, session: SessionId) {
	if (caller.principal?.kind !== "person") throw unavailable();
	const access = await caller.get(SessionAccess, { session, callerKey: callerKeyOf(caller.principal) });
	const place = await caller.get(Workspace, { workspace: session });
	const info = place.info.value;
	if (
		place.state.value.kind !== "live" ||
		!info.present ||
		info.kind !== SessionWorkspace.name ||
		info.parent !== project ||
		info.private ||
		access.state.value.kind !== "live" ||
		!access.answer.value?.ticks.includes("read")
	)
		throw unavailable();
	return session;
}

export function sharedChild(row: ChildRow) {
	return row.kind === SessionWorkspace.name && row.presence.kind === "present" && !row.presence.access.private;
}

const network = (workspace: SessionId) => ({ workspace, kind: MessagesKind.name, from: "" as const });
const deadline = (context: Context) => withAbortSignal(AbortSignal.timeout(20_000), context);

/**
 * A shared session normally accepts messages and answer reads from the inherited agent network. Use the
 * maker's "Disable here" ONLY in the new leaf. Hiding this override kind stops fallback to a wider network.
 */
export async function isolateManager(caller: Call, project: WorkspaceId, session: SessionId) {
	await readable(caller, project, session);
	const room = await caller.get(Workspace, { workspace: session });
	const available = await caller.get(ThingsList, network(session));
	const list = await until(available.list, () => true, deadline(caller));
	const active = list.rows.findLast((row) => !row.hidden);
	if (!active) return;
	if (!room.hideThing || active.from === null) throw unavailable();
	await room.hideThing({ thing: active.thing, shown: false }, caller);
}

export type Source = {
	session: SessionId;
	conversation: SessionSummary["main"];
	name: string;
	touched: number;
};
export type Permit = {
	valid(): boolean;
	entries(query: EntriesQuery): Promise<EntriesPage>;
};
export type Scope = {
	sources: Source[];
	valid(): boolean;
	permit(source: Source): Promise<Permit | undefined>;
};

/** A count on a rail row is NOT an ACL. Reject extra grants, including to other agents and on the fixed agent thing. */
function ordinaryRoles(rows: ShareRow[], session: SessionId) {
	return rows.every((row) => {
		if (row.elevation !== null || row.extrasHere.length > 0) return false;
		if (row.party.kind === "agent") return row.party.session === session;
		return !row.rowHere || row.owner || (row.by.kind === "system" && row.by.as === "maker");
	});
}

/**
 * The server scope is only for authorization projections. RolePersons at Pi includes owners and people with a
 * grant anywhere (also via groups and on a thing alone). Compare effective Read, including negative overrides,
 * for EVERY such person. No source workspace, listing or conversation is read as the server.
 */
async function audience(auth: Call, project: WorkspaceId, person: PersonId) {
	const roster = await auth.get(RolePersons, { workspace: PI_WORKSPACE });
	const people = roster.persons.value;
	if (!people.includes(person)) throw unavailable();
	const checks = await Promise.all(
		people.map(async (id) => {
			const callerKey = callerKeyOf({ kind: "person", person: id });
			const projectAccess = await auth.get(Gives, { workspace: project, callerKey });
			return async (session: SessionId) => {
				const access = await auth.get(SessionAccess, { session, callerKey });
				return () =>
					projectAccess.state.value.kind === "live" &&
					access.state.value.kind === "live" &&
					Object.hasOwn(projectAccess.answers.value, project) ===
						(access.answer.value?.ticks.includes("read") === true);
			};
		}),
	);
	return async (session: SessionId) => {
		const matches = await Promise.all(checks.map((check) => check(session)));
		return () =>
			roster.state.value.kind === "live" && roster.persons.value === people && matches.every((same) => same());
	};
}

/** Keep the checks live through each read and its consumption. All watches are stopped with this one call. */
export function withProject<T>(
	host: ServerHost,
	binding: Enabled,
	parent: Context,
	current: () => boolean,
	run: (scope: Scope) => Promise<T>,
): Promise<T> {
	const { project, person, session: manager, excluded } = binding;
	// Expire the entire scope together. No grant watch may time out before the commit it protects.
	const context = withAbortSignal(AbortSignal.timeout(10 * 60_000), parent);
	return host.root(async (auth) => {
		const sameAudience = await audience(auth, project, person);
		return asEditor(host, project, person, context, async (place, caller) => {
			const children = await place.children.watch(caller);
			const stops = [() => children.stop()];
			const child = (id: SessionId) =>
				place.children.value.rows.find((row) => row.workspace === id && sharedChild(row));
			async function roles(workspace: SessionId, thing: ThingId) {
				const shares = await caller.get(ShareList, { workspace, thing });
				const watch = await shares.list.watch(caller);
				stops.push(() => watch.stop());
				return () =>
					shares.state.value.kind === "live" &&
					!shares.list.value.moreAfter &&
					ordinaryRoles(shares.list.value.rows, workspace);
			}
			async function allowed(session: SessionId) {
				if (!child(session)) return () => false;
				const access = await caller.get(SessionAccess, {
					session,
					callerKey: callerKeyOf({ kind: "person", person }),
				});
				const agent = access.answer.value?.agentThing;
				if (!agent || !access.answer.value?.ticks.includes("read")) return () => false;
				const matches = await sameAudience(session);
				if (!matches()) return () => false;
				const workspaceRoles = await roles(session, NO_THING);
				const agentRoles = await roles(session, agent);
				return () =>
					canManage(place, project) &&
					!place.children.value.moreAfter &&
					child(session) !== undefined &&
					access.state.value.kind === "live" &&
					access.answer.value?.agentThing === agent &&
					access.answer.value.ticks.includes("read") &&
					matches() &&
					workspaceRoles() &&
					agentRoles();
			}

			try {
				const admitted = await allowed(manager);
				if (!admitted()) throw unavailable();
				// The broker decides inbound access from the server's effective MessagesKind, not the editor's.
				// This authorization check can only veto: even an invisible network at Manager must stop reads.
				const networks = await auth.get(ThingsList, network(manager));
				const watch = await networks.list.watch(auth);
				stops.push(() => watch.stop());
				const valid = () =>
					!context.abortSignal?.aborted &&
					current() &&
					admitted() &&
					networks.state.value.kind === "live" &&
					!networks.list.value.moreAfter &&
					!networks.list.value.rows.some((row) => !row.hidden);
				if (!valid()) throw unavailable();
				const sources: Source[] = [];
				for (const row of place.children.value.rows) {
					if (!sharedChild(row) || row.presence.kind !== "present") continue;
					const session = sessionOf(row.workspace);
					if (session === manager || excluded.includes(session)) continue;
					const { summary, touchedAt } = row.presence;
					if (checkValue(SessionSummary.schema, summary) !== undefined) continue;
					sources.push({
						session,
						name: row.name,
						conversation: (summary as SessionSummary).main,
						touched: touchedAt,
					});
				}
				return await run({
					sources,
					valid,
					async permit(source) {
						if (!sources.includes(source) || !valid()) return;
						const { session, conversation } = source;
						let readableNow: () => boolean;
						try {
							readableNow = await allowed(session);
						} catch (error) {
							if (isChordError(error) && error.code === "forbidden") return;
							throw error;
						}
						const safe = () => {
							const row = child(session);
							return (
								valid() &&
								readableNow() &&
								row?.presence.kind === "present" &&
								row.presence.summary?.main === conversation &&
								row.name === source.name
							);
						};
						if (!safe()) return;
						return {
							valid: safe,
							async entries(query) {
								if (!safe()) throw unavailable();
								const ref = await caller.get(
									AgentConversation,
									{ session, conversation },
									{ readyTimeout: 20_000 },
								);
								try {
									const read = withTicks(ref, "read");
									if (!safe() || !read || ref.state.value.kind !== "live") throw unavailable();
									const page = await read.entries(query, deadline(caller));
									if (!safe() || ref.state.value.kind !== "live") throw unavailable();
									return page;
								} finally {
									ref.release();
								}
							},
						};
					},
				});
			} finally {
				await Promise.all(stops.map((stop) => stop()));
			}
		});
	}, context);
}
