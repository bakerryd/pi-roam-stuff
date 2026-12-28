// The document's view in a real browser: what a person types, presses and drags, and the Markdown it makes. One Pi for
// the file: each case opens a document of its own.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { Stand } from "./stand.ts";

let s: Stand;
before(async () => {
	s = await Stand.start("");
});
after(() => s?.close());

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

const shown = (selector: string) => s.page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);

/** Pastes `data`, by type. */
const paste = (data: Record<string, string>) =>
	s.evaluate(`(() => {
		const data = new DataTransfer();
		for (const [type, text] of Object.entries(${JSON.stringify(data)})) data.setData(type, text);
		document.querySelector(".doc").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
	})()`);

it("formats Markdown as it is typed", async () => {
	await s.show("");
	await s.click(".doc");
	await s.type("# A title\nSome **bold** and `code`\n## Section\n- one\ntwo\n");
	await s.key("Tab");
	await s.type("nested\n");
	await s.key("Enter");
	await s.key("Enter");
	await s.type("```js\nlet a;");
	await reads("# A title\n\nSome **bold** and `code`\n\n## Section\n\n- one\n- two\n  - nested\n\n```js\nlet a;\n```");
	assert.equal(await s.evaluate(`document.querySelector(".doc h1").textContent`), "A title");
	assert.equal(await s.evaluate(`document.querySelector(".doc strong").textContent`), "bold");
});

it("formats what is selected from the bar over it", async () => {
	await s.show("One two three\n");
	await s.select("two");
	await s.click(`[data-doc-tool="bold"]`);
	await reads("One **two** three\n");
	await s.click(`[data-doc-tool="style"]`);
	await s.click(`[data-doc-choice="heading1"]`);
	await reads("## One **two** three\n");
	await s.click(`[data-doc-tool="link"]`);
	await shown("[data-doc-link-address]");
	await s.type("example.com");
	await s.key("Enter");
	await reads("## One [**two**](https://example.com) three\n");
});

it("makes a line a heading of the level pressed with Ctrl+Shift", async () => {
	await s.show("One *two* three\n");
	await s.select("One");
	for (const level of [1, 2, 3, 4, 5, 6]) {
		await s.key(`Ctrl-Shift-${level}`);
		await reads(`${"#".repeat(level)} One *two* three\n`);
	}
	await s.key("Alt-Mod-0");
	await reads("One *two* three\n");
});

it("puts in tables, and more rows and columns", async () => {
	await s.show("");
	await s.click(".doc");
	await s.click(`[data-doc-tool="table"]`);
	await s.type("a");
	await s.key("Tab");
	await s.type("b");
	await s.click(`[data-doc-tool="column"]`);
	await s.click(`[data-doc-choice="delete-column"]`);
	await s.click(`[data-doc-tool="row"]`);
	await s.click(`[data-doc-choice="row-below"]`);
	await reads("| a |  |\n| --- | --- |\n|  |  |\n|  |  |\n|  |  |");
});

it("suggests in place of editing, and settles suggestions", async () => {
	await s.show("Ask for more time today\n");
	await s.click(`[data-doc-tool="mode"]`);
	await s.click(`[data-doc-choice="suggesting"]`);
	await s.select("more time");
	await s.type("help");
	await reads("Ask for {--more time--}{++help++} today\n");
	await s.click(`[data-doc-tool="suggestions"]`);
	await s.click(`[data-doc-choice="accept-all"]`);
	await reads("Ask for help today\n");
});

it("hides suggestions and takes no edit while viewing", async () => {
	await s.show("Here{++ is more++}\n");
	await s.click(`[data-doc-tool="mode"]`);
	await s.click(`[data-doc-choice="viewing"]`);
	await s.page.browser.wait(`document.querySelector(".doc").isContentEditable === false`);
	assert.equal(await s.evaluate(`document.querySelector(".doc").innerText.trim()`), "Here");
	await s.click(".doc p");
	await s.type("x");
	await reads("Here{++ is more++}\n");
});

it("keeps the caret and the undo history while an agent rewrites everything around them", async () => {
	await s.show("First para\n\nAlpha beta gamma\n\nThird\n");
	await s.select("Alpha");
	await s.key("End");
	await s.type(" delta");
	await reads("First para\n\nAlpha beta gamma delta\n\nThird\n");
	await s.write("# First **changed** para\n\nAlpha BETA gamma delta\n\n3rd\n\n- new\n");
	await s.page.browser.wait(`document.querySelector(".doc h1") !== null`);
	await s.type("!");
	await reads("# First **changed** para\n\nAlpha BETA gamma delta!\n\n3rd\n\n- new\n");
	await s.key("Mod-z");
	await s.key("Mod-z");
	await reads("# First **changed** para\n\nAlpha BETA gamma\n\n3rd\n\n- new\n");
});

it("waits with others' edits while a character is composed", async () => {
	await s.show("Say: \n\nSecond\n");
	await s.select("Say");
	await s.key("End");
	await s.page.browser.call("Input.imeSetComposition", { text: "nihao", selectionStart: 5, selectionEnd: 5 });
	await s.write((await s.markdown()).replace("Second", "2nd"));
	await s.page.browser.call("Input.insertText", { text: "你好" });
	await s.page.browser.wait(`document.querySelector(".doc").innerText.includes("2nd")`);
	await reads("Say: 你好\n\n2nd\n");
});

it("reads pasted Markdown and pasted pages", async () => {
	await s.show("");
	await s.click(".doc");
	await paste({ "text/plain": "# Pasted\n\n- a\n- b" });
	await reads("# Pasted\n\n- a\n- b");
	await s.key("Mod-a");
	await s.key("Backspace");
	await paste({
		"text/plain": "x",
		"text/html": "<h2>Web</h2><p>Some <b>bold</b> <a href='https://x.com'>link</a></p>",
	});
	await reads("## Web\n\nSome **bold** [link](https://x.com)");
});

it("moves a block by its grip", async () => {
	await s.show("One\n\nTwo\n\n> Three\n");
	const block = await s.box(".doc blockquote");
	await s.mouse("mouseMoved", block.x + 40, block.y + 10);
	const grip = await s.box("[data-doc-grip]");
	const first = await s.box(".doc p");
	await s.mouse("mouseMoved", grip.x + 8, grip.y + 10);
	await s.mouse("mousePressed", grip.x + 8, grip.y + 10);
	for (let step = 1; step <= 10; step++) {
		await s.mouse(
			"mouseMoved",
			grip.x + 8 + step * 8,
			grip.y + 10 + ((first.y + 2 - grip.y - 10) * step) / 10,
			1,
			true,
		);
		await new Promise((resolve) => setTimeout(resolve, 30));
	}
	await s.mouse("mouseReleased", grip.x + 88, first.y + 2);
	await reads("> Three\n\nOne\n\nTwo\n");
});

it("keeps comments beside their words until they are sent", async () => {
	await s.show("Some words here\n");
	await s.select("words");
	await s.click(`[data-doc-tool="comment"]`);
	await shown("[data-doc-comment-text]");
	await s.page.browser.wait(`document.activeElement?.hasAttribute("data-doc-comment-text") === true`);
	await s.type("Which?");
	await s.key("Enter");
	await shown(".doc-commented");
	await s.write("Now some more words here\n");
	await s.page.browser.wait(`document.querySelector(".doc").innerText.includes("more")`);
	assert.equal(await s.evaluate(`document.querySelector(".doc-commented").textContent`), "words");
	assert.equal(await s.evaluate(`document.querySelector("[data-doc-comments-chip]").dataset.docCommentsChip`), "1");
	await s.click("[data-doc-comments-send]");
	// This document is in no session: the server says so, and the comment stays.
	await s.page.browser.wait(`document.querySelector("[data-doc-top-bar]").innerText.includes("agent of the session")`);
	await shown(".doc-commented");
});

it("shows the Markdown, and goes back", async () => {
	await s.show("# Hi\n");
	await s.click(`[data-doc-tool="more"]`);
	await s.click(`[data-doc-more="source"]`);
	await shown("[data-text-editor]");
	await s.click(`[data-doc-tool="document"]`);
	await shown(".doc h1");
});

it("moves a list's item within its list and out of it", async () => {
	await s.show("- a\n- b\n- c\n\nText\n");
	const grab = async (selector: string, y: (box: { y: number; height: number }) => number, target: string) => {
		const block = await s.box(selector);
		await s.mouse("mouseMoved", block.x + 40, block.y + 10);
		const grip = await s.box("[data-doc-grip]");
		const to = await s.box(target);
		await s.mouse("mousePressed", grip.x + 8, grip.y + 10);
		for (let step = 1; step <= 10; step++) {
			await s.mouse("mouseMoved", grip.x + 8 + step * 8, grip.y + 10 + ((y(to) - grip.y - 10) * step) / 10, 1, true);
			await new Promise((resolve) => setTimeout(resolve, 30));
		}
		await s.mouse("mouseReleased", grip.x + 88, y(to));
	};
	await grab(".doc li:nth-child(3)", ({ y }) => y + 3, ".doc li:nth-child(1)");
	await reads("- c\n- a\n- b\n\nText\n");
	await grab(".doc li:nth-child(1)", ({ y, height }) => y + height - 2, ".doc > p");
	await reads("- a\n- b\n\nText\n\n- c\n");
});
