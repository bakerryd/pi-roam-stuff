// Blocks and chips with a look of their own, drawn by React inside ProseMirror's document: each is an element
// ProseMirror places (`dom`), with a place React draws into (a portal, so it keeps the page's providers) and, where it
// holds text, a place ProseMirror keeps the text in (`contentDOM`).

import type { Node } from "prosemirror-model";
import type { Decoration, EditorView, NodeView, ViewMutationRecord } from "prosemirror-view";
import type { ComponentType } from "react";

/** What a node's component gets, new at each change of it. */
export type NodeProps = {
	readonly node: Node;
	/** Whether it is selected as a whole. */
	readonly selected: boolean;
	readonly view: EditorView;
	/** Where it stands, `undefined` once it is gone. */
	readonly getPos: () => number | undefined;
};

/** One node's place in the page, and what draws there. */
export type NodePortal = {
	readonly key: number;
	readonly dom: HTMLElement;
	readonly component: ComponentType<NodeProps>;
	readonly read: () => NodeProps;
	readonly follow: (changed: () => void) => () => void;
};

/** Every node React draws in one editor. */
export class NodePortals {
	#portals: readonly NodePortal[] = [];
	readonly #followers = new Set<() => void>();
	#next = 0;
	#telling = false;

	readonly read = (): readonly NodePortal[] => this.#portals;

	readonly follow = (changed: () => void): (() => void) => {
		this.#followers.add(changed);
		return () => void this.#followers.delete(changed);
	};

	add(portal: Omit<NodePortal, "key">): () => void {
		const made = { ...portal, key: this.#next++ };
		this.#portals = [...this.#portals, made];
		this.#tell();
		return () => {
			this.#portals = this.#portals.filter((one) => one !== made);
			this.#tell();
		};
	}

	/** Once per turn, after ProseMirror finished drawing: a document's nodes come and go together. */
	#tell(): void {
		if (this.#telling) return;
		this.#telling = true;
		queueMicrotask(() => {
			this.#telling = false;
			for (const changed of this.#followers) changed();
		});
	}
}

/** How a node is placed: its element, where React draws in it, where its text goes. */
export type Placed = {
	readonly dom: HTMLElement;
	/** Where React draws; left out, `dom`. */
	readonly look?: HTMLElement;
	readonly contentDOM?: HTMLElement;
};

/** A node drawn by a React component (see the file's head). */
export class ReactNodeView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement | undefined;
	readonly #look: HTMLElement;
	readonly #followers = new Set<() => void>();
	readonly #gone: () => void;
	readonly #changed: ((node: Node, dom: HTMLElement) => void) | undefined;
	#props: NodeProps;

	constructor(
		portals: NodePortals,
		component: ComponentType<NodeProps>,
		placed: Placed,
		props: Omit<NodeProps, "selected">,
		changed?: (node: Node, dom: HTMLElement) => void,
	) {
		this.dom = placed.dom;
		this.contentDOM = placed.contentDOM;
		this.#look = placed.look ?? placed.dom;
		this.#look.contentEditable = "false";
		this.#props = { ...props, selected: false };
		this.#changed = changed;
		changed?.(props.node, this.dom);
		this.#gone = portals.add({
			dom: this.#look,
			component,
			read: () => this.#props,
			follow: (follower) => {
				this.#followers.add(follower);
				return () => void this.#followers.delete(follower);
			},
		});
	}

	update(node: Node, _decorations: readonly Decoration[]): boolean {
		if (node.type !== this.#props.node.type) return false;
		if (node !== this.#props.node) {
			this.#changed?.(node, this.dom);
			this.#set({ ...this.#props, node });
		}
		return true;
	}

	selectNode(): void {
		this.dom.classList.add("ProseMirror-selectednode");
		this.#set({ ...this.#props, selected: true });
	}

	deselectNode(): void {
		this.dom.classList.remove("ProseMirror-selectednode");
		this.#set({ ...this.#props, selected: false });
	}

	/** Its own controls take their events; a press on the rest selects or drags it. */
	stopEvent(event: Event): boolean {
		const target = event.target as HTMLElement;
		if (this.contentDOM?.contains(target) === true) return false;
		return target.closest("[data-doc-control]") !== null;
	}

	ignoreMutation(mutation: ViewMutationRecord): boolean {
		if (mutation.type === "selection") return false;
		return this.contentDOM === undefined || !this.contentDOM.contains(mutation.target);
	}

	destroy(): void {
		this.#gone();
	}

	#set(props: NodeProps): void {
		this.#props = props;
		// A component that is told while ProseMirror draws would draw inside its update: told right after.
		queueMicrotask(() => {
			for (const follower of this.#followers) follower();
		});
	}
}
