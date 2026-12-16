# What you can ask Holocron: SWG Source NGE

Staff talk to the game master with an in-game `/tell Holocron …` (the name is the
`agentChatName` setting). The server's ChatServer hands the tell to the agent and tells you it
was delivered; the answer comes back as tells from `Holocron`. Only characters on the
channel's `allowFrom` list reach it, and each one has their own conversation, so "undo that"
refers to what you asked last.

On an NGE server the agent works through the **agent bridge**, a Java script in the server's
dsrc that takes a fixed set of verbs: grant, player fixes, spawn, undo, tell. It looks things up
in the server's datatables, Java scripts and Oracle database. When no verb fits, it writes a
short Java method, which the server compiles and runs live (`nge_eval`), with a second method
that reverses it. On Pre-CU the agent writes Lua for almost everything; here it reaches for a
verb first and Java only when it has to. The replies are illustrative: names, numbers and
object ids come from your server.

Under each example, *How* names the tools the agent uses.

## Spawning creatures

```text
/tell Holocron spawn five womp rats around me, level 3, the new players want something to shoot
Holocron tells you: Five womp rats (level 3) within 15 m of you. Say undo when you are done and I will remove them.

/tell Holocron undo
Holocron tells you: Removed the five womp rats.

/tell Holocron put a krayt dragon 40 m from Kira
Holocron tells you: One greater krayt dragon (level 90) within 40 m of Kira. She is level 34; it will kill her. Still want it?
```

*How:* `nge_catalog kind=creature` for the name in `creatures.tab`, `nge_spawn` (1 to 20
creatures around a character, optional level and radius), `nge_undo` to despawn.

## Granting items, credits, skills and XP

```text
/tell Holocron give Kira a Bowcaster and 50000 credits
Holocron tells you: Gave Kira weapon_bowcaster_02_01 (Bowcaster) and 50000 credits. The bowcaster can be undone; credits cannot, so tell me if that was wrong.

/tell Holocron give Tobin 20000 combat XP
Holocron tells you: Gave Tobin 20000 combat_general XP.

/tell Holocron Tobin needs the Medic expertise box he paid for
Holocron tells you: Gave Tobin expertise_me_heal_1 (Improved Healing). He has 2 expertise points left.

/tell Holocron give me a frog
Holocron tells you: A character builder terminal is in your inventory.
```

*How:* `nge_catalog` to find the right name in `master_item.tab`, `skills.tab` or
`buff.tab`, then `nge_grant` with kind `static_item`, `template`, `credits`, `xp`, `skill`,
`buff` or `frog`.

More than 10 objects at once, more than a million credits, or anything for a protected
character waits for a person to approve it in the web application.

## Events and scenes

```text
/tell Holocron start an ambush on Kira and Tobin outside Anchorhead: 8 Tusken raiders, level 20, then tell them "The sand people are on the move"
Holocron tells you: Eight Tusken raiders (level 20) around Kira, and I sent Kira and Tobin the warning. Say undo to remove the raiders.

/tell Holocron give everyone in the event the Holocron Hunter buff
Holocron tells you: There is no buff by that name in buff.tab. The closest are holocron_heal and event_crafting_bonus. Which one?
```

*How:* `nge_spawn`, `nge_tell`, `nge_grant kind=buff`, and `nge_qatool` for anything the
game's own QA tool does. Scenes are simpler than on Pre-CU for now: spawns around a
character and tells, without patrols, speech or timed steps.

## Fixing character issues

```text
/tell Holocron Tobin fell through the floor of the Theed palace
Holocron tells you: Moved Tobin to the Theed palace entrance (Naboo -5486, 6, 4380).

/tell Holocron Kira is stuck dead and the cloning window won't open
Holocron tells you: Revived Kira at full health where she fell.

/tell Holocron Tobin has a debuff that never wears off
Holocron tells you: Cleared all buffs and debuffs on Tobin. He will need to recast his own buffs.

/tell Holocron Kira respecced but still has her old Smuggler skills, remove them
Holocron tells you: Removed 14 skills starting with class_smuggler from Kira. This cannot be undone with undo; I can grant them back one by one if needed.

/tell Holocron why does Tobin's quest journal still show the Legacy step he finished?
Holocron tells you: His quest state has task 6 active but task 7 complete. I can mark task 6 complete; the undo would set it active again. Go ahead?
```

*How:* `nge_player` with `warp` (scene and coordinates), `revive`, `heal`, `clearbuffs` or
`revoke_skills` (by prefix); `nge_find` and `nge_read` for where a place is or how a quest
works; `nge_eval mode=read` to look at the character, then `nge_eval` with an undo body to
fix it.

## Changes no verb covers

```text
/tell Holocron flag Kira and Tobin for stage 2 of the holocron hunt
Holocron tells you: Set magaoidh.event.holocron = 2 on Kira and Tobin. Say undo and I remove the flag.

/tell Holocron how many lots does Ann have free?
Holocron tells you: Ann uses 7 of 10 lots: a large house (5) and a harvester (2).
```

*How:* `nge_eval`, which compiles a Java method and runs it on the player's game server
(`self` is the player), or in console context when no player is named. `read` mode is
checked to change nothing. `change` mode needs an undo body, which `nge_undo` runs. Anything
touching files, processes or deleting objects waits for a person's approval and takes a
backup first.

## Recovering items

```text
/tell Holocron Kira lost pieces of her heroic jewelry set after a crash
Holocron tells you: The world database still lists the necklace and bracelet in her inventory, but both rings are marked deleted since yesterday 21:14. Want me to grant replacements?

/tell Holocron yes
Holocron tells you: Gave Kira both rings again. Both are journalled; say undo to remove them.
```

*How:* `nge_sql` (read-only) against the Oracle world database to find the character's
objects and their containers, `nge_catalog` for the item, `nge_grant` for a replacement.
The agent never edits Oracle directly.

## Looking things up

```text
/tell Holocron who is online?
Holocron tells you: 2 online: Kira, Tobin.

/tell Holocron is the server ok?
Holocron tells you: Cluster ready, 10 planets up, 2 online, last world save 4 minutes ago.

/tell Holocron what level does a Rancor spawn at?
Holocron tells you: rancor is level 59 in creatures.tab; bull_rancor 72, mutant_rancor 79.

/tell Holocron who logged in tonight?
Holocron tells you: Since 18:00: Kira (18:42), Tobin (19:10), Ann (19:55, logged out 20:30).
```

*How:* `nge_online`, `nge_status`, `nge_catalog`, `nge_find`, `nge_read`, `nge_events`
(logins and logouts), `nge_console` for CentralServer state.

## Server care

```text
/tell Holocron back up the world before the patch
Holocron tells you: Data Pump backup done: swgnge-20261214-2210-before-patch.dmp. It holds the world as of the last save, 3 minutes ago.

/tell Holocron restart the server
Holocron tells you: Not yet: Tobin is online. I restart only with nobody online and a backup from the last 15 minutes.
```

*How:* `nge_backup` (Oracle Data Pump), `nge_restart` with its guard.

## What it will not do on its own

- Change a **protected character** (the owner's own) before a person approved it.
- Grant more than 10 objects or a million credits at once before a person approved it.
- Write to the database: `nge_sql` is read-only.
- Restart while anyone is online, or without a backup from the last 15 minutes.
- Run `/qatool` as anyone but the configured staff characters.
