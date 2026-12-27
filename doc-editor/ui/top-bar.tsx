// The bar over the page: the comments to send and the suggestions to settle while there are some, and the document's
// mode (Editing, Suggesting, Viewing) at its end, as a reader without Write sees it: Viewing, with why.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import type { DocEditor, Mode } from "../editor/doc-editor.ts";
import { messages } from "../messages.ts";
import styles from "./doc.module.css";
import { EyeIcon, PencilIcon, SuggestIcon } from "./icons.tsx";
import { ToolMenu } from "./tools.tsx";

const MODES = [
	{ mode: "editing", line: "editingLine", icon: PencilIcon },
	{ mode: "suggesting", line: "suggestingLine", icon: SuggestIcon },
	{ mode: "viewing", line: "viewingLine", icon: EyeIcon },
] as const;

export function TopBar({
	editor,
	mode,
	writable,
	onMode,
	children,
}: {
	readonly editor: DocEditor;
	readonly mode: Mode;
	readonly writable: boolean;
	readonly onMode: (mode: Mode) => void;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const now = MODES.find((one) => one.mode === mode)!;
	const Now = now.icon;
	return (
		<div className={styles.topBar} data-doc-top-bar="">
			<div className={styles.topStart}>{children}</div>
			{writable ? (
				<ToolMenu
					align="end"
					editor={editor}
					groups={[
						MODES.map((one) => ({
							name: one.mode,
							label: t(one.mode),
							line: t(one.line),
							icon: one.icon,
							checked: one.mode === mode,
							onPick: () => onMode(one.mode),
						})),
					]}
					label={t("mode")}
					name="mode"
					side="bottom"
					trigger={
						<span className={styles.modeShown}>
							<Now />
							{t(mode)}
						</span>
					}
					wide
				/>
			) : (
				<span className={styles.modeShown} data-doc-reader="" title={t("onlyReading")}>
					<EyeIcon />
					{t("viewing")}
				</span>
			)}
		</div>
	);
}
