# Script variables are memory, objvars are saved

**The fact.** A script can keep a value on an object in two ways. An **objvar** (`setObjVar`,
`getIntObjVar`, …) is part of the object: it is saved with a persisted object and moves with the
object between game servers. A **script variable** (`utils.setScriptVar`, `utils.getStringScriptVar`,
…) lives in a dictionary on the Java `obj_id`, in the memory of the game server that set it. It is
gone when that server restarts, and another game server does not see it.

**How it was found.**

- `script/obj_id.java:38` and `:202`: `private transient deltadictionary scriptVars`, made on
  first use by `getScriptVars()`.
- `script/library/utils.java`: `setScriptVar`, `hasScriptVar`, `removeScriptVar`,
  `getStringScriptVar` all work on that dictionary.
- The game keeps script variables on a planet object itself:
  `script/faction_perk/hq/planetary_base_register.java:35`.
- An object the bridge creates is not persisted, so its objvars last only as long as it does
  (see [nothing the bridge places is saved](nothing-placed-is-saved.md)).

**What it means for us.**

- State that must outlast a restart is not kept in the game by the bridge at all: the service's
  store holds it and sends it again. A planet's news edition is two script variables on the planet
  object (`gm_news.text`, `gm_news.title`), sent again after a restart.
- An objvar on a player is saved with the player. The bridge writes few (a chronicle draft until
  `start`), and a tool that sets one (`objvar`) is a change that is journaled.
- What the bridge marks its own things with is an objvar (`gm_world` with the change's id), so
  `check` and `remove` can tell them from the game's.
- A planet served by more than one game server has one set of script variables for each: a value
  set on one process is not on the others.
