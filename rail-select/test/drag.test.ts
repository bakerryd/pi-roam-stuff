// Dragging rows in the real sidebar: a real server and Chromium (PI_ROAM_BROWSER_TESTS=1, CHROMIUM_BIN).
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
	SHOTS,
	targetPath,
} from "@earendil-works/pi-roam/v1/testing";

const options = { skip: BROWSER_SKIP };
let page: OpenedPage | undefined;
let folder: FolderPath;
let pi: WorkspaceId;
let alpha: WorkspaceId;
let beta: WorkspaceId;
let loose: WorkspaceId;

const row = (id: WorkspaceId) => `[data-coding-places] a[data-coding-row="${id}"]`;
const item = (id: WorkspaceId) => `[data-coding-places] [data-coding-item="${id}"]`;
const inside = (id: WorkspaceId, parent: WorkspaceId) =>
	`!!document.querySelector('${item(parent)} [data-coding-row="${id}"]')`;

beforeEach(async () => {
	if (BROWSER_SKIP) return;
	folder = ids.folder(await mkdtemp(join(tmpdir(), "rail-select-")));
	// A copy without `node_modules`: there Pi Roam's own plugins would lie inside this one, which the server refuses.
	const plugin = join(folder, "rail-select");
	for (const file of ["plugin.json", "package.json", "plugin.ts", "web.tsx", "drag.tsx", "marks.ts"])
		await cp(join(import.meta.dirname, "..", file), join(plugin, file));
	page = await openPage({ plugins: [plugin], as: owner, viewport: DESKTOP }, context);
	const by = { kind: "person", person: page.as.person } as const;
	await page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		pi = await things.pi({}, ctx);
		const project = async (name: string) =>
			(await makeWorkspace(things, Project, { workspace: pi, name, input: { folder }, by }, ctx)).workspace;
		alpha = await project("Alpha");
		beta = await project("Beta");
		loose = (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Loose", input: {}, by }, ctx))
			.workspace;
	}, context);
	await page.open(targetPath([pi, loose], { kind: "workspace", workspace: loose }, { kind: "app", app: CodingApp }));
	await page.browser.wait(`!!document.querySelector('${row(loose)}') && !!document.querySelector('${row(beta)}')`);
});

afterEach(async () => {
	await page?.close(context);
	page = undefined;
	if (folder) await rm(folder, { recursive: true, force: true });
});

async function dragTo(source: WorkspaceId, target: string, shot?: string) {
	const { browser } = page!;
	const box = await browser.box(target);
	await browser.drag(row(source), box.x + box.width / 2, box.y + box.height / 2, async () => {
		if (shot) await browser.screenshot(join(SHOTS, `${shot}.png`));
	});
}

it("moves a session into a folded project and out again", options, async () => {
	const { browser } = page!;
	await dragTo(loose, row(alpha), "rail-drag-over");
	// The session shown: its project opens with it.
	await browser.wait(inside(loose, alpha));
	// The empty sidebar below the list.
	await browser.drag(row(loose), 100, 600);
	await browser.wait(`!!document.querySelector('${row(loose)}') && !${inside(loose, alpha)}`);
	assert.deepEqual(browser.errors, []);
});

it("asks before a move that takes someone's access", options, async () => {
	const { browser, server } = page!;
	await person(server, { name: "Ann", in: [alpha] }, context);
	await dragTo(loose, row(alpha));
	await browser.wait(inside(loose, alpha));
	await browser.drag(row(loose), 100, 600);
	await browser.wait(`document.body.innerText.includes("Will lose access: Ann")`);
	assert.equal(await browser.evaluate(inside(loose, alpha)), true, "nothing moves before the answer");
	await browser.screenshot(join(SHOTS, "rail-drag-question.png"));
	await browser.evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent === "Move").click()`);
	await browser.wait(`!!document.querySelector('${row(loose)}') && !${inside(loose, alpha)}`);
	await browser.wait(`!document.body.innerText.includes("Will lose access")`);
	assert.deepEqual(browser.errors, []);
});

it("moves a project into another, and leaves a row dropped where it is", options, async () => {
	const { browser } = page!;
	const address = await browser.evaluate("location.href");
	await browser.drag(row(loose), 100, 600);
	const own = await browser.box(row(alpha));
	await browser.drag(row(alpha), own.x + own.width / 2 + 80, own.y + own.height / 2);
	assert.equal(await browser.evaluate(`!!document.querySelector('${row(alpha)}')`), true);
	await dragTo(alpha, row(beta));
	const fold = `[data-coding-fold="${beta}"]`;
	await browser.wait(`!document.querySelector('${row(alpha)}') || ${inside(alpha, beta)}`);
	if (await browser.evaluate(`document.querySelector('${fold}').ariaExpanded === "false"`)) await browser.click(fold);
	await browser.wait(inside(alpha, beta));
	assert.equal(await browser.evaluate("location.href"), address, "a drag opens nothing");
	assert.deepEqual(browser.errors, []);
});

const archive = "[data-coding-archive-fold]";
const archived = (id: WorkspaceId) => `!!document.querySelector('[data-coding-archived-row="${id}"]')`;

it("archives the session shown, dropped on the folded Archive, and leaves its page", options, async () => {
	const { browser } = page!;
	await dragTo(loose, archive, "rail-drag-archive");
	await browser.wait(`!document.querySelector('${row(loose)}')`);
	await browser.wait(`!location.href.includes("${loose}")`);
	await browser.click(archive);
	await browser.wait(archived(loose));
	assert.deepEqual(browser.errors, []);
});

it("archives a project with the session shown in it, dropped on the open Archive", options, async () => {
	const { browser } = page!;
	await dragTo(loose, row(alpha));
	await browser.wait(inside(loose, alpha));
	await browser.click(archive);
	await browser.wait("!!document.querySelector('[data-coding-archive-note]')");
	await dragTo(alpha, "[data-coding-archive-note]");
	await browser.wait(archived(alpha));
	await browser.wait(`!document.querySelector('${row(alpha)}') && !location.href.includes("${loose}")`);
	assert.deepEqual(browser.errors, []);
});
