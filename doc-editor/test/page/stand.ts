// A Pi of its own with this plugin and one document, open in a browser: what the page tests drive the document with.

import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { type OpenedPage, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";

/** Pi Roam finds a plugin's own packages beside it: `test/browser.sh` runs a copy laid out so, and says where. */
const ROOT = process.env.DOC_EDITOR_ROOT ?? new URL("../../", import.meta.url).pathname;

const APPLE = process.platform === "darwin";

/** What the tests call of a document. */
type Reached = {
	readText(args: object, ctx: Context): Promise<{ markdown: string }>;
	writeText(args: { markdown: string }, ctx: Context): Promise<null>;
	edit(args: { edits: { old: string; new: string }[] }, ctx: Context): Promise<null>;
};

export class Stand {
	readonly page: OpenedPage;
	document: ThingId;
	/** Where the document lives. */
	workspace: WorkspaceId;

	private constructor(page: OpenedPage) {
		this.page = page;
		this.document = "" as ThingId;
		this.workspace = "" as WorkspaceId;
	}

	/** Starts a Pi with a document of `markdown` open; `plugins` beside this one. */
	static async start(
		markdown: string,
		{ colorScheme = "dark", plugins = [] }: { colorScheme?: "light" | "dark"; plugins?: readonly string[] } = {},
	): Promise<Stand> {
		const page = await openPage(
			{
				plugins: [ROOT, ...plugins],
				as: owner,
				viewport: { width: 1280, height: 900, phone: false },
				colorScheme,
				allowWarnings: "the kind's page entry is drawn by two plugins, which Pi reports",
			},
			context,
		);
		const stand = new Stand(page);
		await stand.show(markdown);
		return stand;
	}

	/** Makes a document of `markdown` in `workspace` (left out: Pi's own) and opens it. */
	async show(markdown: string, workspace?: WorkspaceId): Promise<void> {
		const { server, as } = this.page;
		const things = await thingsStore(server.host, context);
		this.workspace = workspace ?? things.pi;
		const by = { kind: "person", person: (as as { person: string }).person };
		const args = { workspace: this.workspace, kind: DocumentKind.name, name: "Test", input: { markdown }, by };
		const made = await things.make(args as never, context);
		this.document = (typeof made === "string" ? made : (made as { thing: ThingId }).thing) as ThingId;
		await this.page.open(`/at/w/${this.workspace}/t/${this.document}`);
		await this.page.browser.wait(`document.querySelector(".doc") !== null`);
	}

	/** The document as `principal` (left out: who the page is signed in as) reaches it. */
	async reached(principal: PiRoamPrincipal = this.page.as): Promise<Reached> {
		const client = await this.page.server.client(principal, context);
		const params = { workspace: this.workspace, thing: this.document };
		return (await client.get(DocumentKind.contract, params as never, context)) as unknown as Reached;
	}

	/** The document's Markdown as the server has it. */
	async markdown(): Promise<string> {
		return (await (await this.reached()).readText({}, context)).markdown;
	}

	/** Writes the whole text, as an agent's `write` does. */
	async write(markdown: string): Promise<void> {
		await (await this.reached()).writeText({ markdown }, context);
	}

	evaluate<T>(expression: string): Promise<T> {
		return this.page.browser.evaluate<T>(expression);
	}

	/** Types `text` a character at a time, as keys. */
	async type(text: string): Promise<void> {
		for (const char of text) {
			if (char === "\n") await this.key("Enter");
			else {
				await this.page.browser.call("Input.dispatchKeyEvent", {
					type: "keyDown",
					key: char,
					text: char,
					unmodifiedText: char,
				});
				await this.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: char });
			}
		}
	}

	/** Presses `keys`: "Mod-b", "Shift-ArrowLeft", "Enter". */
	async key(keys: string): Promise<void> {
		const parts = keys.split("-");
		const key = parts.pop()!;
		let modifiers = 0;
		for (const part of parts)
			modifiers |=
				part === "Alt" ? 1 : part === "Shift" ? 8 : part === "Mod" ? (APPLE ? 4 : 2) : part === "Ctrl" ? 2 : 0;
		const code =
			CODES[key] ??
			(/^[a-z]$/i.test(key)
				? [`Key${key.toUpperCase()}`, key.toUpperCase().charCodeAt(0)]
				: /^\d$/.test(key)
					? [`Digit${key}`, key.charCodeAt(0)]
					: [key, 0]);
		// With Shift a digit's key is its sign, as a US keyboard has it.
		const pressed = modifiers & 8 && /^\d$/.test(key) ? ")!@#$%^&*("[Number(key)]! : key;
		const base = { key: pressed, code: code[0], windowsVirtualKeyCode: code[1], modifiers };
		const text = key === "Enter" ? "\r" : undefined;
		await this.page.browser.call("Input.dispatchKeyEvent", {
			type: text === undefined ? "rawKeyDown" : "keyDown",
			...base,
			...(text === undefined ? {} : { text }),
			...(COMMANDS[keys] === undefined ? {} : { commands: [COMMANDS[keys]] }),
		});
		await this.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...base });
	}

	async mouse(
		type: "mousePressed" | "mouseReleased" | "mouseMoved",
		x: number,
		y: number,
		clickCount = 1,
		down = false,
		button: "left" | "right" = "left",
	): Promise<void> {
		await this.page.browser.call("Input.dispatchMouseEvent", {
			type,
			x,
			y,
			button: type === "mouseMoved" && !down ? "none" : button,
			buttons: down || type === "mousePressed" ? (button === "left" ? 1 : 2) : 0,
			clickCount,
		});
	}

	async clickAt(x: number, y: number, count = 1): Promise<void> {
		await this.mouse("mouseMoved", x, y);
		for (let i = 1; i <= count; i++) {
			await this.mouse("mousePressed", x, y, i);
			await this.mouse("mouseReleased", x, y, i);
		}
	}

	/** Where `selector`'s element is, brought into sight. */
	async box(selector: string): Promise<{ x: number; y: number; width: number; height: number }> {
		await this.page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
		return this.evaluate(
			`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })()`,
		);
	}

	async click(selector: string, count = 1): Promise<void> {
		const { x, y, width, height } = await this.box(selector);
		await this.clickAt(x + width / 2, y + height / 2, count);
	}

	/** Opens `selector`'s menu with the right button. */
	async rightClick(selector: string): Promise<void> {
		const { x, y, width, height } = await this.box(selector);
		await this.mouse("mouseMoved", x + width / 2, y + height / 2);
		await this.mouse("mousePressed", x + width / 2, y + height / 2, 1, false, "right");
		await this.mouse("mouseReleased", x + width / 2, y + height / 2, 1, false, "right");
	}

	/** Selects `text`, the first there, with the mouse. */
	async select(text: string): Promise<void> {
		const [from, to] = await this.evaluate<[{ x: number; y: number }, { x: number; y: number }]>(`(() => {
			const walk = document.createTreeWalker(document.querySelector(".doc"), NodeFilter.SHOW_TEXT);
			for (let node = walk.nextNode(); node; node = walk.nextNode()) {
				const at = node.data.indexOf(${JSON.stringify(text)});
				if (at < 0) continue;
				node.parentElement.scrollIntoView({ block: "center" });
				const range = document.createRange();
				range.setStart(node, at); range.setEnd(node, at + ${text.length});
				const boxes = [...range.getClientRects()].filter((b) => b.width > 0);
				const a = boxes[0], b = boxes.at(-1);
				return [{ x: a.left + 0.5, y: a.top + a.height / 2 }, { x: b.right - 0.5, y: b.top + b.height / 2 }];
			}
			throw new Error("no such text: " + ${JSON.stringify(text)});
		})()`);
		await this.mouse("mouseMoved", from.x, from.y);
		await this.mouse("mousePressed", from.x, from.y);
		await this.mouse("mouseMoved", (from.x + to.x) / 2, to.y, 1, true);
		await this.mouse("mouseMoved", to.x, to.y, 1, true);
		await this.mouse("mouseReleased", to.x, to.y);
	}

	async close(): Promise<void> {
		await this.page.close(context);
	}
}

const CODES: Readonly<Record<string, readonly [string, number]>> = {
	Enter: ["Enter", 13],
	Backspace: ["Backspace", 8],
	Delete: ["Delete", 46],
	Tab: ["Tab", 9],
	Escape: ["Escape", 27],
	ArrowLeft: ["ArrowLeft", 37],
	ArrowUp: ["ArrowUp", 38],
	ArrowRight: ["ArrowRight", 39],
	ArrowDown: ["ArrowDown", 40],
	Home: ["Home", 36],
	End: ["End", 35],
};

/** What macOS does at a key the browser itself binds nothing to. */
const COMMANDS: Readonly<Record<string, string>> = { "Mod-a": "selectAll" };
