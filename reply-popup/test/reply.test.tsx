// Replying to selected words on page stand-ins: the plugin's page facet around the transcript plugin's own composer,
// beside an answer drawn as the transcript marks one. Its places and highlight need a browser.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, invalid, sessionOf } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/pi-roam/v1/testing/page";
import { AttachDrop, Composer, type ComposerHandle } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { ReplyMention } from "../contract.ts";
import replyWeb from "../web.tsx";

const pi = ids.workspace("pi");
const place = ids.workspace("s1");
const session = sessionOf(place);
const conversation = "1" as ConversationKey;
const WORDS = "check the tracking number";

let page: PageStandIns;
/** What the composer sent, and what went straight to the agent. */
let sent: (readonly SendPart[])[] = [];
let submitted: unknown[] = [];
let refusing = false;

const feed: StandIn = {
	session,
	serve: (host) =>
		host.serve(
			AgentConversation,
			() =>
				({
					view: () => constant(null),
					returned: () => constant([]),
					entries: async () => assert.fail("not asked"),
					image: async () => assert.fail("not asked"),
					submit: async (args: unknown) => {
						if (refusing) throw invalid("args", "no");
						submitted.push(args);
						return null as never;
					},
					withdraw: async () => assert.fail("not asked"),
					take: async () => assert.fail("not asked"),
					abort: async () => assert.fail("not asked"),
					compact: async () => assert.fail("not asked"),
					cancelCompaction: async () => assert.fail("not asked"),
				}) as never,
			{ admit: () => constant(allow({ granted: ["read", "send"] })) as never },
		),
} as StandIn;

const WHERE = { workspace: place, session, conversation };

function Page() {
	const composer = useRef<ComposerHandle>(null);
	return (
		<AttachDrop to={composer}>
			<p data-other="">someone's words</p>
			<article data-transcript-answer="final">
				<p data-words="">{WORDS}</p>
				<div data-transcript-answer-foot="">11:24 PM</div>
			</article>
			<Composer
				draft="d"
				ref={composer}
				send={async (parts) => {
					sent.push(parts);
				}}
				where={WHERE}
			/>
		</AttachDrop>
	);
}

beforeEach(async () => {
	sent = [];
	submitted = [];
	refusing = false;
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [{ workspace: place, kind: ids.kind("pi.sessions.session"), name: "Session" }],
			},
			serve: [feed],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "yren.reply-popup", facet: replyWeb }],
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

/** Selects from `from`'s start to `to`'s end, as a settled selection. */
function select(from: string, to = from): void {
	const range = document.createRange();
	range.setStart(document.querySelector(from)!.firstChild!, 0);
	const end = document.querySelector(to)!.firstChild!;
	range.setEnd(end, end.nodeValue!.length);
	document.getSelection()!.removeAllRanges();
	document.getSelection()!.addRange(range);
	document.dispatchEvent(new Event("selectionchange"));
}

async function open() {
	await page.screen.findByRole("textbox");
	select("[data-words]");
	await page.user.click(await page.screen.findByRole("button", { name: "Reply" }));
	return page.screen.findByRole("textbox", { name: "Reply to Pi" });
}

const chip = () => document.querySelector("[data-composer] [data-chip-kind=reply]");
const popup = () => document.querySelector("[data-reply-popup]");

it("adds the reply as a chip, edits it in place and sends it with the message", async () => {
	await page.user.type(await open(), "test{Enter}");
	await waitFor(() => assert.match(chip()?.textContent ?? "", /test/));
	assert.equal(popup(), null);

	await page.user.click(page.screen.getByRole("button", { name: "Edit reply: test" }));
	const field = await page.screen.findByRole("textbox", { name: "Reply to Pi" });
	assert.equal((field as HTMLTextAreaElement).value, "test");
	await page.user.type(field, " again");
	await page.user.click(page.screen.getByRole("button", { name: "Save changes" }));
	await waitFor(() => assert.match(chip()?.textContent ?? "", /test again/));
	assert.equal(document.querySelectorAll("[data-composer] [data-chip-kind=reply]").length, 1);

	await page.user.click(document.querySelector("[data-composer-send]")!);
	await waitFor(() => assert.equal(sent.length, 1));
	const part = sent[0]!.find((each) => typeof each !== "string");
	assert.deepEqual(part, {
		kind: "mention",
		type: ReplyMention.name,
		label: "test again",
		subject: { quote: WORDS, reply: "test again" },
	});
	assert.deepEqual(submitted, []);
	assert.deepEqual(page.errors, []);
});

it("takes the chip out with its ×", async () => {
	await page.user.type(await open(), "test{Enter}");
	await page.user.click(await page.screen.findByRole("button", { name: "Remove reply: test" }));
	await waitFor(() => assert.equal(chip(), null));
	assert.equal(popup(), null);
});

it("sends straight to the agent with ↑, and keeps the reply when refused", async () => {
	refusing = true;
	const field = await open();
	await page.user.type(field, "test");
	const send = page.screen.getByRole("button", { name: "Send reply" });
	await waitFor(() => assert.equal((send as HTMLButtonElement).disabled, false));
	await page.user.click(send);
	await waitFor(() => assert.ok(document.querySelector("[data-reply-popup] [data-error-line]")));
	assert.equal((field as HTMLTextAreaElement).value, "test");
	refusing = false;
	await page.user.click(send);
	await waitFor(() => assert.equal(submitted.length, 1));
	const { requestId, ...rest } = submitted[0] as { requestId: string };
	assert.ok(requestId);
	assert.deepEqual(rest, { parts: [`> ${WORDS}\n\ntest`], whenBusy: "steer", to: "agent" });
	await waitFor(() => assert.equal(popup(), null));
	assert.equal(chip(), null);
	assert.deepEqual(sent, []);
});

it("ends the words at the answer's own, and offers nothing elsewhere", async () => {
	await page.screen.findByRole("textbox");
	select("[data-other]");
	await new Promise((done) => setTimeout(done, 30));
	assert.equal(popup(), null);
	select("[data-words]", "[data-transcript-answer-foot]");
	await page.user.click(await page.screen.findByRole("button", { name: "Reply" }));
	assert.equal((await page.screen.findByRole("dialog")).firstElementChild?.textContent, WORDS);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(popup(), null));
});
