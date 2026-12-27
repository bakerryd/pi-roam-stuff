import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { UnseenSessions, WorkingSessions } from "./selections.ts";

export default defineFacet((host) => {
	serveSelections(host, [WorkingSessions, UnseenSessions]);
});
