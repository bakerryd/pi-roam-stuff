// The editor's state in React: a component names what it shows of it, and renders again only when that changes.

import type { EditorState } from "prosemirror-state";
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import type { DocEditor } from "../editor/doc-editor.ts";

/** The document's editor around a component. */
export const EditorContext = createContext<DocEditor | undefined>(undefined);

/** The editor around the caller, which only the editor's own parts call. */
export function useEditor(): DocEditor {
	const editor = useContext(EditorContext);
	if (editor === undefined) throw new Error("doc-editor: this part shows only around an editor");
	return editor;
}

/**
 * What `select` (a function of the caller's module, or one kept) tells of `editor`'s state, the same value while
 * `same` says so.
 */
export function useEditorValue<T>(
	editor: DocEditor,
	select: (state: EditorState, editor: DocEditor) => T,
	same: (a: T, b: T) => boolean = Object.is,
): T {
	const read = useMemo(() => {
		let last: { readonly value: T } | undefined;
		return () => {
			const value = select(editor.state, editor);
			if (last === undefined || !same(last.value, value)) last = { value };
			return last.value;
		};
	}, [editor, select, same]);
	return useSyncExternalStore(editor.follow, read);
}

/** Whether two flat objects hold the same values. */
export function sameFields<T extends object>(a: T, b: T): boolean {
	if (a === b) return true;
	const keys = Object.keys(a) as (keyof T)[];
	return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
}

/** `sameFields`, also for nothing. */
export function sameOrNone<T extends object>(a: T | undefined, b: T | undefined): boolean {
	return a === undefined || b === undefined ? a === b : sameFields(a, b);
}
