# Every credit is paid from `betaTest`

**The fact.** The game pays credits only from a named money account, and its economy log shows
which account paid; the transfer is answered later by a message. That is true of any SWG-Source
server and is in the shared skill, with its source:
[credits come from named accounts](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/credits-come-from-named-accounts.md).
What is ours: the game has 48 such accounts (`script/library/money.java`), and the bridge pays
every credit from one of them, `betaTest`. A story's reward and a support compensation therefore
look the same in the game's own log.

**How it was found.**

- `script/gm/gm_bridge_player.java`, the `credits` grant:
  `transferBankCreditsFromNamedAccount(money.ACCT_BETA_TEST, self, amount, "gmBridgePayOk",
  "gmBridgePayFail", d)` (line 205).
- [game-systems.md, section 3](../proposals/game-systems.md#3-what-the-game-pays-the-numbers-a-budget-needs):
  what the game itself pays by level. Credits do not rise evenly with level, and most quests pay
  none.

**What it means for us.**

- Which gift was for what is known only to the service: its ledger records every gift with who
  asked, for whom, and why (`packages/core/budget.ts`, the Given page). Do not look for that in
  the game's log.
- Every way of giving goes through `grant` in `drivers/swg-source/gm.ts`, so that it is counted
  against the reward table and the budgets. A new one never sends its own grant to the game.
- Paying from the account that fits the use needs a change to the bridge; it is not built
  (issue #137 names it).
