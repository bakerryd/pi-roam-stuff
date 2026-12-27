// The diary's two charts: a bar per day (each a button that shows its day) and the weight's line.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Weight } from "./contract.ts";
import styles from "./diet.module.css";
import { messages } from "./messages.ts";
import { shortDay, shown } from "./numbers.ts";
import { dateOf } from "./stats.ts";

export type Bar = { readonly day: string; readonly kcal: number };

export function CalorieBars({
	bars,
	target,
	selected,
	onPick,
}: {
	readonly bars: readonly Bar[];
	readonly target: number | null;
	readonly selected: string;
	readonly onPick: (day: string) => void;
}) {
	const { t } = useMessages(messages);
	const top = Math.max(1, target ?? 0, ...bars.map((bar) => bar.kcal)) * 1.05;
	return (
		<div className={styles.bars}>
			{target === null ? null : (
				<div aria-hidden className={styles.targetLine} style={{ insetBlockEnd: `${(target / top) * 100}%` }} />
			)}
			{bars.map(({ day, kcal }) => (
				<button
					key={day}
					type="button"
					className={styles.bar}
					aria-label={t("barOf", shortDay(day), shown(kcal))}
					aria-pressed={day === selected}
					title={t("barOf", shortDay(day), shown(kcal))}
					onClick={() => onPick(day)}
				>
					<span
						className={styles.barFill}
						data-over={target !== null && kcal > target ? "" : undefined}
						style={{ blockSize: `${(kcal / top) * 100}%` }}
					/>
				</button>
			))}
		</div>
	);
}

const WIDTH = 300;
const HEIGHT = 90;
const PAD = 6;

/** The weigh-ins (oldest first, two or more) over time, with the goal as a dashed line where it is in reach. */
export function WeightLine({ weights, goal }: { readonly weights: readonly Weight[]; readonly goal: number | null }) {
	const { t } = useMessages(messages);
	const times = weights.map(({ day }) => dateOf(day).getTime());
	const start = times[0]!;
	const span = Math.max(1, times.at(-1)! - start);
	const values = weights.map(({ kg }) => kg);
	const low = Math.min(...values, goal ?? Number.POSITIVE_INFINITY) - 0.5;
	const high = Math.max(...values, goal ?? 0) + 0.5;
	const x = (time: number) => PAD + ((time - start) / span) * (WIDTH - 2 * PAD);
	const y = (kg: number) => PAD + ((high - kg) / (high - low)) * (HEIGHT - 2 * PAD);
	const points = weights.map(({ kg }, index) => ({ x: x(times[index]!), y: y(kg) }));
	return (
		<svg
			className={styles.line}
			role="img"
			aria-label={t("weightChart", shown(values[0]!, 1), shown(values.at(-1)!, 1), weights.length)}
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
		>
			{goal === null ? null : (
				<line className={styles.goalLine} x1={PAD} x2={WIDTH - PAD} y1={y(goal)} y2={y(goal)} />
			)}
			<polyline className={styles.weightPath} points={points.map((p) => `${p.x},${p.y}`).join(" ")} />
			<circle className={styles.weightDot} cx={points.at(-1)!.x} cy={points.at(-1)!.y} r={3.5} />
		</svg>
	);
}
