// The Diet app: Pi's one diary at home and at Pi; anything else the address names shows its own view.
import { Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ErrorLine,
	HostedView,
	type RouteShape,
	useMessages,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { DiaryKind, DiaryView } from "./contract.ts";
import styles from "./diet.module.css";
import { messages } from "./messages.ts";

/** The app has no piece of its own: all of it is the hosted view's. */
export const dietRoute: RouteShape<undefined> = {
	parse: (segments) => ({ value: undefined, inner: segments }),
	format: () => [],
};

const INFO = ["info"] as const;

export function DietAppView({ focus, route }: AppProps<undefined>) {
	const { t } = useMessages(messages);
	// `PI_WORKSPACE` only holds the root; a thing's target names it by its id.
	const root = useWorkspace(PI_WORKSPACE, INFO);
	const info = root.kind === "ready" ? root.held.data.info : undefined;
	const pi = info?.present ? info.workspace : undefined;
	const diaries = useThings(PI_WORKSPACE, { kind: DiaryKind });
	const other = focus !== null && !(focus.kind === "workspace" && (pi === undefined || focus.workspace === pi));
	const thing = diaries.kind === "ready" ? diaries.rows[0]?.thing : undefined;
	const onPiece = (piece: readonly string[], how: "push" | "replace") =>
		how === "push" ? route.go(undefined, piece) : route.replace(undefined, piece);
	if (other) {
		return (
			<div className={styles.app}>
				<HostedView target={focus} piece={route.inner} onPiece={onPiece} />
			</div>
		);
	}
	if (root.kind === "failed") return <ErrorLine text={root.error} />;
	if (diaries.kind === "failed") return <ErrorLine text={diaries.error} />;
	if (root.kind === "loading" || diaries.kind === "loading") return <Text>{t("loading")}</Text>;
	if (pi === undefined || thing === undefined) return <Text>{t("noDiary")}</Text>;
	return (
		<div className={styles.app}>
			<HostedView
				target={{ kind: "thing", workspace: pi, thing }}
				view={DiaryView}
				piece={route.inner}
				onPiece={onPiece}
			/>
		</div>
	);
}
