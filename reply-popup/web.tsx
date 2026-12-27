// The plugin on the page: Reply beside selected words (a part of every composer), and the reply's mention type with
// its chip. It has no source, so `@` never suggests it.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon } from "@earendil-works/pi-roam/v1/web";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ReplyMention } from "./contract.ts";
import { messages } from "./messages.ts";
import { replyPlugin } from "./plugin.ts";
import { ReplyChip, ReplyLook } from "./reply-chip.tsx";
import { ReplySelection } from "./reply-selection.tsx";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "controls", part: replyPlugin.id("selection"), component: ReplySelection });
	mentionType(self, ReplyMention, {
		title: messages.message("replies"),
		icon: ChatBubbleIcon,
		chip: ReplyChip,
		look: { shows: () => true, component: ReplyLook },
		describe: () => messages.message("replyMention"),
	});
	self.contribute(Translations, messages.translations);
});
