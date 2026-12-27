// Numbers and days as the reader's language writes them.
import { dateOf } from "./stats.ts";

const formats = new Map<number, Intl.NumberFormat>();

/** `n` with at most `digits` decimals. */
export function shown(n: number, digits = 0): string {
	let format = formats.get(digits);
	if (format === undefined) {
		format = new Intl.NumberFormat(undefined, { maximumFractionDigits: digits });
		formats.set(digits, format);
	}
	return format.format(n);
}

/** A number a person typed, with a decimal comma or point; `undefined`: none. */
export function typed(text: string): number | undefined {
	const trimmed = text.trim().replace(",", ".");
	if (!/^\d+(\.\d+)?$/.test(trimmed)) return undefined;
	return Number(trimmed);
}

export const shortDay = (day: string): string =>
	dateOf(day).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export const longDay = (day: string): string =>
	dateOf(day).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
