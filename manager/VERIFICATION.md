# Manager 0.1.0 — verification on Pi Roam 1.10.0

Windows 10, PowerShell, bundled Node v26.15.1. Both the installed and the staged `@earendil-works/pi-roam` manifests reported `1.10.0`. The installed distribution was a read-only source of packages, public API contracts, documentation and the offline checker. There was no live install, Apply, live restart, publish or push.

## Commands and results

From the `manager/` source directory, set `$piInstall` to your local Pi Roam 1.10.0 installation directory:

```powershell
$piInstall = "<path to your Pi Roam 1.10.0 installation>"
$env:Path = "$piInstall\node\bin;" + $env:Path
npm.cmd run prepare:sdk -- "$piInstall\node_modules\@earendil-works\pi-roam"
```

Preparation succeeded. **Run only in a clean development copy without `node_modules`**; skip this step in the already-prepared workspace. `npm.cmd view @earendil-works/pi-roam@1.10.0 version --fetch-retries=0 --fetch-timeout=10000` returned 404. The helper checks the installed version, installs test tooling with scripts disabled in a temporary stage, copies the installed package tree into that stage and moves it to the plugin's ignored `node_modules`. It does not link to a checkout or substitute a newer SDK.

```powershell
npm.cmd run format
npm.cmd run check
node --import ./test/junctions.mjs "$piInstall\node_modules\@earendil-works\pi-roam\dist\pi-roam.js" plugin check .
npm.cmd test
npm.cmd run test:page
npm.cmd run test:tick
npm.cmd pack --ignore-scripts
```

| Check | Result | Coverage |
| --- | --- | --- |
| Format, check and direct installed checker | Passed | TypeScript, Biome with warnings treated as errors, `plugin check .` from both SDK locations: **no findings** |
| `npm.cmd test` | 14 passed | Server, real workers, faux models, ACLs, coalescing, reloads, persistence, incremental reads, startup sweeps and retry behavior |
| `npm.cmd run test:page` | 5 passed | Shipped Coding rail in jsdom, including a real project menu click from the root, first section, explicit enable, Open, viewer and review controls |
| `npm.cmd run test:tick` | 1 passed | One real one-minute managed wake in an already-running test server: opt in after startup, wait without triggering a review, retrieve the saved dated result |
| Local source pack | `yren-manager-0.1.0.tgz` | Source, tests, manifest and documentation; no `node_modules` or bundled Pi |

**20 passed, 0 failed, 0 skipped.** The checker emits Pi's Windows support notice (ERNDL-1059). Disposable servers omit the unrelated built-in `ssh` plugin on Windows. This account cannot create directory symlinks (`EPERM`); `test/junctions.mjs` falls back to directory junctions only for Pi's temporary test/checker directories in the invoking process. It does not alter Pi files or checker rules.

Pi's `testServer` used temporary homes and clean source copies. All people, projects, messages and documents were synthetic. Only disposable test servers were restarted. Schedule tests set the test process's local time zone temporarily; civil-day and retry boundaries use explicit dates. `pageStandIns` runs the shipped UI against stand-in contracts, not a live browser login. `testModelProvider` scripts and a temporary worker observer verify actual request data and tool boundaries, not a language model's ability to reason or follow instructions. No real provider, account, chat, production schedule, install or upgrade was exercised.

## Source and test map

All new files are under `manager/`. The original brief is unchanged.

- `plugin.json`, `plugin.ts`, `package.json`, `tsconfig.json`, `biome.json`, `.gitignore`, `CHANGELOG.md`, `README.md`, `VERIFICATION.md`: package, entry point, tooling, behavior, rollout and evidence.
- `contract.ts`, `server.ts`, `web.tsx`: public contracts, caller-specific admission, supported project menu and rail. `test/project.test.ts` exercises six concurrent owner/editor enables, viewer and outsider permissions, wrong scopes, two projects, renames, reload, loss of Read and namesakes. `test/sidebar.test.tsx` exercises the page.
- `store.ts`, `service.ts`, `access.ts`, `review.ts`: binding, schedule, transactional notebook, audience checks, extraction, lookup and citations. `test/visibility.test.ts` covers private/archived/excluded/foreign chats, narrower/wider/overridden and agent-thing grants, changed Manager audience, agent network, revocation, re-inclusion, rename and persistence. `test/review.test.ts` covers bounded paging, unchanged activity, partial failure, malformed data, screening and invalidation. `test/schedule.test.ts` and `test/tick.ts` cover startup, real wake, retries, pause, skipped dates, opt-in authority loss and recovery.
- `worker.ts`, `test/worker.test.ts`, `test/observer.ts`: memory before the first provider request, tool-result revalidation, normal namesake behavior, offered model and thinking, Markdown make/edit/open, HTML widget and canvas creation, denied external make and denied reads/writes to inherited and guest-visible documents.
- `test/fixture.ts`, `test/prepare-sdk.mjs`, `test/junctions.mjs`: isolated fixtures and development setup. The observer is a test-only facet loaded separately, never a runtime dependency.

## Why these boundaries

Paths below are relative to the installed `@earendil-works/pi-roam` package except for the two named siblings.

- `plugins/coding/pins.ts` declares a person's private mark/Selection. `plugins/coding/contract.web.ts` exports `CodingRailSections` and `CodingRailActions`; `plugins/coding/web.tsx` places Pinned at 10 and Places at 50. Manager contributes a contextual body section at 0, not a reorder of the stock tree.
- `plugins/sessions/contract.ts` defines `SessionWorkspace`, Make at Editor, defaults for omitted fields, `location: null` for scratch, and `EntriesQuery` with inclusive bounds. `dist/src/things/workspace.d.ts` gives `Workspace.makeWorkspace` only `kind`, `name` and `input`, no caller ID or idempotency key. It cannot share the plugin's own binding transaction.
- `dist/src/things/contract.server.d.ts` defines `RolePersons` at Pi (whole live role population, including owners, groups and thing-only grants) and `Gives`. `plugins/sessions/session-access.ts` projects access to each session's fixed agent thing. `docs/target-api.md` §§8, 9, 11 and 14 cover live children, roles, Read and `ShareList`. `plugins/agent-to-agent/{facts,rules}.ts` show that a live target without an effective agent network cannot be started with even by an Admin agent. The maker uses `Workspace.hideThing`, not a role grant.
- Sibling `@earendil-works/chord/docs/design.md` §§6 and 14 describe host-lifetime empty-parameter locals and cancellable `self.onLive` loops. `plugins/sessions/{facts,reporter,chat}.ts` distinguish the activity time from display-only people chat. `plugins/sessions/agent-conversation.ts` returns newest-last pages.
- `plugins/harness/contract.worker.ts` supplies `HarnessPlugins`. Sibling `@earendil-works/pi-durable/dist/harness/types.d.ts` documents nested `ToolTask` hooks and `GenerationHooks.beforeRequest` (messages for this request only); `beforeProviderRequest` is provider-specific raw payload. `plugins/sessions/agent-thing.ts` checks offered model choices. Manager leaves those choices to Pi.
- `docs/writing-plugins.md` §§2, 3, 8–10, `docs/testing.md` and `docs/target-api.md` §21 describe source packages, offline checks, harnesses, folder installation and rollout. See [operator steps](README.md#installation-and-rollout-operator-action-not-performed-by-this-build).
