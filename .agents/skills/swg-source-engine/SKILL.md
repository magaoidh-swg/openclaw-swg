---
name: swg-source-engine
description: How the SWG Source (NGE) game server works as far as swg-gamemaster needs - its processes and zones, scripts and triggers, script variables and objvars, datatables, string ids, the console and runScript, how the GM bridge's verbs are written and answered, how to compile a script to check it, and where to look a native up. Use when planning or refining an issue that touches the game, before reading or writing a script, and when a claim about the game needs a file and line.
---

# The SWG Source engine, as far as we need it

The game is a C++ server that runs Java scripts and loads compiled tables. This product adds a
few scripts (the GM bridge) and reaches them with console lines. Every fact below has its source
in [docs/knowledge/](../../../docs/knowledge/README.md): follow the link before you build on one.

## Where the sources are

| Repository | What to read there |
|---|---|
| [magaoidh-swg/swgsource-dsrc](https://github.com/magaoidh-swg/swgsource-dsrc) | Scripts, tables, templates, under `sku.0/sys.server/compiled/game/`: `script/` (Java), `datatables/` (`.tab`), `object/` (`.tpf` templates). Tables the client also has: `sku.0/sys.shared/compiled/game/datatables/` |
| [magaoidh-swg/swgsource-src](https://github.com/magaoidh-swg/swgsource-src) | The C++ server. Natives: `engine/server/library/serverScript/src/shared/ScriptMethods*.cpp` |
| [magaoidh-swg/swgsource-main](https://github.com/magaoidh-swg/swgsource-main) | `build.xml` (the build's targets) and `docker/` (the image) |
| [SWG-Source/configs](https://github.com/SWG-Source/configs) | The server's `.cfg` files |

They are other repositories. Read them; change them only through their own issues and pull
requests, with the smallest diff: they are forks of an upstream project.

## Facts

**Processes and zones.** A cluster is a central server, a planet server and game servers for each
zone, and login, chat and database processes. `game enumerate` on the console lists the game
servers that run, with a pid for each. A zone nobody has travelled to may not run at all:
[planets start when first visited](../../../docs/knowledge/planets-start-when-first-visited.md).
A zone that was started again is listed under a number it never had:
[a zone's restart is told by its process number](../../../docs/knowledge/a-zones-restart-is-a-new-process-number.md).
The service keeps which zones are up in one place, `packages/core/zones.ts`.

**Scripts and triggers.** A script is a Java class under `script/` that extends
`script.base_script`. Scripts are attached to objects (by a template, by a table row, or by
`attachScript`). A trigger (`OnAttach`, `OnObjectMenuSelect`, `OnLogin`, …) or a message
(`messageTo(object, "handlerName", params, delay, persisted)`) runs the method of that name in
each of the object's scripts in turn. A handler returns `SCRIPT_CONTINUE` or `SCRIPT_OVERRIDE`.
[A script attached last runs first](../../../docs/knowledge/script-attached-last-runs-first.md),
and the first that does not answer "continue" ends the trigger.

**State on an object.**
[Objvars are saved, script variables are memory](../../../docs/knowledge/script-variables-and-objvars.md).
What the bridge creates is not saved at all:
[nothing the bridge places is saved](../../../docs/knowledge/nothing-placed-is-saved.md).

**Datatables.** A `.tab` file is tab-separated text: column names, then types and defaults, then
rows. The build compiles it to an `.iff`, which is what the server loads (`dataTableOpen`,
`dataTableGetString`, …). [They have Windows line endings](../../../docs/knowledge/tables-have-crlf.md).
A changed table needs a build.

**Strings.** Text the client shows is mostly a string id (`@table:key`) that the client looks up
in its own files. [We cannot add one](../../../docs/knowledge/client-strings-cannot-be-added.md):
free text goes through a window, chat, mail, or a string that takes a parameter.

**Natives.** `script/base_class.java` (27,000 lines) declares every native a script can call.
[A native can be a stub](../../../docs/knowledge/natives-that-are-stubs.md), and
[bad input can stop the process](../../../docs/knowledge/bad-input-stops-the-process.md).

**The console.** `ServerConsole` sends one line to the central server and prints the reply.
`game any runScript <script> <method> <text>` calls `public String <method>(String)` of that
script on a game server; `game <pid> runScript …` on one process.
[The limits of one call](../../../docs/knowledge/console-call-limits.md).
[A console handler has no self](../../../docs/knowledge/console-handler-has-no-self.md).

## How a bridge verb is written and answered

The contract is [the bridge protocol](../../../docs/design/gm-bridge-protocol.md). In the game's
scripts:

| File | Holds |
|---|---|
| `script/gm/gm_bridge.java` | The console handlers. Each verb is a one-line public method that calls `handle(verb, query)`; `handle` parses the query, checks `id`, and either answers at once (`ping`, `whois`, `world`, `news`, `actor`) or hands the work to the player's script (`dispatch`) |
| `script/gm/gm_bridge_player.java` | Attached to every player at login (one line in `script/player/base/base_player.java`). Does the work of a player verb on the player's own game server and writes one `result` event |
| `script/library/gm_bridge_lib.java` | Parsing the query, bounded numbers, writing an event line to `logs/gm-bridge-events.jsonl` |
| `script/gm/gm_actor.java`, `gm_chronicle.java`, `gm_prop.java`, `gm_world.java`, `gm_news.java` | Scripts the bridge attaches to what it makes or watches |

The reply is one line, `OK <id> <text>` or `ERROR <id> <reason>`. For a player verb it is
`OK <id> accepted`, and the outcome is a JSON line with the same `id` in the events file, which
the service follows by byte offset (`drivers/swg-source/tail.ts`, `bridge.ts`).

## Compile a script to check it

A script change is not checked by reading it. In a checkout or a container where the game has
been built (so the compiled classes exist), compile the one file the way the build does
(`compile_java` in `build.xml`), into a scratch folder:

```bash
G=sku.0/sys.server/compiled/game
javac -encoding utf8 -Xlint:-options -implicit:none \
  -classpath data/$G -sourcepath dsrc/$G -d /tmp/check dsrc/$G/script/gm/gm_bridge.java
```

The image builds with JDK 11 (`docker/Dockerfile`). A clean compile says the names and types are
right, not that the verb works: that needs the game (skill `gm-in-game-test`). The service
compiles an `eval` body the same way (`drivers/swg-source/eval.ts`).

## Looking something up

1. **Is there a system for it?** [AGENTS.md](../../../AGENTS.md) section 7, then
   [game-systems.md](../../../docs/proposals/game-systems.md).
2. **How does the game itself do it?** Find the game's own script that does it (a GM command in
   `script/gm/cmd.java`, the QA tool, a terminal's script) and the library call it makes
   (`script/library/*.java`). Reuse that call.
3. **What does the native take?** Its declaration in `script/base_class.java`.
4. **What does it really do?** Its name in a `JF("name", …)` table in a `ScriptMethods*.cpp`,
   then the function. Do this for every native a design rests on.
5. **Write down what you found** in `docs/knowledge/`, with the file and line, and mark what you
   did not confirm as *unverified*.

Adding a verb: skill `swg-source-bridge`.
