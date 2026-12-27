// Where the parts of a document stand in its Markdown. A document is written in pieces, one after another with blank
// lines between them: each a run of the document's top-level blocks (one, but for blocks one HTML wrapper holds), its
// source, and the stretches of it that the document shows. ProseMirror keeps a block it didn't change the same object,
// so a piece is found again by its blocks, and its source written back as it was.

import type { Node } from "prosemirror-model";

/**
 * A stretch the document and its source share: `size` positions from `pm` on are the source's `length` characters from
 * `src` on. `exact`: character by character; else as a whole (a picture, an escaped character).
 */
export type Stretch = {
	readonly pm: number;
	readonly size: number;
	readonly src: number;
	readonly length: number;
	readonly exact: boolean;
};

/** A run of top-level blocks and its source; the stretches count from the first block's start and the source's. */
export type Piece = {
	readonly nodes: readonly Node[];
	readonly text: string;
	readonly stretches: readonly Stretch[];
};

/** A Markdown text in pieces: `gaps[i]` stands before piece `i`, the last one after them all. */
export type Pieces = { readonly pieces: readonly Piece[]; readonly gaps: readonly string[] };

/** How many positions `nodes` take in a document. */
export function sizeOf(nodes: readonly Node[]): number {
	let size = 0;
	for (const node of nodes) size += node.nodeSize;
	return size;
}

/** The text `pieces` make. */
export function textOf({ pieces, gaps }: Pieces): string {
	let text = gaps[0]!;
	pieces.forEach((piece, index) => {
		text += piece.text + gaps[index + 1]!;
	});
	return text;
}

/** A document's places in its source and back, for one state of both. */
export class SourceMap {
	readonly source: Pieces;
	/** Where each piece starts, in the document and in the source. */
	readonly #pm: number[] = [];
	readonly #src: number[] = [];

	constructor(source: Pieces) {
		this.source = source;
		let pm = 0;
		let src = source.gaps[0]!.length;
		source.pieces.forEach((piece, index) => {
			this.#pm.push(pm);
			this.#src.push(src);
			pm += sizeOf(piece.nodes);
			src += piece.text.length + source.gaps[index + 1]!.length;
		});
	}

	/** Where piece `index` starts in the source. */
	pieceAt(index: number): number {
		return this.#src[index]!;
	}

	/**
	 * Position `pm` of the document in the source. Between two stretches (a mark's start), `side` 1 takes the one after
	 * it, -1 the one before: a selection's two ends then leave out the marks around it.
	 */
	toSource(pm: number, side: 1 | -1): number {
		const index = lastBelow(this.#pm, pm, side);
		const { stretches, text } = this.source.pieces[index]!;
		const base = this.#src[index]!;
		const at = pm - this.#pm[index]!;
		if (stretches.length === 0) return base + (at <= 0 ? 0 : text.length);
		const found = side === 1 ? firstEndingAfter(stretches, at) : lastStartingBefore(stretches, at);
		if (found === undefined) {
			const edge = side === 1 ? stretches.at(-1)! : stretches[0]!;
			return base + (side === 1 ? edge.src + edge.length : edge.src);
		}
		if (at <= found.pm) return base + found.src;
		if (at >= found.pm + found.size) return base + found.src + found.length;
		return base + found.src + (found.exact ? at - found.pm : side === 1 ? 0 : found.length);
	}

	/** Offset `src` of the source in the document: inside what the document doesn't show, the nearest place `side` of it. */
	toDocument(src: number, side: 1 | -1): number {
		const index = lastBelow(this.#src, src, 1);
		const { stretches } = this.source.pieces[index]!;
		const base = this.#pm[index]!;
		const at = src - this.#src[index]!;
		if (stretches.length === 0) return base + (side === 1 ? 0 : sizeOf(this.source.pieces[index]!.nodes));
		let before: Stretch | undefined;
		for (const stretch of stretches) {
			if (at < stretch.src) {
				if (side === 1 || before === undefined) return base + stretch.pm;
				return base + before.pm + before.size;
			}
			const end = stretch.src + stretch.length;
			if (at < end || (at === end && (side === -1 || stretch === stretches.at(-1)))) {
				if (stretch.exact) return base + stretch.pm + (at - stretch.src);
				return (
					base + stretch.pm + (at === stretch.src || side === -1 ? (at === end ? stretch.size : 0) : stretch.size)
				);
			}
			before = stretch;
		}
		return base + before!.pm + before!.size;
	}
}

/** The last of `starts` (rising) at or below `at`; at a start itself, `side` -1 takes the one before it. */
function lastBelow(starts: readonly number[], at: number, side: 1 | -1): number {
	let low = 0;
	let high = starts.length - 1;
	while (low < high) {
		const middle = (low + high + 1) >> 1;
		if (side === 1 ? starts[middle]! <= at : starts[middle]! < at) low = middle;
		else high = middle - 1;
	}
	return low;
}

/** The first stretch ending after `at`, or an empty one at it. */
function firstEndingAfter(stretches: readonly Stretch[], at: number): Stretch | undefined {
	return stretches.find(({ pm, size }) => pm + size > at || (size === 0 && pm === at));
}

/** The last stretch starting before `at`, or an empty one at it. */
function lastStartingBefore(stretches: readonly Stretch[], at: number): Stretch | undefined {
	return stretches.findLast(({ pm, size }) => pm < at || (size === 0 && pm === at));
}
