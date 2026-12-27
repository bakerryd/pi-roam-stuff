// A reply's chip. In the composer a press opens its popup to edit it, and × takes it out; in a sent message a press
// shows the words it was about and the whole reply.

import { Chip, Composer } from "@earendil-works/elanor-react";
import { ChatBubbleIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ChipProps, LookProps, MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReplySubject } from "./contract.ts";
import { Floating } from "./floating.tsx";
import { messages } from "./messages.ts";
import styles from "./reply.module.css";
import { ReplyCard } from "./reply-card.tsx";
import { labelOf } from "./reply-text.ts";

export function ReplyChip(props: ChipProps<ReplySubject>) {
	return props.place === "composer" ? <DraftChip {...props} /> : <SentChip {...props} />;
}

function SentChip({ subject, label, WithTooltip }: ChipProps<ReplySubject>) {
	return (
		<WithTooltip
			render={<Chip.Root data-chip-kind="reply" density="compact" variant="soft" />}
			tooltip={subject.quote}
		>
			<Chip.Icon>
				<ChatBubbleIcon />
			</Chip.Icon>
			<Chip.Label>{label}</Chip.Label>
		</WithTooltip>
	);
}

/** The chip in the composer's text; it renders inside the composer's `Composer.Root`, whose actions change the text. */
function DraftChip({ subject, label, where }: ChipProps<ReplySubject>) {
	const { t } = useMessages(messages);
	const actions = Composer.useActions<MentionChip>();
	const chip = useRef<HTMLSpanElement>(null);
	const [about] = useState(() => ({
		getBoundingClientRect: () => chip.current?.getBoundingClientRect() ?? new DOMRect(),
	}));
	const [editing, setEditing] = useState(false);
	const close = useCallback(() => setEditing(false), []);

	/**
	 * Puts `next` in this chip's place, or nothing, with the space after it: one step for undo. The chip is found by its
	 * subject, one object.
	 */
	const replace = (next: ((chip: MentionChip) => MentionChip) | undefined) => {
		const value = actions.getValue();
		let at = 0;
		for (const [index, segment] of value.entries()) {
			if (typeof segment === "string") at += segment.length;
			else if (segment.subject !== subject) at += 1;
			else {
				const after = value[index + 1];
				const end = at + (typeof after === "string" && after.startsWith(" ") ? 2 : 1);
				actions.insert(next === undefined ? "" : [next(segment), " "], { at: { start: at, end } });
				actions.focus({ at: "caret" });
				return;
			}
		}
	};
	const remove = () => replace(undefined);

	return (
		<>
			<Chip.Root
				className={styles.draft}
				data-chip-kind="reply"
				density="compact"
				onClick={(event) => {
					// The editor's own click, which comes after this one, would select the chip and take the focus back.
					event.stopPropagation();
					setEditing(true);
				}}
				ref={chip}
				variant="soft"
			>
				<Chip.Icon>
					<ChatBubbleIcon />
				</Chip.Icon>
				<Chip.Label render={<button aria-label={`${t("edit")}: ${label}`} className={styles.open} type="button" />}>
					{label}
				</Chip.Label>
				<Chip.Remove
					aria-label={`${t("remove")}: ${label}`}
					onClick={(event) => {
						event.stopPropagation();
						remove();
					}}
				/>
			</Chip.Root>
			{editing ? (
				<ReplyCard
					about={about}
					onClose={close}
					onKeep={(reply) => {
						close();
						// A chip changes by another in its place, with an id of its own.
						if (reply !== subject.reply)
							replace((old) => ({
								...old,
								id: crypto.randomUUID(),
								label: labelOf(reply),
								subject: { ...subject, reply },
							}));
						else actions.focus({ at: "caret" });
					}}
					onSent={() => {
						close();
						remove();
					}}
					quote={subject.quote}
					reply={subject.reply}
					where={where}
				/>
			) : null}
		</>
	);
}

/** A sent reply whole, beside its chip, until a press elsewhere or Escape. */
export function ReplyLook({ subject, origin, ended }: LookProps<ReplySubject>) {
	const { t } = useMessages(messages);
	const box = useRef<HTMLDivElement>(null);
	const end = useRef(ended);
	useEffect(() => {
		end.current = ended;
	});
	useEffect(() => {
		const pressed = (event: PointerEvent) => {
			if (!box.current?.contains(event.target as Node)) end.current("closed");
		};
		const key = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			end.current("closed");
		};
		document.addEventListener("pointerdown", pressed, true);
		document.addEventListener("keydown", key, true);
		return () => {
			document.removeEventListener("pointerdown", pressed, true);
			document.removeEventListener("keydown", key, true);
		};
	}, []);
	if (origin === null) return null;
	return (
		<Floating about={origin} box={box} className={styles.card} label={t("reply")} role="dialog">
			<div className={`${styles.quote} ${styles.whole}`}>{subject.quote}</div>
			<div className={styles.said}>{subject.reply}</div>
		</Floating>
	);
}
