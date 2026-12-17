# The game keeps no customer service log as it ships

**The fact.** The game writes what administrators do, trades, credits from its named accounts, bank and
bazaar moves on the log channel `CustomerService`, and god mode on and off (with the client's IP address) on
`GodMode`. As the game ships, none of it lands anywhere: the game's processes send their log to the LogServer
only with `[SharedLog] logTarget=net:<LogServer>:44467` in `localOptions.cfg`, which is commented out, and the
LogServer writes a channel to a file only with a line such as
`logTarget=file:logs/customerService.log{c-!CustomerService}` in `logServerTargets.cfg`, which is commented out
too. Some admin commands write no customer service line even when it is on: `/grantSkill`, `/setExperience`,
`/grantBadge`, `/setFaction`, `/setName`, the resource creators, and perhaps `/credits` (*unverified*: the
engine command it queues). The game's database has no history table: `market_auctions` holds the listings as
they are now.

**How it was found.** Read, not run (issue #333's research; `script/…` in swgsource-dsrc, `src:…` in
swgsource-src, `cfg:…` in swgsource-configs `linux/`):

- `script/base_class.java` `CustomerServiceLog`; `src:engine/server/library/serverScript/src/shared/ScriptMethodsDebug.cpp`
  (written with `alwaysLog`); `src:…/serverGame/src/shared/core/Client.cpp` (`GodMode`, the console's
  `Avatar:` lines); `src:…/serverGame/src/shared/trading/ServerSecureTrade.cpp` (`Trade:`).
- `cfg:localOptions.cfg` (`[SharedLog]`, `#logTarget=net:HOSTIP:44467`), `cfg:logServerTargets.cfg` (every
  file target commented out), `cfg:taskmanager.rc` (the LogServer runs).
- The unlogged commands: `script/gm/cmd.java`.

**What it means for us.** The audit report reads the game's two cfg files from its container and lists each
of these records as off, on or not known under "Not covered" ([the design](../design/game-master.md#the-audit-report)).
Turning them on is a change to the game (a net target in the deployment's custom cfg, file targets in the
image or spliced by the entrypoint, a restart, rotation), not made until the owner approves it (#333). The
`GodMode` lines carry an IP address: a reader drops it before anything is stored.
