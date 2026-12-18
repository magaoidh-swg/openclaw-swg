# The game keeps no customer service log as it ships

**The fact.** The game writes what administrators do, trades, credits from its named accounts, bank and
bazaar moves on the log channel `CustomerService`, and god mode on and off (with the account's login name
and the client's IP address) on `GodMode`. As the game ships, none of it lands anywhere: every `logTarget`
of `[SharedLog]` is commented out, in `localOptions.cfg` and in `logServerTargets.cfg`. The game's database
has no history table: `market_auctions` holds the listings as they are now.

Turning both logs on takes three lines in `exe/linux/localOptions.cfg` and a restart of the game, no new
image and no LogServer:

```
[SharedLog]
logTarget=file:logs/customerService.log{c-!CustomerService}
logTarget=file:logs/godMode.log{c-!GodMode}
```

**How it was found.** Read, not run (`src:` is swgsource-src `engine/`, `script/` is swgsource-dsrc,
`cfg:` is swgsource-configs `linux/`). What the game then writes, and where:

- **Who reads which file.** `cfg:servercommon.cfg:46` includes `localOptions.cfg`, and every process is started
  with `@servercommon.cfg` (`cfg:taskmanager.rc:1-9`); the LogServer also gets `@logServerTargets.cfg`
  (`cfg:taskmanager.rc:7`). A section that appears twice is one section and a key given twice keeps both values
  (`src:shared/library/sharedFoundation/src/shared/ConfigFile.cpp:410-415, 509-516`), so lines appended to
  `localOptions.cfg` add targets.
- **Each process writes a `file:` target itself.** Every process installs the file observer
  (`src:shared/library/sharedLog/src/shared/SetupSharedLog.cpp:69`) and opens each `logTarget=file:` of its
  configuration, `logTarget` and `logTarget0` to `logTarget19` (`LogManager.cpp:239-277, 282-321`), in append
  mode, relative to the folder it runs in, `exe/linux` (`FileLogObserver.cpp:50-71`). If a file cannot be
  opened the process stops (`FileLogObserver.cpp:69`, `FATAL`): the `logs` folder must exist and be writable.
  A process other than the LogServer flushes after each line (`SetupSharedLog.h:19`, `FileLogObserver.cpp:109-110`); the LogServer flushes on each turn of its loop (`LogServer.cpp:103`).
- **Or the LogServer writes it.** With `logTarget=net:<address>:44467` in `localOptions.cfg`, every process but
  the LogServer itself sends its lines to the LogServer (`SetupSharedLog.cpp:70-72`, port `44467` by default in
  `src:server/application/LogServer/src/shared/ConfigLogServer.cpp:34`), which writes them to the `file:`
  targets of `logServerTargets.cfg` with each sender's process name (`LogServer.cpp:116-125`). That file is
  inside the image.
- **A filter** is `{rule:rule…}`; a rule is `c` (channel), `d` (text) or `p` (process), then `-` (drop) or `+`
  (keep), then `!` (not) and text the field contains, or `*` (`LogObserver.cpp:32-95`). The last rule that
  matches decides. `{c-!CustomerService}` keeps only channels containing "CustomerService". The shipped
  `log.txt{c-profile:c-CustomerService:c-stderr}` would keep `GodMode`.
- **A line** is `<yyyymmddhhmmss>:<process>:<channel>:<text>`, then `:<attached text>` when the line carries
  some (`FileLogObserver.cpp:87-107`), the time in UTC (`LogManager.cpp:176-195`). A process is
  `<name>:<pid>` (`src:server/library/serverBase/src/shared/core/ServerBase.cpp:42`). A text is cut at
  16,384 characters (`LogManager.cpp:37, 167-172`).
- **Rotation.** A file rolls over to `<path>-2`, `-3` … at 2,000,000,000 bytes (`FileLogObserver.cpp:21,
  50-71`). Nothing else rotates it. With several processes appending to one file, a rotation that renames it
  leaves them writing to the renamed file: only one that copies and truncates works.
- **Every admin command a character runs is written, with its target and arguments.** A command of god level
  above 0 writes `Avatar:<account> has executed command <command> ><target oid>` with the arguments attached,
  or `doesn't have adequate level for command …` (`src:server/library/serverGame/src/shared/command/CommandQueue.cpp:1376-1392`,
  in `executeCommand`, the path of every command, `:178` and `:433`). The admin commands of `script/gm/cmd.java`
  are level 40 (`sys.shared/compiled/game/datatables/command/command_table.tab`, column `godLevel`):
  `/grantSkill`, `/setExperience`, `/grantBadge`, `/credits`, `/setFaction`, `/setName`, `/createStaticItem`
  and the rest. What such a command then did is written only by the commands whose script writes a line of
  its own (`/createStaticItem` `cmd.java:3657,3662`, `/editBankAccount` `:1462,1475`, `/revokeSkill` `:802`,
  `/gmWeapon` `:1886`, the quest tools `:3904,3938,3970`); for the others, the arguments are the record.
- **A god in god mode writes every command a second time**, whatever its god level:
  `Avatar: <account> executed command: (<target oid>) <command>`, with the arguments attached
  (`TangibleObject::forceExecuteCommand`, `src:server/library/serverGame/src/shared/object/TangibleObject.cpp:3766-3779`,
  while `getClient()->isGod()`). So an admin command run through the command queue is written twice, its
  `has executed command` line first, and every command a god's client sends by itself is written too: on the
  deployed NGE server an inventory open wrote eleven `getAttributesBatch` lines in a minute (#389). The client's
  own requests for what a window shows are of god level 0 and their handlers only answer the asking client
  (`command/CommandCppFuncs.cpp`: `commandFuncGetAttributes`, `commandFuncGetAttributesBatch`,
  `commandFuncRequestDraftSlots`, `…Batch`, `commandFuncRequestResourceWeights`, `…Batch`,
  `commandFuncRequestManfSchematicSlots`, `commandFuncRequestCharacterSheetInfo`).
- **A god's console** writes `Avatar:<account> executing command: <text>` (`core/Client.cpp:978`,
  `command/CommandCppFuncs.cpp:645`); one who is not a god, `CheatChannel:<account> tried to execute a console
  command but they are not a god` (`core/Client.cpp:983`).
- **`<account>`** is `Player <name>(<oid>) StationId(<n>[ isGod| isSecure][ isFreeTrial])`
  (`object/PlayerObject.cpp:4739-4783`). The station id is printed unsigned (`%u`): a station id the database
  holds as negative is written plus 2^32.
- **God mode** writes `[<account login name> : <character> : <oid> : <IP address>] /setGodMode on success.`,
  `off success.`, or `… failed because …` (`core/Client.cpp:2044-2148`).
- **A script's line** is `<sub channel>: <text> (from <oid of the script's object>)`, with `%TU` and `%TT`
  replaced by account descriptions (`script/base_class.java:1746-1749`,
  `src:server/library/serverScript/src/shared/ScriptMethodsDebug.cpp:219-281`).
- **Trades and credits:** `Trade:<account> received <item> from <account>` (`trading/ServerSecureTrade.cpp:498-623`,
  an item as `NonPlayerObject <name>(<oid>) <template>`, `object/ServerObject.cpp:7453`);
  `Money: cash|bank transfer from … to …, amount <n>, total <n>`, a named account (`betaTest`,
  `customerService`…) named as itself (`object/ServerObject.cpp:4805, 4851, 4897, 4936`). Some lines name the
  account's login name (`Skill: Account <login> CharacterId <oid> …`, `object/CreatureObject.cpp:3665, 3771`).
- **A station id is printed in many forms, any account's, not only in an account description** (#416):
  the Chronicles write `<category>: player=(<oid>,<name>,<station id>) …`, the id signed as the database holds
  it (`script/library/pgc_quests.java:2133`, categories `chronicles_progression`, `chronicles_quest`,
  `chronicles_reward`); a structure's pack-up writes `station_id (<n>)` and its admin list as `|<n>|<n>|`
  (`script/structure/permanent_structure.java:964-1042`); the central server writes `stationId <n>`,
  `station ID <n>`, `account <n>`, `SUID <n>` and a transfer's `[<n>, <galaxy>, <name> (<oid>)]`
  (`src:server/application/CentralServer/src/shared/CentralServer.cpp:1709`, `LoginServerConnection.cpp:138-279`,
  `CharacterCreationTracker.cpp:75`, `TransferServerConnection.cpp:78`, `GameServerConnection.cpp:409`). Seen on a
  running game for the Chronicles form.
- **Not written:** the server console (how this service reaches the game: `runScript gm.gm_bridge …`) writes no
  `Avatar` line; a change made straight in the database or by code in the game writes nothing.

**What it means for us.** The audit report reads the game's two cfg files from its container, says each log is
off, on or not known, and, for each log that is on, reads its newest 4 MB with `tail -c` in the game's
container and shows the team's lines with character names only: never an account's login name, a station id
or an address ([the design](../design/game-master.md#the-audit-report)). An admin command written twice is shown once, and the client's own requests in god mode (`CLIENT_HOUSEKEEPING` in `packages/core/game-log.ts`) are counted in one line and listed only when asked; any other command of a god in god mode is shown, as a command in god mode. It needs nothing a deployment does not
have beyond the three lines above; a volume for `exe/linux/logs` keeps the files when the container is made
again. Everything above is read in the source and *unverified* on a running game until the first lines are
seen on a server that has the logs on (#333).
