// A page to try things on by hand: `sh test/browser.sh drive` starts one and runs what is posted to its port as the
// body of an async function of `s` (a `Stand`), answering what it returns.

import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Stand } from "./stand.ts";

const stand = await Stand.start(
	process.env.DOC === undefined ? "# Hello\n\nSome words.\n" : readFileSync(process.env.DOC, "utf8"),
	{ colorScheme: process.env.LIGHT === undefined ? "dark" : "light" },
);
createServer(async (request, response) => {
	let body = "";
	for await (const chunk of request) body += chunk;
	try {
		const run = new Function("s", `return (async () => {${body}\n})()`);
		response.end(
			`${JSON.stringify(await run(stand), null, 1) ?? ""}\n${stand.page.browser.errors
				.splice(0)
				.map((error) => `ERROR ${error}\n`)
				.join("")}`,
		);
	} catch (error) {
		response.end(`THREW ${error instanceof Error ? error.stack : String(error)}\n`);
	}
}).listen(Number(process.env.PORT ?? 4599), "127.0.0.1", () => console.log("ready"));
