# A shipped holiday has two switches, and one of them is not saved

**The fact.** A holiday the game ships is switched on in two places.

1. **A key of the configuration**: `[GameServer] halloween`, `lifeday`, `loveday` or
   `empireday_ceremony`, `"true"` or `"1"`. Only the configuration file sets it, so it holds from
   the game's start to its stop. Scripts read it with `getConfigSetting` to gate the holiday's own
   behaviour: Life Day's daily gifts and counters, Empire Day's guards and banners, Love Day's
   spawner.
2. **A universe-wide event**: `startUniverseWideEvent(name)` and `stopUniverseWideEvent(name)`.
   They edit a comma list on Tatooine's planet object. When the list changes, every game server
   creates or unloads the buildout objects tagged with that event: decorations, vendors, NPCs. The
   natives check neither the name nor the key. **The list is not saved**: a restart of the game
   empties it.

The game's own controller starts the event about ten minutes after a start when the key is on,
and stops it when the key is not set.

**How it was found.** Read, not run (`script/…` is in swgsource-dsrc, `src:…` in swgsource-src,
lines of `magaoidh` at `c3d0b16b`):

- The controller: `script/event/holiday_controller.java:13-29` (schedules the starts),
  `:214-339` (start when the key is on, stop when it is not set), `:93-213` (a god's spoken
  `halloweenStart` and the like, which refuse without the key, `:178-198`). It stands in Tatooine's
  buildout: `datatables/buildout/tatooine/tatooine_6_2.tab:197`.
- The natives: `script/base_class.java:26332-26347`;
  `src:engine/server/library/serverScript/src/shared/ScriptMethodsWorldInfo.cpp:1741-1782`;
  `src:engine/server/library/serverGame/src/shared/core/ServerUniverse.cpp:1194-1220`;
  `src:…/serverGame/src/shared/object/PlanetObject.cpp:2008-2175` (the list, and the callback that
  calls `ServerBuildoutManager::onEventStarted` and `onEventStopped`,
  `src:…/serverGame/src/shared/core/ServerBuildoutManager.cpp:1204`, `:1453`).
- Not saved: `m_currentEvents` is `server_np` in
  `src:engine/server/library/codegen/package_data.txt:229`.
- The key's other readers: `script/player/base/base_player.java:1907-1935`,
  `script/event/planet_event_handler.java:16-45`, `script/city/guard_spawner.java:36`,
  `script/systems/gcw/flip_banner.java:76`,
  `script/event/ewok_festival/loveday_disillusion_blaire_spawner.java:32`.

*Unverified in a running game*: that the decorations appear and go with the event, and that the
controller starts it again after a start.

**What it means for us.**

- The service starts and stops only the universe-wide event, and only of a holiday whose key is
  on (`packages/core/holidays.ts`). A holiday whose key is off is refused when an event names it:
  its decorations without its gifts, and stopped again by the controller, are not the holiday.
- It follows the canon every minute. After a game restart the controller turns a keyed holiday on
  again, and the service turns it off again within a minute if no event is in force. A holiday no
  event names is left to the game.
- It needs the bridge verb `holiday` (bridge 4, specified on issue #154), not `eval`.
