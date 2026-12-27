// The looks of the document's own blocks and chips: code with its language and colours, diagrams and formulas drawn
// while nobody edits them, pictures and videos, the table of contents, dates and dropdowns.

import { Diagram, Formula } from "@earendil-works/elanor-markdown/react";
import { Input } from "@earendil-works/elanor-react";
import { Popover, useCodeColors, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import {
	type KeyboardEvent,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { Look } from "../editor/doc-editor.ts";
import type { NodeProps } from "../editor/node-view.ts";
import { schema } from "../markdown/schema.ts";
import { messages } from "../messages.ts";
import { dayOf, isoOf, monthDays, useDateLabel } from "./dates.ts";
import styles from "./doc.module.css";
import { useEditor, useEditorValue } from "./editor-state.ts";
import {
	CheckIcon,
	ChevronDownIcon,
	CloseIcon,
	CopyIcon,
	ImageIcon,
	LeftIcon,
	PlusIcon,
	RightIcon,
	VideoIcon,
} from "./icons.tsx";
import { headingsOf } from "./link.tsx";
import { useLoaded } from "./media.tsx";
import { keepFocus } from "./tools.tsx";

const { nodes: N } = schema;

/** Changes the attributes of the node at `getPos()`. */
function setAttrs({ view, getPos }: NodeProps, attrs: Record<string, unknown>): void {
	const pos = getPos();
	const node = pos === undefined ? null : view.state.doc.nodeAt(pos);
	if (node === null || pos === undefined) return;
	const { tr } = view.state;
	if (node.isInline)
		tr.replaceWith(pos, pos + node.nodeSize, node.type.create({ ...node.attrs, ...attrs }, null, node.marks));
	else tr.setNodeMarkup(pos, null, { ...node.attrs, ...attrs });
	view.dispatch(tr);
}

/** Whether the selection is in the block, so its source shows. */
function useInside({ view, getPos }: NodeProps): boolean {
	const editor = useEditor();
	const select = useMemo(
		() => (state: EditorState) => {
			const pos = getPos();
			if (pos === undefined || editor.mode === "viewing") return false;
			const node = view.state.doc.nodeAt(pos);
			const { from, to } = state.selection;
			return (
				node !== null && from >= pos && to <= pos + node.nodeSize && !(state.selection instanceof NodeSelection)
			);
		},
		[editor, view, getPos],
	);
	return useEditorValue(editor, select);
}

/** Says on the block's element whether its source shows. */
function useEditingMark(look: { readonly current: HTMLElement | null }, editing: boolean): void {
	useLayoutEffect(() => {
		const block = look.current?.closest<HTMLElement>(".doc-code, .doc-formula");
		if (block !== null && block !== undefined) block.toggleAttribute("data-editing", editing);
	});
}

/** Puts the caret at the start of the block's source. */
function enter({ view, getPos }: NodeProps): void {
	const pos = getPos();
	if (pos === undefined || !view.editable) return;
	view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + 1))));
	view.focus();
}

const LANGUAGES =
	"bash c cpp css diff go html java javascript json kotlin latex lua markdown mermaid php python ruby rust sql swift toml tsx typescript xml yaml".split(
		" ",
	);

function CodeLook(props: NodeProps) {
	const { t } = useMessages(messages);
	const { node, getPos } = props;
	const editor = useEditor();
	const bar = useRef<HTMLDivElement>(null);
	const code = node.textContent;
	const info = String(node.attrs.info);
	const language = info.trim().split(/\s/, 1)[0]!.toLowerCase();
	const diagram = language === "mermaid" && code.trim() !== "";
	const inside = useInside(props);
	useEditingMark(bar, inside);
	const lines = useMemo(() => ({ from: 0, to: Math.min(2_000, code.split("\n").length) }), [code]);
	const colours = useCodeColors(code, language === "" || diagram ? undefined : language, lines);
	useEffect(() => {
		let at = 0;
		const coloured = colours.lines.flatMap((tokens) => {
			const line = tokens.flatMap(({ content, color }) => {
				const from = at;
				at += content.length;
				return color === undefined || content.trim() === "" ? [] : [{ from, to: at, style: `color: ${color}` }];
			});
			at += 1;
			return line;
		});
		editor.painter.paint(getPos, code, coloured);
	}, [colours, code, editor, getPos]);
	const [copied, setCopied] = useState(false);
	return (
		<div ref={bar}>
			<div className={styles.codeBar} data-doc-control="">
				<LanguagePicker language={language} onPick={(next) => setAttrs(props, { info: next })} />
				<button
					aria-label={t("copyCode")}
					className={styles.codeTool}
					onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))}
					onMouseDown={keepFocus}
					onMouseLeave={() => setCopied(false)}
					title={t(copied ? "copied" : "copyCode")}
					type="button"
				>
					{copied ? <CheckIcon /> : <CopyIcon />}
				</button>
			</div>
			{diagram ? (
				// biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the source is in the document's own text, where the keys reach it.
				<div className={styles.drawn} data-doc-control="" onClick={() => enter(props)}>
					<Diagram label={t("diagram")} source={code} />
				</div>
			) : null}
		</div>
	);
}

function LanguagePicker({
	language,
	onPick,
}: {
	readonly language: string;
	readonly onPick: (language: string) => void;
}) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const popup = usePopup();
	const [words, setWords] = useState("");
	const { mode } = editor;
	if (mode === "viewing") return <span className={styles.codeLanguage}>{language}</span>;
	const typed = words.trim().toLowerCase();
	const shown = LANGUAGES.filter((name) => name.includes(typed));
	const pick = (name: string) => {
		onPick(name);
		popup.onOpenChange(false);
		setWords("");
	};
	const key = (event: KeyboardEvent) => {
		if (event.key !== "Enter") return;
		event.preventDefault();
		pick(shown.find((name) => name === typed) ?? shown.find((name) => name.startsWith(typed)) ?? typed);
	};
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger aria-label={t("language")} className={styles.codeTool} data-doc-tool="language">
				{language === "" ? t("plainText") : language}
				<ChevronDownIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" className={styles.over} sideOffset={4}>
					<Popover.Popup
						aria-label={t("language")}
						className={styles.panel}
						data-doc-panel="language"
						finalFocus={() => {
							editor.view.focus();
							return false;
						}}
					>
						<div className={styles.languages}>
							<Input
								aria-label={t("language")}
								onKeyDown={key}
								onValueChange={(value: string) => setWords(value)}
								placeholder={t("language")}
								value={words}
							/>
							<div className={styles.languageList}>
								{typed === "" ? (
									<PickRow label={t("plainText")} on={language === ""} onPick={() => pick("")} />
								) : null}
								{shown.map((name) => (
									<PickRow key={name} label={name} on={name === language} onPick={() => pick(name)} />
								))}
							</div>
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function PickRow({
	label,
	on,
	onPick,
}: {
	readonly label: ReactNode;
	readonly on: boolean;
	readonly onPick: () => void;
}) {
	return (
		<button aria-pressed={on} className={styles.moreRow} onClick={onPick} type="button">
			<span className={styles.itemText}>{label}</span>
			{on ? <CheckIcon /> : null}
		</button>
	);
}

/** A formula on lines of its own: drawn, its TeX above it while the caret is in it. */
function FormulaLook(props: NodeProps) {
	const { t } = useMessages(messages);
	const drawn = useRef<HTMLButtonElement>(null);
	const inside = useInside(props);
	const tex = props.node.textContent;
	useEditingMark(drawn, inside || tex.trim() === "");
	return (
		<button
			aria-label={t("formulaEdit")}
			className={styles.drawnFormula}
			data-doc-control=""
			onClick={() => enter(props)}
			onMouseDown={keepFocus}
			ref={drawn}
			type="button"
		>
			{tex.trim() === "" ? (
				<span className={styles.muted}>{t("formulaHint")}</span>
			) : (
				<Formula layout="display" tex={tex} />
			)}
		</button>
	);
}

/** A formula in a line: drawn, and a field for its TeX under it once it is pressed. */
function InlineFormulaLook(props: NodeProps) {
	const { t } = useMessages(messages);
	const { node, view } = props;
	const popup = usePopup();
	const [tex, setTex] = useState(String(node.attrs.tex));
	const drawn = (
		<Formula
			layout={node.attrs.markup === "$$" || node.attrs.markup === "\\[" ? "display" : "inline"}
			tex={String(node.attrs.tex)}
		/>
	);
	if (!view.editable) return drawn;
	const keep = () => {
		if (tex.trim() !== "" && tex !== node.attrs.tex) setAttrs(props, { tex: tex.trim() });
	};
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				className={styles.plainTrigger}
				data-doc-control=""
				onClick={() => setTex(String(node.attrs.tex))}
			>
				{drawn}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner className={styles.over} sideOffset={6}>
					<Popover.Popup aria-label={t("formulaEdit")} className={styles.panel} data-doc-panel="formula">
						<div className={styles.formRow}>
							<Input
								aria-label={t("formulaEdit")}
								onBlur={keep}
								onKeyDown={(event: KeyboardEvent) => {
									if (event.key !== "Enter") return;
									event.preventDefault();
									keep();
									popup.onOpenChange(false);
								}}
								onValueChange={(value: string) => setTex(value)}
								value={tex}
							/>
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The widths a picture takes with a press, in CSS pixels; `null` is its own. */
const SIZES = [
	{ name: "sizeSmall", width: 240 },
	{ name: "sizeMedium", width: 440 },
	{ name: "sizeFull", width: null },
] as const;

/** A picture or a video, with its size and its description while it is chosen. */
function MediaLook(props: NodeProps) {
	const { t } = useMessages(messages);
	const { node, selected, view } = props;
	const { src, alt, width } = node.attrs as { src: string; alt: string; width: number | null };
	const video = node.type === N.video;
	const loaded = useLoaded(src);
	const [dragged, setDragged] = useState<number>();
	const frame = useRef<HTMLSpanElement>(null);
	const inline = node.isInline;
	const now = dragged ?? width;
	const resize = (event: ReactPointerEvent<HTMLElement>) => {
		event.preventDefault();
		event.stopPropagation();
		const handle = event.currentTarget;
		const start = event.clientX;
		const from = frame.current!.offsetWidth;
		const most = view.dom.clientWidth;
		handle.setPointerCapture(event.pointerId);
		let last = from;
		const move = (moved: PointerEvent) => {
			last = Math.round(Math.max(64, Math.min(most, from + moved.clientX - start)));
			setDragged(last);
		};
		const end = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", end);
			handle.removeEventListener("pointercancel", end);
			setDragged(undefined);
			if (last !== from) setAttrs(props, { width: last });
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", end);
		handle.addEventListener("pointercancel", end);
	};
	const editing = selected && view.editable;
	return (
		<span className={styles.media} data-inline={inline ? "" : undefined}>
			<span className={styles.mediaFrame} ref={frame} style={now === null ? undefined : { width: `${now}px` }}>
				{loaded.kind === "shown" ? (
					video ? (
						// biome-ignore lint/a11y/useMediaCaption: a file on a machine has no captions to give.
						<video
							aria-label={alt}
							controls
							data-doc-control=""
							playsInline
							preload="metadata"
							src={loaded.url}
						/>
					) : (
						<img alt={alt} draggable={false} src={loaded.url} title={node.attrs.title || undefined} />
					)
				) : (
					<span className={styles.mediaMissing}>
						{video ? <VideoIcon /> : <ImageIcon />}
						<span className={styles.itemText}>
							<span>{alt || src.split(/[\\/]/).at(-1)}</span>
							{loaded.kind === "elsewhere" ? (
								<span className={styles.itemLine}>{t("pictureElsewhere", loaded.host)}</span>
							) : null}
							{loaded.kind === "missing" ? (
								<span className={styles.itemLine}>{t(video ? "videoMissing" : "pictureMissing")}</span>
							) : null}
						</span>
						{loaded.kind === "elsewhere" ? (
							<button className={styles.showPicture} data-doc-control="" onClick={loaded.load} type="button">
								{t("pictureShow")}
							</button>
						) : null}
					</span>
				)}
				{editing && loaded.kind === "shown" ? (
					<span className={styles.resize} data-doc-control="" onPointerDown={resize} />
				) : null}
			</span>
			{editing ? (
				<MediaTools props={props} video={video} />
			) : !inline && alt !== "" && loaded.kind === "shown" ? (
				<span className={styles.caption}>{alt}</span>
			) : null}
		</span>
	);
}

function MediaTools({ props, video }: { readonly props: NodeProps; readonly video: boolean }) {
	const { t } = useMessages(messages);
	const { alt, width } = props.node.attrs as { alt: string; width: number | null };
	const [words, setWords] = useState(alt);
	const keep = () => {
		if (words !== alt) setAttrs(props, { alt: words });
	};
	return (
		<span className={styles.mediaTools} data-doc-control="">
			<input
				aria-label={t(video ? "videoAlt" : "pictureAlt")}
				className={styles.mediaAlt}
				onBlur={keep}
				onChange={(event) => setWords(event.target.value)}
				onKeyDown={(event) => {
					if (event.key !== "Enter") return;
					event.preventDefault();
					keep();
					props.view.focus();
				}}
				placeholder={t(video ? "videoAlt" : "pictureAlt")}
				value={words}
			/>
			{SIZES.map((size) => (
				<button
					aria-pressed={width === size.width}
					className={styles.mediaSize}
					key={size.name}
					onClick={() => setAttrs(props, { width: size.width })}
					onMouseDown={keepFocus}
					type="button"
				>
					{t(size.name)}
				</button>
			))}
		</span>
	);
}

type Headings = ReturnType<typeof headingsOf>;
const sameHeadings = (a: Headings, b: Headings) =>
	a.length === b.length &&
	a.every((one, index) => one.pos === b[index]!.pos && one.text === b[index]!.text && one.level === b[index]!.level);

/** The document's headings, each a link to it. */
function ContentsLook(_props: NodeProps) {
	const { t } = useMessages(messages);
	const editor = useEditor();
	const headings = useEditorValue(editor, headingsOf, sameHeadings);
	const least = Math.min(...headings.map(({ level }) => level));
	if (headings.length === 0) return <span className={styles.muted}>{t("noHeadings")}</span>;
	return (
		<span className={styles.contentsList} data-doc-control="">
			{headings.map(({ pos, level, text }, index) => (
				<button
					className={styles.contentsItem}
					data-level={level - least}
					// biome-ignore lint/suspicious/noArrayIndexKey: a heading is the one at its place; keyed by it, typing before it redraws nothing.
					key={index}
					onClick={() => editor.goTo(pos)}
					onMouseDown={keepFocus}
					type="button"
				>
					{text}
				</button>
			))}
		</span>
	);
}

/** A date, with a month to pick another from. */
function DateLook(props: NodeProps) {
	const { t } = useMessages(messages);
	const { node, view } = props;
	const popup = usePopup();
	const label = useDateLabel();
	if (!view.editable) return <span className={styles.docChip}>{node.attrs.label}</span>;
	const pick = (iso: string) => {
		setAttrs(props, { iso, label: label(iso) });
		popup.onOpenChange(false);
		view.focus();
	};
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger className={styles.docChip} data-doc-control="">
				{node.attrs.label}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner className={styles.over} sideOffset={6}>
					<Popover.Popup aria-label={t("date")} className={styles.panel} data-doc-panel="date">
						<Month iso={String(node.attrs.iso)} onPick={pick} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function Month({ iso, onPick }: { readonly iso: string; readonly onPick: (iso: string) => void }) {
	const { t, locale } = useMessages(messages);
	const [shown, setShown] = useState(() => {
		const day = dayOf(iso);
		return { year: day.getFullYear(), month: day.getMonth() };
	});
	const days = monthDays(shown.year, shown.month);
	const today = isoOf(new Date());
	const move = (by: number) => {
		const next = new Date(shown.year, shown.month + by, 1);
		setShown({ year: next.getFullYear(), month: next.getMonth() });
	};
	const weekday = new Intl.DateTimeFormat(locale, { weekday: "narrow" });
	return (
		<div className={styles.month}>
			<div className={styles.monthHead}>
				<button aria-label={t("previousMonth")} className={styles.codeTool} onClick={() => move(-1)} type="button">
					<LeftIcon />
				</button>
				<span>
					{new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
						new Date(shown.year, shown.month, 1),
					)}
				</span>
				<button aria-label={t("nextMonth")} className={styles.codeTool} onClick={() => move(1)} type="button">
					<RightIcon />
				</button>
			</div>
			<div className={styles.days}>
				{days.slice(0, 7).map((day) => (
					<span className={styles.weekday} key={day.getDay()}>
						{weekday.format(day)}
					</span>
				))}
				{days.map((day) => {
					const value = isoOf(day);
					return (
						<button
							aria-current={value === today ? "date" : undefined}
							aria-pressed={value === iso}
							className={styles.day}
							data-outside={day.getMonth() === shown.month ? undefined : ""}
							key={value}
							onClick={() => onPick(value)}
							type="button"
						>
							{day.getDate()}
						</button>
					);
				})}
			</div>
			<button className={styles.moreRow} onClick={() => onPick(today)} type="button">
				<span className={styles.itemText}>{t("today")}</span>
			</button>
		</div>
	);
}

/** One of a few words: pick another, or change what there is to pick from. */
function DropdownLook(props: NodeProps) {
	const { t } = useMessages(messages);
	const { node, view } = props;
	const { value, options } = node.attrs as { value: string; options: readonly string[] };
	const popup = usePopup();
	const [words, setWords] = useState("");
	const place = Math.max(0, options.indexOf(value));
	const chip = (
		<>
			{value}
			<ChevronDownIcon />
		</>
	);
	if (!view.editable)
		return (
			<span className={styles.docChip} data-option={place % 6}>
				{value}
			</span>
		);
	const add = () => {
		const option = words.replaceAll("|", " ").trim();
		if (option === "") return;
		setAttrs(props, { value: option, options: options.includes(option) ? options : [...options, option] });
		setWords("");
		popup.onOpenChange(false);
	};
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger className={styles.docChip} data-doc-control="" data-option={place % 6}>
				{chip}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner className={styles.over} sideOffset={6}>
					<Popover.Popup aria-label={t("dropdownOptions")} className={styles.panel} data-doc-panel="dropdown">
						<div className={styles.options}>
							{options.map((option, index) => (
								<span className={styles.option} key={option}>
									<button
										className={styles.moreRow}
										onClick={() => {
											setAttrs(props, { value: option });
											popup.onOpenChange(false);
										}}
										type="button"
									>
										<span className={styles.docChip} data-option={index % 6}>
											{option}
										</span>
										<span className={styles.itemText} />
										{option === value ? <CheckIcon /> : null}
									</button>
									{option === value ? null : (
										<button
											aria-label={`${t("remove")} ${option}`}
											className={styles.codeTool}
											onClick={() => setAttrs(props, { options: options.filter((one) => one !== option) })}
											type="button"
										>
											<CloseIcon />
										</button>
									)}
								</span>
							))}
							<div className={styles.formRow}>
								<Input
									aria-label={t("dropdownAdd")}
									onKeyDown={(event: KeyboardEvent) => {
										if (event.key !== "Enter") return;
										event.preventDefault();
										add();
									}}
									onValueChange={(next: string) => setWords(next)}
									placeholder={t("dropdownAdd")}
									value={words}
								/>
								<button aria-label={t("dropdownAdd")} className={styles.codeTool} onClick={add} type="button">
									<PlusIcon />
								</button>
							</div>
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

const element = (tag: string, className: string) => {
	const dom = document.createElement(tag);
	dom.className = className;
	return dom;
};

/** A block whose text ProseMirror keeps in `pre > code`, under what React draws of it. */
function withSource(className: string) {
	return () => {
		const dom = element("div", className);
		const look = document.createElement("div");
		const pre = document.createElement("pre");
		const contentDOM = document.createElement("code");
		contentDOM.spellcheck = false;
		pre.append(contentDOM);
		dom.append(look, pre);
		return { dom, look, contentDOM };
	};
}

/** Every node React draws, by its name in the schema. */
export const LOOKS: Readonly<Record<string, Look>> = {
	code_block: { component: CodeLook, place: withSource("doc-code") },
	math_block: { component: FormulaLook, place: withSource("doc-formula") },
	math: { component: InlineFormulaLook, place: () => ({ dom: element("span", "doc-math") }) },
	figure: { component: MediaLook, place: () => ({ dom: element("figure", "doc-figure") }) },
	video: { component: MediaLook, place: () => ({ dom: element("figure", "doc-figure") }) },
	image: { component: MediaLook, place: () => ({ dom: element("span", "doc-image") }) },
	contents: { component: ContentsLook, place: () => ({ dom: element("nav", "doc-contents") }) },
	date: { component: DateLook, place: () => ({ dom: element("span", "doc-chip") }) },
	dropdown: { component: DropdownLook, place: () => ({ dom: element("span", "doc-chip") }) },
};
