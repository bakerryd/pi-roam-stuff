// Characters as Markdown writes them: references (`&amp;`), escaped punctuation, addresses.

import { characterEntitiesHtml4 } from "character-entities-html4";

const REFERENCE = /^&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));$/;

/** What `&…;` stands for, or `undefined` for a name the editor doesn't know: it shows as written. */
export function decodedReference(raw: string): string | undefined {
	const found = REFERENCE.exec(raw);
	if (found === null) return undefined;
	const [, decimal, hex, name] = found;
	if (name !== undefined) {
		if (name === "apos") return "'";
		return Object.hasOwn(characterEntitiesHtml4, name) ? characterEntitiesHtml4[name] : undefined;
	}
	const code = decimal !== undefined ? Number.parseInt(decimal, 10) : Number.parseInt(hex!, 16);
	const valid = code !== 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
	return valid ? String.fromCodePoint(code) : "\ufffd";
}

/** `raw` with its escapes and references read, as a link's address or title is. */
export function unescaped(raw: string): string {
	return raw.replace(
		/\\([!-/:-@[-`{-~])|&(?:#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/g,
		(all, char) => (char === undefined ? (decodedReference(all) ?? all) : char),
	);
}

/** Whether a picture's address is a video's. */
export function isVideo(src: string): boolean {
	return /\.(mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i.test(src);
}

/** A link reference's label as references find it. */
export function labelKey(label: string): string {
	return label.trim().replace(/\s+/g, " ").toLowerCase().toUpperCase();
}
