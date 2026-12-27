// A live text as Markdown reads it: every `\r\n` as `\n`. The live text keeps whatever was typed or pasted (a paste from
// Windows brings `\r\n`), so the two texts' offsets differ by the `\r\n`s before them. A lone `\r` stays: the same
// length.

/** A live text as read, with the offsets between the two. */
export type ReadText = {
	/** The text with every `\r\n` as `\n`. */
	readonly text: string;
	/** Offset `at` of `text` as an offset of the live text. */
	toLive(at: number): number;
	/** Offset `at` of the live text as an offset of `text`. */
	fromLive(at: number): number;
};

const same = (at: number) => at;

/** `live` as read: O(n) once, then each offset O(log b) for b line breaks of two characters. */
export function readText(live: string): ReadText {
	// Where each `\r\n` stands in `text` (its `\n`), in order: most texts have none.
	const pairs: number[] = [];
	for (let at = live.indexOf("\r\n"); at >= 0; at = live.indexOf("\r\n", at + 2)) pairs.push(at - pairs.length);
	if (pairs.length === 0) return { text: live, toLive: same, fromLive: same };
	return {
		text: live.replaceAll("\r\n", "\n"),
		toLive: (at) => at + countBelow(pairs.length, (index) => pairs[index]!, at),
		fromLive: (at) => at - countBelow(pairs.length, (index) => pairs[index]! + index, at),
	};
}

/** How many of the `length` keys `keyAt` gives (rising with the index) are below `at`: a binary search. */
function countBelow(length: number, keyAt: (index: number) => number, at: number): number {
	let low = 0;
	let high = length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (keyAt(middle) < at) low = middle + 1;
		else high = middle;
	}
	return low;
}
