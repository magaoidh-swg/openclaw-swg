---
name: server-events
description: Use when asked to start one of the server's own world events on a SWGEmu (Core3) server - the GCW city landing (Darth Vader or Leia Organa lands at a city, walks through it and speaks to the crowd), or to say when the next one is due. Covers which cities, how to start one from the console, and what players see.
---

# Server events

Core3 ships its own scripted events. Starting one is better than building a
lookalike from spawns: it has the client's own dialogue, music and animations.

## City landing (GCW)

`screenplays/gcw/city_control_landing.lua`, screenplay `CityControlLanding`.

- **What players see:** the planet's controlling faction lands a shuttle at a
  city. For the Empire, Darth Vader, an elite novatrooper commander and
  novatroopers; for the Rebels, Leia Organa and Rebel commandants. The leader
  walks through the city giving a speech in spatial chat with animations (Vader
  uses force push and force choke), then they leave. Players nearby get an area
  broadcast when it lands and when it leaves. Nobody can be talked to: enlisting
  stays with the faction recruiters.
- **Cities:** 1 Coronet, 2 Bela Vistal (Corellia); 3 Theed, 4 Moenia (Naboo);
  5 Bestine, 6 Anchorhead (Tatooine). The planet must be enabled.
- **A player must be within 150 m** of the landing spot, or the shuttle is removed
  at once and nothing happens: start it at the city the player is in. Anchorhead
  and Moenia always get the Rebel landing (Leia), Bestine always the Imperial one
  (Vader); the other cities follow the planet's controlling faction.
- **Only one at a time.** A request while one is running, or for a disabled
  planet, is retried 20 minutes later.

### Starting one

1. `precu_online`: say who will see it, and pick a city near them (or random).
2. If the server has the magaoidh-swg profile (`precu_find pattern="function ServerProfile:cityLanding"`
   finds it), call it. The city number is optional:
   ```
   precu_lua name="ServerProfile:cityLanding" args=["3"]
   ```
3. On a stock server, do not call `CityControlLanding:spawnCityLanding` from the
   console: console arguments are strings, and it needs the city as a number.
   Install a two-line module with `precu_script put` and call that:
   ```lua
   CityLanding = {}
   function CityLanding:start(city) CityControlLanding:spawnCityLanding(tonumber(city), "true") return "ok" end
   ```
   `"true"` marks it manual, so it does not disturb the automatic schedule.
4. Watch `precu_logs` for the next minute: a Lua error means it did not start. Say so.

### The automatic schedule

Stock: a 15% chance 20 minutes after start, then a roll every 6 hours (4 hours after
a landing). The magaoidh-swg profile rolls 50% every hour. The schedule is not
visible from outside; answer "it is random" rather than guessing a time.
