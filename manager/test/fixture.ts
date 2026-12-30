import { copyFile, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	uuidv7,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";

export type Call = Ctx<PiRoamPrincipal>;

// Midday in this test's own Node process, regardless of when CI runs. Real clock and workers.
export function localNoon(test: TestContext) {
	const saved = process.env.TZ;
	const offset = new Date().getUTCHours() - 12;
	process.env.TZ = offset ? `Etc/GMT${offset > 0 ? "+" : ""}${offset}` : "UTC";
	test.after(() => {
		if (saved === undefined) delete process.env.TZ;
		else process.env.TZ = saved;
	});
}

// Load exactly the standalone folder distribution. The SDK under node_modules contains built-in plugins;
// testServer correctly rejects one plugin nested inside another.
export async function distribution(test: TestContext) {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const folder = await mkdtemp(join(tmpdir(), "yren-manager-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	for (const file of await readdir(root, { withFileTypes: true })) {
		if (file.isFile() && /\.(tsx?|json|md|css)$/.test(file.name))
			await copyFile(join(root, file.name), join(folder, file.name));
	}
	return folder;
}

export async function requestObserver(test: TestContext) {
	const folder = await mkdtemp(join(tmpdir(), "zz-manager-observer-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	await writeFile(
		join(folder, "plugin.json"),
		JSON.stringify({
			name: "zz.manager-observer",
			title: "Request test",
			version: "0.1.0",
			description: "Synthetic request assertions.",
			requires: ["pi.harness", "yren.manager"],
		}),
	);
	await copyFile(new URL("observer.ts", import.meta.url), join(folder, "worker.ts"));
	return folder;
}

export async function syntheticServer(test: TestContext, ...extra: string[]) {
	return testServer(
		{
			plugins: [await distribution(test), TEST_MODEL_PROVIDER, ...extra],
			// The shipped pi.ssh.access fails activation on Windows (ERNDL-1059); Manager has no SSH dependency.
			leaveOut: process.platform === "win32" ? ["ssh"] : [],
		},
		BACKGROUND_CONTEXT,
	);
}

export async function projectIn(caller: Call, folder: string, name: string, model?: ModelChoice) {
	const pi = await caller.get(Workspace, { workspace: PI_WORKSPACE });
	const input = { folder, ...(model ? { model } : {}) };
	const made = await pi.makeWorkspace!({ kind: Project.name, name, input }, caller);
	return made.workspace;
}

export async function sessionIn(ctx: Call, project: WorkspaceId, name: string, shared = true) {
	const place = await ctx.get(Workspace, { workspace: project });
	const made = await place.makeWorkspace!(
		{ kind: SessionWorkspace.name, name, input: { shared, location: null } },
		ctx,
	);
	return sessionOf(made.workspace);
}

// A message to people commits an ordinary chat entry and never invokes a model.
export async function say(ctx: Call, session: SessionId, text: string) {
	const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
	await feed.submit!({ parts: [text], to: "people", requestId: uuidv7(), whenBusy: "steer" }, ctx);
	feed.release();
}
