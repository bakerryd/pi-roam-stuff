// The notebook in a real browser: a bracket beside each cell and around each group however the page changes, what a
// press on one does, sections folded and opened, and the colours of both themes. Where the brackets belong is worked
// out here from the page itself, by iA-Writer's rule: the editor's own model isn't asked.

import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { Stand } from "./stand.ts";

let s: Stand;
before(async () => {
	s = await Stand.start("");
});
after(() => s?.close());

const WIDE = { width: 1280, height: 900, phone: false };
beforeEach(() => s.page.browser.size(WIDE));

const TEXT = `# Title
The subtitle

An opening paragraph, long enough that it takes more than one line of the page however wide the page is, so what spans it is more than a line high.

## One

Text under One.

### Inner

- Item
  - Deeper item
  - Another
- Last item

\`\`\`js
let a = 1;
let b = 2;
\`\`\`

#### Small

> Quoted words

| a | b |
| --- | --- |
| 1 | 2 |

- [x] Done
- [ ] Not yet

---

## Two

Text under Two.

# Last

The end.
`;

/** Waits until the document's Markdown is `wanted`. */
async function reads(wanted: string): Promise<void> {
	let now = "";
	for (let tries = 0; tries < 100; tries++) {
		now = await s.markdown();
		if (now === wanted) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	assert.equal(now, wanted);
}

/** Opens a document of `markdown`, its fonts there. */
async function show(markdown: string): Promise<void> {
	await s.show(markdown);
	await s.evaluate(`document.fonts.ready.then(() => null)`);
}

/** In the page: two frames, in which it shows what was done before. Whatever takes longer to show is behind. */
const DRAWN =
	"for (let frames = 0; frames < 2; frames++) await new Promise((next) => requestAnimationFrame(() => setTimeout(next)));";

type Drawn = {
	readonly kind: "cell" | "group";
	readonly depth: number;
	readonly folded: boolean;
	readonly code: boolean;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
};

/**
 * What the page shows two frames from now: the brackets its blocks should have and those drawn, in the window's pixels,
 * cut to what the scroller shows; and the gutter's place beside the text.
 */
const look = () =>
	s.evaluate<{
		wanted: Drawn[];
		drawn: Drawn[];
		gutter: number;
		text: number;
		edge: number;
		spare: number;
	}>(`(async () => {
		${DRAWN}
		const scroller = document.querySelector("[data-doc-scroller]");
		const seen = scroller.getBoundingClientRect();
		const doc = document.querySelector(".doc");
		const line = parseFloat(getComputedStyle(doc).lineHeight);
		const gutter = document.querySelector("[data-doc-gutter]").getBoundingClientRect();
		const cells = [];
		const add = (rank, element) => {
			if (element.matches("p") && element.textContent === "") return;
			cells.push({ rank, element, shown: element.getClientRects().length > 0 });
		};
		const list = (element, level) => {
			for (const item of element.children)
				[...(item.hasAttribute("data-checked") ? item.querySelector(":scope > div") : item).children].forEach((child, index) => {
					if (child.matches("ul, ol")) list(child, level + 1);
					else add(index === 0 ? 10 + level : 100, child);
				});
		};
		for (const element of doc.children) {
			if (element.matches("ul, ol")) list(element, 0);
			else add(Number(/^H([1-6])$/.exec(element.tagName)?.[1] ?? 100), element);
		}
		const groups = cells.flatMap(({ rank }, head) => {
			let last = head;
			const holds = (next) => next !== undefined && next.rank > rank && (rank < 10 || (rank < 100 && next.rank < 100));
			while (holds(cells[last + 1])) last++;
			return last > head ? [{ head, last }] : [];
		});
		const around = (index) => groups.filter(({ head, last }) => head <= index && index <= last).length;
		const span = ({ element }) => {
			const { top, bottom } = element.getBoundingClientRect();
			const middle = (top + bottom) / 2;
			return element.matches("hr") ? [middle - line / 2, middle + line / 2] : [top, bottom];
		};
		const cut = (one) => ({ ...one, top: Math.max(one.top, seen.top), bottom: Math.min(one.bottom, seen.bottom) });
		const bracket = (kind, depth, [top], [, bottom], folded, code) =>
			cut({ kind, depth, folded, code, right: gutter.right - 4 - 9 * depth + 0.5, top: top + 0.5, bottom: bottom - 0.5 });
		return {
			wanted: [
				...groups.filter(({ head }) => cells[head].shown).map(({ head, last }) => {
					let end = last;
					while (!cells[end].shown) end--;
					return bracket("group", around(head) - 1, span(cells[head]), span(cells[end]), !cells[head + 1].shown, false);
				}),
				...cells.flatMap((cell, index) =>
					cell.shown ? [bracket("cell", around(index), span(cell), span(cell), false, cell.element.matches(".doc-code"))] : []),
			],
			drawn: [...document.querySelectorAll("[data-doc-bracket]")].map((element) => {
				const { right, top, bottom } = element.querySelector("path").getBoundingClientRect();
				const { docBracket: kind, depth, folded, code } = element.dataset;
				return cut({ kind, depth: Number(depth), folded: folded !== undefined, code: code !== undefined, right, top, bottom });
			}),
			gutter: gutter.left,
			text: doc.getBoundingClientRect().right,
			edge: seen.right - gutter.right,
			spare: scroller.scrollWidth - scroller.clientWidth,
		};
	})()`);

/**
 * Two frames from now each block in sight has its bracket at its own height, each group one around its cells, and
 * nothing else is drawn; answers how many there are. No waiting for it: a bracket behind its text for longer fails.
 */
async function aligned(when = ""): Promise<number> {
	const { wanted, drawn, gutter, text, edge, spare } = await look();
	const same = (a: Drawn, b: Drawn) =>
		a.kind === b.kind &&
		a.depth === b.depth &&
		a.folded === b.folded &&
		a.code === b.code &&
		Math.abs(a.right - b.right) <= 1 &&
		Math.abs(a.top - b.top) <= 1 &&
		Math.abs(a.bottom - b.bottom) <= 1;
	const inSight = (all: Drawn[]) => all.filter(({ top, bottom }) => bottom - top > 4);
	const off = {
		missing: inSight(wanted).filter((one) => !drawn.some((other) => same(one, other))),
		extra: inSight(drawn).filter((one) => !wanted.some((other) => same(one, other))),
	};
	assert.deepEqual(off, { missing: [], extra: [] }, `the brackets are beside their cells ${when}`);
	assert.ok(gutter > text && edge >= 0 && spare <= 0, `the gutter has room beside the text ${when}`);
	return inSight(drawn).length;
}

/** The place of the bracket of the block that starts with `text`: of its own cell, or of the group it heads. */
const bracket = (kind: "cell" | "group", text: string) =>
	s.evaluate<{ x: number; top: number; bottom: number }>(`(async () => {
		const block = [...document.querySelectorAll(".doc :is(h1, h2, h3, h4, h5, h6, p)")].find((e) => e.textContent.startsWith(${JSON.stringify(text)}));
		block.scrollIntoView({ block: "center" });
		${DRAWN}
		const { top } = block.getBoundingClientRect();
		for (const element of document.querySelectorAll('[data-doc-bracket="${kind}"]')) {
			const box = element.querySelector("path").getBoundingClientRect();
			if (Math.abs(box.top - top) <= 1) return { x: box.right, top: box.top, bottom: box.bottom };
		}
		throw new Error("no ${kind} bracket at " + ${JSON.stringify(text)});
	})()`);

/** Presses the bracket of `text`'s cell or group, where only its own line is. */
async function press(kind: "cell" | "group", text: string, count = 1): Promise<void> {
	const { x, top } = await bracket(kind, text);
	await s.clickAt(x, top + 12, count);
}

/** The selected bracket's kind and the first words beside it. */
const selected = () =>
	s.evaluate<string | null>(`(async () => {
		${DRAWN}
		const element = document.querySelector("[data-doc-bracket][data-selected]");
		if (element === null) return null;
		const { top } = element.querySelector("path").getBoundingClientRect();
		const beside = [...document.querySelectorAll(".doc :is(h1, h2, h3, h4, h5, h6, p)")].find((e) => Math.abs(e.getBoundingClientRect().top - top) <= 1);
		return element.dataset.docBracket + " " + beside.textContent;
	})()`);

/** The headings and paragraphs in sight of the reader, by their words. */
const visible = () =>
	s.evaluate<string[]>(
		`[...document.querySelectorAll(".doc > :is(h1, h2, h3, h4, h5, h6, p)")].filter((e) => e.getClientRects().length > 0).map((e) => e.textContent.slice(0, 16))`,
	);

const ALL = [
	"Title",
	"The subtitle",
	"An opening parag",
	"One",
	"Text under One.",
	"Inner",
	"Small",
	"Two",
	"Text under Two.",
	"Last",
	"The end.",
];
/** What shows with One folded. */
const WITHOUT_ONE = ALL.filter((words) => !["Text under One.", "Inner", "Small"].includes(words));

/** Puts the pointer on the line of the heading `name` and answers the box after it. */
async function opener(name: string): Promise<{ x: number; y: number; folded: boolean; shown: boolean }> {
	const at = await s.evaluate<{ x: number; y: number }>(`(() => {
		const heading = [...document.querySelectorAll(".doc > :is(h1, h2, h3, h4, h5, h6)")].find((e) => e.textContent === ${JSON.stringify(name)});
		heading.scrollIntoView({ block: "center" });
		const box = heading.getBoundingClientRect();
		return { x: box.left + 4, y: box.top + box.height / 2 };
	})()`);
	await s.mouse("mouseMoved", at.x, at.y);
	await look();
	return s.evaluate(`(() => {
		const element = [...document.querySelectorAll("[data-doc-opener]")].find((e) => e.ariaLabel.includes("“" + ${JSON.stringify(name)} + "”"));
		const box = element.getBoundingClientRect();
		return { x: box.left + box.width / 2, y: box.top + box.height / 2, folded: element.ariaExpanded === "false", shown: getComputedStyle(element).opacity === "1" };
	})()`);
}

it("draws a bracket beside each cell and around each group, and keeps them there as text is typed", async () => {
	await show(TEXT);
	const drawn = await aligned();
	assert.ok(drawn > 20, `${drawn} brackets in sight`);
	assert.equal(await s.evaluate(`document.querySelector(".doc-subtitle").textContent`), "The subtitle");
	await s.click(".doc h2 + p");
	for (let line = 1; line <= 3; line++) {
		await s.type(" more words".repeat(8));
		await aligned(`with ${line} times the words typed`);
	}
	await s.key("Enter");
	await s.type("## New");
	await aligned("with a heading begun");
	await s.key("Enter");
	await s.type("- item\nagain");
	await s.key("Tab");
	await aligned("with an item in another");
	for (let undone = 0; undone < 4; undone++) await s.key("Mod-z");
	await aligned("with it undone");
});

it("keeps them there as lines wrap, the zoom changes and the page scrolls", async () => {
	await show(TEXT);
	for (const width of [1100, 940, 760, 620, 420]) {
		await s.page.browser.size({ ...WIDE, width });
		await aligned(`in a window ${width} wide`);
	}
	await s.page.browser.size(WIDE);
	for (const zoom of ["150", "75", "100"]) {
		await s.click(`[data-doc-tool="zoom"]`);
		await s.click(`[data-doc-choice="${zoom}"]`);
		await aligned(`at ${zoom}%`);
		for (const top of [150, 333.5, 10_000, 0]) {
			await s.evaluate(`(() => { document.querySelector("[data-doc-scroller]").scrollTop = ${top}; })()`);
			await aligned(`at ${zoom}%, scrolled to ${top}`);
		}
	}
});

it("draws a large document's brackets near the reader's place, wherever that is", async () => {
	const section = (index: number) =>
		`## Section ${index}\n\n${"Words of its own, enough for a line or two. ".repeat(1 + (index % 4))}\n\n- one\n- two\n`;
	await show(`# Large\n\n${Array.from({ length: 150 }, (_, index) => section(index)).join("\n")}`);
	await s.page.browser.wait(`document.querySelector("[data-large]") !== null`);
	await aligned("at its start");
	for (const part of [0.1, 0.35, 0.5, 0.9, 1, 0.2]) {
		// Blocks far away get their true heights as they come near: the place is reached in more than one step.
		for (let step = 0; step < 3; step++) {
			await s.evaluate(
				`(() => { const e = document.querySelector("[data-doc-scroller]"); e.scrollTop = e.scrollHeight * ${part}; })()`,
			);
			await look();
		}
		await aligned(`at ${part} of it`);
	}
	const drawn = await s.evaluate<number>(`document.querySelectorAll("[data-doc-bracket]").length`);
	assert.ok(drawn < 250, `${drawn} brackets for 600 cells`);
	await s.click(".doc p");
	await s.click(`[data-doc-tool="more"]`);
	await s.click(`[data-doc-more="collapse-all"]`);
	await aligned("with every section folded");
	assert.deepEqual(await visible(), ["Large"]);
	await press("group", "Large", 2);
	assert.equal((await visible()).length, 151, "the sections in it are folded still");
	await aligned("with its sections folded one after another");
});

it("selects a bracket at a press on it, until the text is pressed; the caret stays", async () => {
	await show(TEXT);
	await s.click(".doc h2 + p");
	await press("cell", "One");
	assert.equal(await selected(), "cell One");
	await press("group", "One");
	assert.equal(await selected(), "group One");
	assert.deepEqual(await visible(), ALL, "one press folds nothing");
	await press("cell", "Deeper item");
	assert.equal(await selected(), "cell Deeper item");
	await press("group", "Item", 2);
	assert.equal(await selected(), "group Item");
	await aligned("with an item's group pressed twice, which folds nothing");
	await s.type("!");
	await reads(TEXT.replace("Text under One.", "Text under One.!"));
	assert.equal(await selected(), null, "the person's own edit");
	await press("cell", "Text under Two");
	assert.equal(await selected(), "cell Text under Two.");
	// The last line is in one group only: next to the text, where deeper cells have theirs, no bracket is beside it.
	const { top } = await bracket("cell", "The end.");
	const { x: left } = await bracket("cell", "Deeper item");
	await bracket("cell", "The end.");
	await s.clickAt(left - 3, top + 12);
	assert.equal(await selected(), null, "a press where no bracket is");
	await press("group", "Two");
	await s.click(".doc h1");
	assert.equal(await selected(), null, "a press in the text");
});

it("folds a group at a double press on its bracket or its heading's, and leaves the Markdown and the undo history", async () => {
	await show(TEXT);
	await s.click(".doc > p:nth-last-of-type(1)");
	await s.type("!");
	const typed = TEXT.replace("The end.", "The end.!");
	await reads(typed);
	await press("group", "One", 2);
	assert.deepEqual(await visible(), [...WITHOUT_ONE.slice(0, -1), "The end.!"]);
	assert.equal(await selected(), "group One");
	await aligned("with a section folded");
	await press("cell", "Title", 2);
	assert.deepEqual(await visible(), ["Title", "Last", "The end.!"]);
	assert.equal(await selected(), "group Title");
	await aligned("with the section around it folded");
	await press("group", "Title", 2);
	assert.deepEqual(await visible(), [...WITHOUT_ONE.slice(0, -1), "The end.!"], "the one in it is folded as it was");
	assert.equal(await s.markdown(), typed);
	await s.key("Mod-z");
	await reads(TEXT);
	assert.deepEqual(await visible(), WITHOUT_ONE, "undoing takes back what was typed, and opens nothing");
	await press("group", "One", 2);
	assert.deepEqual(await visible(), ALL);
	await aligned("with all open again");
	assert.equal(await s.markdown(), TEXT);
});

it("folds a section by the box after its heading, there while the pointer is on its line or it is folded", async () => {
	await show(TEXT);
	const { x, y, shown, folded } = await opener("Inner");
	assert.deepEqual({ shown, folded }, { shown: true, folded: false });
	const rest = `[...document.querySelectorAll("[data-doc-opener]")].filter((e) => getComputedStyle(e).opacity === "1").map((e) => e.ariaLabel)`;
	assert.deepEqual(await s.evaluate(rest), ["Collapse “Inner”"]);
	const height = await s.evaluate<number>(`document.querySelector("[data-doc-scroller]").scrollHeight`);
	await press("cell", "Text under One");
	await s.clickAt(x, y);
	assert.equal(await selected(), null);
	assert.ok(!(await visible()).includes("Small"), "what is under it is folded away");
	assert.ok((await s.evaluate<number>(`document.querySelector("[data-doc-scroller]").scrollHeight`)) < height - 150);
	await s.mouse("mouseMoved", x, 60);
	assert.deepEqual(await s.evaluate(rest), ["Expand “Inner”"], "it stays, to open the section by");
	await aligned("with a section folded by its box");
	const again = await opener("Inner");
	assert.ok(again.folded);
	await s.clickAt(again.x, again.y);
	assert.deepEqual(await visible(), ALL);
	assert.equal(await s.markdown(), TEXT);
	// By the keyboard: focused, it shows.
	await s.evaluate(`document.querySelector('[data-doc-opener][data-level="2"]').focus({ focusVisible: true })`);
	await s.key("Enter");
	assert.deepEqual(await visible(), WITHOUT_ONE);
});

it("opens what is folded for a caret put there, and leads a caret past it", async () => {
	await show(TEXT);
	const goTo = async (name: string) => {
		// Pointing at the marks lists the headings, over the marks themselves.
		const marks = await s.box("[data-doc-outline] > button");
		await s.mouse("mouseMoved", marks.x + marks.width / 2, marks.y + marks.height / 2);
		await s.page.browser.wait(`document.querySelector("[data-doc-outline][data-open]") !== null`);
		const at = await s.evaluate<{ x: number; y: number }>(
			`(() => { const b = [...document.querySelectorAll("[data-doc-outline] > div > button")].find((e) => e.textContent === ${JSON.stringify(name)}).getBoundingClientRect(); return { x: b.left + 40, y: b.top + 8 }; })()`,
		);
		await s.clickAt(at.x, at.y);
	};
	await press("group", "One", 2);
	await goTo("Inner");
	assert.deepEqual(await visible(), ALL, "the outline goes to what is folded");
	await press("group", "One", 2);
	// Down from the heading: past what is folded, onto the next one; Enter at the heading's end opens it.
	await goTo("One");
	await s.key("End");
	await s.key("ArrowDown");
	await s.type("2");
	await s.key("ArrowUp");
	await s.key("End");
	await s.type("1");
	const typed = TEXT.replace("## Two", "## 2Two").replace("## One", "## One1");
	const written = await s.markdown();
	assert.equal(written.replace("Two2", "2Two").replace("T2wo", "2Two").replace("Tw2o", "2Two"), typed);
	assert.ok(!(await visible()).includes("Text under One."), "still folded");
	await s.key("Enter");
	await s.type("Begun");
	assert.ok((await visible()).includes("Begun") && (await visible()).includes("Text under One."));
	await aligned("with a line begun under a folded heading");
});

it("keeps what is folded, and the brackets in line, while an agent rewrites the document", async () => {
	await show(TEXT);
	await press("group", "One", 2);
	const above = TEXT.replace("An opening", "Written above.\n\nAn opening");
	await s.write(above);
	await s.page.browser.wait(`document.querySelector(".doc").textContent.includes("Written above.")`);
	await aligned("with a line written above");
	await s.write(above.replace("Text under One.", "Changed by it.").replace("## One", "## One of them"));
	await s.page.browser.wait(`document.querySelector(".doc").textContent.includes("Changed by it.")`);
	await aligned("with what is folded changed");
	assert.deepEqual(
		await visible(),
		WITHOUT_ONE.flatMap((words) =>
			words.startsWith("An") ? ["Written above.", words] : words === "One" ? ["One of them"] : [words],
		),
	);
	assert.equal(await selected(), "group One of them", "the bracket stays selected too");
	await press("group", "One of them", 2);
	assert.ok((await visible()).includes("Changed by it."));
	await aligned("with it open again");
});

it("folds while suggesting and while viewing, and takes no edit for it", async () => {
	await show(TEXT);
	const mode = async (name: string) => {
		await s.click(`[data-doc-tool="mode"]`);
		await s.click(`[data-doc-choice="${name}"]`);
	};
	await mode("suggesting");
	await press("group", "Two", 2);
	await s.select("subtitle");
	await s.type("line");
	const suggested = TEXT.replace("The subtitle", "The {--subtitle--}{++line++}");
	await reads(suggested);
	assert.ok(!(await visible()).includes("Text under Two."));
	await aligned("while suggesting");
	await mode("viewing");
	await s.page.browser.wait(`document.querySelector(".doc").isContentEditable === false`);
	const { x, y } = await opener("One");
	await s.clickAt(x, y);
	await press("group", "Two", 2);
	assert.ok((await visible()).includes("Text under Two.") && !(await visible()).includes("Text under One."));
	await aligned("while viewing");
	await s.click(`[data-doc-tool="more"]`);
	assert.equal(
		await s.evaluate(`document.querySelector('[data-doc-more="expand-all"]').textContent`),
		"Expand all sections",
		"it names no key, as none reaches the text",
	);
	await s.key("Escape");
	assert.equal(await s.markdown(), suggested);
	await mode("editing");
	await s.click(`[data-doc-tool="suggestions"]`);
	await s.click(`[data-doc-choice="accept-all"]`);
	await reads(TEXT.replace("The subtitle", "The line"));
	assert.ok(!(await visible()).includes("Text under One."), "folded as it was in every mode");
});

it("folds every section from the menu, and opens them all by a key", async () => {
	await show(TEXT);
	await s.click(`[data-doc-tool="more"]`);
	assert.equal(await s.evaluate(`document.querySelector('[data-doc-more="expand-all"]')`), null, "nothing to open");
	await s.click(`[data-doc-more="collapse-all"]`);
	assert.deepEqual(await visible(), ["Title", "Last"]);
	await aligned("with every section folded");
	await s.click(".doc h1");
	await s.key("Ctrl-Shift-e");
	assert.deepEqual(await visible(), ALL);
	await aligned("with every section open");
	assert.equal(await s.markdown(), TEXT);
});

it("keeps a selection drawn with the mouse from the text out over the gutter", async () => {
	await show(TEXT);
	const from = await s.box(".doc > p:nth-of-type(2)");
	const to = await s.evaluate<{ x: number; y: number; gutter: number }>(`(() => {
		const line = document.querySelector(".doc h2 + p").getBoundingClientRect();
		const gutter = document.querySelector("[data-doc-gutter]").getBoundingClientRect();
		return { x: line.right - 20, y: line.top + line.height / 2, gutter: gutter.left + gutter.width / 2 };
	})()`);
	const chosen = () => s.evaluate<string>(`getSelection().toString().replace(/\\s+/g, " ")`);
	await s.mouse("mouseMoved", from.x + 1, from.y + 8);
	await s.mouse("mousePressed", from.x + 1, from.y + 8);
	await s.mouse("mouseMoved", to.x, to.y, 1, true);
	const text = await chosen();
	assert.ok(text.startsWith("An opening") && text.endsWith("One Text under One."), text);
	await s.mouse("mouseMoved", to.gutter, to.y, 1, true);
	await s.mouse("mouseReleased", to.gutter, to.y);
	assert.equal(await chosen(), text);
	assert.equal(await selected(), null, "no bracket is pressed by it");
	await s.type("x");
	await reads(TEXT.replace(/An opening.*Text under One\./s, "x"));
});

it("keeps a comment's card beside the gutter, and out of sight with its words", async () => {
	await s.page.browser.size({ ...WIDE, width: 1900 });
	await show(TEXT);
	await s.select("under One");
	await s.click(`[data-doc-tool="comment"]`);
	await s.page.browser.wait(`document.activeElement?.hasAttribute("data-doc-comment-text") === true`);
	await s.type("Which?");
	await s.key("Enter");
	await s.page.browser.wait(`document.querySelector('[data-doc-comment="0"]') !== null`);
	await aligned("beside a card");
	const card = () =>
		s.evaluate<{ room: number; seen: string }>(
			`(() => { const c = document.querySelector('[data-doc-comment="0"]'); return { room: c.getBoundingClientRect().left - document.querySelector("[data-doc-gutter]").getBoundingClientRect().right, seen: getComputedStyle(c).visibility }; })()`,
		);
	const { room, seen } = await card();
	assert.equal(seen, "visible");
	assert.ok(room >= 5 && room <= 15, `${room} pixels after the gutter`);
	await press("group", "One", 2);
	await look();
	assert.equal((await card()).seen, "hidden");
	await press("group", "One", 2);
	await look();
	assert.equal((await card()).seen, "visible");
});

it("shows what folds without a pointer to point with, in a page as narrow as a phone's", async () => {
	await s.page.browser.size({ width: 390, height: 844, phone: true });
	await show(TEXT);
	await aligned("on a phone");
	assert.equal(await s.evaluate(`matchMedia("(hover: none)").matches`), true);
	assert.deepEqual(
		await s.evaluate(
			`[...new Set([...document.querySelectorAll("[data-doc-opener]")].map((e) => getComputedStyle(e).opacity))]`,
		),
		["1"],
	);
	await s.click(`[data-doc-opener][data-level="2"]`);
	assert.deepEqual(await visible(), WITHOUT_ONE);
	await aligned("on a phone, with a section folded");
});

it("wears the notebook's colours, light and dark", async () => {
	await show(
		`${TEXT}\nA [link](https://example.com), \`code\` and ==marked== words.\n\n##### Fifth\n\n1. Numbered\n\n###### Sixth\n\n\`\`\`\nplain\n\`\`\`\n`,
	);
	const colours = () =>
		s.evaluate<Record<string, string>>(`(() => {
			const of = (selector, property = "color", part) => {
				const [, r, g, b] = /(\\d+), (\\d+), (\\d+)/.exec(getComputedStyle(document.querySelector(selector), part)[property]);
				return "#" + [r, g, b].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
			};
			const page = "[data-doc-view]";
			return {
				paper: of(page, "backgroundColor"), text: of(".doc h2 + p"), caret: of(".doc", "caretColor"),
				title: of(".doc h1"), subtitle: of(".doc-subtitle"), chapter: of(".doc h2"), subchapter: of(".doc h3"),
				section: of(".doc h4"), subsection: of(".doc h5"), subsubsection: of(".doc h6"),
				square: of(".doc h3", "backgroundColor", "::after"), line: of(".doc h4", "backgroundColor", "::after"),
				bullet: of(".doc ul > li", "backgroundColor", "::before"), number: of(".doc ol > li", "color", "::marker"),
				link: of(".doc a"), code: of(".doc p > code"), block: of(".doc-code:not([data-info=js]) pre"),
				codePaper: of(".doc-code", "backgroundColor"), quote: of(".doc blockquote"), rule: of(".doc hr", "backgroundColor"),
				heads: of(".doc th", "backgroundColor"), grid: of(".doc td", "borderTopColor"), marked: of(".doc mark", "backgroundColor"),
				bracket: of("[data-doc-bracket] path", "stroke"),
			};
		})()`);
	const wash = async () => {
		await press("group", "One");
		return s.evaluate<string>(`getComputedStyle(document.querySelector("[data-selected] rect")).fill`);
	};
	try {
		assert.deepEqual(await colours(), {
			paper: "#1e1c19",
			text: "#e6e1d8",
			caret: "#e6e1d8",
			title: "#ff6b5e",
			subtitle: "#b3ada3",
			chapter: "#ece7de",
			subchapter: "#cfc9bf",
			section: "#f0a070",
			subsection: "#eba873",
			subsubsection: "#f39462",
			square: "#ff6b5e",
			line: "#4a463f",
			bullet: "#ff6b5e",
			number: "#b3ada3",
			link: "#8eb4d4",
			code: "#93b4ff",
			block: "#93b4ff",
			codePaper: "#2b2925",
			quote: "#9a9388",
			rule: "#4a463f",
			heads: "#2b2925",
			grid: "#4a463f",
			marked: "#5c4a1e",
			bracket: "#6a645b",
		});
		assert.equal(await wash(), "rgb(47, 91, 133)");
		await s.page.browser.colorScheme("light");
		assert.deepEqual(await colours(), {
			paper: "#ffffff",
			text: "#000000",
			caret: "#000000",
			title: "#cc0b02",
			subtitle: "#595959",
			chapter: "#333333",
			subchapter: "#4c4c4c",
			section: "#c95119",
			subsection: "#c66b29",
			subsubsection: "#ca4714",
			square: "#cc0b02",
			line: "#b2b2b2",
			bullet: "#cc0b02",
			number: "#4c4c4c",
			link: "#1a5aa6",
			code: "#002cc3",
			block: "#002cc3",
			codePaper: "#eaeaea",
			quote: "#5e5e5e",
			rule: "#b2b2b2",
			heads: "#eaeaea",
			grid: "#d0d0d0",
			marked: "#f3e3a6",
			bracket: "#b2b2b2",
		});
		assert.equal(await wash(), "rgb(176, 216, 251)");
	} finally {
		await s.page.browser.colorScheme("dark");
	}
});
