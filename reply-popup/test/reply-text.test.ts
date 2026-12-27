// What the agent reads of a reply, and its chip's label.
import assert from "node:assert/strict";
import { it } from "node:test";
import { expansionOf, labelOf, messageOf } from "../reply-text.ts";

const subject = { quote: "one\n\ntwo", reply: "why?" };

it("quotes every line, and puts the reply where a cut leaves it", () => {
	assert.equal(messageOf(subject), "> one\n>\n> two\n\nwhy?");
	assert.ok(expansionOf(subject).indexOf("why?") < expansionOf(subject).indexOf("> one"));
});

it("labels a chip with the reply on one short line", () => {
	assert.equal(labelOf("a\n  b"), "a b");
	assert.equal(labelOf("x".repeat(500)).length, 120);
});
