// How a person looks at documents, kept on their device: each document's mode, and the fonts and the zoom of them all.

import { int, obj, oneOf, type Static } from "@earendil-works/pi-roam/v1";
import { docEditorWeb } from "../web-plugin.ts";

/** Each document's mode, by its id. */
export const ModeSlot = docEditorWeb.pageSlot<"editing" | "suggesting" | "viewing">("mode", {
	initial: "editing",
	stored: { version: 1, schema: oneOf("editing", "suggesting", "viewing") },
});

const Fonts = obj({ headings: oneOf("serif", "sans", "mono"), body: oneOf("serif", "sans", "mono") });

/** The fonts of headings and of text. */
export type Fonts = Static<typeof Fonts>;

/** The one part of a slot all documents share. */
export const ALL = "all";

/** The fonts documents show in. */
export const FontsSlot = docEditorWeb.pageSlot<Fonts>("fonts", {
	initial: { headings: "serif", body: "sans" },
	stored: { version: 1, schema: Fonts },
});

/** How large documents show, in percent. */
export const ZoomSlot = docEditorWeb.pageSlot<number>("zoom", {
	initial: 100,
	stored: { version: 1, schema: int({ min: 50, max: 200 }) },
});

export const ZOOMS = [75, 90, 100, 110, 125, 150, 200] as const;
