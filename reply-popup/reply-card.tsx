// The reply's popup: the words it is about, the reply's field, + (Enter) to add it to the message (a check to save an
// edited one) and ↑ (Mod+Enter) to send it to the agent right away. Escape closes it, and so does a press elsewhere
// while nothing would be lost.

import { IconButton, KeyboardKey, KeyboardShortcut, Tooltip } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ArrowUpwardIcon,
	CheckIcon,
	ErrorLine,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { appleDevice } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type KeyboardEvent,
	type ReactElement,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { TEXT_MAX } from "./contract.ts";
import { Floating } from "./floating.tsx";
import { messages } from "./messages.ts";
import styles from "./reply.module.css";
import { messageOf } from "./reply-text.ts";

/** A hold reading no member: Send alone. */
const NO_READ = [] as const;

export function ReplyCard(props: {
	readonly about: { getBoundingClientRect(): DOMRect };
	readonly where: MentionWhere;
	readonly quote: string;
	/** The reply edited; none: a new one. */
	readonly reply?: string;
	/** Adds the reply to the message, or saves the edited one. */
	readonly onKeep: (reply: string) => void;
	/** The reply went to the agent. */
	readonly onSent: () => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { about, where, quote, onKeep, onSent, onClose } = props;
	const before = props.reply ?? "";
	const editing = props.reply !== undefined;
	const [text, setText] = useState(before);
	const box = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const { session, conversation } = where;
	const feed = useHeld(
		AgentConversation,
		session === undefined || conversation === undefined ? undefined : { session, conversation },
		NO_READ,
	);
	const held = feed.kind === "ready" ? feed.held : undefined;
	const sender = held?.can.send;
	const action = useAction(held);
	const reply = text.trim();
	const empty = reply === "";

	const keep = () => {
		if (!empty && !action.pending) onKeep(reply);
	};
	const send = async () => {
		if (empty || sender === undefined) return;
		const result = await action.run((ctx) =>
			sender.submit(
				{ parts: [messageOf({ quote, reply })], whenBusy: "steer", to: "agent", requestId: uuidv7() },
				ctx,
			),
		);
		if (result.kind === "done") onSent();
	};
	const onKeyDown = (event: KeyboardEvent) => {
		// An input method's keys are its own.
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Escape") {
			event.preventDefault();
			onClose();
		} else if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			if (event.metaKey || event.ctrlKey) void send();
			else keep();
		}
	};

	useEffect(() => {
		const element = field.current;
		element?.focus({ preventScroll: true });
		element?.setSelectionRange(element.value.length, element.value.length);
	}, []);
	// The field is as tall as its text, up to the most its style allows.
	// biome-ignore lint/correctness/useExhaustiveDependencies: measured again as the text changes.
	useLayoutEffect(() => {
		const element = field.current;
		if (element === null) return;
		element.style.height = "auto";
		element.style.height = `${element.scrollHeight}px`;
	}, [text]);
	const unchanged = text === before;
	useEffect(() => {
		if (!unchanged) return;
		const pressed = (event: PointerEvent) => {
			if (!box.current?.contains(event.target as Node)) onClose();
		};
		document.addEventListener("pointerdown", pressed, true);
		return () => document.removeEventListener("pointerdown", pressed, true);
	}, [unchanged, onClose]);

	const enter = appleDevice() ? "⏎" : "Enter";
	return (
		<Floating about={about} box={box} className={styles.card} label={t(editing ? "edit" : "reply")} role="dialog">
			<div className={styles.quote}>{quote}</div>
			<div className={styles.row}>
				<textarea
					aria-label={t("placeholder")}
					className={styles.field}
					maxLength={TEXT_MAX}
					onChange={(event) => setText(event.target.value)}
					onKeyDown={onKeyDown}
					placeholder={t("placeholder")}
					ref={field}
					rows={1}
					value={text}
				/>
				<Tip keys={[enter]} label={t(editing ? "save" : "add")}>
					<IconButton
						aria-label={t(editing ? "save" : "add")}
						disabled={empty || action.pending}
						hierarchy="tertiary"
						onClick={keep}
					>
						{editing ? <CheckIcon /> : <AddIcon />}
					</IconButton>
				</Tip>
				{session === undefined ? null : (
					<Tip keys={[appleDevice() ? "⌘" : "Ctrl", enter]} label={t("send")}>
						<IconButton
							aria-label={t("send")}
							disabled={empty || action.pending || sender === undefined}
							hierarchy="tertiary"
							onClick={() => void send()}
						>
							<ArrowUpwardIcon />
						</IconButton>
					</Tip>
				)}
			</div>
			<ErrorLine text={action.error} />
		</Floating>
	);
}

/** `children` with `label` and its keys as its tooltip. */
function Tip(props: {
	readonly label: string;
	readonly keys: readonly string[];
	readonly children: ReactElement;
}): ReactNode {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={props.children} />
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>
						{props.label}{" "}
						<KeyboardShortcut>
							{props.keys.map((key) => (
								<KeyboardKey key={key}>{key}</KeyboardKey>
							))}
						</KeyboardShortcut>
					</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
