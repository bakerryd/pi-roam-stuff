// The nodes whose look is a few elements of their own: a task's box, a toggle's arrow, a table's scrolling frame.
// Plain DOM, as a long document has many.

import type { Node } from "prosemirror-model";
import type { EditorView, NodeView, ViewMutationRecord } from "prosemirror-view";
import { schema } from "../markdown/schema.ts";
import { DIRECT } from "./suggest.ts";

const { nodes: N } = schema;

type GetPos = () => number | undefined;

/** What a node view needs of the editor around it. */
export type ViewWords = { readonly task: () => string; readonly toggle: () => string };

/** An item of a list, with a box when it is a task. */
export function itemView(words: ViewWords) {
	return (node: Node, view: EditorView, getPos: GetPos): NodeView => {
		const dom = document.createElement("li");
		if (node.attrs.checked === null)
			return { dom, contentDOM: dom, update: (next) => next.type === N.list_item && next.attrs.checked === null };
		const box = document.createElement("input");
		box.type = "checkbox";
		box.className = "doc-box";
		box.contentEditable = "false";
		box.setAttribute("aria-label", words.task());
		const contentDOM = document.createElement("div");
		dom.append(box, contentDOM);
		const show = (checked: boolean) => {
			box.checked = checked;
			dom.dataset.checked = String(checked);
			box.disabled = !view.editable;
		};
		show(node.attrs.checked === true);
		// The press keeps the caret where it is; the box follows the document.
		box.addEventListener("mousedown", (event) => event.preventDefault());
		box.addEventListener("click", (event) => {
			event.preventDefault();
			const pos = getPos();
			const now = pos === undefined ? null : view.state.doc.nodeAt(pos);
			if (!view.editable || now === null) return;
			view.dispatch(
				view.state.tr.setNodeAttribute(pos!, "checked", now.attrs.checked !== true).setMeta(DIRECT, true),
			);
		});
		return {
			dom,
			contentDOM,
			update(next) {
				if (next.type !== N.list_item || next.attrs.checked === null) return false;
				show(next.attrs.checked === true);
				return true;
			},
			stopEvent: (event) => event.target === box,
			ignoreMutation: (mutation) => outside(mutation, contentDOM),
		};
	};
}

/** Whether `mutation` is none of the document's: outside where ProseMirror keeps the node's content. */
function outside(mutation: ViewMutationRecord, contentDOM: HTMLElement): boolean {
	return (
		mutation.type !== "selection" &&
		(mutation.target === contentDOM ? mutation.type === "attributes" : !contentDOM.contains(mutation.target))
	);
}

/** A toggle: its arrow opens and closes what it holds, for this reader; the document says how it starts. */
export class ToggleView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	readonly #arrow: HTMLButtonElement;
	readonly #getPos: GetPos;
	#size: number;

	constructor(node: Node, words: ViewWords, getPos: GetPos) {
		this.dom = document.createElement("div");
		this.dom.className = "doc-toggle";
		this.#arrow = document.createElement("button");
		this.#arrow.type = "button";
		this.#arrow.className = "doc-toggle-arrow";
		this.#arrow.contentEditable = "false";
		this.#arrow.setAttribute("aria-label", words.toggle());
		this.contentDOM = document.createElement("div");
		this.dom.append(this.#arrow, this.contentDOM);
		this.#getPos = getPos;
		this.#size = node.nodeSize;
		// A toggle just made opens for who made it: it holds nothing yet.
		const body = node.lastChild!;
		this.#show(
			node.attrs.open === true ||
				(body.childCount === 1 && body.textContent === "" && node.firstChild!.content.size === 0),
		);
		this.#arrow.addEventListener("mousedown", (event) => event.preventDefault());
		this.#arrow.addEventListener("click", () => this.#show(!this.open));
	}

	get open(): boolean {
		return this.dom.dataset.open === "";
	}

	#show(open: boolean): void {
		if (open) this.dom.dataset.open = "";
		else delete this.dom.dataset.open;
		this.#arrow.setAttribute("aria-expanded", String(open));
	}

	update(node: Node): boolean {
		if (node.type !== N.toggle) return false;
		this.#size = node.nodeSize;
		return true;
	}

	/** Opens it when the caret is in what it holds: a caret is never out of sight. */
	reveal(view: EditorView): void {
		const pos = this.#getPos();
		if (this.open || pos === undefined) return;
		const title = view.state.doc.nodeAt(pos)?.firstChild;
		const { from, to } = view.state.selection;
		if (title !== null && title !== undefined && from > pos + 1 + title.nodeSize && to < pos + this.#size)
			this.#show(true);
	}

	stopEvent(event: Event): boolean {
		return this.#arrow.contains(event.target as globalThis.Node);
	}

	ignoreMutation(mutation: ViewMutationRecord): boolean {
		return outside(mutation, this.contentDOM);
	}
}

/** A table in a frame that scrolls sideways when it is wider than the page. */
export function tableView(): NodeView {
	const dom = document.createElement("div");
	dom.className = "doc-table";
	const table = document.createElement("table");
	const contentDOM = document.createElement("tbody");
	table.append(contentDOM);
	dom.append(table);
	return {
		dom,
		contentDOM,
		update: (node) => node.type === N.table,
		ignoreMutation: (mutation) => outside(mutation, contentDOM),
	};
}
