// The weight: the newest weigh-in, how it moved, its line, and today's to log.
import { Button, Heading, Input, Text } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, useMemo, useState } from "react";
import { WeightLine } from "./charts.tsx";
import type { Weight } from "./contract.ts";
import type { DiaryProps } from "./diary-view.tsx";
import styles from "./diet.module.css";
import { messages } from "./messages.ts";
import { shortDay, shown, typed } from "./numbers.ts";
import { weightTrend } from "./stats.ts";

export function WeightCard({
	weights,
	goal,
	today,
	held,
}: {
	readonly weights: readonly Weight[];
	readonly goal: number | null;
	readonly today: string;
	readonly held: DiaryProps["held"];
}) {
	const { t } = useMessages(messages);
	const log = held.can.log;
	const action = useAction(log);
	const [text, setText] = useState("");
	const [bad, setBad] = useState(false);
	const { latest, change30d } = useMemo(() => weightTrend(weights), [weights]);
	const oldestFirst = useMemo(() => [...weights].reverse(), [weights]);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const kg = typed(text);
		const good = kg !== undefined && kg >= 20 && kg <= 500;
		setBad(!good);
		if (!good || log === undefined) return;
		const result = await action.run((ctx) => log.logWeight({ day: today, kg }, ctx));
		if (result.kind === "done") setText("");
	};
	return (
		<section className={styles.card}>
			<div className={styles.cardHead}>
				<Heading level={2} size={5}>
					{t("weight")}
				</Heading>
				{goal === null ? null : <Text className={styles.secondary}>{t("goal", shown(goal, 1))}</Text>}
			</div>
			{latest === null ? (
				<Text className={styles.secondary}>{t("noWeight")}</Text>
			) : (
				<div className={styles.figure}>
					<span className={styles.big} data-diet-weight={latest.kg}>
						{t("kg", shown(latest.kg, 1))}
					</span>
					<span className={styles.secondary}>
						{latest.day === today ? t("today") : shortDay(latest.day)}
						{change30d === null ? null : ` · ${t("change", `${change30d > 0 ? "+" : ""}${shown(change30d, 1)}`)}`}
					</span>
				</div>
			)}
			{oldestFirst.length < 2 ? null : <WeightLine weights={oldestFirst} goal={goal} />}
			{log === undefined ? null : (
				<form className={styles.weigh} onSubmit={submit}>
					<Input
						aria-label={t("weighToday")}
						aria-invalid={bad}
						inputMode="decimal"
						placeholder={t("weighToday")}
						value={text}
						onChange={(event) => {
							setText(event.currentTarget.value);
							setBad(false);
						}}
					/>
					<Button type="submit" disabled={text.trim() === ""} pending={action.pending}>
						{t("log")}
					</Button>
				</form>
			)}
			<ErrorLine text={bad ? t("weightBad") : action.error} />
		</section>
	);
}
