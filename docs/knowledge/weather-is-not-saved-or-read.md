# The weather is not saved, and no native reads it

**The fact.** `setWeatherData(int index, float windX, float windZ)` is a real native: it sets the
weather of the planet whose game server runs it (index 0 clear, 1 mild, 2 heavy, 3 severe), and a
proxy forwards it to the planet object's authoritative server. Players see it at their next time
sync, within about 30 seconds, and only when the index changed (a change of wind alone is not
sent). It is **not saved**: every planet starts clear after a restart. **No script native reads
it**: `PlanetObject::getWeather` exists in C++ but has no script binding. **Nothing in the game
changes it on its own**: the only callers are the god command `/admin setWeather` and a beta test
script.

**How it was found.** Read in the game's source by the game-side agent (issue #213):
`ScriptMethodsTerrain.cpp:583-600` (the native), `PlanetObject.cpp:331-345` (`CM_setWeather`),
`PlayerCreatureController.cpp:1878-1902` (the 30-second sync, index only),
`codegen/package_data.txt:213` (`m_weatherIndex` is `server_np`: not persisted),
`gm/cmd.java:4408-4440` (`/admin setWeather`). How each index looks on each planet is *unverified*
until a test character sees it.

**What it means for us.**

- The bridge verb `weather` (bridge 3) answers what **it** set, kept in a script variable of the
  planet object that a restart clears with the weather; `was=` in its reply is what the undo sets
  again ([the protocol](../design/gm-bridge-protocol.md#weather-a-planets-weather-bridge-3)).
- The service holds a weather as a world change and sets it again after a restart, as it places
  other changes. A weather set with `/admin setWeather` is not seen, and the World page says so.
- A set weather stands until it is set again or the game, or the planet's zone, restarts: no
  script of the game resets it.
