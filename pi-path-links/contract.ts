import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { pathLinksPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";
export const tools = ["format"] as const;
export const pathTools = pathLinksPlugin.thing("tools", toolSwitches(tools, "Pi Path Links"));
