// Replying to selected words, a part of each composer: words selected in an answer of its conversation show Reply
// beside them; a press opens the reply's popup, the words highlighted while it is open. A reader who may not write has
// no composer, so no Reply either.

import { Button } from "@earendil-works/elanor-react";
import { ReplyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useRef, useState } from "react";
import { ReplyMention } from "./contract.ts";
import { Floating } from "./floating.tsx";
import { messages } from "./messages.ts";
import styles from "./reply.module.css";
import { ReplyCard } from "./reply-card.tsx";
import { labelOf } from "./reply-text.ts";
import { selectedIn, useHighlight, viewOf, wordsOf } from "./selection.ts";

/** The words selected (Reply shows), or those being replied to (the popup shows, whatever is selected since). */
type Shown =
	| { readonly kind: "selected"; readonly range: Range }
	| { readonly kind: "replying"; readonly range: Range; readonly quote: string };

export function ReplySelection({ where, insert, focus }: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const mark = useRef<HTMLSpanElement>(null);
	const [shown, setShown] = useState<Shown>();
	const replying = shown?.kind === "replying";
	useHighlight(replying ? shown.range : undefined);
	const close = useCallback(() => setShown(undefined), []);

	useEffect(() => {
		if (replying) return;
		let pressing = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		// Read once the selection is settled: never while the pointer still drags it.
		const read = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				if (pressing) return;
				const range = selectedIn(viewOf(mark.current));
				setShown(range === undefined ? undefined : { kind: "selected", range });
			}, 0);
		};
		const down = (event: PointerEvent) => {
			// A press on Reply itself keeps the selection.
			if ((event.target as Element | null)?.closest?.("[data-reply-popup]")) return;
			pressing = true;
			setShown(undefined);
		};
		const up = () => {
			if (!pressing) return;
			pressing = false;
			read();
		};
		document.addEventListener("pointerdown", down, true);
		document.addEventListener("pointerup", up, true);
		document.addEventListener("pointercancel", up, true);
		document.addEventListener("selectionchange", read);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("pointerdown", down, true);
			document.removeEventListener("pointerup", up, true);
			document.removeEventListener("pointercancel", up, true);
			document.removeEventListener("selectionchange", read);
		};
	}, [replying]);

	return (
		<>
			<span hidden ref={mark} />
			{shown?.kind === "selected" ? (
				<Floating about={shown.range} className={styles.bar} label={t("reply")} role="toolbar">
					<Button
						hierarchy="tertiary"
						onClick={() => setShown({ kind: "replying", range: shown.range, quote: wordsOf(shown.range) })}
						// The press leaves the selection as it is.
						onMouseDown={(event) => event.preventDefault()}
					>
						{t("reply")}
						<ReplyIcon />
					</Button>
				</Floating>
			) : null}
			{shown?.kind === "replying" ? (
				<ReplyCard
					about={shown.range}
					onClose={close}
					onKeep={(reply) => {
						// The editor's id of the chip: a key within the draft.
						insert([
							{
								kind: "mention",
								id: crypto.randomUUID(),
								type: ReplyMention.name,
								label: labelOf(reply),
								subject: { quote: shown.quote, reply },
							},
							// What is typed next stands apart from it, for the agent too.
							" ",
						]);
						close();
						focus();
					}}
					onSent={() => {
						close();
						focus();
					}}
					quote={shown.quote}
					where={where}
				/>
			) : null}
		</>
	);
}
