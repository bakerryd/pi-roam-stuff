// Links: the form that gives the selected words one (an address, or a heading of this document), and the card under a
// link the caret is in, with its address and what can be done with it.

import { Button, Input } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Command, EditorState } from "prosemirror-state";
import { type KeyboardEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { slugOf } from "../editor/doc-editor.ts";
import { safeHref, schema } from "../markdown/schema.ts";
import { addressOf, isAddress } from "../markdown/serialize.ts";
import { messages } from "../messages.ts";
import styles from "./doc.module.css";
import { sameOrNone, useEditor, useEditorValue } from "./editor-state.ts";
import { CopyIcon, OpenIcon, PencilIcon, UnlinkIcon } from "./icons.tsx";
import { keepFocus, Tool } from "./tools.tsx";

const { marks: M, nodes: N } = schema;

/** The link around the caret, or the first of the selected words. */
type Around = { readonly from: number; readonly to: number; readonly href: string };

export function linkAt(state: EditorState): Around | undefined {
	const { $from, from, to, empty } = state.selection;
	if (!empty) {
		let found: Around | undefined;
		state.doc.nodesBetween(from, to, (node, pos) => {
			const mark = M.link.isInSet(node.marks);
			if (mark !== undefined) found ??= { from: pos, to: pos + node.nodeSize, href: mark.attrs.href };
		});
		return found;
	}
	const { parent } = $from;
	const index = $from.index();
	const mark = (at: number) =>
		at >= 0 && at < parent.childCount ? M.link.isInSet(parent.child(at).marks) : undefined;
	// Between two runs, the link that ends there counts, as the one that starts there does.
	const at =
		mark(index) !== undefined ? index : $from.textOffset === 0 && mark(index - 1) !== undefined ? index - 1 : -1;
	const link = mark(at);
	if (link === undefined) return undefined;
	let first = at;
	let last = at;
	while (mark(first - 1)?.eq(link) === true) first--;
	while (mark(last + 1)?.eq(link) === true) last++;
	let start = $from.start();
	for (let i = 0; i < first; i++) start += parent.child(i).nodeSize;
	let end = start;
	for (let i = first; i <= last; i++) end += parent.child(i).nodeSize;
	return { from: start, to: end, href: link.attrs.href };
}

/** What a person typed as an address, as a link has it: `example.com` is a web page's. */
function hrefOf(typed: string): string {
	const text = typed.trim();
	if (text.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(text)) return text;
	if (isAddress(text)) return addressOf(text);
	return /^[^\s/]+\.[^\s]+$/.test(text) ? `https://${text}` : text;
}

function setLink(from: number, to: number, href: string): Command {
	return (state, dispatch) => {
		dispatch?.(state.tr.removeMark(from, to, M.link).addMark(from, to, M.link.create({ href })));
		return true;
	};
}

function dropLink(from: number, to: number): Command {
	return (state, dispatch) => {
		dispatch?.(state.tr.removeMark(from, to, M.link));
		return true;
	};
}

/** The headings of a document, for its links and its outline. */
export function headingsOf(
	state: EditorState,
): readonly { readonly pos: number; readonly level: number; readonly text: string }[] {
	const found: { pos: number; level: number; text: string }[] = [];
	state.doc.descendants((node, pos) => {
		if (node.type === N.heading && node.textContent.trim() !== "")
			found.push({ pos, level: node.attrs.level, text: node.textContent });
		return !node.isTextblock;
	});
	return found;
}

/** The form giving the selected words, or the link around the caret, an address. */
export function LinkForm({ onDone }: { readonly onDone: () => void }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	// As it was opened: typing in the form changes nothing of the document.
	const [target] = useState(() => {
		const { state } = editor;
		const link = linkAt(state);
		const { from, to, empty } = state.selection;
		return { from: empty ? (link?.from ?? from) : from, to: empty ? (link?.to ?? to) : to, href: link?.href ?? "" };
	});
	const [address, setAddress] = useState(target.href);
	const headings = useMemo(() => headingsOf(editor.state), [editor]);
	const words = address.replace(/^#/, "").trim().toLowerCase();
	const shown = headings
		.filter(
			({ text }) => words === "" || (address.startsWith("http") === false && text.toLowerCase().includes(words)),
		)
		.slice(0, 6);
	const apply = (href: string) => {
		editor.run(href === "" ? dropLink(target.from, target.to) : setLink(target.from, target.to, href));
		onDone();
	};
	const key = (event: KeyboardEvent) => {
		if (event.key !== "Enter") return;
		event.preventDefault();
		apply(hrefOf(address));
	};
	return (
		<div className={styles.linkForm} data-doc-link-form="">
			<div className={styles.formRow}>
				<Input
					aria-label={t("linkAddress")}
					autoFocus
					data-doc-link-address=""
					onKeyDown={key}
					onValueChange={(value: string) => setAddress(value)}
					placeholder={t("linkAddress")}
					value={address}
				/>
				<Button data-doc-link-apply="" density="compact" onClick={() => apply(hrefOf(address))}>
					{t("linkApply")}
				</Button>
			</div>
			{shown.length === 0 ? null : (
				<div className={styles.linkHeadings}>
					<span className={styles.label}>{t("linkHeadings")}</span>
					{shown.map(({ pos, text, level }) => (
						<button
							className={styles.linkHeading}
							data-level={level}
							key={pos}
							onClick={() => apply(`#${slugOf(text)}`)}
							type="button"
						>
							{text}
						</button>
					))}
				</div>
			)}
			{target.href === "" ? null : (
				<Button className={styles.quiet} density="compact" hierarchy="tertiary" onClick={() => apply("")}>
					{t("linkRemove")}
				</Button>
			)}
		</div>
	);
}

const caretLink = (state: EditorState) => (state.selection.empty ? linkAt(state) : undefined);

/** The card under the link the caret is in. */
export function LinkCard({ onEdit }: { readonly onEdit: () => void }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const link = useEditorValue(editor, caretLink, sameOrNone);
	const focused = useEditorValue(editor, (_state, { view, mode }) => view.hasFocus() && mode !== "viewing");
	const card = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const element = card.current;
		const root = element?.offsetParent;
		if (element === null || root === null || root === undefined || link === undefined) return;
		const at = editor.view.coordsAtPos(link.from, 1);
		const end = editor.view.coordsAtPos(link.to, -1);
		const frame = root.getBoundingClientRect();
		const left = Math.min(at.left, frame.right - element.offsetWidth - 8);
		element.style.left = `${Math.max(8, left - frame.left)}px`;
		element.style.top = `${end.bottom - frame.top + 6}px`;
	});
	if (link === undefined || !focused) return null;
	const open = safeHref(link.href);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a press beside its buttons keeps the caret in the link.
		<div className={styles.linkCard} data-doc-link-card="" onMouseDown={keepFocus} ref={card}>
			<span className={styles.linkHref}>{link.href}</span>
			<Tool
				disabled={open === null}
				icon={OpenIcon}
				label={t("linkOpen")}
				name="link-open"
				onPress={() => {
					if (open === null) return;
					if (open.startsWith("#")) editor.goToHeading(open.slice(1));
					else window.open(open, "_blank", "noopener,noreferrer");
				}}
			/>
			<Tool
				icon={CopyIcon}
				label={t("linkCopy")}
				name="link-copy"
				onPress={() => void navigator.clipboard.writeText(link.href)}
			/>
			<Tool icon={PencilIcon} label={t("linkEdit")} name="link-edit" onPress={onEdit} />
			<Tool
				icon={UnlinkIcon}
				label={t("linkRemove")}
				name="link-remove"
				onPress={() => void editor.run(dropLink(link.from, link.to))}
			/>
		</div>
	);
}
