// The maker of the plugin's names: each is `yren.doc-editor.<short>`. A module of its own that imports nothing of the
// plugin's.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const docEditorPlugin = plugin("yren.doc-editor");
