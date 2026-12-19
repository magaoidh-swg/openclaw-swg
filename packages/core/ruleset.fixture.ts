// A Custom ruleset the tests start from and change one switch of: no profile sets it (#511). The team may ask for
// themselves and nobody for another player, everyone may ask for a change to the world, gifts are given when asked and
// held to the caps and the budgets, a person's grant is free and the Developer key changes everything.
import type { Switches } from "./ruleset.ts";

export const CUSTOM_BASE: Switches = { forSelf: "team", forOthers: "nobody", forWorld: "everyone", askedGifts: "yes", byHand: "free", adminLevel: "yes", agentGives: "anything", caps: "held", code: "on", rehearsals: "off", testList: "free" };
