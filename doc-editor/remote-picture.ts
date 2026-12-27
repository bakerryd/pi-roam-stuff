// One picture read from another web site, by the server. Only public addresses: an address in a document (which anyone
// who edits it, an agent included, wrote) must not reach into the server's own network. The check is made where the
// connection is, on the very address connected to, at each redirect again.

import { type LookupAddress, lookup } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

const REDIRECTS_MAX = 5;

const inside = new BlockList();
for (const [net, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 3],
] as const)
	inside.addSubnet(net, prefix, "ipv4");
// Every public IPv6 address is in 2000::/3; of those, the ranges that carry an IPv4 address in them are left out.
const outside = new BlockList();
outside.addSubnet("2000::", 3, "ipv6");
for (const [net, prefix] of [
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16],
] as const)
	inside.addSubnet(net, prefix, "ipv6");

/** Whether `address` is one of the public internet's. */
export function isPublic(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return !inside.check(address, "ipv4");
	return family === 6 && outside.check(address, "ipv6") && !inside.check(address, "ipv6");
}

const publicLookup: LookupFunction = (host, options, answer) => {
	lookup(host, { ...options, all: true }, (error, found) => {
		if (error !== null) return answer(error, "", 0);
		const addresses = (found as LookupAddress[]).filter(({ address }) => isPublic(address));
		const first = addresses[0];
		if (first === undefined) return answer(new Error("not a public address"), "", 0);
		if (options.all === true) answer(null, addresses);
		else answer(null, first.address, first.family);
	});
};

/** The picture at `url`, at most `max` bytes; fails where there is none. */
export async function readPicture(
	url: string,
	max: number,
	signal: AbortSignal,
): Promise<{ readonly type: string; readonly bytes: Uint8Array }> {
	let address = new URL(url);
	for (let hop = 0; hop <= REDIRECTS_MAX; hop++) {
		const response = await get(address, signal);
		const { statusCode = 0, headers } = response;
		if (statusCode >= 300 && statusCode < 400 && headers.location !== undefined) {
			response.destroy();
			address = new URL(headers.location, address);
			continue;
		}
		const type = (headers["content-type"] ?? "").split(";", 1)[0]!.trim().toLowerCase();
		if (statusCode !== 200 || !type.startsWith("image/")) {
			response.destroy();
			throw new Error("no picture there");
		}
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const chunk of response as AsyncIterable<Buffer>) {
			size += chunk.length;
			if (size > max) throw new Error("too large a picture");
			chunks.push(chunk);
		}
		return { type, bytes: new Uint8Array(Buffer.concat(chunks)) };
	}
	throw new Error("too many redirects");
}

function get(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("not a web address");
	const host = url.hostname.replace(/^\[|\]$/g, "");
	if (isIP(host) !== 0 && !isPublic(host)) throw new Error("not a public address");
	const { promise, resolve, reject } = Promise.withResolvers<IncomingMessage>();
	const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
		url,
		{
			lookup: publicLookup,
			signal,
			headers: {
				accept: "image/*",
				"accept-encoding": "identity",
				"user-agent": "Mozilla/5.0 (compatible; Pi Roam)",
			},
		},
		resolve,
	);
	request.on("error", reject);
	request.end();
	return promise;
}
