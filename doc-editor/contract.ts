// The plugin's one server object: pictures on other web sites, read by the server for a person who asked to see one.
// The page itself may load nothing from other sites, and this way the site learns neither the reader's address nor
// their cookies.

import { bytes, method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { docEditorPlugin } from "./plugin.ts";

/** The largest picture read from another site, in bytes. */
export const REMOTE_PICTURE_MAX = 20 * 1024 * 1024;

export const RemotePictures = docEditorPlugin.remote("remote-pictures", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** The picture at `url` (`http:` or `https:`, on a public address), its bytes and its type. */
		read: method(
			obj({ url: str({ min: 1, max: 8_000 }) }),
			obj({ type: str(), bytes: bytes({ max: REMOTE_PICTURE_MAX }) }),
		),
	},
});
