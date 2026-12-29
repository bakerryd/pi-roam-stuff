// The editor of one document: ProseMirror over its live text (`binding.ts`), with the plugins, the node views and the
// clipboard that make it read as the document does. React draws around it and follows its state (`follow`).

import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { history } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { type Command, EditorState, NodeSelection, TextSelection, type Transaction } from "prosemirror-state";
import { tableEditing } from "prosemirror-tables";
import { Decoration, EditorView, type NodeViewConstructor } from "prosemirror-view";
import type { ComponentType } from "react";
import type { OpenText } from "../live-text.ts";
import { schema } from "../markdown/schema.ts";
import { Binding, OUTSIDE } from "./binding.ts";
import { copiedText, handlePaste, pastedText } from "./clipboard.ts";
import {
	type Caret,
	caretDecorations,
	carets,
	colours,
	comments,
	kept,
	Painter,
	type Placeholders,
	placeholders,
	subtitles,
	uploads,
} from "./decorations.ts";
import { folding } from "./folding.ts";
import { footnotes } from "./footnotes.ts";
import { type KeyActions, keys } from "./keys.ts";
import { NodePortals, type NodeProps, type Placed, ReactNodeView } from "./node-view.ts";
import { itemView, ToggleView, tableView, type ViewWords } from "./plain-views.ts";
import { suggested } from "./suggest.ts";
import { typing } from "./typing.ts";
import { upkeep } from "./upkeep.ts";

/** What an edit does: changes the document, suggests a change, or nothing. */
export type Mode = "editing" | "suggesting" | "viewing";

/** How a node React draws is placed, and by which component. */
export type Look = { readonly component: ComponentType<NodeProps>; readonly place: () => Placed };

export type DocEditorOptions = {
	readonly mount: HTMLElement;
	readonly session: OpenText["session"];
	readonly mode: Mode;
	readonly label: string;
	readonly words: ViewWords & { readonly placeholders: () => Placeholders };
	readonly looks: Readonly<Record<string, Look>>;
	readonly actions: KeyActions & {
		/** Takes files pasted, or dropped at `pos`; false where none can be taken. */
		readonly files: (files: readonly File[], pos: number | undefined) => boolean;
		/** An edit was refused for good: `error` says why. */
		readonly refused: (error: unknown) => void;
		/** The person typed again after a refusal. */
		readonly typed: () => void;
		/** Others' carets may have moved. */
		readonly carets: () => void;
	};
};

/** One document's editor (see the file's head). */
export class DocEditor {
	readonly view: EditorView;
	readonly binding: Binding;
	readonly portals = new NodePortals();
	readonly painter: Painter;
	readonly #session: OpenText["session"];
	readonly #followers = new Set<() => void>();
	readonly #toggles = new Set<ToggleView>();
	readonly #ends: (() => void)[] = [];
	#mode: Mode;

	constructor(options: DocEditorOptions) {
		const { session, mount, words, actions } = options;
		this.#session = session;
		this.#mode = options.mode;
		this.binding = new Binding(session);
		let view: EditorView | undefined;
		this.painter = new Painter(() => (view?.isDestroyed === false ? view : undefined));
		const state = EditorState.create({
			doc: this.binding.document(),
			plugins: [
				typing,
				...keys(actions),
				history({ newGroupDelay: 600 }),
				dropCursor({ class: "doc-drop", color: false, width: 3 }),
				gapCursor(),
				tableEditing({ allowTableNodeSelection: true }),
				upkeep,
				placeholders(words.placeholders),
				footnotes,
				folding,
				subtitles.plugin,
				comments.plugin,
				kept.plugin,
				colours,
				uploads,
				carets.plugin,
			],
		});
		this.view = new EditorView(mount, {
			state,
			editable: () => this.#mode !== "viewing",
			attributes: () => ({
				class: "doc",
				"aria-label": options.label,
				"aria-multiline": "true",
				"data-mode": this.#mode,
				role: "textbox",
				spellcheck: "true",
			}),
			nodeViews: this.#nodeViews(options),
			dispatchTransaction: (tr) => this.#dispatch(tr, actions.typed),
			clipboardTextParser: (text, _context, plain) => pastedText(text, plain),
			clipboardTextSerializer: (slice) => copiedText(slice, this.binding.writer),
			handlePaste: (current, event) => {
				const data = event.clipboardData;
				if (data === null) return false;
				const files = [...data.files];
				// A copied picture comes with HTML naming it: the picture itself is what was meant.
				if (files.length > 0 && data.getData("text/plain") === "" && actions.files(files, undefined)) return true;
				// SAFETY: how ProseMirror itself tells a paste without formatting; not in its types.
				const { shiftKey } = (current as unknown as { readonly input: { readonly shiftKey: boolean } }).input;
				return handlePaste(current, data, shiftKey);
			},
			handleDrop: (current, event, _slice, moved) => {
				const files = [...(event.dataTransfer?.files ?? [])];
				if (moved || files.length === 0) return false;
				return actions.files(files, current.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
			},
			handleClick: (current, pos, event) => this.#clicked(current, pos, event),
			handleDOMEvents: {
				compositionend: () => {
					// ProseMirror ends its own composition a moment later.
					setTimeout(() => this.binding.composed(), 60);
				},
				focus: () => this.#tell(),
				blur: () => this.#tell(),
			},
			scrollMargin: { top: 72, bottom: 88, left: 0, right: 0 },
			scrollThreshold: { top: 72, bottom: 88, left: 0, right: 0 },
		});
		view = this.view;
		this.#ends.push(this.binding.attach(this.view));
		this.#showSubtitles();
		session.listen({
			changes: () => {
				this.binding.outside();
				actions.carets();
			},
			cursors: actions.carets,
			refused: (error) => {
				this.binding.outside(true);
				actions.refused(error);
			},
		});
		this.#ends.push(() => session.listen(undefined));
	}

	get state(): EditorState {
		return this.view.state;
	}

	get mode(): Mode {
		return this.#mode;
	}

	/** Calls `changed` after every change of the state, the focus or the mode; answers the end. */
	readonly follow = (changed: () => void): (() => void) => {
		this.#followers.add(changed);
		return () => void this.#followers.delete(changed);
	};

	setMode(mode: Mode): void {
		if (mode === this.#mode) return;
		this.#mode = mode;
		// Asked again whether it may be edited: a task's box shows it too.
		this.view.setProps({});
		for (const box of this.view.dom.querySelectorAll<HTMLInputElement>(".doc-box")) box.disabled = mode === "viewing";
		this.#tell();
	}

	/** Runs `command` as a press in the page would, the caret back in the document; false where it doesn't apply. */
	run(command: Command): boolean {
		const done = command(this.view.state, this.view.dispatch, this.view);
		this.view.focus();
		return done;
	}

	/** Whether `command` applies now. */
	can(command: Command): boolean {
		return this.#mode !== "viewing" && command(this.view.state, undefined, this.view);
	}

	/** Keeps the selection drawn while a form beside the document has the focus. */
	holdSelection(hold: boolean): void {
		if (this.view.isDestroyed) return;
		const { from, to, empty } = this.view.state.selection;
		kept.show(this.view, hold && !empty ? [Decoration.inline(from, to, { class: "doc-kept" })] : []);
	}

	/** Shows others' `shown` carets. */
	showCarets(shown: readonly Caret[]): void {
		carets.show(this.view, caretDecorations(shown, this.view.state.doc.content.size));
	}

	/** Others' carets now, their places the document's. */
	othersCarets(): {
		readonly cursor: ReturnType<OpenText["session"]["cursors"]>[number];
		readonly anchor: number;
		readonly head: number;
	}[] {
		return this.#session.cursors().map((cursor) => ({
			cursor,
			anchor: this.binding.fromLive(cursor.anchor, -1),
			head: this.binding.fromLive(cursor.head, -1),
		}));
	}

	destroy(): void {
		for (const end of this.#ends.reverse()) end();
		this.#followers.clear();
		this.view.destroy();
	}

	#dispatch(tr: Transaction, typed: () => void): void {
		const outside = tr.getMeta(OUTSIDE) === true;
		const before = this.view.state;
		const made = this.#mode === "suggesting" && !outside ? suggested(before, tr) : tr;
		const state = before.apply(made);
		this.view.updateState(state);
		if (state.doc !== before.doc && !outside) {
			this.binding.edited(state.doc);
			typed();
		}
		// Once the binding has the source of the document as it is now.
		if (state.doc !== before.doc) queueMicrotask(() => this.#showSubtitles());
		if (state.doc !== before.doc || !state.selection.eq(before.selection)) {
			for (const toggle of this.#toggles) toggle.reveal(this.view);
			if (this.view.hasFocus()) {
				const { anchor, head } = state.selection;
				this.#session.select(this.binding.toLive(anchor, -1), this.binding.toLive(head, -1));
			}
		}
		this.#tell();
	}

	#tell(): void {
		for (const changed of this.#followers) changed();
	}

	/** Marks the lines that are subtitles, where they aren't marked so already. */
	#showSubtitles(): void {
		if (this.view.isDestroyed) return;
		const now = this.binding.subtitles;
		const marked = subtitles.key.getState(this.view.state)!.find();
		if (
			now.length === marked.length &&
			now.every(({ from, to }, index) => from === marked[index]!.from && to === marked[index]!.to)
		)
			return;
		subtitles.show(
			this.view,
			now.map(({ from, to }) => Decoration.node(from, to, { class: "doc-subtitle" })),
		);
	}

	/** A press: a link opens with the platform's key (or while viewing), a note's number goes to its note. */
	#clicked(view: EditorView, pos: number, event: MouseEvent): boolean {
		const target = event.target as HTMLElement;
		const link = target.closest("a[href]");
		if (link !== null && (this.#mode === "viewing" || event.metaKey || event.ctrlKey)) {
			const href = link.getAttribute("href")!;
			if (href.startsWith("#")) return this.goToHeading(href.slice(1));
			window.open(href, "_blank", "noopener,noreferrer");
			return true;
		}
		const note = target.closest<HTMLElement>("[data-label]");
		if (note === null) return false;
		const label = note.dataset.label!;
		const from = note.dataset.doc === "footnote-ref" ? schema.nodes.footnote : schema.nodes.footnote_ref;
		// In a note, only a press on its number goes back.
		if (note.dataset.doc === "footnote" && target !== note) return false;
		let found: number | undefined;
		view.state.doc.descendants((node, at) => {
			if (found === undefined && node.type === from && node.attrs.label === label && at !== pos) found = at;
			return found === undefined;
		});
		if (found === undefined) return false;
		this.goTo(found);
		return true;
	}

	/** Brings what stands at `pos` into sight, the caret with it. */
	goTo(pos: number): void {
		const { state } = this.view;
		const node = state.doc.nodeAt(pos);
		const selection =
			node?.isInline === true && !node.isText
				? NodeSelection.create(state.doc, pos)
				: TextSelection.near(state.doc.resolve(pos + 1));
		this.view.dispatch(state.tr.setSelection(selection));
		const dom = this.view.nodeDOM(pos);
		const element = dom instanceof HTMLElement ? dom : dom?.parentElement;
		element?.scrollIntoView({ block: "center", behavior: "smooth" });
		if (this.#mode !== "viewing") this.view.focus();
	}

	/** Goes to the heading an address on this page names, as GitHub names them; false without one. */
	goToHeading(slug: string): boolean {
		let found: number | undefined;
		this.view.state.doc.descendants((node, pos) => {
			if (node.type === schema.nodes.heading && slugOf(node.textContent) === slug.toLowerCase()) found ??= pos;
			return found === undefined && !node.isTextblock;
		});
		if (found === undefined) return false;
		this.goTo(found);
		return true;
	}

	#nodeViews({ looks, words }: DocEditorOptions): Record<string, NodeViewConstructor> {
		const drawn = Object.entries(looks).map(([name, { component, place }]) => {
			const make: NodeViewConstructor = (node, view, getPos) =>
				new ReactNodeView(this.portals, component, place(), { node, view, getPos }, dressed);
			return [name, make] as const;
		});
		return {
			...Object.fromEntries(drawn),
			list_item: itemView(words),
			table: () => tableView(),
			toggle: (node, _view, getPos) => {
				const toggle = new ToggleView(node, words, getPos);
				this.#toggles.add(toggle);
				return Object.assign(toggle, { destroy: () => void this.#toggles.delete(toggle) });
			},
		};
	}
}

/** What a drawn node's element says of it, for its styles. */
function dressed(node: Node, dom: HTMLElement): void {
	const { info } = node.attrs as { info?: string };
	if (info !== undefined) dom.dataset.info = info.trim().split(/\s/, 1)[0] ?? "";
}

/** A heading's name in an address, as GitHub makes them. */
export function slugOf(heading: string): string {
	return heading
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s_-]/gu, "")
		.replace(/\s/g, "-");
}
