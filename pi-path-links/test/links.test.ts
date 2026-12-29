import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { links } from "../links.ts";
import { formatTool } from "../worker.ts";

it("keeps the shared prefix with spaces out of a relative UNC shortcut", () => {
	const base = String.raw`\\host\team\Active Data\user\area\project`;
	const path = String.raw`\\host\team\Active Data\other\results\panel-01`;
	assert.deepEqual(links(base, path, true, "device-a"), {
		chat: "`../../../other/results/panel-01/`",
		copyOnly: false,
		folder: true,
		editor: `[panel-01/](#file=device-a/${encodeURIComponent(path)})`,
	});
});

it("distinguishes a file from its containing folder on Windows and POSIX", () => {
	const win = links("C:\\work", "C:\\work\\out\\data.csv", false, "win");
	assert.equal(win.chat, "`out/data.csv`");
	assert.equal(win.editor, "[data.csv](#file=win/C%3A%5Cwork%5Cout%5Cdata.csv)");
	assert.equal(links("/home/user/project", "/home/user/other", true, "linux").chat, "`../other/`");
	assert.equal(links("/project", "/project", true, "linux").chat, "`./`");
	assert.equal(links("/root/a", "/root/a/log.md", false, "linux").chat, "`log.md`");
});

it("uses copyable text for other drives, unsafe chat syntax, and extensionless files", () => {
	for (const target of [
		"D:\\run\\log.md",
		"C:\\work\\New Folder\\note.txt",
		"C:\\work\\README",
		"C:\\work\\[archive].md",
	]) {
		const item = links("C:\\work", target, false, "device-a");
		assert.equal(item.copyOnly, true);
		assert.equal(item.chat, `\`${target}\``);
	}
	const odd = links("/tmp", "/tmp/one`two.txt", false, "a");
	assert.equal(odd.chat, "``/tmp/one`two.txt``");
});

it("escapes the short label and keeps all special characters out of the editor link structure", () => {
	const target = "/资料/s p/#100%[a](v2).md";
	const { editor } = links("/资料", target, false, "device-a");
	assert.equal(
		editor,
		"[#100%\\[a\\](v2).md](#file=device-a/%2F%E8%B5%84%E6%96%99%2Fs%20p%2F%23100%25%5Ba%5D%28v2%29.md)",
	);
	assert.equal(decodeURIComponent(editor.split("device-a/")[1].slice(0, -1)), target);
	assert.throws(() => links("/tmp", "/tmp/../no", false, "device-a"));
	assert.throws(() => links("/tmp", "/tmp/f\nname", false, "device-a"));
	assert.throws(() => links("/tmp", "/tmp/f", false, "../other"));
});

it("uses session metadata and refuses missing targets and stale locations", async () => {
	const location = { machine: "device-b", folder: "/active" };
	const tool = formatTool(async () => location as never);
	const env = {
		cwd: location.folder,
		fileInfo: async (path: string) =>
			path === "out"
				? { ok: true, value: { path: "/active/out", kind: "directory" } }
				: { ok: false, error: { code: "not_found" } },
	};
	const invoke = (path: string) => tool.execute({ path }, { env } as never, context);
	assert.deepEqual((await invoke("out")).structuredOutput, links("/active", "/active/out", true, "device-b"));
	await assert.rejects(() => invoke("missing"), /not_found/);
	await assert.rejects(() => invoke("http://localhost:8799/"), /filesystem path/);
	env.cwd = "/different";
	await assert.rejects(() => invoke("out"), /working folder/);
});
