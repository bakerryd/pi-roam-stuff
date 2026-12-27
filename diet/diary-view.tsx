// The diary's view: a day's totals and meals, the last two weeks, the weight, the newest review and the goals, beside
// the dietary agent. In a narrow pane one of the two shows at a time, both kept mounted.
import { Heading, SegmentedControl, Text } from "@earendil-works/elanor-react";
import { type ThingViewProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useRef, useState } from "react";
import { type Bar, CalorieBars } from "./charts.tsx";
import { type CoachHandle, CoachPanel } from "./coach-panel.tsx";
import type { DiaryKind } from "./contract.ts";
import { DayCard } from "./day-card.tsx";
import styles from "./diet.module.css";
import { GoalsCard } from "./goals-card.tsx";
import { messages } from "./messages.ts";
import { shown } from "./numbers.ts";
import { ReviewCard } from "./review-card.tsx";
import { addDays, averages, byDay, dayOf, totalsOf } from "./stats.ts";
import { WeightCard } from "./weight-card.tsx";

export const DIARY_READ = ["meals", "weights", "profile", "review", "coach"] as const;
export type DiaryProps = ThingViewProps<typeof DiaryKind, typeof DIARY_READ>;

const DAYS_SHOWN = 14;

export function DiaryScreen({ held }: DiaryProps) {
	const { t } = useMessages(messages);
	const { meals, weights, profile, review, coach } = held.data;
	const [side, setSide] = useState<"diary" | "agent">("diary");
	const today = dayOf(new Date());
	// `undefined`: today, whichever day that is by then.
	const [picked, setPicked] = useState<string>();
	const day = picked ?? today;
	const pick = (next: string) => setPicked(next >= today ? undefined : next);
	const agent = useRef<CoachHandle>(null);
	const days = useMemo(() => byDay(meals), [meals]);
	const bars = useMemo<readonly Bar[]>(
		() =>
			Array.from({ length: DAYS_SHOWN }, (_, index) => {
				const each = addDays(today, index - DAYS_SHOWN + 1);
				return { day: each, kcal: totalsOf(days.get(each) ?? []).kcal };
			}),
		[days, today],
	);
	const week = useMemo(() => averages(meals, addDays(today, -7), addDays(today, -1)), [meals, today]);
	const toAgent = async (text: string) => {
		setSide("agent");
		await agent.current?.ask(text);
	};
	return (
		<div className={styles.pane}>
			<div className={styles.screen} data-side={side} data-diet-diary>
				<SegmentedControl.Root
					className={styles.sides}
					aria-label={t("app")}
					value={[side]}
					onValueChange={([next]) => {
						if (next !== undefined) setSide(next as "diary" | "agent");
					}}
				>
					<SegmentedControl.Item value="diary">{t("diary")}</SegmentedControl.Item>
					<SegmentedControl.Item value="agent">{t("agent")}</SegmentedControl.Item>
				</SegmentedControl.Root>
				<div className={styles.diary}>
					<div className={styles.cards}>
						<DayCard
							day={day}
							today={today}
							meals={days.get(day) ?? []}
							profile={profile}
							held={held}
							onDay={pick}
							onCorrect={(text) => {
								setSide("agent");
								agent.current?.fill(text);
							}}
						/>
						<section className={styles.card}>
							<div className={styles.cardHead}>
								<Heading level={2} size={5}>
									{t("last14")}
								</Heading>
								{profile.kcalTarget === null ? null : (
									<Text className={styles.secondary}>{t("target", shown(profile.kcalTarget))}</Text>
								)}
							</div>
							<CalorieBars bars={bars} target={profile.kcalTarget} selected={day} onPick={pick} />
							<Text className={styles.secondary}>
								{week.daysLogged === 0
									? t("noAverage")
									: t("average", shown(week.average.kcal), week.daysLogged)}
							</Text>
						</section>
						<WeightCard weights={weights} goal={profile.goalKg} today={today} held={held} />
						<ReviewCard
							review={review}
							onAnalyse={coach === "" ? undefined : () => toAgent(t("analysePrompt"))}
						/>
						<GoalsCard profile={profile} held={held} />
					</div>
				</div>
				<div className={styles.agent}>
					<CoachPanel coach={coach} manage={held.can.manage} ref={agent} />
				</div>
			</div>
		</div>
	);
}
