// The document kind's view: the document as it reads, edited in place. Every edit is the live text's at once (there is
// no Save), and others' edits and carets show as they come. Around the page: its mode, the comments not sent yet and
// the suggestions over it, what can be put in it at its foot, its headings at its left edge.

import type { DocumentId, DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DocumentText } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	type Access,
	ErrorLine,
	TextEditor,
	type ThingViewProps,
	useAction,
	useCollabText,
	useErrorText,
	useMessages,
	usePageSlot,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { type EditorState, TextSelection } from "prosemirror-state";
import {
	type MouseEvent as ReactMouseEvent,
	type RefObject,
	Suspense,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { lineBelow } from "../editor/blocks.ts";
import { CARET_COLOURS } from "../editor/decorations.ts";
import { DocEditor, type Mode } from "../editor/doc-editor.ts";
import type { NodePortal } from "../editor/node-view.ts";
import type { OpenText } from "../live-text.ts";
import { messages } from "../messages.ts";
import { BlockHandle } from "./block-handle.tsx";
import { Brackets } from "./brackets.tsx";
import { CommentCards, CommentsChip, useComments } from "./comments.tsx";
import styles from "./doc.module.css";
import { EditorContext, useEditor, useEditorValue } from "./editor-state.ts";
import { InsertBar } from "./insert-bar.tsx";
import { LinkCard, linkAt } from "./link.tsx";
import { isMedia, MediaProvider, useMedia } from "./media.tsx";
import { LOOKS } from "./nodes.tsx";
import { Outline } from "./outline.tsx";
import { ALL, FontsSlot, ModeSlot, ZOOMS, ZoomSlot } from "./preferences.ts";
import { type Commented, SelectionBar } from "./selection-bar.tsx";
import { SuggestionCard, SuggestionsChip } from "./suggestions.tsx";
import { TableTools } from "./table-tools.tsx";
import { ToolMenu } from "./tools.tsx";
import { TopBar } from "./top-bar.tsx";
import { addMedia } from "./uploads.ts";

/** What the view reads in the hold's first answer: nothing; the text opens as a session of its own. */
export const DOCUMENT_READ = [] as const;

type Reading = Access<typeof DocumentKind.contract, "read">;

/** The document view. */
export function DocumentScreen({ workspace, thing, held }: ThingViewProps<typeof DocumentKind, typeof DOCUMENT_READ>) {
	const text = useCollabText(DocumentText, held.can.read, held.can.write);
	const errorText = useErrorText();
	const read = held.can.read;
	if (read === undefined) return null;
	switch (text.kind) {
		case "none":
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={errorText(text.error)} />;
		case "open":
			return (
				<MediaProvider workspace={workspace}>
					<OpenDocument document={thing} read={read} text={text} />
				</MediaProvider>
			);
	}
}

type OpenProps = { readonly document: DocumentId; readonly read: Reading; readonly text: OpenText };

/** The document, or its Markdown while that is asked for. */
function OpenDocument(props: OpenProps) {
	const { t } = useMessages(messages);
	const [source, setSource] = useState(false);
	if (!source) return <Page {...props} onSource={() => setSource(true)} />;
	return (
		<div className={styles.view} data-doc-source="">
			<div className={styles.topBar}>
				<div className={styles.topStart} />
				<button className={styles.tool} data-doc-tool="document" onClick={() => setSource(false)} type="button">
					{t("showDocument")}
				</button>
			</div>
			<TextEditor className={styles.source} label={t("source")} language="markdown" text={props.text} />
		</div>
	);
}

/** The latest of a value that changes, for what is called later. */
function useLatest<T>(value: T): RefObject<T> {
	const latest = useRef(value);
	useLayoutEffect(() => {
		latest.current = value;
	});
	return latest;
}

function Page({ document, read, text, onSource }: OpenProps & { readonly onSource: () => void }) {
	const { t } = useMessages(messages);
	const { session, writable } = text;
	const [kept, setMode] = usePageSlot(ModeSlot, document);
	const mode: Mode = writable ? kept : "viewing";
	const [fonts] = usePageSlot(FontsSlot, ALL);
	const [zoom] = usePageSlot(ZoomSlot, ALL);
	const name = useTargetNames({ things: useMemo(() => [document], [document]) }).things.get(document)?.name ?? "";
	const media = useMedia();
	const files = useAction();
	const [notice, setNotice] = useState<string>();
	const [refusal, setRefusal] = useState<{ readonly error: unknown }>();
	const [writing, setWriting] = useState<Commented>();
	const [linkAsked, setLinkAsked] = useState(0);
	const mount = useRef<HTMLDivElement>(null);
	const frame = useRef<HTMLDivElement>(null);
	const [editor, setEditor] = useState<DocEditor>();

	const take = (current: DocEditor, given: readonly File[], pos: number | undefined): boolean => {
		const taken = given.filter(isMedia);
		if (taken.length === 0) {
			setNotice(t("notMedia"));
			return true;
		}
		const to = media.files[0];
		if (to === undefined) {
			setNotice(t("uploadNowhere"));
			return true;
		}
		setNotice(undefined);
		void files
			.overlap((ctx) =>
				addMedia({ editor: current, files: taken, pos, to, line: (file) => t("uploading", file) }, ctx),
			)
			.then((done) => {
				const failed = done.kind === "done" ? done.value[0] : undefined;
				if (failed !== undefined) setNotice(t("uploadFailed", failed));
			});
		return true;
	};
	const latest = useLatest({ t, take, mode });
	const carets = useCarets(editor, session);
	const told = useLatest(carets);

	useLayoutEffect(() => {
		const element = mount.current;
		if (element === null) return;
		const words = (key: "startWriting" | "heading" | "toggle" | "toggleBody" | "task" | "toggleOpen" | "document") =>
			latest.current.t(key);
		const made: DocEditor = new DocEditor({
			mount: element,
			session,
			mode: latest.current.mode,
			label: words("document"),
			words: {
				task: () => words("task"),
				toggle: () => words("toggleOpen"),
				placeholders: () => ({
					empty: words("startWriting"),
					heading: words("heading"),
					toggle: words("toggle"),
					toggleBody: words("toggleBody"),
				}),
			},
			looks: LOOKS,
			actions: {
				link: () => {
					setLinkAsked((asked) => asked + 1);
					return true;
				},
				comment: () => {
					const { from, to } = made.state.selection;
					setWriting({ from, to });
					return true;
				},
				files: (given, pos) => latest.current.take(made, given, pos),
				refused: (error) => setRefusal({ error }),
				typed: () => {
					setRefusal(undefined);
					setNotice(undefined);
				},
				carets: () => told.current(),
			},
		});
		setEditor(made);
		return () => {
			setEditor(undefined);
			made.destroy();
		};
	}, [session, latest, told]);
	useLayoutEffect(() => editor?.setMode(mode), [editor, mode]);

	const seen = mode !== "viewing" || !writable;
	const comments = useComments(editor, session, document, read, seen);
	const picker = useRef<HTMLInputElement>(null);
	const pick = (kind: "image" | "video") => {
		const input = picker.current;
		if (input === null) return;
		input.accept = kind === "image" ? "image/*" : "video/*";
		input.value = "";
		input.click();
	};
	const editLink = () => {
		if (editor === undefined) return;
		const link = linkAt(editor.state);
		if (link === undefined) return;
		editor.run((state, dispatch) => {
			dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, link.from, link.to)));
			return true;
		});
		// Once the bar over the words is there to open its form.
		setTimeout(() => setLinkAsked((asked) => asked + 1), 0);
	};
	const editable = writable && mode !== "viewing";
	const below = (event: ReactMouseEvent) => {
		if (editor === undefined || !editable || event.button !== 0 || event.target instanceof HTMLElement === false)
			return;
		const target = event.target as HTMLElement;
		if (target !== frame.current && target !== mount.current && target !== frame.current?.parentElement) return;
		event.preventDefault();
		if (event.clientY > editor.view.dom.getBoundingClientRect().bottom) editor.run(lineBelow);
		else editor.view.focus();
	};
	return (
		<div className={styles.view} data-body-font={fonts.body} data-doc-view={mode} data-heading-font={fonts.headings}>
			{editor === undefined ? (
				<div className={styles.topBar} />
			) : (
				<EditorContext value={editor}>
					<TopBar editor={editor} mode={mode} onMode={setMode} writable={writable}>
						{seen ? <CommentsChip comments={comments} /> : null}
						{mode === "viewing" ? null : <SuggestionsChip writable={editable} />}
					</TopBar>
				</EditorContext>
			)}
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the room around the text takes the caret there, as the text's keys do. */}
			<div className={styles.scroller} data-doc-scroller="" onMouseDown={below}>
				<div className={styles.frame} ref={frame}>
					<div
						className={styles.page}
						data-selectable=""
						ref={mount}
						style={{ "--doc-zoom": zoom / 100 } as object}
					/>
					{editor === undefined ? null : (
						<EditorContext value={editor}>
							<Portals editor={editor} />
							<Large mount={mount} />
							<Brackets frame={frame} />
							{editable ? <BlockHandle frame={frame} /> : null}
							{editable ? <TableTools frame={frame} /> : null}
							{writing === undefined ? (
								<SelectionBar
									linkAsked={linkAsked}
									onComment={seen ? setWriting : undefined}
									onReact={seen ? comments.add : undefined}
									writable={editable}
								/>
							) : null}
							{editable ? <LinkCard onEdit={editLink} /> : null}
							{editable ? <SuggestionCard /> : null}
							{seen ? (
								<CommentCards comments={comments} onDone={() => setWriting(undefined)} writing={writing} />
							) : null}
						</EditorContext>
					)}
				</div>
			</div>
			{editor === undefined ? null : (
				<EditorContext value={editor}>
					<Outline />
					<div className={styles.foot}>
						{notice === undefined && refusal === undefined ? null : (
							<div aria-live="polite" className={styles.notice}>
								{notice === undefined ? null : <ErrorLine text={notice} />}
								<Suspense fallback={null}>{refusal === undefined ? null : <Refusal {...refusal} />}</Suspense>
							</div>
						)}
						<InsertBar more={{ name, onSource }} onPick={pick} writable={editable} />
						<Zoom editor={editor} />
					</div>
				</EditorContext>
			)}
			<input
				className={styles.picker}
				hidden
				multiple
				onChange={(event) => {
					const given = [...(event.target.files ?? [])];
					if (editor !== undefined && given.length > 0) take(editor, given, undefined);
				}}
				ref={picker}
				type="file"
			/>
		</div>
	);
}

/** A refused edit's words. */
function Refusal({ error }: { readonly error: unknown }) {
	const errorText = useErrorText();
	return <ErrorLine text={errorText(error)} />;
}

/** The blocks from which on a document's far ones are left undrawn: every change would restyle them all. */
const LARGE = 250;

/** Says on the page \`mount\` whether the document is a large one. */
function Large({ mount }: { readonly mount: RefObject<HTMLElement | null> }) {
	const large = useEditorValue(useEditor(), isLarge);
	useLayoutEffect(() => {
		mount.current?.toggleAttribute("data-large", large);
	}, [mount, large]);
	return null;
}

const isLarge = ({ doc }: EditorState) => doc.childCount > LARGE;

/** Follows others' carets into the editor, agents named by their session; answers what to call when they moved. */
function useCarets(editor: DocEditor | undefined, session: OpenText["session"]): () => void {
	const { t } = useMessages(messages);
	const [sessions, setSessions] = useState<readonly string[]>(NOBODY);
	const agents = useTargetNames({ workspaces: sessions as never }).workspaces;
	const agent = t("agent");
	const show = useCallback(() => {
		if (editor === undefined || editor.view.isDestroyed) return;
		const others = editor.othersCarets();
		const named = [
			...new Set(others.flatMap(({ cursor }) => (cursor.kind === "agent" ? [cursor.session] : []))),
		].sort();
		setSessions((now) =>
			now.length === named.length && named.every((one, index) => one === now[index]) ? now : named,
		);
		editor.showCarets(
			others.map(({ cursor, anchor, head }) => {
				const row = cursor.kind === "agent" ? agents.get(cursor.session) : undefined;
				const name = cursor.kind === "person" ? cursor.name : row?.present === true ? row.name : agent;
				return { name, colour: (cursor.client % CARET_COLOURS) + 1, anchor, head };
			}),
		);
	}, [editor, agents, agent]);
	// The names came, or another session's text is shown.
	useEffect(() => {
		if (session !== undefined) show();
	}, [show, session]);
	return show;
}

const NOBODY: readonly string[] = [];

/** What React draws of the document's blocks and chips, each in its place in the page. */
function Portals({ editor }: { readonly editor: DocEditor }) {
	const portals = useSyncExternalStore(editor.portals.follow, editor.portals.read);
	return portals.map((portal) => createPortal(<Drawn portal={portal} />, portal.dom, String(portal.key)));
}

const modeOf = (_state: unknown, { mode }: DocEditor) => mode;

function Drawn({ portal }: { readonly portal: NodePortal }) {
	const props = useSyncExternalStore(portal.follow, portal.read);
	// Drawn again as the mode changes: only what may be edited has controls.
	useEditorValue(useEditor(), modeOf);
	const { component: Component } = portal;
	return (
		<Suspense fallback={null}>
			<Component {...props} />
		</Suspense>
	);
}

/** How large the document shows. */
function Zoom({ editor }: { readonly editor: DocEditor }) {
	const { t } = useMessages(messages);
	const [zoom, setZoom] = usePageSlot(ZoomSlot, ALL);
	useEditorValue(editor, () => zoom);
	return (
		<div className={styles.zoom}>
			<ToolMenu
				align="end"
				editor={editor}
				groups={[
					ZOOMS.map((each) => ({
						name: String(each),
						label: `${each}%`,
						checked: each === zoom,
						onPick: () => setZoom(each),
					})),
				]}
				label={t("zoom")}
				name="zoom"
				trigger={`${zoom}%`}
			/>
		</div>
	);
}
