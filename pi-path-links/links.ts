import { lastName, PLACED_PATH_PATTERN, pathParts, resolvedPath } from "@earendil-works/pi-roam/v1";

const placed = new RegExp(PLACED_PATH_PATTERN);

// Match the logical share, not the physical server behind a mapped/DFS folder.
function relative(cwd: string, path: string, folder: boolean): string | undefined {
	const from = pathParts(cwd);
	const to = pathParts(path);
	if (!from || !to || from.root !== to.root) return undefined;
	let n = 0;
	while (n < from.names.length && from.names[n] === to.names[n]) n++;
	const up = Array<string>(from.names.length - n).fill("..");
	const raw = [...up, ...to.names.slice(n)].join("/") || ".";
	const candidate = folder ? `${raw}/` : raw;
	// Pi's transcript accepts a conservative subset of code spans. Avoid a URL,
	// line suffix or prose being interpreted as a link to a different target.
	if (/^[~@]|^[A-Za-z][A-Za-z0-9+.-]*:|[\s"'`<>()[\]{}*?|$;\\]|(?:#L|:)\d+(?:[-:]L?\d+)?$/u.test(candidate))
		return undefined;
	if (
		!folder &&
		!/^(?:\.?[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.[\p{L}][\p{L}\p{N}]{0,9}|\.[\p{L}\p{N}_-][\p{L}\p{N}_.-]*)$/u.test(
			lastName(path),
		)
	)
		return undefined;
	return candidate.length <= 4096 && resolvedPath(cwd, candidate) === path ? candidate : undefined;
}

function code(value: string): string {
	const fence = "`".repeat(1 + Math.max(0, ...Array.from(value.matchAll(/`+/g), ([s]) => s.length)));
	const pad = /^[ `]|[ `]$/.test(value) ? " " : "";
	return fence + pad + value + pad + fence;
}

// Parentheses are legal in encodeURIComponent output but can close a Markdown link.
function component(value: string): string {
	return encodeURIComponent(value).replaceAll("(", "%28").replaceAll(")", "%29");
}

/** Build Markdown from a verified, absolute path. Never put the working folder or a machine ID into the package. */
export function links(cwd: string, path: string, folder: boolean, machine: string) {
	if (!placed.test(path) || path.length > 4096 || /[\r\n]/.test(path) || !path.isWellFormed())
		throw new Error("Expected an absolute, single-line path");
	if (!/^(?!\.\.?$)[^/\\?#%\s]{1,200}$/.test(machine)) throw new Error("Invalid machine identifier");
	const short = relative(cwd, path, folder);
	const label = (lastName(path) || path).replace(/[\\[\]`*_<>~&]/g, "\\$&");
	const text = folder && !label.endsWith("/") ? `${label}/` : label;
	return {
		chat: code(short ?? path),
		copyOnly: short === undefined,
		folder,
		editor: `[${text}](#file=${component(machine)}/${component(path)})`,
	};
}
