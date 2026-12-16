# A script attached last runs first

**The fact.** A trigger or a message goes through the scripts on an object in the order of the
object's script list in Java, and stops at the first script that does not answer
`SCRIPT_CONTINUE`. A newly attached script is put at the *front* of that list. So the script
attached last gets a trigger first, and it can end the trigger for all the others by answering
`SCRIPT_OVERRIDE`. A template's scripts are attached in the order the template lists them, so the
one listed last runs first.

**How it was found.**

- `script/obj_id.java`, `attachScript(String)`: `m_scripts.add(0, script);` (line 838; the array
  form at 885 does the same).
- `script/script_entry.java`, `runScripts` (lines 621-627 and 632-641):
  `result = runScript(script, method, params); if (result != base_class.SCRIPT_CONTINUE) break;`
- `script/base_class.java:79` and `:81`: `SCRIPT_OVERRIDE = 0`, `SCRIPT_CONTINUE = 1`.
- A template's scripts: `src:engine/server/library/serverGame/src/shared/object/ServerObject.cpp`,
  a loop from 0 over `newTemplate->getScripts(i)`. The C++ list appends
  (`GameScriptObject.cpp`, `m_scriptList.push_back`); the order that decides a trigger is the Java
  one.
- A script that is already attached is not attached again (`GameScriptObject.cpp`, the check
  before the `push_back`).
- Used by `script/gm/gm_news.java`: it is listed last in the NewsNet terminal's template, gets
  "Read Headline" before the game's own script, and answers `SCRIPT_OVERRIDE` when there is news.

Reading only the C++ gives the opposite answer, because the C++ list appends. The first design of
the news script was written from the C++ and put the script first in the template.

**What it means for us.**

- A script the bridge attaches to watch something (`gm_bridge_player`, `gm_actor`, `gm_chronicle`,
  `gm_prop`) runs before the game's scripts on that object. It must answer `SCRIPT_CONTINUE`, or
  the game's own handling of that trigger does not happen.
- To take a trigger over on purpose, attach last (or list last in the template) and answer
  `SCRIPT_OVERRIDE` only in the case you mean.
- A watcher that needs the result of the game's handler cannot read it in the same trigger: the
  game's script has not run yet. `gm_chronicle` looks one second later.
- Where an object gets scripts from two places (a template and a buildout row), check the order
  in game before relying on it: *unverified* which is attached first.
