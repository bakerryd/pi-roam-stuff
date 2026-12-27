// A box over the page beside what it is about: above it, below where there is no room, always whole in the window.
// It never takes the focus or the selection by itself. What happens in it stays in it: it is drawn from inside the
// composer, whose own handlers (Escape stops a run, a press focuses the text) would get its events through React.

import { type ReactNode, type RefObject, type SyntheticEvent, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import styles from "./reply.module.css";

/** The room between the box and what it is about, and between it and the window's edges. */
const GAP = 8;

const stay = (event: SyntheticEvent): void => event.stopPropagation();

export function Floating(props: {
	/** What it stands beside, read as the page moves. */
	readonly about: { getBoundingClientRect(): DOMRect };
	readonly box?: RefObject<HTMLDivElement | null>;
	readonly className: string | undefined;
	readonly label: string;
	readonly role: "dialog" | "toolbar";
	readonly children: ReactNode;
}) {
	const { about } = props;
	const own = useRef<HTMLDivElement>(null);
	const box = props.box ?? own;
	useLayoutEffect(() => {
		const element = box.current;
		if (element === null) return;
		const place = () => {
			const at = about.getBoundingClientRect();
			// Its words left the page (a row scrolled far away): it stays where it was.
			if (at.width === 0 && at.height === 0) return;
			const { offsetWidth: width, offsetHeight: height } = element;
			const above = at.top - height - GAP;
			const top = above >= GAP ? above : at.bottom + GAP;
			const left = at.left + at.width / 2 - width / 2;
			element.style.top = `${Math.max(GAP, Math.min(top, innerHeight - height - GAP))}px`;
			element.style.left = `${Math.max(GAP, Math.min(left, innerWidth - width - GAP))}px`;
		};
		place();
		const resized = new ResizeObserver(place);
		resized.observe(element);
		addEventListener("scroll", place, { capture: true, passive: true });
		addEventListener("resize", place);
		return () => {
			resized.disconnect();
			removeEventListener("scroll", place, { capture: true });
			removeEventListener("resize", place);
		};
	}, [about, box]);
	return createPortal(
		// biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useAriaPropsSupportedByRole: its role is one of two, given by who draws it.
		<div
			aria-label={props.label}
			className={`${styles.floating} ${props.className ?? ""}`}
			data-reply-popup={props.role}
			onBlur={stay}
			onClick={stay}
			onFocus={stay}
			onKeyDown={stay}
			onMouseDown={stay}
			onPaste={stay}
			onPointerDown={stay}
			ref={box}
			role={props.role}
		>
			{props.children}
		</div>,
		document.body,
	);
}
