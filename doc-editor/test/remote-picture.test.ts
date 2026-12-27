// Pictures on other sites: which addresses the server goes to.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "node:test";
import { isPublic, readPicture } from "../remote-picture.ts";

it("tells public addresses from the network's own", () => {
	for (const address of ["8.8.8.8", "1.1.1.1", "142.250.80.46", "2607:f8b0:4005:80a::200e"])
		assert.ok(isPublic(address), address);
	for (const address of [
		"127.0.0.1",
		"10.1.2.3",
		"172.20.0.1",
		"192.168.1.1",
		"169.254.169.254",
		"100.100.0.1",
		"0.0.0.0",
		"224.0.0.1",
		"255.255.255.255",
		"::1",
		"::",
		"fe80::1",
		"fd00::1",
		"::ffff:10.0.0.1",
		"2002:0a00:0001::1",
		"nonsense",
	])
		assert.ok(!isPublic(address), address);
});

it("reaches nothing on the server's own network, by address or by name", async () => {
	let asked = 0;
	const server = createServer((_request, response) => {
		asked++;
		response.setHeader("content-type", "image/png").end("x");
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	const signal = AbortSignal.timeout(5_000);
	for (const url of [
		`http://127.0.0.1:${port}/a.png`,
		`http://localhost:${port}/a.png`,
		`http://2130706433:${port}/`,
		"file:///etc/passwd",
	])
		await assert.rejects(readPicture(url, 1_000, signal), url);
	assert.equal(asked, 0);
	server.close();
});
