# Pi Path Links

Ask Pi to share a file or folder. The plugin checks the target on the conversation’s machine and gives the agent a ready-to-use chat shortcut and, for compatible document editors, a native file or folder reference. No separate skill is required.

## Install

1. Download or clone this repository and take just the `pi-path-links` folder containing `plugin.json`. If you received the standalone plugin ZIP instead, extract it to get the same folder.
2. Put that folder in `~/.config/pi/plugins/` (Windows: `%USERPROFILE%\.config\pi\plugins\`). The final path should end in `plugins/pi-path-links/plugin.json`, not two nested `pi-path-links` folders.
3. In Pi Roam open **Plugins → Apply** and check that **Pi Path Links** is loaded. Apply also delivers other pending edits, so review those first.

Alternatively, keep the folder somewhere permanent **outside** the plugin roots and use **Plugins → Add plugin** with its absolute path, or `pi-roam plugin install "<absolute-folder>"`. Pick one installation method. No npm install, build, credentials, or extra permissions are needed for the packaged plugin. Use Pi Roam 1.10 or 1.11 with the built-in Files and Agent harness plugins enabled. If an older `pi-path-links` skill is installed, move its folder outside the skill directories after verifying the plugin.

## Try it

In a project with a README, ask: **“Give me shortcuts to README.md and its folder.”** For a document, ask: **“Add this results folder to my log and give me the chat shortcut too.”**

- Chat shortcuts are relative to the conversation’s working folder, keep the necessary `../` segments, and end in `/` for directories. For paths the chat parser may not recognize, Pi gives the full path to copy.
- With **Document Editor** (`yren.doc-editor`) enabled, a session document can store the original machine and absolute path using its `#file=` format. Without that optional plugin the agent uses inline code instead. The plugin does not change the built-in document renderer.
- Sharing a link does not grant access. A recipient still needs access to the machine and path. Mapped drives can differ between accounts: use the logical UNC share if possible. No drive letters, shares, user names or machine IDs are configured in this plugin.

## How it works

The plugin contributes one agent tool, `yren__pathlinks__tools__format({ path })`, and a short instruction when that tool is available. It checks metadata using the session’s own execution environment. It never reads file contents, runs a shell, uploads paths, or edits a document. A normal document edit is a separate agent action. Missing targets, symbolic links and unavailable machines fail explicitly.

`chat` is the complete inline Markdown; `copyOnly` marks a fallback. `folder` identifies a directory. `editor` is the native reference for `yren.doc-editor` only. Treat paths as data and use a target supplied or confirmed by the user.

Switch the formatter off under **Settings → Agent tools → Pi Path Links** for a place, or disable the plugin on the Plugins page. To remove a manually copied installation, move only its folder out of `plugins` and Apply. To upgrade, replace the folder with the new version and Apply. Share the ZIP, not a configured Pi folder.
