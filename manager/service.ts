import {
	awaitWithContext,
	type Context,
	type FacetHost,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	sleep,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { asEditor, canManage, isolateManager, readable, unavailable, withProject } from "./access.ts";
import type { ReviewResult } from "./contract.ts";
import { consult, due, localDate, recall, retryAt, review } from "./review.ts";
import { type Binding, Book, Directory, type Enabled, type Notebook, Notebooks } from "./store.ts";

function enabled(row: Binding | undefined): Enabled {
	if (!row?.session) throw unavailable();
	return { ...row, session: row.session };
}

export async function sweep(projects: Binding[], now: Date, run: (project: WorkspaceId) => Promise<unknown>) {
	for (const row of projects) if (due(row, now)) await run(row.project);
}

export function serveBook(host: FacetHost<PiRoamPrincipal>) {
	// A local with empty params has host lifetime. There is one registrar, schedule and transaction owner per Pi.
	host.serve(Book, (_, self) => {
		const runtime = self.registry(ServerRuntime);
		const directory = self.document(Directory);
		const books = self.table(Notebooks);
		const creating = new Map<WorkspaceId, Promise<SessionId>>();
		const running = new Map<WorkspaceId, Promise<ReviewResult>>();
		const find = (project: WorkspaceId) => directory.value.projects.find((row) => row.project === project);
		// Never read another project's Manager, even if someone moves the session under this project.
		const scopeFor = (row: Enabled, person = row.person): Enabled => ({
			...row,
			person,
			excluded: [
				...row.excluded,
				...directory.value.projects.flatMap((item) => (item.session ? [item.session] : [])),
			],
		});
		const load = async (project: WorkspaceId, ctx: Context): Promise<Notebook> => {
			const row = await self.tx((tx) => tx.get(books, { project }), ctx);
			return row ? (row.notebook as Notebook) : { cursors: [], notes: [] };
		};

		async function provision(project: WorkspaceId, person: PersonId, ctx: Context) {
			return asEditor(runtime.value.host, project, person, ctx, async (place, caller) => {
				await directory.change((draft) => {
					if (draft.projects.some((row) => row.project === project)) throw unavailable();
					draft.projects.push({
						project,
						person,
						session: null,
						revision: 0,
						paused: false,
						excluded: [],
						last: "",
						failures: 0,
						retryAt: 0,
					});
				}, ctx);
				let session: SessionId;
				try {
					if (!canManage(place, project)) throw unavailable();
					const made = await place.makeWorkspace!(
						{
							kind: SessionWorkspace.name,
							name: "Manager",
							// A scratch location, no project files. Omit model: Pi resolves and checks the offered defaults.
							input: { shared: true, location: null, opensWith: null, nameFromFirstMessage: false },
						},
						caller,
					);
					session = sessionOf(made.workspace);
				} catch (error) {
					// Make has no client-chosen key. Only a definite refusal releases a reservation, never a lost reply.
					if (isChordError(error) && (error.code === "invalid" || error.code === "forbidden")) {
						await directory.change((draft) => {
							const index = draft.projects.findIndex((row) => row.project === project && !row.session);
							if (index >= 0) draft.projects.splice(index, 1);
						}, ctx);
					}
					throw error;
				}
				let isolated = false;
				try {
					await isolateManager(caller, project, session);
					isolated = true;
				} finally {
					// Keep a known id even on a failed Disable here. Reads independently require isolation.
					await directory.change((draft) => {
						const row = draft.projects.find((item) => item.project === project);
						if (!row || row.session) throw unavailable();
						row.session = session;
						if (!isolated) row.failures = 1;
					}, ctx);
				}
				return session;
			});
		}

		// Pause, resume or exclusion during a pass invalidates its whole commit, even if immediately undone.
		async function run(project: WorkspaceId, manual: PersonId | undefined, context: Context): Promise<ReviewResult> {
			const row = enabled(find(project));
			const now = new Date();
			if (row.paused) throw unavailable();
			if (!manual && !due(row, now)) return { changed: 0, failed: false };
			const current = () => find(project)?.revision === row.revision;
			const date = localDate(now);
			const commit = async (result: ReviewResult, valid: () => boolean, notebook?: Notebook) => {
				await self.tx(async (tx) => {
					const draft = await tx.draft(directory);
					const slot = draft.projects.find((item) => item.project === project);
					if (!slot || slot.revision !== row.revision) throw unavailable();
					tx.check(() => {
						context.abortSignal?.throwIfAborted();
						if (!current() || !valid()) throw unavailable();
					});
					if (notebook) tx.put(books, { project, notebook });
					slot.failures = result.failed ? slot.failures + 1 : 0;
					slot.retryAt = result.failed ? retryAt(slot.failures, Date.now()) : 0;
					if (!result.failed && date > slot.last) slot.last = date;
				}, context);
				return result;
			};
			try {
				return await withProject(runtime.value.host, scopeFor(row, manual), context, current, async (scope) => {
					const saved = await load(project, context);
					const pass = await review(scope, saved, date, !!manual);
					return commit(pass.result, pass.valid, pass.notebook);
				});
			} catch {
				context.abortSignal?.throwIfAborted();
				if (!current()) throw unavailable();
				return commit({ changed: 0, failed: true }, current);
			}
		}

		function once(project: WorkspaceId, manual: PersonId | undefined, ctx: Context) {
			const waiting = running.get(project);
			if (waiting) return awaitWithContext(waiting, ctx);
			const task = run(project, manual, ctx).finally(() => running.delete(project));
			running.set(project, task);
			return task;
		}

		self.onLive(async (ctx) => {
			for (;;) {
				await sweep(directory.value.projects, new Date(), async (project) => {
					try {
						await once(project, undefined, ctx);
					} catch {
						// A pause/revocation during the pass must not strand other projects.
						ctx.abortSignal?.throwIfAborted();
					}
				});
				await sleep(60_000, ctx);
			}
		});

		return {
			projects: self.derive([directory], ([value]) => value.projects),
			enable: ({ project, person }, ctx) =>
				asEditor(runtime.value.host, project, person, ctx, async (_place, caller) => {
					let task = creating.get(project);
					if (!task && !find(project)) {
						task = provision(project, person, ctx).finally(() => creating.delete(project));
						creating.set(project, task);
					}
					if (task) await awaitWithContext(task, ctx);
					return readable(caller, project, enabled(find(project)).session);
				}),
			pause: ({ project, person, paused }, ctx) =>
				asEditor(runtime.value.host, project, person, ctx, async (place, caller) => {
					await readable(caller, project, enabled(find(project)).session);
					await self.tx(async (tx) => {
						const draft = await tx.draft(directory);
						tx.check(() => {
							if (!canManage(place, project)) throw unavailable();
						});
						const row = draft.projects.find((item) => item.project === project)!;
						if (row.paused === paused) return;
						row.paused = paused;
						row.revision++;
						if (!paused) {
							row.person = person;
							row.failures = 0;
							row.retryAt = 0;
						}
					}, ctx);
					return null;
				}),
			exclude: ({ project, person, choice }, ctx) =>
				asEditor(runtime.value.host, project, person, ctx, async (place, caller) => {
					const row = enabled(find(project));
					if (choice.session === row.session) throw unavailable();
					await readable(caller, project, row.session);
					await readable(caller, project, choice.session);
					await self.tx(async (tx) => {
						const draft = await tx.draft(directory);
						tx.check(() => {
							if (!canManage(place, project)) throw unavailable();
						});
						const slot = draft.projects.find((item) => item.project === project)!;
						const index = slot.excluded.indexOf(choice.session);
						const excluded = index >= 0;
						if (excluded === choice.excluded) return;
						slot.revision++;
						if (!choice.excluded) {
							slot.excluded.splice(index, 1);
							return;
						}
						slot.excluded.push(choice.session);
						const saved = (await tx.get(books, { project }))?.notebook as Notebook | undefined;
						if (saved) {
							const keep = (item: { session: SessionId }) => item.session !== choice.session;
							tx.put(books, {
								project,
								notebook: { cursors: saved.cursors.filter(keep), notes: saved.notes.filter(keep) },
							});
						}
					}, ctx);
					return null;
				}),
			review: ({ project, person }, ctx) =>
				asEditor(runtime.value.host, project, person, ctx, async (_place, caller) => {
					await readable(caller, project, enabled(find(project)).session);
					return once(project, person, ctx);
				}),
			async lookup({ manager, live, filter }, ctx) {
				const row = enabled(directory.value.projects.find((item) => item.session === manager));
				if (live && row.paused) return { text: "Project reads are paused." };
				const current = () => find(row.project)?.revision === row.revision;
				return withProject(runtime.value.host, scopeFor(row), ctx, current, async (scope) => {
					const answer = live
						? { text: await consult(scope, filter) }
						: await recall(scope, await load(row.project, ctx), filter);
					if (!scope.valid()) throw unavailable();
					return { ...answer, paused: row.paused };
				});
			},
		};
	});
}
