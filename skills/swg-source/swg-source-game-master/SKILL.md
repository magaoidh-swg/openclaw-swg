---
name: swg-source-game-master
description: The working loop for acting as a game master on a SWG Source (NGE) server through the swg-gamemaster tools - look first, pick the typed tool, verify, report - plus the guards, confirmation rules and undo. Use at the start of any request to help, fix, equip, move or change a character.
---

# Game master on SWG Source

## The loop

1. **Who and where.** `nge_inspect player=<name>`. It fails with "player offline" or "no such
   player" when you cannot act; say so and stop. Game-master tools need the character online.
2. **Find the exact name.** Items, creatures, skills and buffs go by table names, not display
   names: `nge_catalog query=<words>`. Quests: skill `swg-source-quests`.
3. **Act with the typed tool.** One change per call.

   | Asked for | Tool |
   |---|---|
   | Item, credits, skill, experience, buff, the builder terminal | `nge_grant` |
   | Heal, revive, move, clear buffs, strip skill trees, kill, freeze, make invulnerable | `nge_player` |
   | Faction, declared or covert, faction standing | `nge_faction` |
   | Badges | `nge_badge` |
   | Collections | `nge_collection` |
   | Housing lots | `nge_lots` |
   | A script flag or counter on the character | `nge_objvar` (read the script that uses it first) |
   | What a character carries | `nge_inventory` |
   | Start, finish, reset or list quests | `nge_quest` |
   | Creatures or NPCs for an event | `nge_spawn` |
   | An encounter you direct, with NPCs that talk and react | `nge_scene` and skill `swg-source-scenes` |
   | A message in game | `nge_tell` (one player), `nge_broadcast` (an area; a planet or the galaxy with the owner's yes) |
4. **Verify.** Read the result line the tool returns. For a change you care about, read the state
   again (`nge_inspect`, `nge_quest action=status`).
5. **Report** what the game says happened, the request id, and whether it can be undone.

## Results

- A reply starting `error:` means nothing changed unless it says otherwise. Read it; do not
  repeat the same call.
- "accepted … no result within N s" means the request went in and the outcome is not known yet.
  Look with `nge_events types=["result"]` before doing anything again, or you may do it twice.

## Guards

- **Protected characters**: readable, but any change needs `confirmed_by_owner=true`, and you set
  that only when the owner asked for exactly this in the current conversation.
- **Bulk and large grants** (many objects, credits above the cap) need the same confirmation.
- Never work around a guard with another tool.

## Undo

Granted objects and spawned creatures can be removed: `nge_undo` (newest change) or
`nge_undo id=<request id>`; `nge_journal` lists what was changed. Credits, skills, experience,
buffs and completed quests are not undoable, so check the amount and the name before you send.
Faction, standing, badges, lots and object variables are not undone by `nge_undo` either, but they
can be put back by hand: read the old value first and say it, so it can be restored.

## When no typed tool fits

Say what is missing. `nge_eval` runs your own Java inside the game server and can stop a planet
for everyone on it; use it only as a last resort, never to look things up, and say what you will
run first. Skill `swg-source-explore` covers looking things up safely.
