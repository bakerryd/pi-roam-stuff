// Pi 1.10's checker and testServer use temporary directory symlinks even on Windows.
// Use a directory junction there if Developer Mode is off. No change to Pi or to the tests' checks.
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { relative, resolve, sep } from "node:path";

if (process.platform === "win32") {
	const symlink = fs.symlink;
	const tmp = await fs.realpath(tmpdir());
	fs.symlink = async (target, path, type) => {
		try {
			return await symlink(target, path, type);
		} catch (error) {
			if (type !== "dir" || error.code !== "EPERM") throw error;
			const root = relative(tmp, await fs.realpath(resolve(path, ".."))).split(sep)[0];
			if (!/^pi-roam-(?:repository|test|tested)-/.test(root)) throw error;
			return symlink(target, path, "junction");
		}
	};
	syncBuiltinESMExports();
}
