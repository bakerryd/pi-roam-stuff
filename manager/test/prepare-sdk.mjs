// For releases unavailable on npm. Run through npm in a fresh plugin checkout.
// Snapshot the installed distribution's packages, not its executable, settings or data.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const manifest = (folder) => JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
const { "@earendil-works/pi-roam": version, ...tools } = manifest(".").devDependencies;
const modules = resolve(process.argv[2], "../..");
const sdk = manifest(join(modules, "@earendil-works", "pi-roam"));
if (sdk.name !== "@earendil-works/pi-roam" || sdk.version !== version) throw Error(`Expected Pi Roam ${version}`);
if (existsSync("node_modules")) throw Error("Use a fresh checkout with no node_modules.");

const stage = mkdtempSync(".sdk-");
try {
	writeFileSync(join(stage, "package.json"), JSON.stringify({ private: true, devDependencies: tools }));
	execFileSync(
		process.execPath,
		[process.env.npm_execpath, "install", "--ignore-scripts", "--no-fund", "--no-audit"],
		{
			cwd: stage,
			stdio: "inherit",
		},
	);
	const dest = join(stage, "node_modules");
	cpSync(modules, dest, {
		recursive: true,
		filter: (source) => source !== join(modules, ".bin") && source !== join(modules, ".package-lock.json"),
	});
	renameSync(dest, "node_modules");
	console.log(`Staged ${sdk.name} ${sdk.version} for testing on ${process.version}`);
} finally {
	rmSync(stage, { recursive: true, force: true });
}
