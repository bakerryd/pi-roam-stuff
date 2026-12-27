# Runs the page tests (or `drive`) in a real browser, on a copy of the plugin laid out as Pi installs one: its own
# packages in its node_modules, Pi Roam and what tests need beside it.
# CHROMIUM_BIN names the browser; left out, Playwright's or Chrome.
set -e
root=$(cd "$(dirname "$0")/.." && pwd -P)
copy=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$copy"' EXIT INT TERM
mkdir "$copy/doc-editor"
cd "$root"
(cd "$root" && tar --exclude ./node_modules --exclude ./.git -cf - .) | tar -xf - -C "$copy/doc-editor"
cp "$copy/doc-editor/package.json" "$copy/package.json"
cp -cR "$root/node_modules" "$copy/node_modules" 2>/dev/null || cp -R "$root/node_modules" "$copy/node_modules"
node -e '
const { packages } = JSON.parse(require("fs").readFileSync("package-lock.json", "utf8"));
for (const [path, { dev, peer, devOptional }] of Object.entries(packages)) if (path !== "" && !dev && !peer && !devOptional) console.log(path);
' | while read -r path; do
	mkdir -p "$copy/doc-editor/$(dirname "$path")"
	cp -cR "$root/$path" "$copy/doc-editor/$path" 2>/dev/null || cp -R "$root/$path" "$copy/doc-editor/$path"
done
if [ -z "$CHROMIUM_BIN" ]; then
	for found in "$HOME"/Library/Caches/ms-playwright/chromium-*/chrome-mac*/*.app/Contents/MacOS/* "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux*/chrome; do
		[ -x "$found" ] && CHROMIUM_BIN=$found
	done
fi
export CHROMIUM_BIN PI_ROAM_BROWSER_TESTS=1 DOC_EDITOR_ROOT="$copy/doc-editor"
cd "$copy/doc-editor"
if [ "$1" = drive ]; then
	node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register test/page/drive.ts
else
	node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=180000 "${1:-test/page/*.test.ts}"
fi
