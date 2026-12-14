# What you can ask Holocron: SWGEmu Pre-CU

Staff talk to the dungeon master with an in-game `/tell` to its character name (`Holocron`
in these examples). It answers in tells: short, plain text. Only characters on the channel's
`allowFrom` list reach it, and each one has their own conversation, so "undo that" or "now
make them attack" refer to what you asked last.

On a Core3 server the agent works by **reading the server's own Lua scripts** and then
**running small Lua snippets on the live server**, each with an undo. Scenes and encounters
go through the DungeonMaster screenplay of the magaoidh-swg Core3 fork when the server has it.
The replies below are illustrative: names, numbers and object ids come from your server.

Under each example, *How* names the tools the agent uses.

## Spawning creatures and NPCs

```text
/tell Holocron spawn two rancors 30 m north of me, facing me, but passive until I say go
Holocron tells you: Two rancors (level 54) 30 m north of you, tagged pit. They are passive. Say go and they attack you.

/tell Holocron go
Holocron tells you: Both rancors are on you.

/tell Holocron clean up the pit
Holocron tells you: Swept event pit: two rancors despawned.
```

*How:* `precu_online` for your position, the find-a-template skill for `rancor`,
`DungeonMaster:spawn` / `attack` / `sweep` through `precu_lua`.

```text
/tell Holocron put a stormtrooper patrol on the Bestine starport steps, 4 troopers, looping
Holocron tells you: Four stormtroopers (level 25) patrolling a loop on the starport steps, tagged bestine_patrol. Nearby: Tobin, Kira. Say clean up when done.
```

## Granting items, credits and skills

```text
/tell Holocron give Kira a T-21 rifle and 5000 credits, she lost hers to a bug
Holocron tells you: Gave Kira a T-21 rifle (id 281474977812345) and 5000 credits. Both are journalled; say undo to take them back.

/tell Holocron give Tobin Novice Marksman
Holocron tells you: Tobin now has combat_marksman_novice. He had 18 free skill points; 14 left.
```

*How:* the gear-a-character and grant-skills skills; `precu_eval` with `giveItem`,
`addCashCredits` and `awardSkill`, each with an undo snippet.

Large grants (many items, a lot of credits) and anything on a protected character ask for
the server owner's confirmation first.

## Events and scenes

```text
/tell Holocron run a city landing in Theed, Kira is there
Holocron tells you: Started the city landing at Theed (city 3). Naboo is Imperial, so Vader lands. Kira is 60 m from the landing pad.

/tell Holocron make it a sandstorm on Tatooine
Holocron tells you: Tatooine weather set to 4 (sandstorm). Say clear skies and I will set it back to auto.

/tell Holocron set up a scene: a Jawa trader at my position who says "Utinni! Good prices!" every 30 seconds for 5 minutes, then leaves
Holocron tells you: Jawa trader at your feet, tagged jawa_shop. He speaks every 30 s and despawns in 5 minutes.
```

*How:* the server-events skill (Core3's own `CityControlLanding`), DungeonMaster `weather`,
`spawn`, `say` and `eventStart` for timed steps.

## Fixing character issues

```text
/tell Holocron Tobin is stuck inside a wall in the Mos Eisley cantina
Holocron tells you: Moved Tobin to the cantina entrance (Tatooine 3530, 5, -4800). He was in cell 1082893 at a point outside the walls.

/tell Holocron Kira is incapacitated and can't clone, revive her
Holocron tells you: Revived Kira at full health. She had 3 wounds left on action; cleared.

/tell Holocron why can't Tobin learn Pistoleer 2?
Holocron tells you: He has no free skill points: 250 of 250 used. Surrendering a Brawler box would free 12.
```

*How:* the teleport-and-locations skill, `precu_eval mode=read` to inspect the character
(`inspect("Tobin")`, skills, wounds, position), then a change with its undo.

## Recovering items

```text
/tell Holocron Kira says her bank lost her Krayt pearls after the restart
Holocron tells you: Kira's bank has 0 pearls. Her house in Bestine has a crate with 2 Krayt dragon pearls; I think she stored them there. Want me to move them to her bank?

/tell Holocron no, she sold them by mistake. Give her two back.
Holocron tells you: Gave Kira two Krayt dragon pearls. Journalled as a replacement; say undo to remove them.
```

*How:* `precu_eval mode=read` with `inspect(..., depth)` over inventory, bank and structures;
`precu_sql` for character and structure rows; `precu_journal` to see whether a past
game-master change took it. A replacement is a fresh item granted with the same template
and, where the fork's setters allow, the same stats.

## Looking things up

```text
/tell Holocron who is on and where?
Holocron tells you: 3 online. Kira: Naboo, Theed. Tobin: Tatooine, Mos Eisley. Ann: Corellia, Coronet.

/tell Holocron what drops Krayt pearls?
Holocron tells you: The krayt pearl loot group. Giant canyon krayts and ancient krayts carry it (scripts/mobile/tatooine/). Want the drop chances?

/tell Holocron when is the next city landing?
Holocron tells you: It is random: a roll every hour. I can start one now if you want.
```

*How:* `precu_online`, `precu_find` and `precu_read` over the Lua scripts and the server's docs.

## Messages and server care

```text
/tell Holocron tell everyone online the server restarts in 15 minutes
Holocron tells you: Sent to Kira, Tobin and Ann.

/tell Holocron mail Ann that her bug report was fixed
Holocron tells you: Ann is offline, so I mailed her: Your bug report about the Coronet elevator is fixed.

/tell Holocron is the server healthy?
Holocron tells you: Up 3 days, READY, 3 online, last save 6 minutes ago. No errors in the last hour.

/tell Holocron double XP this weekend
Holocron tells you: Wrote an XP override (2x) to config-gm.lua. It takes effect at the next restart, which needs nobody online and a fresh backup. Tell me when the server is empty.
```

*How:* `precu_tell` (system message online, mail offline), `precu_status`, `precu_logs`,
`precu_override` for lasting changes, `precu_backup` and `precu_restart`.

## What it will not do on its own

- Change a **protected character** (the owner's own) without the owner's confirmation.
- Delete objects, or run Lua that needs `os` or `io`, without confirmation and a backup.
- Restart a server while anyone is online, or without a backup from the last 15 minutes.
- Act on a character nobody named.
