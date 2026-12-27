// Suggestions, settled: the card under the one the caret is in (what it adds, removes or replaces; take it or refuse
// it), and the bar's count of them all, with a way through them and all of them at once.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EditorState } from "prosemirror-state";
import { useLayoutEffect, useRef } from "react";
import { type Suggestion, settle, suggestionsOf } from "../editor/suggest.ts";
import { messages } from "../messages.ts";
import styles from "./doc.module.css";
import { sameOrNone, useEditor, useEditorValue } from "./editor-state.ts";
import { CheckIcon, ChevronDownIcon, CloseIcon, SuggestIcon } from "./icons.tsx";
import { keepFocus, Tool, ToolMenu } from "./tools.tsx";

/** A document's suggestions, found once per document. */
function suggestionsIn({ doc }: EditorState): readonly Suggestion[] {
	const known = found.get(doc);
	if (known !== undefined) return known;
	const now = suggestionsOf(doc);
	found.set(doc, now);
	return now;
}

const found = new WeakMap<EditorState["doc"], readonly Suggestion[]>();

const chosen = (state: EditorState) =>
	state.selection.empty
		? suggestionsIn(state).find(({ from, to }) => state.selection.head >= from && state.selection.head <= to)
		: undefined;

const count = (state: EditorState) => suggestionsIn(state).length;

/** The card under the suggestion the caret is in. */
export function SuggestionCard() {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const suggestion = useEditorValue(editor, chosen, sameOrNone);
	const card = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const element = card.current;
		const root = element?.offsetParent;
		if (element === null || root === null || root === undefined || suggestion === undefined) return;
		const start = editor.view.coordsAtPos(suggestion.from, 1);
		const end = editor.view.coordsAtPos(suggestion.to, -1);
		const frame = root.getBoundingClientRect();
		element.style.left = `${Math.max(8, Math.min(start.left, frame.right - element.offsetWidth - 8) - frame.left)}px`;
		element.style.top = `${end.bottom - frame.top + 6}px`;
	});
	if (suggestion === undefined) return null;
	const { from, to, added, removed } = suggestion;
	const settled = (accept: boolean) => () =>
		void editor.run((state, dispatch) => {
			dispatch?.(settle(state, from, to, accept));
			return true;
		});
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a press beside its buttons keeps the caret in the suggestion.
		<div className={styles.suggestionCard} data-doc-suggestion="" onMouseDown={keepFocus} ref={card}>
			<span className={styles.suggestionText}>
				{removed === "" ? t("suggestAdd") : added === "" ? t("suggestRemove") : t("suggestReplace")}{" "}
				{removed === "" ? null : <del>{removed}</del>}
				{removed === "" || added === "" ? null : ` ${t("suggestWith")} `}
				{added === "" ? null : <ins>{added}</ins>}
			</span>
			<Tool icon={CheckIcon} label={t("accept")} name="accept" onPress={settled(true)} />
			<Tool icon={CloseIcon} label={t("reject")} name="reject" onPress={settled(false)} />
		</div>
	);
}

/** The bar's count of the suggestions, a way through them, and all at once. */
export function SuggestionsChip({ writable }: { readonly writable: boolean }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const total = useEditorValue(editor, count);
	if (total === 0) return null;
	const go = (step: 1 | -1) => () => {
		const all = suggestionsIn(editor.state);
		const { head } = editor.state.selection;
		const next =
			step === 1
				? (all.find(({ from }) => from > head) ?? all[0]!)
				: (all.findLast(({ to }) => to < head) ?? all.at(-1)!);
		editor.goTo(Math.max(0, next.from - 1));
	};
	const every = (accept: boolean) => () =>
		void editor.run((state, dispatch) => {
			dispatch?.(settle(state, 0, state.doc.content.size, accept));
			return true;
		});
	return (
		<div className={styles.chip} data-doc-suggestions={total}>
			{writable ? (
				<ToolMenu
					editor={editor}
					groups={[
						[
							{ name: "accept-all", label: t("acceptAll"), icon: CheckIcon, onPick: every(true) },
							{ name: "reject-all", label: t("rejectAll"), icon: CloseIcon, onPick: every(false) },
						],
					]}
					label={t("suggestions", total)}
					name="suggestions"
					side="bottom"
					trigger={
						<span className={styles.modeShown}>
							<SuggestIcon />
							{t("suggestions", total)}
						</span>
					}
				/>
			) : (
				<span className={styles.modeShown}>{t("suggestions", total)}</span>
			)}
			<span className={styles.up}>
				<Tool icon={ChevronDownIcon} label={t("previous")} name="suggestion-previous" onPress={go(-1)} />
			</span>
			<Tool icon={ChevronDownIcon} label={t("next")} name="suggestion-next" onPress={go(1)} />
		</div>
	);
}
