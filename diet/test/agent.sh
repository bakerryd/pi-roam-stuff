# Runs agent.test.ts on a copy of the plugin whose node_modules stands beside it, not in it.
set -e
root=$(cd "$(dirname "$0")/.." && pwd -P)
copy=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$copy"' EXIT
mkdir "$copy/diet"
(cd "$root" && tar --exclude ./node_modules --exclude ./.git -cf - .) | tar -xf - -C "$copy/diet"
mv "$copy/diet/package.json" "$copy/package.json"
cp "$copy/package.json" "$copy/diet/package.json"
cp -cR "$root/node_modules" "$copy/node_modules" 2>/dev/null || cp -R "$root/node_modules" "$copy/node_modules"
cd "$copy/diet"
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 test/agent.test.ts
