# Script variables are memory, objvars are saved

**The fact, and where it comes from** (file and line), are true of any SWG-Source server and are
kept in the shared skill: [Objvars are saved, script variables are memory](https://github.com/magaoidh-swg/swg-server-skills/blob/main/plugins/swg-source/skills/swg-source-server/references/script-variables-and-objvars.md). Read it there. This note
keeps what is specific to this product.

**What it means for us.**

- An object the bridge creates is not persisted, so its objvars last only as long as it does
  ([nothing the bridge places is saved](nothing-placed-is-saved.md)).
- State that must outlast a restart is not kept in the game by the bridge at all: the service's
  store holds it and sends it again. A planet's news edition is two script variables on the planet
  object (`gm_news.text`, `gm_news.title`), sent again after a restart.
- An objvar on a player is saved with the player. The bridge writes few (a chronicle draft until
  `start`), and a tool that sets one (`objvar`) is a change that is journaled.
- What the bridge marks its own things with is an objvar (`gm_world` with the change's id), so
  `check` and `remove` can tell them from the game's.
