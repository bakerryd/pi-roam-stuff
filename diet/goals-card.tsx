// The goals and the profile: a form behind a disclosure, written whole on Save. An empty field clears its value.
import { Button, Input, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useState } from "react";
import type { Profile } from "./contract.ts";
import type { DiaryProps } from "./diary-view.tsx";
import styles from "./diet.module.css";
import { messages } from "./messages.ts";
import { typed } from "./numbers.ts";

const NUMBERS = [
	"goalKg",
	"kcalTarget",
	"proteinTarget",
	"carbsTarget",
	"fatTarget",
	"fiberTarget",
	"heightCm",
	"birthYear",
] as const;
type Field = (typeof NUMBERS)[number] | "notes";

export function GoalsCard({ profile, held }: { readonly profile: Profile; readonly held: DiaryProps["held"] }) {
	const { t } = useMessages(messages);
	const log = held.can.log;
	const action = useAction(log);
	// Only what the person changed: a field the agent sets meanwhile shows its new value and is not written back.
	const [draft, setDraft] = useState<Partial<Record<Field, string>>>({});
	const [bad, setBad] = useState<string>();
	const shownIn = (field: Field) => draft[field] ?? String(profile[field] ?? "");
	const edit = (field: Field, text: string) => {
		setBad(undefined);
		setDraft((now) => ({ ...now, [field]: text }));
	};
	const save = async (event: FormEvent) => {
		event.preventDefault();
		if (log === undefined) return;
		const patch: Record<string, number | string | null> = {};
		for (const field of NUMBERS) {
			const text = draft[field];
			if (text === undefined) continue;
			const value = text.trim() === "" ? null : typed(text);
			if (value === undefined) return setBad(t("notNumber", t(field)));
			patch[field] = value;
		}
		if (draft.notes !== undefined) patch.notes = draft.notes;
		const result = await action.run((ctx) => log.setProfile(patch as Partial<Profile>, ctx));
		if (result.kind === "done") setDraft({});
	};
	return (
		<details className={styles.card} data-wide="">
			<summary className={styles.summary}>{t("goals")}</summary>
			<form className={styles.goals} onSubmit={save}>
				{NUMBERS.map((field) => (
					// biome-ignore lint/a11y/noLabelWithoutControl: the control is Elanor's Input, inside.
					<label key={field} className={styles.field}>
						<span className={styles.secondary}>{t(field)}</span>
						<Input
							disabled={log === undefined}
							inputMode="decimal"
							value={shownIn(field)}
							onChange={(event) => edit(field, event.currentTarget.value)}
						/>
					</label>
				))}
				{/* biome-ignore lint/a11y/noLabelWithoutControl: the control is Elanor's TextArea, inside. */}
				<label className={styles.field} data-wide="">
					<span className={styles.secondary}>{t("notes")}</span>
					<TextArea
						disabled={log === undefined}
						rows={3}
						value={shownIn("notes")}
						onChange={(event) => edit("notes", event.currentTarget.value)}
					/>
				</label>
				<div className={styles.goalsFoot}>
					<ErrorLine text={bad ?? action.error} />
					<Button type="submit" disabled={Object.keys(draft).length === 0} pending={action.pending}>
						{t("save")}
					</Button>
				</div>
			</form>
		</details>
	);
}
