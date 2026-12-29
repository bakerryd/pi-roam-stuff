# Document editor

Documents edited as they read. A heading looks like a heading while you type it, a table is a table, a checklist has
boxes: never `### heading`. What is kept is still the Markdown text agents read and write, with their tools for
documents unchanged.

It draws the built-in Document kind (`pi.markdown-documents.document`) in place of the built-in view, so every document
there already opens in it. Turn the plugin off, and the built-in view is back; nothing of a document changes.

## What it does

- **A notebook's page**, in iA-Writer's colours, light and dark. Each block is a cell with a bracket at the text's right;
  each heading has a bracket around all that stands under it, each list item one around its deeper items. Click a bracket
  to select it. Double-click a heading's, or click the box after its words, to collapse its section or expand it again;
  the sections inside stay as they were. What is collapsed is so in your view alone, while the document is open: the
  Markdown stays as it is, and going to a place in there expands it.
- **Modes** (top right): Editing; Suggesting, where your edits become suggestions to accept or reject; Viewing, which
  hides suggestions and comments.
- **Select words** for their style, bold, italic, underline and more, code, text colour, highlight, lists, alignment, a
  link, a reaction or a comment. Comments wait beside their words until you send them together to the session's agent.
- **The bar at the foot** puts in a table, a picture or video, lists (bulleted, numbered, checklist, toggle), a quote, a
  code block, a divider, a table of contents, a formula, a dropdown, a date or a footnote. Its last button has the word
  count, the fonts, all sections to collapse or expand, and the Markdown to see, copy or download.
- **Tables**: the handle over a column and the one beside a row add, align and delete; Tab goes on, and past the last
  cell adds a row.
- **Right-click a document's tab** to rename it, if you may; its name is selected to type over. Enter saves, Escape leaves
  it as it was.
- **The grip beside a block** drags it, or lists what it can turn into.
- **Typing Markdown** formats as you go: `# `, `- `, `1. `, `[] `, `> `, ` ``` `, `**bold**`, `` `code` ``, `$x$`, `---`.
  Pasted Markdown and pasted web pages become blocks.
- Code is coloured, Mermaid diagrams and TeX formulas are drawn until you edit them. A picture on another web site
  loads only when you ask; the server reads it, so the site sees neither your address nor your cookies.
- Everyone's edits and carets are live, agents' too. Others' edits around yours leave
  your caret and your undo history alone.

| Keys | |
| --- | --- |
| ⌥⌘1 to ⌥⌘4, ⌥⌘0 | Title, headings, body |
| ⌃⇧1 to ⌃⇧6 (Ctrl+Shift, on a Mac too) | A heading of that level, `#` to `######` |
| ⌘B ⌘I ⌘U ⌘E ⇧⌘X ⇧⌘H | Bold, italic, underline, code, strikethrough, highlight |
| ⇧⌘8 ⇧⌘7 ⇧⌘9 | Bulleted, numbered, checklist |
| ⌘K, ⌥⌘M | Link, comment (with words selected) |
| ⇧⌘E | Expand all sections |
| ⌥↑ ⌥↓ | Move the block |
| ⌘↩ | Tick the task; leave the code block |

## The Markdown

GitHub's Markdown, with what it has no signs for written so any reader still shows something sensible. Agents may write
all of it.

| What | Written |
| --- | --- |
| Suggested addition, removal | `{++added++}`, `{--removed--}` (CriticMarkup) |
| Date | `[Dec 25, 2026](#date=2026-12-25)` |
| Dropdown | `[In progress](#select "To do \| In progress \| Done")` |
| Toggle | `<details><summary>Title</summary>` … `</details>` |
| Text colour, highlight | `<span style="color: #d44c47">`, `<mark>`, `<mark style="background-color: …">` |
| Underline, super- and subscript | `<u>`, `<sup>`, `<sub>` |
| Alignment | `<div align="center">` around the block |
| Table of contents | `[TOC]` |
| Picture with a width; video | `![words\|400](path)`; the same with a video's address |
| Formula | `$x$`, `$$` on lines of its own |
| Footnote | `[^1]` and `[^1]: …` |
| Subtitle | the line right under `# Title`, no empty line between them |

Only what you change is written anew: a `*` bullet, a padded table or an odd escape elsewhere stays as it was. HTML the
editor has no look for is kept, and shown as source.

## Working on it

`npm run check` and `npm test`; `npm run test:browser` runs the page tests in Chromium (`sh test/browser.sh <file>` one of
them), `sh test/browser.sh drive` opens a page to drive by hand (`test/page/drive.ts`). `ROUNDS=4000 npm test` looks
longer for a document that reads otherwise than it was written.

- `markdown/`: a document and its Markdown, both ways, without loss.
- `editor/`: the editor over the live text (ProseMirror), its commands and keys; `cells.ts` and `folding.ts`, the
  notebook's cells and groups and which sections are collapsed.
- `ui/`: what stands around the page, and the looks of code, pictures, dates; `brackets.tsx`, the brackets at the text's
  right, drawn as `bracket-geometry.ts` says. The page's colours and sizes (`doc.module.css`) are iA-Writer's.
- `ui/document-tab.tsx`: the tab, for Rename…. It takes the place of Pi's own (`PaneTab`) in every pane layout and is drawn
  the same, as a replacement can't show the one it replaces: follow changes of Pi's `plugins/layout/tab-bar.tsx`.
- `server.ts`: pictures on other web sites.

Pi reports in the page's console that the document kind is drawn twice: this plugin and the built-in one both register
it, and the first by name wins.
