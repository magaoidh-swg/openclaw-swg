# A quest signal wakes every step that listens for it

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A quest signal wakes every step that listens for it](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/a-quest-signal-wakes-every-listener.md). Read it there. This note
keeps what is specific to this product.

**Seen with this product.** Read in the scripts for issue #391; not yet seen in game (GM bridge 9
is not in a game yet).

**What it means for us.**

- `quest action=status` lists a quest's waiting steps from the objvar list the game's handler
  walks, and `quest action=signal` sends a signal only when exactly one step listens for it, the
  one in the named quest ([the bridge protocol](../design/gm-bridge-protocol.md#quest-ground-quests)).
- A signal stands in for the game's sender and nothing else: the guide
  `skills/swg-source/swg-source-quests` tells an agent to find the sender first and say what the
  player misses.
- The follow-ups of a completed step (`SIGNALS_ON_COMPLETE`) can wake other steps; the bridge's
  check does not see those.
