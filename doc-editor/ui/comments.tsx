// Comments on the document's words, for the agent of the session it lives in. A comment is written in a card beside its
// words; until they are sent, each stays beside its words (in the page's margin where there is room, else under them
// while they are chosen), and the bar over the page counts them and sends them together. A reaction is a comment that
// says one sign.

import { Button, TextArea } from "@earendil-works/elanor-react";
import { COMMENT_MAX, COMMENTS_MAX, type DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ErrorLine, slotOf, useAction, useHost, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { EditorState } from "prosemirror-state";
import { Decoration } from "prosemirror-view";
import {
	type KeyboardEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { comments as commentsLayer } from "../editor/decorations.ts";
import type { DocEditor } from "../editor/doc-editor.ts";
import { foldingOf } from "../editor/folding.ts";
import type { OpenText } from "../live-text.ts";
import { messages } from "../messages.ts";
import { gutterRoom } from "./brackets.tsx";
import { CommentDrafts, type DraftComment, type DraftComments, draftsOf, keptWords } from "./comment-drafts.ts";
import { type Reading, sendComments, settledAnchor } from "./comment-send.ts";
import styles from "./doc.module.css";
import { useEditor, useEditorValue } from "./editor-state.ts";
import { CloseIcon, CommentIcon, PencilIcon, TrashIcon } from "./icons.tsx";
import type { Commented } from "./selection-bar.tsx";
import { keepFocus, Tool, ToolPanel } from "./tools.tsx";

const REACTIONS = "👍 👎 ❤️ 🎉 😄 😮 🤔 👀 🔥 ✅ ❌ ❓ ❗ 💡 ⭐ 🙏 👏 💯 🚀 😕 ✂️ 📌 🐛 🔁".split(" ");

/** The signs a reaction may be. */
export function ReactionGrid({ onPick }: { readonly onPick: (reaction: string) => void }) {
	return (
		<div className={styles.reactions}>
			{REACTIONS.map((reaction) => (
				<button
					className={styles.reaction}
					key={reaction}
					onClick={() => onPick(reaction)}
					onMouseDown={keepFocus}
					type="button"
				>
					{reaction}
				</button>
			))}
		</div>
	);
}

/** Where a comment is in the document: a stretch, or `undefined` once its text is gone. */
type Placement = Commented | undefined;

/** The comments of one document, and what the parts around the page do with them. */
export type Comments = {
	readonly drafts: DraftComments | null;
	readonly placements: readonly Placement[];
	/** Whether one more may be added now. */
	readonly open: boolean;
	add(about: Commented, text: string): void;
	change(index: number, text: string): void;
	remove(index: number): void;
	clear(): void;
	send(): Promise<boolean>;
	readonly pending: boolean;
	readonly error: string | undefined;
	/** The last write to the device's storage failed: they last as long as the page. */
	readonly unsaved: boolean;
};

/** The comments of `document` (see the file's head), their words highlighted in `editor` while `shown`. */
export function useComments(
	editor: DocEditor | undefined,
	session: OpenText["session"],
	document: DocumentId,
	read: Reading,
	shown: boolean,
): Comments {
	const host = useHost();
	const [drafts] = usePageSlot(CommentDrafts, document);
	const slot = useMemo(() => slotOf(host, CommentDrafts, document), [host, document]);
	const [unsaved, setUnsaved] = useState(false);
	const [placements, setPlacements] = useState<readonly Placement[]>(NONE);
	const action = useAction(read);
	const change = useCallback(
		(next: (now: DraftComments | null) => DraftComments | null) => setUnsaved(!slot.set(next(slot.read()))),
		[slot],
	);
	useEffect(() => {
		if (editor === undefined) return;
		const place = () => {
			const now = drafts === null ? NONE : drafts.comments.map((comment) => placementOf(editor, session, comment));
			setPlacements((before) => (samePlacements(before, now) ? before : now));
			commentsLayer.show(
				editor.view,
				shown
					? now.flatMap((at, index) =>
							at === undefined
								? []
								: [
										Decoration.inline(at.from, at.to, {
											class: "doc-commented",
											"data-comment": String(index),
										}),
									],
						)
					: [],
			);
			if (drafts === null) return;
			// What is kept is what the owner's text says: an anchor named anew, a deletion for good.
			const kept = drafts.comments.map((comment) => {
				const anchor = settledAnchor(session, comment);
				return anchor === undefined || anchor === comment.anchor ? comment : { ...comment, anchor };
			});
			if (kept.some((comment, index) => comment !== drafts.comments[index]) && slot.read() === drafts)
				slot.set({ ...drafts, comments: kept });
		};
		place();
		// After the editor took the change too: the places are the document's.
		return session.follow(() => queueMicrotask(place));
	}, [editor, session, drafts, slot, shown]);
	const frozen = drafts?.sending === true || action.pending;
	return {
		drafts,
		placements,
		open: !frozen && (drafts?.comments.length ?? 0) < COMMENTS_MAX,
		add: ({ from, to }, text) => {
			if (editor === undefined) return;
			const start = editor.binding.toLive(from, 1);
			const end = editor.binding.toLive(to, -1);
			if (end <= start) return;
			const selected = keptWords(editor.state.doc.textBetween(from, to, " ", " ").replace(/\s+/g, " ").trim());
			const comment = { anchor: session.anchor(start, end), selected, text };
			change((now) => (now?.sending === true ? now : draftsOf([...(now?.comments ?? []), comment])));
		},
		change: (index, text) =>
			change((now) =>
				now === null || now.sending
					? now
					: draftsOf(now.comments.map((comment, at) => (at === index ? { ...comment, text } : comment))),
			),
		remove: (index) =>
			change((now) => (now === null || now.sending ? now : draftsOf(now.comments.filter((_, at) => at !== index)))),
		clear: () => change((now) => (now?.sending === true ? now : null)),
		send: async () => {
			if (drafts === null) return false;
			const { requestId } = drafts;
			change((now) => (now?.requestId === requestId ? { ...now, sending: true } : now));
			const sent = await action.run((ctx) => sendComments(read, session, drafts, slot.read, ctx));
			change((now) =>
				now?.requestId !== requestId ? now : sent.kind === "done" ? null : { ...now, sending: false },
			);
			return sent.kind === "done";
		},
		pending: action.pending,
		error: action.error,
		unsaved,
	};
}

const NONE: readonly Placement[] = [];

const samePlacements = (a: readonly Placement[], b: readonly Placement[]) =>
	a.length === b.length && a.every((one, index) => one?.from === b[index]?.from && one?.to === b[index]?.to);

/** Where `comment` is in the document `editor` shows: by its anchor, else by its words (a page loaded after the text's ids were made anew). */
function placementOf(editor: DocEditor, session: OpenText["session"], comment: DraftComment): Placement {
	if (comment.anchor === null) return undefined;
	const range = session.rangeOf(comment.anchor);
	if (range.kind === "deleted") return undefined;
	if (range.kind === "range") {
		const from = editor.binding.fromLive(range.from, 1);
		const to = editor.binding.fromLive(range.to, -1);
		return to > from ? { from, to } : undefined;
	}
	let found: Placement;
	editor.state.doc.descendants((node, pos) => {
		if (found !== undefined || !node.isTextblock) return found === undefined;
		const at = node.textBetween(0, node.content.size, " ", " ").indexOf(comment.selected);
		if (at >= 0 && comment.selected !== "")
			found = { from: pos + 1 + at, to: pos + 1 + at + comment.selected.length };
		return false;
	});
	return found;
}

/** How wide a frame leaves the page's margin room for cards. */
const MARGIN_FROM = 1080;

/** The index of the comment the caret is in. */
const chosenOf = (placements: readonly Placement[]) => (state: EditorState) => {
	const { head, empty } = state.selection;
	// Words chosen have the bar over them.
	if (!empty) return -1;
	return placements.findIndex((at) => at !== undefined && head >= at.from && head <= at.to);
};

/** The cards beside the document's words: the one being written, and those not sent yet. */
export function CommentCards({
	comments,
	writing,
	onDone,
}: {
	readonly comments: Comments;
	/** The words a new comment is on, while one is written. */
	readonly writing: Commented | undefined;
	readonly onDone: () => void;
}) {
	const editor = useEditor();
	const { drafts, placements } = comments;
	const chosen = useEditorValue(
		editor,
		useMemo(() => chosenOf(placements), [placements]),
	);
	const layer = useRef<HTMLDivElement>(null);
	const [margin, setMargin] = useState(false);
	const arrange = useCallback(() => {
		const element = layer.current;
		const frame = element?.parentElement;
		if (element === null || frame === null || frame === undefined || editor.view.isDestroyed) return;
		const wide = frame.clientWidth >= MARGIN_FROM;
		setMargin(wide);
		const box = frame.getBoundingClientRect();
		const text = editor.view.dom.getBoundingClientRect();
		const { doc } = editor.state;
		const size = doc.content.size;
		const { hidden } = foldingOf(editor.state);
		const margin = text.right - box.left;
		let free = Number.NEGATIVE_INFINITY;
		for (const card of element.querySelectorAll<HTMLElement>(":scope > [data-at]")) {
			const [from, to] = card.dataset.at!.split(" ").map(Number) as [number, number];
			// Words folded away under a heading take their card along.
			if (hidden.has(doc.resolve(Math.min(from, size)).index(0))) {
				card.style.visibility = "hidden";
				continue;
			}
			const start = editor.view.coordsAtPos(Math.min(from, size), 1);
			const end = editor.view.coordsAtPos(Math.min(to, size), -1);
			if (wide) {
				const top = Math.max(start.top - box.top - 8, free);
				// Past the gutter where there is room for it, over it before the card would be cut off.
				const past = Math.min(margin + gutterRoom(frame) + 10, frame.clientWidth - card.offsetWidth - 8);
				card.style.left = `${Math.max(margin + 28, past)}px`;
				card.style.top = `${top}px`;
				free = top + card.offsetHeight + 10;
			} else {
				card.style.left = `${Math.max(8, Math.min(start.left, box.right - card.offsetWidth - 8) - box.left)}px`;
				card.style.top = `${end.bottom - box.top + 8}px`;
			}
			card.style.visibility = "visible";
		}
	}, [editor]);
	useLayoutEffect(arrange);
	useEffect(() => {
		const observer = new ResizeObserver(arrange);
		observer.observe(editor.view.dom);
		const frame = layer.current?.parentElement;
		if (frame !== null && frame !== undefined) observer.observe(frame);
		return () => observer.disconnect();
	}, [editor, arrange]);
	const cards = [
		...(writing === undefined ? [] : [{ key: "new", at: writing, index: -1 }]),
		...placements.flatMap((at, index) => (at === undefined ? [] : [{ key: `${index}`, at, index }])),
	].sort((a, b) => a.at.from - b.at.from || a.index - b.index);
	const editing = useEditorValue(editor, (_state, { mode }) => mode);
	return (
		<div className={styles.cards} data-doc-comments={editing} ref={layer}>
			{cards.map(({ key, at, index }) =>
				index === -1 ? (
					<Card at={at} key={key} name="new">
						<CommentForm
							full={!comments.open}
							label="commentAdd"
							onCancel={onDone}
							onDone={(text) => {
								comments.add(at, text);
								onDone();
							}}
						/>
					</Card>
				) : margin || (chosen === index && writing === undefined) ? (
					<DraftCard
						at={at}
						chosen={chosen === index}
						comments={comments}
						index={index}
						key={key}
						text={drafts?.comments[index]?.text ?? ""}
					/>
				) : null,
			)}
		</div>
	);
}

/** A card at `at`'s words, placed by `CommentCards`. */
function Card({
	at,
	chosen,
	name,
	children,
}: {
	readonly at: Commented;
	readonly chosen?: boolean;
	readonly name: string;
	readonly children: ReactNode;
}) {
	return (
		<div
			className={styles.card}
			data-at={`${at.from} ${at.to}`}
			data-chosen={chosen === true ? "" : undefined}
			data-doc-comment={name}
		>
			{children}
		</div>
	);
}

function DraftCard({
	at,
	index,
	text,
	chosen,
	comments,
}: {
	readonly at: Commented;
	readonly index: number;
	readonly text: string;
	readonly chosen: boolean;
	readonly comments: Comments;
}) {
	const { t } = useMessages(messages);
	const [editing, setEditing] = useState(false);
	return (
		<Card at={at} chosen={chosen} name={String(index)}>
			{editing ? (
				<CommentForm
					label="commentSave"
					onCancel={() => setEditing(false)}
					onDone={(next) => {
						comments.change(index, next);
						setEditing(false);
					}}
					text={text}
				/>
			) : (
				<div className={styles.draft}>
					<p className={styles.said}>{text}</p>
					<span className={styles.draftTools}>
						<Tool
							disabled={!comments.open}
							icon={PencilIcon}
							label={t("linkEdit")}
							name="comment-edit"
							onPress={() => setEditing(true)}
						/>
						<Tool
							disabled={comments.pending}
							icon={TrashIcon}
							label={t("commentRemove")}
							name="comment-remove"
							onPress={() => comments.remove(index)}
						/>
					</span>
				</div>
			)}
		</Card>
	);
}

function CommentForm({
	text = "",
	label,
	full = false,
	onDone,
	onCancel,
}: {
	readonly text?: string;
	readonly label: "commentAdd" | "commentSave";
	/** No more can be added now: the words stay, and why is said. */
	readonly full?: boolean;
	readonly onDone: (text: string) => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const [value, setValue] = useState(text);
	const editor = useEditor();
	const blank = value.trim() === "";
	const holding = label === "commentAdd";
	useEffect(() => {
		if (!holding) return;
		editor.holdSelection(true);
		return () => editor.holdSelection(false);
	}, [editor, holding]);
	const form = useRef<HTMLDivElement>(null);
	// Not autofocus: the card shows only once it is placed.
	useEffect(() => form.current?.querySelector("textarea")?.focus({ preventScroll: true }), []);
	const key = (event: KeyboardEvent) => {
		if (event.key === "Escape") {
			event.preventDefault();
			onCancel();
			editor.view.focus();
		} else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !blank && !full) {
			event.preventDefault();
			onDone(value.trim());
		}
	};
	return (
		<div className={styles.commentForm} ref={form}>
			<TextArea
				aria-label={t("commentPlaceholder")}
				data-doc-comment-text=""
				maxLength={COMMENT_MAX}
				onKeyDown={key}
				onValueChange={(next: string) => setValue(next)}
				placeholder={t("commentPlaceholder")}
				rows={2}
				value={value}
			/>
			<div className={styles.formEnd}>
				<Button className={styles.quiet} density="compact" hierarchy="tertiary" onClick={onCancel}>
					{t("cancel")}
				</Button>
				<Button
					data-doc-comment-add=""
					density="compact"
					disabled={blank || full}
					onClick={() => onDone(value.trim())}
				>
					{t(label)}
				</Button>
			</div>
			<ErrorLine text={full ? t("commentsFull") : undefined} />
		</div>
	);
}

/** The bar's count of the comments not sent yet: a list of them all, and Send. */
export function CommentsChip({ comments }: { readonly comments: Comments }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const { drafts, placements } = comments;
	const [sent, setSent] = useState(false);
	useEffect(() => {
		if (!sent) return;
		const timer = setTimeout(() => setSent(false), 4_000);
		return () => clearTimeout(timer);
	}, [sent]);
	if (drafts === null)
		return sent ? (
			<span className={styles.sent} data-doc-comments-sent="">
				{t("commentsSent")}
			</span>
		) : null;
	const send = async () => {
		if (await comments.send()) setSent(true);
	};
	return (
		<div className={styles.chip} data-doc-comments-chip={drafts.comments.length}>
			<ToolPanel
				editor={editor}
				label={t("comments", drafts.comments.length)}
				name="comments"
				side="bottom"
				trigger={
					<span className={styles.modeShown}>
						<CommentIcon />
						{t("comments", drafts.comments.length)}
					</span>
				}
			>
				{() => (
					<div className={styles.commentList}>
						{drafts.comments.map((comment, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a comment has no name but its place among them.
							<div className={styles.listed} key={index}>
								<button
									className={styles.listedText}
									disabled={placements[index] === undefined}
									onClick={() => placements[index] !== undefined && editor.goTo(placements[index].from)}
									type="button"
								>
									<span className={styles.quoted}>
										{placements[index] === undefined ? t("commentDeleted") : comment.selected}
									</span>
									<span className={styles.said}>{comment.text}</span>
								</button>
								<Tool
									disabled={!comments.open && comments.pending}
									icon={CloseIcon}
									label={t("commentRemove")}
									name="listed-remove"
									onPress={() => comments.remove(index)}
								/>
							</div>
						))}
						<Button
							className={styles.quiet}
							density="compact"
							disabled={comments.pending}
							hierarchy="tertiary"
							onClick={comments.clear}
						>
							{t("commentClear")}
						</Button>
					</div>
				)}
			</ToolPanel>
			<Button data-doc-comments-send="" density="compact" disabled={comments.pending} onClick={() => void send()}>
				{t("commentSendAll")}
			</Button>
			{comments.error === undefined ? null : <ErrorLine text={comments.error} />}
			{comments.unsaved ? <span className={styles.muted}>{t("commentsUnsaved")}</span> : null}
		</div>
	);
}
