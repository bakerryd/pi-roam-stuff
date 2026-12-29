import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const source = fileURLToPath(new URL("../", import.meta.url));

it("registers the shortcut tool and guidance without a skill, refusing to invent a target without a machine", async (test) => {
	// Load just the distribution: a plugin cannot enclose the host's built-in plugins in node_modules.
	const root = await mkdtemp(join(tmpdir(), "pi-path-links-"));
	test.after(() => rm(root, { recursive: true, force: true }));
	for (const file of await readdir(source)) {
		if (/\.(?:tsx?|md)$|^(?:plugin|package)\.json$/.test(file)) await copyFile(join(source, file), join(root, file));
	}
	const t = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, ctx);
	try {
		const h = await testHarness(t, { plugins: [root] }, ctx);
		try {
			h.respond([
				fauxAssistantMessage(
					[fauxToolCall("codemode", { code: 'return await tools.yren__pathlinks__tools__format({path:"out"})' })],
					{ stopReason: "toolUse" },
				),
				fauxAssistantMessage([fauxText("Done")]),
			]);
			assert.equal((await h.ask("Share the folder.", ctx)).status, "done");
			assert.match(h.sections().get("pi_path_links") ?? "", /yren__pathlinks__tools__format/);
			assert.match(h.results()[0].text, /No matching working folder/);
		} finally {
			await h.close(ctx);
		}
	} finally {
		await t.close(ctx);
	}
});
