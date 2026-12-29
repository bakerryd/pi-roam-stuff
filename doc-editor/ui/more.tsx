// More about the document, at the end of the foot's bar: its words and characters (the selected ones while some are),
// the fonts it shows in, its sections folded or opened all at once, and its Markdown: shown, copied, downloaded as the
// `.md` it is.

import { useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { Command, EditorState } from "prosemirror-state";
import { type ReactNode, useMemo, useState } from "react";
import { foldAll, unfoldAll } from "../editor/folding.ts";
import { messages } from "../messages.ts";
import styles from "./doc.module.css";
import { sameFields, useEditor, useEditorValue } from "./editor-state.ts";
import {
	CheckIcon,
	ChevronRightIcon,
	CollapseIcon,
	CopyIcon,
	DownloadIcon,
	ExpandIcon,
	FontsIcon,
	type Icon,
	LeftIcon,
	MarkdownIcon,
	MoreIcon,
} from "./icons.tsx";
import { ALL, type Fonts, FontsSlot } from "./preferences.ts";
import { keepFocus, keysText, ToolPanel } from "./tools.tsx";

export type MoreProps = {
	/** The document's name, for the file it downloads as. */
	readonly name: string;
	/** Shows the Markdown itself in place of the document. */
	readonly onSource: () => void;
};

const FONTS = ["serif", "sans", "mono"] as const;

export function MorePanel({ name, onSource }: MoreProps) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const [fonts, setFonts] = usePageSlot(FontsSlot, ALL);
	return (
		<ToolPanel align="end" editor={editor} icon={MoreIcon} label={t("more")} name="more">
			{(close) => <Pages close={close} fonts={fonts} name={name} onFonts={setFonts} onSource={onSource} />}
		</ToolPanel>
	);
}

/** The panel's two pages: about the document, and its fonts. Opened anew, it starts at the first. */
function Pages({
	name,
	fonts,
	onFonts,
	onSource,
	close,
}: MoreProps & { readonly fonts: Fonts; readonly onFonts: (fonts: Fonts) => void; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const [page, setPage] = useState<"start" | "fonts">("start");
	const [copied, setCopied] = useState(false);
	if (page === "fonts")
		return (
			<div className={styles.more}>
				<Row icon={LeftIcon} label={t("fontStyles")} name="fonts-back" onPress={() => setPage("start")} />
				{(["headings", "body"] as const).map((part) => (
					<div className={styles.fontGroup} key={part}>
						<span className={styles.label}>{t(part === "headings" ? "fontHeadings" : "fontBody")}</span>
						{FONTS.map((font) => (
							<Row
								end={fonts[part] === font ? <CheckIcon /> : null}
								key={font}
								label={<span data-font={font}>{t(font)}</span>}
								name={`${part}-${font}`}
								onPress={() => onFonts({ ...fonts, [part]: font })}
							/>
						))}
					</div>
				))}
			</div>
		);
	return (
		<div className={styles.more}>
			<Counts />
			<span className={styles.rule} />
			<Row
				end={
					<>
						<span className={styles.muted}>{`${t(fonts.headings)}, ${t(fonts.body)}`}</span>
						<ChevronRightIcon />
					</>
				}
				icon={FontsIcon}
				label={t("fontStyles")}
				name="fonts"
				onPress={() => setPage("fonts")}
			/>
			<Folds close={close} />
			<span className={styles.rule} />
			<Row
				icon={MarkdownIcon}
				label={t("showMarkdown")}
				name="source"
				onPress={() => {
					close();
					onSource();
				}}
			/>
			<Row
				icon={copied ? CheckIcon : CopyIcon}
				label={t(copied ? "copied" : "copyMarkdown")}
				name="copy"
				onPress={() => void navigator.clipboard.writeText(editor.binding.text).then(() => setCopied(true))}
			/>
			<Row
				icon={DownloadIcon}
				label={t("download")}
				name="download"
				onPress={() => {
					download(`${fileName(name)}.md`, editor.binding.text);
					close();
				}}
			/>
		</div>
	);
}

const foldsNow = (state: EditorState) => ({ open: foldAll(state), folded: unfoldAll(state) });

/** What folds every section away under its heading, and what opens them all: each while there is something to do. */
function Folds({ close }: { readonly close: () => void }) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const { open, folded } = useEditorValue(editor, foldsNow, sameFields);
	const run = (command: Command) => () => {
		command(editor.state, editor.view.dispatch);
		close();
	};
	// No key reaches a text that isn't edited.
	const keyed = editor.mode !== "viewing";
	return (
		<>
			{open ? <Row icon={CollapseIcon} label={t("collapseAll")} name="collapse-all" onPress={run(foldAll)} /> : null}
			{folded ? (
				<Row
					end={keyed ? <span className={styles.muted}>{keysText("Shift-Mod-E")}</span> : undefined}
					icon={ExpandIcon}
					label={t("expandAll")}
					name="expand-all"
					onPress={run(unfoldAll)}
				/>
			) : null}
		</>
	);
}

function Row({
	icon: Shown,
	label,
	end,
	name,
	onPress,
}: {
	readonly icon?: Icon;
	readonly label: ReactNode;
	readonly end?: ReactNode;
	readonly name: string;
	readonly onPress: () => void;
}) {
	return (
		<button className={styles.moreRow} data-doc-more={name} onClick={onPress} onMouseDown={keepFocus} type="button">
			{Shown === undefined ? null : <Shown />}
			<span className={styles.itemText}>{label}</span>
			{end}
		</button>
	);
}

/** The document's or the selected words, counted as a reader would: by the language's own word breaks. */
function Counts() {
	const { t, locale } = useMessages(messages);
	const editor = useEditor();
	const { text, selected } = useEditorValue(editor, textNow, sameFields);
	const { words, characters } = useMemo(() => counted(text), [text]);
	const number = new Intl.NumberFormat(locale);
	const of = selected ? ` ${t("selected")}` : "";
	return (
		<>
			<span
				className={styles.count}
				data-doc-words={words}
			>{`${t("words", words, number.format(words))}${of}`}</span>
			<span
				className={styles.count}
				data-doc-characters={characters}
			>{`${t("characters", characters, number.format(characters))}${of}`}</span>
		</>
	);
}

function textNow({ doc, selection }: EditorState): { readonly text: string; readonly selected: boolean } {
	const { from, to, empty } = selection;
	const leaf = (node: typeof doc) =>
		node.isInline ? ` ${node.type.name === "hard_break" ? "" : node.textContent}` : "";
	return empty
		? { text: doc.textBetween(0, doc.content.size, "\n", leaf), selected: false }
		: { text: doc.textBetween(from, to, "\n", leaf), selected: true };
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** `text`'s words and characters: a Chinese or Japanese text has no spaces to count them by. */
export function counted(text: string): { readonly words: number; readonly characters: number } {
	let words = 0;
	if (/[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/.test(text))
		for (const { isWordLike } of segmenter.segment(text)) words += isWordLike === true ? 1 : 0;
	else words = text.match(/[\p{L}\p{N}][^\s]*/gu)?.length ?? 0;
	const characters = [...text.replaceAll("\n", "")].length;
	return { words, characters };
}

/** `name` as a file's: without what file systems refuse. */
function fileName(name: string): string {
	const clean = [...name].map((char) => (/[\\/:*?"<>|]/.test(char) || char < " " ? " " : char)).join("");
	return clean.replace(/\s+/g, " ").trim().slice(0, 120) || "document";
}

function download(name: string, text: string): void {
	const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
