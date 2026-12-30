import {
	allow,
	constant,
	defineFacet,
	deny,
	mayMake,
	sessionOf,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { callerKey, Gives, SessionAccess, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { readable, sharedChild, unavailable } from "./access.ts";
import { Assistant, ManagerActions, ManagerCard, type Panel } from "./contract.ts";
import { serveBook } from "./service.ts";
import { type Binding, Book } from "./store.ts";

const denied = deny("Manager: not available here");
const find = (projects: Binding[], project: WorkspaceId) => projects.find((row) => row.project === project);

export default defineFacet((host) => {
	serveBook(host);
	host.serve(
		ManagerActions,
		({ project }, _principal, { person }, self) => {
			const book = self.get(Book, {});
			const actor = { project, person };
			return {
				enable: (_, ctx) => book.enable(actor, ctx),
				async open(_, ctx) {
					const session = find(book.projects.value, project)?.session;
					if (!session) throw unavailable();
					return readable(ctx, project, session);
				},
				setPaused: ({ paused }, ctx) => book.pause({ ...actor, paused }, ctx),
				setExcluded: (choice, ctx) => book.exclude({ ...actor, choice }, ctx),
				review: (_, ctx) => book.review(actor, ctx),
			};
		},
		{
			admit({ project }, principal, self) {
				if (principal?.kind !== "person" || !project) return constant(denied);
				const kind = self.get(WorkspaceKindOf, { workspace: project }).kind;
				const given = self.get(Gives, { workspace: project, callerKey: callerKey(principal) });
				return self.derive([kind, given.answers], ([of, answers]) => {
					if (of !== Project.name || !Object.hasOwn(answers, project)) return denied;
					const manage = mayMake(answers[project]!.makes ?? [], SessionWorkspace);
					return allow({ person: principal.person, granted: manage ? ["manage" as const] : [] });
				});
			},
		},
	);

	host.serve(
		ManagerCard,
		({ project, current }, principal, { session }, self) => {
			const book = self.get(Book, {});
			if (!session)
				return {
					panel: self.derive(
						[book.projects],
						([rows]): Panel => ({
							kind: find(rows, project) ? "unavailable" : "off",
						}),
					),
				};
			const place = self.get(Workspace, { workspace: project });
			const key = callerKey(principal!);
			const manager = self.get(SessionAccess, { session, callerKey: key });
			const focus = self.get(SessionAccess, { session: sessionOf(current), callerKey: key });
			return {
				panel: self.derive(
					[book.projects, place.children, manager.answer, focus.answer],
					([rows, children, read, here]): Panel => {
						const row = find(rows, project);
						const shared = (id: WorkspaceId) =>
							children.rows.some((child) => child.workspace === id && sharedChild(child));
						if (row?.session !== session || !shared(session) || !read?.ticks.includes("read"))
							return { kind: "unavailable" };
						const sibling = current !== session && shared(current) && here?.ticks.includes("read");
						return {
							kind: "ready",
							session,
							paused: row.paused,
							last: row.last,
							failed: row.failures > 0,
							...(sibling ? { excluded: row.excluded.includes(sessionOf(current)) } : {}),
						};
					},
				),
			};
		},
		{
			admit({ project }, principal, self) {
				if (principal?.kind !== "person" || !project) return constant(denied);
				const kind = self.get(WorkspaceKindOf, { workspace: project }).kind;
				const given = self.get(Gives, { workspace: project, callerKey: callerKey(principal) });
				const book = self.get(Book, {});
				return self.derive([kind, given.answers, book.projects], ([of, answers, rows]) =>
					of === Project.name && Object.hasOwn(answers, project)
						? allow({ session: find(rows, project)?.session ?? null })
						: denied,
				);
			},
		},
	);

	host.serve(
		Assistant,
		({ session }, _principal, _admitted, self) => {
			const book = self.get(Book, {});
			return {
				bound: self.derive([book.projects], ([rows]) => rows.some((row) => row.session === session)),
				memory: (filter, ctx) => book.lookup({ manager: session, live: false, filter }, ctx),
				evidence: (filter, ctx) => book.lookup({ manager: session, live: true, filter }, ctx),
			};
		},
		{
			admit({ session }, principal, self) {
				if (principal?.kind !== "worker" || principal.session !== session) return constant(denied);
				const access = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
				return self.derive([access.answer], ([answer]) => (answer?.ticks.includes("read") ? allow({}) : denied));
			},
		},
	);
});
