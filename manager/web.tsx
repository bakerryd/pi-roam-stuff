import { Button, Text } from "@earendil-works/elanor-react";
import { defineFacet, type PathRow, sessionOf, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, useAction, useHeld, useLinks, useMessages, usePageView } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailSections, type RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { useState } from "react";
import { ManagerActions, ManagerCard } from "./contract.ts";
import { managerPlugin } from "./plugin.ts";

const messages = managerPlugin.messages({
	en: {
		controls: "Manager controls",
		enable: "Enable Manager",
		consent:
			"Review project-visible chats daily at 09:00 server time. Agent to agent will be disabled only in the new shared Manager session.",
		open: "Open Manager",
		options: "Review settings",
		pause: "Pause reviews",
		resume: "Resume reviews",
		review: "Review now",
		exclude: "Exclude this chat",
		include: "Include this chat",
		paused: "Reviews paused",
		waiting: "First review pending",
		daily: "Daily at 09:00 server time",
		last: "Last review",
		done: "Chats summarized",
		retry: "Review incomplete. Check sharing and access, and keep Agent to agent disabled in Manager. Manager will retry.",
		missing: "Manager unavailable. Check access or restore the original session.",
	},
});

// Coding owns the Places tree. Give exactly the focused project a first body section; never a Pi-wide list.
export function activeProject(path: readonly PathRow[]) {
	const last = path.at(-1);
	const project = last?.kind === SessionWorkspace.name ? path.at(-2) : last;
	return project?.present && project.kind === Project.name ? project : undefined;
}

function ManagerSection() {
	const page = usePageView();
	if (page.kind !== "app") return null;
	const project = activeProject(page.path);
	if (!project) return null;
	return (
		<ProjectManager
			key={project.workspace}
			project={project.workspace}
			name={project.name}
			current={page.path.at(-1)!.workspace}
		/>
	);
}

export function ProjectManager({
	project,
	name,
	current,
}: {
	project: WorkspaceId;
	name: string;
	current: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const card = useHeld(ManagerCard, { project, current }, ["panel"]);
	const actions = useHeld(ManagerActions, { project }, []);
	const held = actions.kind === "ready" ? actions.held : undefined;
	const action = useAction(held);
	const [changed, setChanged] = useState<number>();
	const [expanded, setExpanded] = useState(false);
	if (!held || card.kind !== "ready") return null;
	const panel = card.held.data.panel;
	const edit = held.can.manage;
	if (panel.kind !== "ready" && !edit) return null;
	const open = (make: boolean) =>
		action.run(async (ctx) => {
			const session = make && edit ? await edit.enable({}, ctx) : await held.plain.open({}, ctx);
			links.open({ kind: "workspace", workspace: session });
		});
	const pending = action.pending;
	return (
		<section aria-label={`${name} · Manager`} style={{ display: "grid", gap: 4, padding: "4px 12px 8px" }}>
			<Text style={{ overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{name}</Text>
			{panel.kind === "off" && (
				<>
					<Button hierarchy="secondary" disabled={pending} onClick={() => open(true)}>
						{t("enable")}
					</Button>
					<Text>{t("consent")}</Text>
				</>
			)}
			{panel.kind === "unavailable" && <Text>{t("missing")}</Text>}
			{panel.kind === "ready" && (
				<>
					<Button hierarchy="secondary" disabled={pending} onClick={() => open(false)}>
						{t("open")}
					</Button>
					{panel.paused && <Text>{t("paused")}</Text>}
					{edit && (
						<Button hierarchy="tertiary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
							{t("options")}
						</Button>
					)}
					{edit && expanded && (
						<>
							<Text>{panel.last ? `${t("last")}: ${panel.last}` : t("waiting")}</Text>
							{!panel.paused && <Text>{t("daily")}</Text>}
							<Button
								hierarchy="tertiary"
								disabled={pending}
								onClick={() => action.run((ctx) => edit.setPaused({ paused: !panel.paused }, ctx))}
							>
								{panel.paused ? t("resume") : t("pause")}
							</Button>
							{panel.excluded !== undefined && (
								<Button
									hierarchy="tertiary"
									disabled={pending}
									onClick={() =>
										action.run((ctx) =>
											edit.setExcluded({ session: sessionOf(current), excluded: !panel.excluded }, ctx),
										)
									}
								>
									{panel.excluded ? t("include") : t("exclude")}
								</Button>
							)}
							{!panel.paused && (
								<Button
									hierarchy="tertiary"
									disabled={pending}
									onClick={() =>
										action.run(async (ctx) => {
											setChanged(undefined);
											setChanged((await edit.review({}, ctx)).changed);
										})
									}
								>
									{t("review")}
								</Button>
							)}
							{changed !== undefined && <Text>{`${t("done")}: ${changed}`}</Text>}
						</>
					)}
					{edit && !panel.paused && panel.failed && <Text>{t("retry")}</Text>}
				</>
			)}
			<ErrorLine text={action.error} />
		</section>
	);
}

export const focusManager: RailAction = {
	id: managerPlugin.id("controls"),
	title: messages.message("controls"),
	order: 72,
	appliesTo: (row) =>
		row.kind === "workspace" && row.workspaceKind === Project.name && row.presence.kind === "present",
	async run(row, _ctx, links) {
		if (focusManager.appliesTo?.(row)) links.open({ kind: "workspace", workspace: row.workspace });
	},
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(CodingRailActions, [focusManager]);
	self.contribute(CodingRailSections, [
		{ slot: "body", order: 0, part: managerPlugin.id("project"), component: ManagerSection },
	]);
});
