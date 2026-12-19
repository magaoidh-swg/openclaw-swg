// The hello of the bridge this service speaks (bridge 10), as gm_bridge.java answers it, for the made-up games of the
// tests: every verb, eval on, the lease held, the names gm and support reserved. A made-up game that answers hello
// with this is one the service sends gameplay to; any other answer is refused before anything is sent (gm.ts).
import { BRIDGE_METHODS } from "./bridge.ts";
import { BRIDGE_REQUIRED } from "./hello.ts";

export const helloTen = (id: string | null | undefined): string =>
  `OK ${id ?? ""} protocol=2 bridge=${BRIDGE_REQUIRED} verbs=${BRIDGE_METHODS.join(",")} eval=1 scene=tatooine scripted=refuse builder=0 builderCredits=0 lease=1 leaseLeft=900 interestCap=8 reserved=gm:1,support:1 payout=loot:none,xp:stock handbackClean=1 handbackMode=0 askEnds=1 gcwPending=1 leaseOpens=1`;
