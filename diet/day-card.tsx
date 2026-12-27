// One day: its totals against the targets and its meals. The totals and estimates are the agent's; a correction goes
// through the agent, a deletion happens here.
import { Heading, IconButton, Meter, Text } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ConfirmPopover,
	DeleteIcon,
	EditIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { Meal, Profile } from "./contract.ts";
import type { DiaryProps } from "./diary-view.tsx";
import styles from "./diet.module.css";
import { messages } from "./messages.ts";
import { longDay, shortDay, shown } from "./numbers.ts";
import { addDays, totalsOf } from "./stats.ts";

type Held = DiaryProps["held"];

export function DayCard({
	day,
	today,
	meals,
	profile,
	held,
	onDay,
	onCorrect,
}: {
	readonly day: string;
	readonly today: string;
	readonly meals: readonly Meal[];
	readonly profile: Profile;
	readonly held: Held;
	readonly onDay: (day: string) => void;
	readonly onCorrect: (text: string) => void;
}) {
	const { t } = useMessages(messages);
	const totals = totalsOf(meals);
	const target = profile.kcalTarget;
	const sorted = [...meals].sort((a, b) => (a.time < b.time ? -1 : 1));
	const title = day === today ? t("today") : day === addDays(today, -1) ? t("yesterday") : longDay(day);
	return (
		<section className={styles.card} data-wide="">
			<div className={styles.cardHead}>
				<Heading level={1} size={3}>
					{title}
				</Heading>
				<div className={styles.dayMoves}>
					<IconButton hierarchy="tertiary" aria-label={t("previousDay")} onClick={() => onDay(addDays(day, -1))}>
						<ChevronLeftIcon />
					</IconButton>
					<IconButton
						hierarchy="tertiary"
						aria-label={t("nextDay")}
						disabled={day >= today}
						onClick={() => onDay(addDays(day, 1))}
					>
						<ChevronRightIcon />
					</IconButton>
				</div>
			</div>
			<div className={styles.totals}>
				<div>
					<div className={styles.figure}>
						<span className={styles.big} data-diet-kcal={totals.kcal}>
							{shown(totals.kcal)}
						</span>
						<span className={styles.secondary}>
							{target === null ? "kcal" : `${t("of", t("kcal", shown(target)))}`}
						</span>
					</div>
					{target === null ? null : (
						<>
							<Meter.Root
								aria-label={t("calories")}
								max={target}
								semantic={totals.kcal > target * 1.05 ? "warning" : "neutral"}
								value={Math.min(totals.kcal, target)}
							>
								<Meter.Track>
									<Meter.Indicator />
								</Meter.Track>
							</Meter.Root>
							<Text className={styles.secondary}>
								{totals.kcal <= target
									? t("left", shown(target - totals.kcal))
									: t("over", shown(totals.kcal - target))}
							</Text>
						</>
					)}
				</div>
				<div className={styles.macros}>
					<Macro name={t("protein")} grams={totals.protein} target={profile.proteinTarget} />
					<Macro name={t("carbs")} grams={totals.carbs} target={profile.carbsTarget} />
					<Macro name={t("fat")} grams={totals.fat} target={profile.fatTarget} />
					<Macro name={t("fiber")} grams={totals.fiber} target={profile.fiberTarget} />
				</div>
			</div>
			{sorted.length === 0 ? (
				<div className={styles.empty}>
					<Text>{t("noMeals")}</Text>
					<Text className={styles.secondary}>{t("noMealsHint")}</Text>
				</div>
			) : (
				<ul className={styles.meals} aria-label={t("meals")}>
					{sorted.map((meal) => (
						<MealRow key={meal.id} meal={meal} held={held} onCorrect={onCorrect} />
					))}
				</ul>
			)}
		</section>
	);
}

function Macro({
	name,
	grams,
	target,
}: {
	readonly name: string;
	readonly grams: number;
	readonly target: number | null;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.macro}>
			<span className={styles.secondary}>{name}</span>
			<span className={styles.number}>
				{t("grams", shown(grams))}
				{target === null ? null : <span className={styles.secondary}> {t("of", shown(target))}</span>}
			</span>
			{target === null ? null : (
				<Meter.Root aria-label={name} max={Math.max(1, target)} value={Math.min(grams, target)}>
					<Meter.Track>
						<Meter.Indicator />
					</Meter.Track>
				</Meter.Root>
			)}
		</div>
	);
}

function MealRow({
	meal,
	held,
	onCorrect,
}: {
	readonly meal: Meal;
	readonly held: Held;
	readonly onCorrect: (text: string) => void;
}) {
	const { t } = useMessages(messages);
	const log = held.can.log;
	const parts = meal.items.map(({ name, portion }) => (portion === "" ? name : `${name} (${portion})`)).join(", ");
	return (
		<li className={styles.meal} data-diet-meal={meal.id}>
			{meal.photo ? <MealPhoto meal={meal} held={held} /> : null}
			<div className={styles.mealBody}>
				<div className={styles.mealHead}>
					<span className={styles.mealName}>{meal.name}</span>
					<span className={styles.number}>{t("kcal", shown(meal.kcal))}</span>
				</div>
				<span className={styles.secondary}>
					{t(meal.type)} · {meal.time} · {t("protein")} {t("grams", shown(meal.protein))} · {t("carbs")}{" "}
					{t("grams", shown(meal.carbs))} · {t("fat")} {t("grams", shown(meal.fat))}
				</span>
				{parts === "" ? null : <span className={styles.mealParts}>{parts}</span>}
				{meal.note === "" ? null : <span className={styles.secondary}>{meal.note}</span>}
			</div>
			{log === undefined ? null : (
				<div className={styles.mealActs}>
					<IconButton
						hierarchy="tertiary"
						aria-label={t("correct", meal.name)}
						onClick={() => onCorrect(t("correctPrompt", meal.name, shortDay(meal.day)))}
					>
						<EditIcon />
					</IconButton>
					<ConfirmPopover
						title={t("removeAsk")}
						text={meal.name}
						act={t("removeYes")}
						onConfirm={async (ctx) => {
							await log.deleteMeal({ id: meal.id }, ctx);
						}}
						trigger={
							<IconButton hierarchy="tertiary" aria-label={t("remove", meal.name)}>
								<DeleteIcon />
							</IconButton>
						}
					/>
				</div>
			)}
		</li>
	);
}

/** The meal's photo, read once the row shows. */
function MealPhoto({ meal, held }: { readonly meal: Meal; readonly held: Held }) {
	const { t } = useMessages(messages);
	const [jpeg, setJpeg] = useState<string | null>(null);
	const read = held.can.read;
	const { overlap } = useAction(read);
	const { id } = meal;
	useEffect(() => {
		if (read === undefined || jpeg !== null) return;
		let shows = true;
		void overlap((ctx) => read.photo({ id }, ctx)).then((result) => {
			if (shows && result.kind === "done") setJpeg(result.value);
		});
		return () => {
			shows = false;
		};
	}, [read, overlap, id, jpeg]);
	return (
		<span className={styles.photo}>
			{jpeg === null ? null : <img alt={t("photoOf", meal.name)} src={`data:image/jpeg;base64,${jpeg}`} />}
		</span>
	);
}
