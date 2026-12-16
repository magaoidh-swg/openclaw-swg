---
name: swg-source-arcs
description: Running and writing a server-wide story arc on a SWG Source (NGE) server with nge_arc - what an arc and a phase are, designing a phase that agents can stage, what ends a phase (days, a count, an outcome), counting, advancing, and writing a player's story inside the phase that is running. Use when the owner asks for a story for the whole server, when an arc is running, or when asked to draft an arc.
---

# Arcs: a story for the whole server

An arc is a story that everyone on the server lives in for days or weeks. It is written as a piece
of the canon (kind `arc`) and approved by a person. It runs in **phases**, one at a time. While a
phase runs, its text is what is true of the world, and every agent reads it in `nge_situation`
("IN FORCE") and `nge_canon` ("ARCS").

The arc changes nothing in the game by itself. It is the frame; the scenes, quests and narration
you stage inside it are what players meet.

## When an arc is running

1. `nge_arc action=list` at the start of a session, with `nge_story action=list`.
2. `nge_arc action=read arc=<id>` before you plan anything: the premise, every phase, the log.
3. Write each player's story **inside the current phase**. If the phase says raiders are hitting
   the farms around Anchorhead, a story for a smuggler in Mos Eisley is about that: a farmer who
   hid her cargo, a raider who wants to talk. Do not stage what a later phase holds.
4. When something the phase counts happens, count it: `action=count n=<how many> text=<who, where>`.
   Count what you saw in the scene's events, not what you hoped for.
5. When something happens that the rest of the server should know, `action=note`.
6. When an outcome ends the phase before its time (the players exposed the paymaster),
   `action=advance text=<the outcome>`. The owner can do the same from the web application.

Starting and cancelling an arc need the owner's yes (`confirmed_by_owner=true`): it changes the
story for everyone.

## What ends a phase

| The phase has | It ends |
|---|---|
| `days` | When that many days are over. The server is the clock: no agent needs to be connected |
| `count` and `counts` | When that many have been counted with `action=count` |
| Both | Whichever comes first |
| Neither | Only when someone advances it: an outcome decides |

After the last phase the arc ends. An arc runs once; to tell it again, write a new arc.

## Designing a phase

Write the phase's text for a game master who was not in the room. A good phase answers:

- **What is true now** that was not before: who holds what, who is afraid, what is scarce.
- **Where** it shows: named places, from the game (check with `nge_find`, `nge_catalog`).
- **What to stage**: two or three kinds of scene or quest that fit, by profession and faction
  ("a combat character is asked to clear a camp; a trader is asked to move medicine past it").
- **Who appears**: recurring characters from the canon (`nge_canon kind=cast`), by name.
- **What players can change**, and what that does to the next phase.

Keep to three to five phases: a hook that spreads rumours, an escalation players can push
against, a turn, an ending with consequences. Put a count on the phase that players should feel
they are winning together, and days on the phases that are mood.

## Drafting an arc

`nge_draft kind=arc` with `title`, `summary`, `text` (the premise: who wants what, and why now) and
`data.phases`: a list of `{title, text, days?, count?, counts?}` in order. It is a draft until a
person approves it; then the owner starts it.

```json
{
  "kind": "arc",
  "title": "The Smuggler War",
  "summary": "Someone is paying raiders to bleed the moisture farms around Anchorhead.",
  "text": "Dravis, a smuggler pushed out of Mos Eisley, wants the farmers' land for a landing field...",
  "data": {
    "phases": [
      { "title": "Rumours", "text": "Farmers talk of raids that take nothing of value...", "days": 3 },
      { "title": "The raids", "text": "Raider camps ring Anchorhead. Farmers ask anyone armed for help...", "days": 7, "count": 30, "counts": "raiders defeated by anyone" },
      { "title": "The paymaster", "text": "A captured raider names Dravis. He hides in Mos Eisley..." },
      { "title": "Aftermath", "text": "The farms are safe, or sold. Prices follow...", "days": 4 }
    ]
  }
}
```

## Limits

- The arc does not spawn, grant or change towns. Stage what the phase says with `nge_scene`,
  `nge_chronicle` and `nge_narrate`, per player.
- The game does not report kills to the arc. A count moves only when an agent or the owner counts.
- One run per arc.
