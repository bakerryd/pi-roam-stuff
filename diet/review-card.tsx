// The agent's newest review: its summary and suggestions, and the button that asks for a new one.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Review } from "./contract.ts";
import styles from "./diet.module.css";
import { messages } from "./messages.ts";
import { shortDay } from "./numbers.ts";

export function ReviewCard({
	review,
	onAnalyse,
}: {
	readonly review: Review | null;
	readonly onAnalyse: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<section className={styles.card} data-wide="" data-diet-review={review?.at}>
			<div className={styles.cardHead}>
				<Heading level={2} size={5}>
					{t("review")}
				</Heading>
				<Button hierarchy="secondary" disabled={onAnalyse === undefined} onClick={onAnalyse}>
					{review === null ? t("analyse") : t("analyseAgain")}
				</Button>
			</div>
			{review === null ? (
				<Text className={styles.secondary}>{t("noReview")}</Text>
			) : (
				<div className={styles.review}>
					<Text className={styles.secondary}>{t("reviewOf", shortDay(review.from), shortDay(review.to))}</Text>
					<Text>{review.summary}</Text>
					<ul>
						{review.suggestions.map((suggestion) => (
							<li key={suggestion}>{suggestion}</li>
						))}
					</ul>
				</div>
			)}
		</section>
	);
}
