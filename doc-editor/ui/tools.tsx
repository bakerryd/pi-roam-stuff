// The pieces the editor's bars are made of: a button that keeps the document's selection, a menu and a panel that open
// from one. Each gives the focus back to the document when it closes.

import { Menu, Popover, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, type SyntheticEvent, useEffect, useRef } from "react";
import type { DocEditor } from "../editor/doc-editor.ts";
import styles from "./doc.module.css";
import { CheckIcon, ChevronDownIcon, type Icon } from "./icons.tsx";

/** Keeps the document's selection and focus as a control is pressed. */
export function keepFocus(event: SyntheticEvent): void {
	event.preventDefault();
}

/** A button of a bar. */
export function Tool({
	label,
	keys,
	icon: Shown,
	pressed,
	disabled,
	onPress,
	children,
	name,
}: {
	readonly label: string;
	/** Its keys, as its hint shows them. */
	readonly keys?: string;
	readonly icon?: Icon;
	readonly pressed?: boolean;
	readonly disabled?: boolean;
	readonly onPress: () => void;
	readonly children?: ReactNode;
	/** What tests and styles know it by. */
	readonly name: string;
}) {
	return (
		<button
			aria-label={label}
			aria-pressed={pressed}
			className={styles.tool}
			data-doc-tool={name}
			disabled={disabled}
			onClick={onPress}
			onMouseDown={keepFocus}
			title={keys === undefined ? label : `${label}  ${keys}`}
			type="button"
		>
			{Shown === undefined ? null : <Shown />}
			{children}
		</button>
	);
}

/** An item of a `ToolMenu`. */
export type Choice = {
	readonly name: string;
	readonly label: ReactNode;
	/** A muted line under the label. */
	readonly line?: string;
	readonly icon?: Icon;
	readonly keys?: string;
	readonly checked?: boolean;
	readonly disabled?: boolean;
	readonly danger?: boolean;
	readonly onPick: () => void;
};

export type Side = "top" | "bottom";

/** Whether the document is Apple's: its keys read as signs. */
const APPLE = typeof navigator !== "undefined" && /Mac|iP(hone|ad|od)/.test(navigator.platform);

/** `keys` ("Shift-Mod-8") as the platform writes them. */
export function keysText(keys: string): string {
	const parts = keys.split("-");
	const last = parts.pop()!;
	if (!APPLE) return [...parts.map((part) => (part === "Mod" ? "Ctrl" : part)), last].join("+");
	const signs: Readonly<Record<string, string>> = { Shift: "⇧", Alt: "⌥", Mod: "⌘" };
	return [...parts.map((part) => signs[part] ?? part), last].join("");
}

/** A menu of choices, groups of them parted by a line. */
export function ToolMenu({
	label,
	name,
	icon: Shown,
	trigger,
	groups,
	side = "top",
	align = "start",
	active,
	caret = true,
	disabled,
	editor,
	wide,
	handle,
	onOpen,
}: {
	readonly label: string;
	readonly name: string;
	readonly icon?: Icon;
	/** What the button shows in place of an icon. */
	readonly trigger?: ReactNode;
	readonly groups: readonly (readonly Choice[])[];
	readonly side?: Side;
	readonly align?: "start" | "center" | "end";
	readonly active?: boolean;
	readonly caret?: boolean;
	readonly disabled?: boolean;
	/** The document the focus goes back to. */
	readonly editor: DocEditor;
	readonly wide?: boolean;
	/** Drawn as a table's handle of this side, not as a bar's button. */
	readonly handle?: "row" | "column";
	/** Told as it opens and closes: it takes the focus meanwhile. */
	readonly onOpen?: (open: boolean) => void;
}) {
	const popup = usePopup();
	const { open } = popup;
	useEffect(() => onOpen?.(open), [open, onOpen]);
	return (
		<Menu.Root modal={false} popup={popup}>
			<Menu.Trigger
				aria-label={label}
				className={handle === undefined ? styles.tool : styles.handle}
				data-active={active === true ? "" : undefined}
				data-doc-tool={name}
				data-side={handle}
				disabled={disabled}
				onMouseDown={keepFocus}
				title={label}
			>
				{Shown === undefined ? null : <Shown />}
				{trigger}
				{caret ? <Caret /> : null}
			</Menu.Trigger>
			<Choices align={align} editor={editor} groups={groups} name={name} side={side} wide={wide} />
		</Menu.Root>
	);
}

/** The menu's popup: its choices, the focus back in the document once one is picked. */
export function Choices({
	groups,
	name,
	side = "bottom",
	align = "start",
	anchor,
	editor,
	wide,
}: {
	readonly groups: readonly (readonly Choice[])[];
	readonly name: string;
	readonly side?: Side;
	readonly align?: "start" | "center" | "end";
	/** What it stands at, where that isn't its own trigger. */
	readonly anchor?: RefObject<HTMLElement | null>;
	readonly editor: DocEditor;
	readonly wide?: boolean;
}) {
	return (
		<Menu.Portal>
			<Menu.Positioner align={align} anchor={anchor} className={styles.over} side={side} sideOffset={6}>
				<Menu.Popup
					className={styles.menu}
					data-doc-menu={name}
					data-wide={wide === true ? "" : undefined}
					finalFocus={() => {
						editor.view.focus();
						return false;
					}}
				>
					{groups.map((choices, index) => (
						<Menu.Group key={choices[0]?.name ?? index}>
							{index === 0 ? null : <Menu.Separator className={styles.rule} />}
							{choices.map((choice) => (
								<Item choice={choice} key={choice.name} />
							))}
						</Menu.Group>
					))}
				</Menu.Popup>
			</Menu.Positioner>
		</Menu.Portal>
	);
}

function Item({ choice }: { readonly choice: Choice }) {
	const { icon: Shown } = choice;
	return (
		<Menu.Item
			className={styles.item}
			data-danger={choice.danger === true ? "" : undefined}
			data-doc-choice={choice.name}
			disabled={choice.disabled}
			onClick={choice.onPick}
		>
			<span className={styles.itemBody}>
				{Shown === undefined ? null : <Shown />}
				<span className={styles.itemText}>
					<span>{choice.label}</span>
					{choice.line === undefined ? null : <span className={styles.itemLine}>{choice.line}</span>}
				</span>
				{choice.keys === undefined ? null : <kbd className={styles.keys}>{keysText(choice.keys)}</kbd>}
				{choice.checked === true ? (
					<span className={styles.checked}>
						<CheckIcon />
					</span>
				) : null}
			</span>
		</Menu.Item>
	);
}

/** The small arrow on a button that opens something. */
export function Caret() {
	return (
		<span className={styles.caret}>
			<ChevronDownIcon />
		</span>
	);
}

/** A panel opened from a button of a bar: a form, a grid of colours. `children` gets what closes it. */
export function ToolPanel({
	label,
	name,
	trigger,
	icon: Shown,
	caret = false,
	active,
	side = "top",
	align = "start",
	editor,
	keepSelection = false,
	open,
	onOpen,
	disabled,
	children,
}: {
	readonly label: string;
	readonly name: string;
	readonly trigger?: ReactNode;
	readonly icon?: Icon;
	readonly caret?: boolean;
	readonly active?: boolean;
	readonly side?: Side;
	readonly align?: "start" | "center" | "end";
	readonly editor: DocEditor;
	/** Whether it takes the focus: then the document's selection stays drawn while it is open. */
	readonly keepSelection?: boolean;
	/** Opens it from elsewhere (a key): each new number opens it once. */
	readonly open?: number;
	readonly onOpen?: (open: boolean) => void;
	readonly disabled?: boolean;
	readonly children: (close: () => void) => ReactNode;
}) {
	const popup = usePopup();
	const { open: shown, onOpenChange } = popup;
	const asked = useRef(open);
	useEffect(() => {
		if (open === asked.current) return;
		asked.current = open;
		if (open !== undefined) onOpenChange(true);
	}, [open, onOpenChange]);
	useEffect(() => {
		onOpen?.(shown);
		if (!shown || !keepSelection) return;
		editor.holdSelection(true);
		return () => editor.holdSelection(false);
	}, [shown, keepSelection, editor, onOpen]);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				aria-label={label}
				className={styles.tool}
				data-active={active === true ? "" : undefined}
				data-doc-tool={name}
				disabled={disabled}
				onMouseDown={keepFocus}
				title={label}
			>
				{Shown === undefined ? null : <Shown />}
				{trigger}
				{caret ? <Caret /> : null}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align={align} className={styles.over} side={side} sideOffset={6}>
					<Popover.Popup
						aria-label={label}
						className={styles.panel}
						data-doc-panel={name}
						finalFocus={() => {
							editor.view.focus();
							return false;
						}}
						initialFocus={keepSelection ? undefined : false}
					>
						{children(() => onOpenChange(false))}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** A line between a bar's groups. */
export function Divide() {
	return <span aria-hidden="true" className={styles.divide} />;
}
