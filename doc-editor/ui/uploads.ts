// Pictures and videos added to a document: each file a line where it will stand while it is uploaded, the picture in
// its place once it is on the machine.

import { type Context, uuidv7 } from "@earendil-works/pi-roam/v1";
import { gapAfter } from "../editor/blocks.ts";
import { changeUploads, uploadAt } from "../editor/decorations.ts";
import type { DocEditor } from "../editor/doc-editor.ts";
import { schema } from "../markdown/schema.ts";
import { isVideo } from "../markdown/text.ts";
import { type Media, upload } from "./media.tsx";

const { nodes: N } = schema;

export type Uploading = {
	readonly editor: DocEditor;
	readonly files: readonly File[];
	/** Where they were dropped; left out, where the caret is. */
	readonly pos: number | undefined;
	readonly to: Media["files"][number];
	/** The words a file's line shows. */
	readonly line: (name: string) => string;
};

/** Adds `files`; answers the names of those that couldn't be uploaded. */
export async function addMedia({ editor, files, pos, to, line }: Uploading, ctx: Context): Promise<readonly string[]> {
	const { view } = editor;
	const start = gapAfter(view.state, pos ?? view.state.selection.to, N.figure).to;
	const waiting = files.map((file) => ({ file, id: uuidv7() }));
	for (const { file, id } of waiting)
		view.dispatch(changeUploads(view.state.tr, { add: { id, pos: start, name: line(file.name) } }));
	const failed: string[] = [];
	// One after the other: they stand in the order they were picked.
	for (const { file, id } of waiting) {
		const path = await upload(to, file, ctx).catch(() => undefined);
		if (view.isDestroyed) return failed;
		const at = uploadAt(view.state, id);
		const { tr } = view.state;
		if (path === undefined) failed.push(file.name);
		else if (at !== undefined) {
			const type = isVideo(path) ? N.video : N.figure;
			const place = gapAfter(view.state, Math.max(0, at - 1), type);
			// A picture's file name is no caption; a video's says which one it is.
			const alt = type === N.video ? file.name.replace(/\.[^.]+$/, "") : "";
			tr.replaceWith(
				place.from === place.to ? Math.max(place.from, at) : place.from,
				place.from === place.to ? Math.max(place.to, at) : place.to,
				type.create({ src: path, alt }),
			);
		}
		view.dispatch(changeUploads(tr, { remove: id }));
	}
	return failed;
}
