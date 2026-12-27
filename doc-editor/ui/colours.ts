// The colours text and highlights take. The Markdown names a colour outright (`<span style="color: #d44c47">`), so it
// shows in any reader; here, each of these is drawn in the shade that reads on the page's theme (`doc.module.css`).

/** A colour a person picks: its name in the messages, and what the Markdown says for text and for a highlight. */
export type Colour = { readonly name: ColourName; readonly ink: string; readonly paper: string };

export type ColourName = "gray" | "brown" | "orange" | "yellow" | "green" | "blue" | "purple" | "pink" | "red";

export const COLOURS: readonly Colour[] = [
	{ name: "gray", ink: "#787774", paper: "#e3e2e0" },
	{ name: "brown", ink: "#9f6b53", paper: "#eee0da" },
	{ name: "orange", ink: "#d9730d", paper: "#fadec9" },
	{ name: "yellow", ink: "#cb912f", paper: "#fdecc8" },
	{ name: "green", ink: "#448361", paper: "#dbeddb" },
	{ name: "blue", ink: "#337ea9", paper: "#d3e5ef" },
	{ name: "purple", ink: "#9065b0", paper: "#e8deee" },
	{ name: "pink", ink: "#c14c8a", paper: "#f5e0e9" },
	{ name: "red", ink: "#d44c47", paper: "#ffe2dd" },
];
