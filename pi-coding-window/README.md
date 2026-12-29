# Pi Coding Window

**Chat +** appears at the top of New Session and Coding's project/folder start page, without requiring a first message. On desktop the normal pane bar can share the account row. On small screens Coding draws its own phone strip.

Opening or cancelling **+** creates nothing. Choosing a registered view (e.g. Files) starts a session at the selected place and folder and opens that view, without submitting a prompt. Until there's a session, there are no session-owned things to list. A regular first send still hands its message and pending files to the transcript. Embedded start composers keep their host's layout and callback.

## Manage

This is a local, web-only Pi Roam plugin. Keep the entire `pi-coding-window` folder under the Pi's user plugin root (`pi-roam paths`), outside the versioned installation. It requires no post-update patch or background task. Enable or disable **Pi Coding Window** in Plugins (ID: `idp.pi-coding-window`). Turning it off restores the built-in composer. Use `pi-roam apply` after source edits.

## Compatibility

Developed against Pi Roam 1.10.0. The public `StartComposer` token has no built-in fallback, so this plugin replaces it. The start workflow, Where controls and associated styles are local adaptations of that release's Coding UI. The editor, drop zone, layout, phone strip, pickers and session APIs come from the installed app's public contracts. Do not enable a second replacement of `StartComposer`.

Upgrades do not replace this directory. Check for changes to the v1 contracts, Coding's `~side/<part>` route, start-page `data-coding-*` layout markers, or the upstream start workflow after a major upgrade. No private sidebar state is written: changing Where updates the actual destination, but the sidebar highlight may follow the page until navigation and manually folded projects can stay folded.

## Quick checks after updating

- Open New Session and click a project separately. Compare the tab bar with an existing chat. Check the account and text field remain clickable with a wide and a narrow window.
- Open **+** then dismiss it: no new session. Change Where or the folder and select Files: one new session at that destination, no message sent.
- Check that a normal first send still opens Chat. Verify an embedded composer has no duplicate tab bar.
