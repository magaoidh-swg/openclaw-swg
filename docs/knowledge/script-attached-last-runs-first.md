# A script attached last runs first

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [A script attached last runs first](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/script-attached-last-runs-first.md). Read it there. This note
keeps what is specific to this product.

**Used by this product.** `script/gm/gm_news.java` is listed last in the NewsNet terminal's
template, gets "Read Headline" before the game's own script, and answers `SCRIPT_OVERRIDE` when
there is news. The first design of the news script was written from the C++ alone and put the
script first in the template.

**What it means for us.**

- A script the bridge attaches to watch something (`gm_bridge_player`, `gm_actor`, `gm_chronicle`,
  `gm_prop`) runs before the game's scripts on that object. It must answer `SCRIPT_CONTINUE`, or
  the game's own handling of that trigger does not happen.
- To take a trigger over on purpose, attach last (or list last in the template) and answer
  `SCRIPT_OVERRIDE` only in the case you mean.
- A watcher that needs the result of the game's handler looks later: `gm_chronicle` looks one
  second later.
