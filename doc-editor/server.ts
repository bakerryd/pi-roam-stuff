// The plugin on the server: pictures on other web sites, for the signed-in person who asked to see one.

import { allow, constant, defineFacet, deny, invalid } from "@earendil-works/pi-roam/v1";
import { REMOTE_PICTURE_MAX, RemotePictures } from "./contract.ts";
import { messages } from "./messages.ts";
import { readPicture } from "./remote-picture.ts";

const TIME_MAX_MS = 20_000;

/** The caller gone, or too long. */
const stopAt = (gone: AbortSignal | undefined) =>
	AbortSignal.any([...(gone === undefined ? [] : [gone]), AbortSignal.timeout(TIME_MAX_MS)]);

const NOT_PERSON = deny("doc-editor: only a person looks at pictures");

export default defineFacet((host) => {
	host.serve(
		RemotePictures,
		() => ({
			read: async ({ url }, ctx) => {
				try {
					return await readPicture(url, REMOTE_PICTURE_MAX, stopAt(ctx.abortSignal));
				} catch {
					// Why goes to no one: it would tell of the server's network.
					throw invalid("args", "doc-editor: no picture there", { message: messages.message("pictureMissing") });
				}
			},
		}),
		{ admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : NOT_PERSON) },
	);
});
