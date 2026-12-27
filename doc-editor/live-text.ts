// A document's live text on the page, as its view follows it.

import type { CollabText } from "@earendil-works/pi-roam/v1/web";

/** The document's text, open (`useCollabText`'s answer once it is). */
export type OpenText = Extract<CollabText, { readonly kind: "open" }>;
