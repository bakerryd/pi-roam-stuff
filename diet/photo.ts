// A meal's photo for the diary: shrunk on the machine it lies on, so the diary holds a small copy that stays when the
// upload goes.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";

export type SmallPhoto =
	| { readonly kind: "jpeg"; readonly base64: string }
	| { readonly kind: "problem"; readonly why: string };

/** The most bytes of picture the diary takes (its base64 fits the contract's `Photo`). */
const MAX = 1_000_000;
const LONG_EDGE = 900;

/** The photo at `path` as a small JPEG, or why there is none: a meal is logged either way. */
export async function smallPhoto(env: ExecutionEnv | undefined, path: string, context: Context): Promise<SmallPhoto> {
	const problem = (why: string) => ({ kind: "problem", why }) as const;
	if (env === undefined) return problem("no machine to read the photo on");
	const temp = await env.createTempFile({ prefix: "diet-", suffix: ".jpg" }, context);
	if (!temp.ok) return problem("no temporary file for the photo");
	try {
		// macOS's own converter; it also reads HEIC. An argument list: the path is never a shell's.
		const command = ["sips", "-s", "format", "jpeg", "-s", "formatOptions", "70", "-Z", String(LONG_EDGE)];
		const ran = await env.exec([...command, path, "--out", temp.value], { timeout: 30 }, context);
		if (!ran.ok || ran.value.exitCode !== 0) return problem("the photo could not be converted");
		const read = await env.readBinaryFile(temp.value, context);
		if (!read.ok) return problem("the photo could not be read");
		if (read.value.length === 0 || read.value.length > MAX)
			return problem("the photo could not be made small enough");
		return { kind: "jpeg", base64: Buffer.from(read.value).toString("base64") };
	} finally {
		await env.remove(temp.value, { force: true }, context);
	}
}
