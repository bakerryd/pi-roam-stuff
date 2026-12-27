// A document's pictures and videos. One added from the person's device is uploaded as a file attached to a message is
// (`Files.attach`: into the place's uploads folder on the machine), and the Markdown names it by its full path there,
// so an agent reads the same file. A picture by path shows through `Files`, as the reader; one on a web site only once
// the reader asks for it (`remote-pictures.ts`), as loading it tells that site who opened the document.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { type PlainAccess, useAction, useHeld, useHeldEach, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { RemotePictures } from "../contract.ts";
import { isVideo } from "../markdown/text.ts";

/** What a picture's address names. */
export type Source =
	| { readonly kind: "inline"; readonly url: string }
	| { readonly kind: "file"; readonly path: string }
	| { readonly kind: "web"; readonly url: string; readonly host: string }
	| { readonly kind: "unknown" };

export function sourceOf(src: string): Source {
	if (/^data:(image|video)\//i.test(src)) return { kind: "inline", url: src };
	if (/^https?:\/\//i.test(src)) {
		const host = URL.canParse(src) ? new URL(src).host : "";
		return host === "" ? { kind: "unknown" } : { kind: "web", url: src, host };
	}
	const path = src.startsWith("file://") ? decodeURIComponent(src.slice("file://".length)) : src;
	if (/^(\/|[A-Za-z]:[\\/])/.test(path)) return { kind: "file", path };
	return { kind: "unknown" };
}

type FilesOf = PlainAccess<typeof Files>;

/** What the document's pictures are read and added through. */
export type Media = {
	/** The machines' files the reader has here, the one uploads go to first. */
	readonly files: readonly FilesOf[];
	/** Whether the machines are known: until then, a missing picture is only not there yet. */
	readonly ready: boolean;
	/** Pictures on other sites, read by the server. */
	readonly web: PlainAccess<typeof RemotePictures> | undefined;
};

const MediaContext = createContext<Media>({ files: [], ready: false, web: undefined });

export const useMedia = () => useContext(MediaContext);

const NO_READ = [] as const;

/** Gives what it holds the files of `workspace`'s machines. */
export function MediaProvider({
	workspace,
	children,
}: {
	readonly workspace: WorkspaceId;
	readonly children: ReactNode;
}) {
	const machines = useMachines(workspace);
	const own = useThings(workspace, { kind: ThisDevice });
	const here = own.kind === "ready" ? own.rows[0]?.thing : undefined;
	const params = useMemo(() => {
		if (machines.kind !== "ready") return [];
		// Pi's own machine first: a document without another place keeps its pictures there.
		const ids: MachineId[] = machines.rows.map(({ machine }) => machine);
		const first = ids.filter((machine) => String(machine) === String(here));
		return [...first, ...ids.filter((machine) => !first.includes(machine))].map((machine) => ({
			workspace,
			machine,
		}));
	}, [machines, here, workspace]);
	const holds = useHeldEach(Files, params, NO_READ);
	const remote = useHeld(RemotePictures, {}, NO_READ);
	const web = remote.kind === "ready" ? remote.held.plain : undefined;
	const media = useMemo(
		() => ({
			files: holds.flatMap((hold) => (hold.kind === "ready" ? [hold.held.plain] : [])),
			ready: machines.kind !== "loading" && holds.every(({ kind }) => kind !== "loading"),
			web,
		}),
		[holds, machines, web],
	);
	return <MediaContext value={media}>{children}</MediaContext>;
}

/** How a picture's or a video's bytes stand. */
export type Loaded =
	| { readonly kind: "loading" }
	/** On a web site, not asked for yet: `load` asks. */
	| { readonly kind: "elsewhere"; readonly host: string; readonly load: () => void }
	| { readonly kind: "shown"; readonly url: string }
	| { readonly kind: "missing" };

const LOADING: Loaded = { kind: "loading" };
const MISSING: Loaded = { kind: "missing" };

/** The web pictures the reader asked for since the page loaded: asked once each, wherever they show. */
const asked = new Set<string>();

/** What `src` shows, loaded as its reader. */
export function useLoaded(src: string): Loaded {
	const { files, ready, web } = useMedia();
	const { overlap } = useAction();
	const [loaded, setLoaded] = useState<Loaded>(LOADING);
	const [wanted, setWanted] = useState(() => asked.has(src));
	useEffect(() => {
		const source = sourceOf(src);
		let gone = false;
		let release: (() => void) | undefined;
		const show = (now: Loaded) => {
			if (!gone) setLoaded(now);
		};
		if (source.kind === "inline") show({ kind: "shown", url: source.url });
		else if (source.kind === "unknown") show(MISSING);
		else if (source.kind === "web" && !wanted) {
			const load = () => {
				asked.add(src);
				setWanted(true);
			};
			show({ kind: "elsewhere", host: source.host, load });
		} else if (source.kind === "web") {
			show(LOADING);
			if (web === undefined) return;
			void overlap((ctx) => web.read({ url: source.url }, ctx)).then((read) => {
				if (read.kind !== "done" || gone) return show(MISSING);
				const { type, bytes } = read.value;
				const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
				release = () => URL.revokeObjectURL(url);
				show({ kind: "shown", url });
			});
		} else if (files.length === 0) show(ready ? MISSING : LOADING);
		else {
			show(LOADING);
			void overlap(async (ctx) => {
				for (const each of files) {
					// A machine without that file says so: the next one may have it.
					const url = await each.download({ path: source.path, lasts: isVideo(src) ? "day" : "once" }, ctx).then(
						(answer) => answer.url,
						() => undefined,
					);
					if (url === undefined) continue;
					// A video plays from its address, a stretch at a time; a picture is fetched whole.
					if (isVideo(src)) return { url, blob: undefined };
					const response = await fetch(url, { signal: ctx.abortSignal });
					if (response.ok) return { url: undefined, blob: typed(await response.blob(), source.path) };
				}
				return undefined;
			}).then((read) => {
				if (read.kind !== "done" || read.value === undefined || gone) return show(MISSING);
				if (read.value.url !== undefined) return show({ kind: "shown", url: read.value.url });
				const url = URL.createObjectURL(read.value.blob);
				release = () => URL.revokeObjectURL(url);
				show({ kind: "shown", url });
			});
		}
		return () => {
			gone = true;
			release?.();
		};
	}, [src, files, ready, web, wanted, overlap]);
	return loaded;
}

/** An SVG shows only as one: a download is typed by its name where the machine doesn't say. */
function typed(blob: Blob, path: string): Blob {
	return /\.svg$/i.test(path) && blob.type !== "image/svg+xml" ? new Blob([blob], { type: "image/svg+xml" }) : blob;
}

/** Whether `file` is a picture or a video a document shows. */
export const isMedia = (file: File) => /^(image|video)\//.test(file.type);

/** Uploads `file` through `files`; answers its full path on the machine, `undefined` when it didn't land. */
export async function upload(
	files: FilesOf,
	file: File,
	ctx: Parameters<FilesOf["attach"]>[1],
): Promise<string | undefined> {
	const { url, path } = await files.attach({ name: file.name === "" ? "picture.png" : file.name }, ctx);
	const answer = await fetch(url, { method: "PUT", body: file, signal: ctx.abortSignal });
	return answer.ok ? path : undefined;
}
