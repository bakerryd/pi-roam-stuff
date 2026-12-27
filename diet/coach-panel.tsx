// The dietary agent beside the diary: one ordinary session, its main conversation drawn with the transcript plugin's own
// parts (so photos attach, paste and drop as in any session). The first visit makes it, as the person, in Pi; the diary
// remembers which session it is, and that session's agents get the agent's instructions (`worker.ts`).
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import {
	PI_WORKSPACE,
	type SessionId,
	sessionOf,
	uuidv7,
	type Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionPresence, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, type Held, useAction, useHeld, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import {
	MainConversationOf,
	type MainConversationTold,
	NOT_TOLD,
	useNearestDefaults,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type Ref, useCallback, useImperativeHandle, useRef, useState } from "react";
import type { DiaryKind } from "./contract.ts";
import styles from "./diet.module.css";
import { messages } from "./messages.ts";

const NO_READ = [] as const;

/** What the diary's page asks of the agent. */
export type CoachHandle = {
	/** Sends `text` to the agent as the person; `false` while it can't take one. */
	readonly ask: (text: string) => Promise<boolean>;
	/** Puts `text` in the composer for the person to finish. */
	readonly fill: (text: string) => void;
};

type Diary = Held<typeof DiaryKind.contract, readonly ["coach"]>;

export function CoachPanel({
	coach,
	manage,
	ref,
}: {
	readonly coach: string;
	readonly manage: Diary["can"]["manage"];
	readonly ref: Ref<CoachHandle>;
}) {
	if (coach === "") return <StartCoach manage={manage} lost={false} />;
	return <Coach key={coach} manage={manage} ref={ref} session={sessionOf(coach as WorkspaceId)} />;
}

const INFO = ["info"] as const;

/** Asks for the agent's session, once Pi's own id is known (`PI_WORKSPACE` only holds it). */
function StartCoach({ manage, lost }: { readonly manage: Diary["can"]["manage"]; readonly lost: boolean }) {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	if (pi.kind === "failed") return <ErrorLine text={pi.error} />;
	if (pi.kind !== "ready" || !pi.held.data.info.present) return null;
	return <StartCoachIn place={pi.held.data.info.workspace} make={pi.held.can.make} manage={manage} lost={lost} />;
}

type MakeTick = Held<typeof Workspace, readonly []>["can"]["make"];

/** Makes the agent's session in Pi with the person's session defaults, and names it to the diary. */
function StartCoachIn({
	place,
	make,
	manage,
	lost,
}: {
	readonly place: WorkspaceId;
	readonly make: MakeTick;
	readonly manage: Diary["can"]["manage"];
	readonly lost: boolean;
}) {
	const { t } = useMessages(messages);
	// The model a new session shows: the person's default, else the first one offered.
	const offered = useSessionModels(place, "new");
	const nearest = useNearestDefaults(place);
	const known = offered.kind === "ready" && nearest.kind === "ready";
	const model = known ? (nearest.defaults?.model ?? firstOffered(offered.rows)) : null;
	const action = useAction();
	const start = () =>
		action.run(async (ctx) => {
			const { workspace } = await make!.makeWorkspace(
				{ kind: SessionWorkspace.name, name: t("agentName"), input: { model } },
				ctx,
			);
			await manage!.setCoach({ session: workspace }, ctx);
		});
	return (
		<div className={styles.start}>
			<Heading level={2} size={4}>
				{t("startTitle")}
			</Heading>
			<Text className={styles.secondary}>{t("startText")}</Text>
			{lost ? <Text className={styles.secondary}>{t("restart")}</Text> : null}
			<Button
				hierarchy="primary"
				disabled={make === undefined || manage === undefined || model === null}
				pending={action.pending}
				onClick={start}
			>
				{t("start")}
			</Button>
			<ErrorLine text={known && model === null ? t("noModel") : action.error} />
		</div>
	);
}

function Coach({
	session,
	manage,
	ref,
}: {
	readonly session: SessionId;
	readonly manage: Diary["can"]["manage"];
	readonly ref: Ref<CoachHandle>;
}) {
	const { t } = useMessages(messages);
	const composer = useRef<SessionComposerHandle>(null);
	const place = useWorkspace(session, NO_READ);
	const [{ main, agent }, setTold] = useState<MainConversationTold>(NOT_TOLD);
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	const send = feed.kind === "ready" ? feed.held.can.send : undefined;
	const { onShown, error: markError } = useMarkRead(session);
	useHeld(SessionPresence, { session }, NO_READ);
	const action = useAction(send);
	const ask = useCallback(
		async (text: string) => {
			if (send === undefined) return false;
			const sent = await action.run((ctx) =>
				send.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx),
			);
			return sent.kind === "done";
		},
		[send, action],
	);
	useImperativeHandle(ref, () => ({ ask, fill: (text) => composer.current?.fill(text) }), [ask]);
	if (place.kind === "unavailable") return <StartCoach manage={manage} lost />;
	return (
		<AttachDrop to={composer}>
			<div className={styles.coach} data-diet-coach={session}>
				<MainConversationOf onTold={setTold} session={session} />
				<ErrorLine text={markError ?? (agent?.kind === "failed" ? agent.error : undefined)} />
				<Transcript
					conversation={main}
					session={session}
					onShown={onShown}
					onQuote={send === undefined ? undefined : (quote) => composer.current?.quote(quote)}
					onPickModel={send === undefined ? undefined : () => composer.current?.pickModel()}
				/>
				<TranscriptDock>
					{send === undefined || main === undefined ? null : (
						<>
							<fieldset className={styles.shortcuts} aria-label={t("shortcuts")}>
								{(["askNext", "askWeek", "askGoals"] as const).map((key) => (
									<Button
										key={key}
										hierarchy="secondary"
										disabled={action.pending}
										onClick={() => void ask(t(`${key}Prompt`))}
									>
										{t(key)}
									</Button>
								))}
							</fieldset>
							<ErrorLine text={action.error} />
							<SessionComposer conversation={main} key={main} ref={composer} session={session} />
						</>
					)}
				</TranscriptDock>
			</div>
		</AttachDrop>
	);
}
