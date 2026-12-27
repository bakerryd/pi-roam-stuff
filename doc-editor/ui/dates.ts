// Dates as a document has them: a day, `2026-12-25`, with the words it shows as in the reader's language.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import { messages } from "../messages.ts";

/** Day `date` as a document writes it, in the reader's own time zone. */
export function isoOf(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const todayIso = () => isoOf(new Date());

/** `iso` at the start of its day here; today for text that is no day. */
export function dayOf(iso: string): Date {
	const [year, month, day] = iso.split("-").map(Number);
	const date = new Date(year ?? Number.NaN, (month ?? 1) - 1, day ?? 1);
	return Number.isNaN(date.getTime()) ? new Date() : date;
}

/** The words a day shows as: "Dec 25, 2026". */
export function useDateLabel(): (iso: string) => string {
	const { locale } = useMessages(messages);
	return useCallback(
		(iso) => new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(dayOf(iso)),
		[locale],
	);
}

/** The days a month's calendar shows, whole weeks from Sunday. */
export function monthDays(year: number, month: number): Date[] {
	const first = new Date(year, month, 1);
	const start = 1 - first.getDay();
	const last = new Date(year, month + 1, 0).getDate();
	const weeks = Math.ceil((first.getDay() + last) / 7);
	return Array.from({ length: weeks * 7 }, (_, index) => new Date(year, month, start + index));
}
