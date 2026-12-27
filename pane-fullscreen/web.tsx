// Replaces the pane layout's band of tabs with the same band plus a full-screen button. The tabs and the ⋯ menu are
// still the layout's own (`PaneTab`, `PaneTabMenu`).

import { IconButton, Tabs } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useMessages } from "@earendil-works/pi-roam/v1/web";
import { PaneTab, PaneTabBar, type PaneTabBarProps, PaneTabMenu } from "@earendil-works/pi-roam/v1/web/layout";
import { Fragment, useEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./web.module.css";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(PaneTabBar, Band, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});

function Band({ band, tabs, focused, insertBefore, end, actions }: PaneTabBarProps) {
	const { t } = useMessages(messages);
	const scroller = useRef<HTMLDivElement>(null);
	const active = tabs.find((tab) => tab.active);
	const insert = <span className={styles.insert} data-pane-insert="" />;
	return (
		<div {...band} className={styles.band} data-focused={focused ? "" : undefined}>
			<Tabs.Root className={styles.tabs} value={active?.pane ?? null}>
				<div className={styles.scroller} ref={scroller}>
					<Tabs.List aria-label={t("tabs")} className={styles.list}>
						{tabs.map((tab, index) => (
							<Fragment key={tab.pane}>
								{insertBefore === tab.pane ? insert : null}
								<PaneTab actions={actions} index={index} tab={tab} tabs={tabs} />
							</Fragment>
						))}
						{insertBefore === null ? insert : null}
					</Tabs.List>
				</div>
			</Tabs.Root>
			{end === undefined || end === null ? null : (
				<span className={styles.end} data-pane-group-end="">
					{end}
				</span>
			)}
			<span className={styles.controls}>
				<FullScreenButton />
				{active && (
					<PaneTabMenu
						tabs={tabs}
						shown={active.pane}
						onShow={(pane) => {
							scroller.current
								?.querySelector(`[data-pane-tab="${CSS.escape(pane)}"]`)
								?.scrollIntoView({ block: "nearest", inline: "nearest" });
							actions.show(pane);
						}}
						onClose={actions.close}
					/>
				)}
			</span>
		</div>
	);
}

/**
 * Puts the button's tab group over the whole window (CSS, so nothing remounts: a widget keeps its state), and asks the
 * browser for full screen too, on the whole document so menus and dialogs still show. Where the browser refuses, the
 * pane fills the window and Esc ends it.
 */
function FullScreenButton() {
	const { t } = useMessages(messages);
	const [full, setFull] = useState(false);
	const button = useRef<HTMLSpanElement>(null);
	/** Whether the browser's full screen is one this button asked for. */
	const ours = useRef(false);

	useEffect(() => {
		if (!full) return;
		const group = button.current?.closest("[data-pane-group]");
		group?.setAttribute("data-yren-full", "");
		const changed = () => {
			if (ours.current && document.fullscreenElement === null) setFull(false);
		};
		const key = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !event.defaultPrevented) setFull(false);
		};
		document.addEventListener("fullscreenchange", changed);
		window.addEventListener("keydown", key);
		return () => {
			group?.removeAttribute("data-yren-full");
			document.removeEventListener("fullscreenchange", changed);
			window.removeEventListener("keydown", key);
			if (ours.current && document.fullscreenElement !== null) void document.exitFullscreen();
			ours.current = false;
		};
	}, [full]);

	const toggle = () => {
		if (!full && document.fullscreenElement === null) {
			document.documentElement.requestFullscreen?.().then(
				() => {
					ours.current = true;
				},
				() => {},
			);
		}
		setFull(!full);
	};

	return (
		<span ref={button}>
			<IconButton aria-label={t(full ? "exit" : "enter")} aria-pressed={full} onClick={toggle} title={t(full ? "exit" : "enter")}>
				{full ? <CollapseIcon /> : <ExpandIcon />}
			</IconButton>
		</span>
	);
}

/** A diagonal double arrow, pointing out. */
function ExpandIcon() {
	return (
		<svg aria-hidden="true" className={styles.icon} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 16 16">
			<path d="M3 13 13 3M8 3h5v5M8 13H3V8" />
		</svg>
	);
}

/** The same arrow's heads turned in. */
function CollapseIcon() {
	return (
		<svg aria-hidden="true" className={styles.icon} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 16 16">
			<path d="M2 14 6.5 9.500M2.5 9.500h4v4M14 2 9.500 6.5M13.500 6.5h-4v-4" />
		</svg>
	);
}
