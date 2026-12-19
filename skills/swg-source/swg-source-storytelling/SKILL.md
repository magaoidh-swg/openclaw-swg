---
name: swg-source-storytelling
description: Planning a story for a player on a SWG Source (NGE) server so that it fits the world and the character - reading the situation (place, who holds it in the war, the character's profession and faction, who else is around), writing a short brief before any tool call, building up with a journey and waypoints, and adapting when others arrive. Use before staging a scene or writing a chronicle, and whenever asked for role-play, a story, an encounter or an event.
---

# Telling a story that fits

A story that ignores where the player is and who they are reads as tone deaf: a bounty hunter
appears from nowhere, for no reason, in front of Imperial guards who do nothing. Look first, plan
second, act third.

## 0. Remember

Your conversation ends; the player's story should not. This server keeps it for you.

- **When this turn refuses a request for the asker**, skip it and keep going with their adventure.
  Do not retry a refused request. For a hunt, write a chronicle using quarry already in the world
  and a waypoint. When you can verify a trailhead but have no exact sighting, mark the trailhead
  and let the player track the quarry. If the turn refuses attached rewards, write without any attached
  rewards and without asking first. The game's normal experience is earned through play. Tell the
  player in one sentence that the quest has no added reward.

- **Before you plan a story for someone**, read them once in full: `situation full=true`.
  It adds what they chose and own: expertise, a pilot's career, what they wear and wield, their
  vehicles and ships, their home, city and guild, their war record, the places they have been. A
  story that knows a character flies for the Rebellion, or lives in a player city on Naboo, reads
  as written for them. If the weapon is marked OUT OF SCALE, do not plan a fight as the
  challenge: nothing you cast will survive it. Plan a chase, a choice or a conversation.
- **Every session starts with** `story action=list`. It shows the open stories and which of
  their players are online now. Read the one you are about to continue (`action=read`): the brief,
  and the log of what has happened.
- **A new story starts with** `story action=open`, with your brief, before the first call that
  changes anything. Pass its id as `story=` to `scene` and `chronicle`; what they create
  is logged for you.
- **After each beat**, one `action=note`: what happened, what the player chose, what an NPC
  promised, what should come next. Write it for a reader who was not there. Names, places, debts.
- **When the plan changes**, `action=brief`. **When it ends**, `action=close` with the outcome, `result` (done, failed or abandoned) and
  the thread left hanging. Closing a story of the lore the server still runs stops it: what it placed is taken out and its
  quest leaves the journal, as when the player gives it up. A story is its character's: starting, restaging or closing one
  for another player is held as anything that touches another player is, and one whose hunt spawns creatures or whose
  scene fights is held as a scene is. Closing or restaging a running story, or directing an actor, from outside a turn
  waits for a person. Restaging a plain message, or a scene with nobody to defeat, completes its task: it is held as
  `chronicle action=advance` is.

A returning player's quest is still in their journal, but the NPCs and creatures you staged are
not. When a story's player is online again, read the log, check `chronicle action=status`, and
stage again what their current task needs.

## 1. Look

`lore` first: what the people who run this server have written about its world. The setting,
the themes in force (each with until when, where it has an end; one marked `coming:` begins within
seven days), server events that are running or near, and how many characters, places and
playable stories there are to use (`kind=cast`, `kind=place`, `kind=story`). Use a character
who exists before you invent one, and do not contradict a theme or an event. An approved playable
story is a whole story already written and checked: read it with `lore id=<id>`, and start it for the
character with `story action=start plan=<id>` rather than writing one like it. An offline start appears in `story action=list` for seven days. Cancel it with `story action=cancel plan=<id> player=<name>`. A line that ends with
planets, such as `[naboo, rori]`, applies only there; `lore planet=<planet>` (with `kind=` too)
keeps only what applies on that planet.

Then `situation player=<name>`. Read every part.

| You read | It tells you |
|---|---|
| WHERE | The stage. A cantina in Mos Eisley, open desert, a player's city, indoors: each allows different things. Indoors and in cities, keep fights small or lead the player outside first |
| WAR | Who holds this place. Under an Imperial hold, stormtroopers patrol and Rebels whisper; under a Rebel hold the reverse. Contested ground is tense, and a story can be about that |
| CHARACTER | Who the story is for. Profession, faction, species and what they are doing now |
| NEARBY | Who would see it. Other players, guards, vendors, hostile creatures |
| IN FORCE | Themes, server events and arcs from the lore that apply now on the character's planet (or everywhere), and `setting:` lines true of this planet. Colour the story with them. A `coming theme:` line begins within seven days: a story may lead into it, but it is not true yet. What is written for other planets is left out, and so is a theme, an event or an arc written for another side or other levels than this character's: the service decides that from what the game reports, so what you see is what is for them. What the game could not say (the planet, the side, the level) hides nothing: the heading says which, and each line then ends with who and where it is for, such as `[tatooine; side rebel; levels 20 to 40]`. Its `news:` lines are what people on this planet have lately heard (an arc's turn, a story someone finished): a character in your scene can know it and mention it |
| SETTING | What the owner says is true of this server's world. It overrides your assumptions |

Add `inspect` and `quest action=list` when the story should pick up what the player has
been doing.

## 2. What each fact should change

- **Profession.** Write for what the character can do and cares about. A smuggler is offered a
  run and a double-cross, a medic a patient, an entertainer a patron and a rival, a trader a
  shortage or a stolen shipment, a bounty hunter a mark, an officer or commando a mission, a spy
  a secret. Combat for those who fight; talk, travel, craft and discovery for those who do not. Do
  not send a trader or an entertainer into a hard fight.
- **Faction.** An Imperial character is not asked to help Rebels, unless the story is a
  temptation or a trap and you mean it. A neutral character can be courted by both sides. Declared
  special forces are known faces: enemies react on sight.
- **Jedi.** Follow SETTING. Where Jedi are rare and hunted, a Jedi does not walk around openly
  without the world noticing: witnesses stare, informants talk, hunters come later. That is story
  material, not an obstacle. Never have a random NPC treat a Jedi as ordinary on such a server.
- **Level.** It sets the strength of anything the player fights (see the scenes guide), and how
  far from a city a journey can safely go.
- **The war here.** Use the side that holds the region for patrols, checkpoints, informants and
  propaganda. Do not stage open Rebel activity under an Imperial hold without consequences, or
  the reverse.
- **What they are doing.** In combat, away from keyboard, performing, crafting, in a group
  mid-hunt: wait, or open with something that fits around it. Never interrupt a fight.
- **Others nearby.** Other players see and hear everything in spatial chat and can attack what you
  spawn. Decide before you start: include them (address them too, give them a side), or lead the
  player elsewhere first. Guards and hostile creatures nearby will join any fight.

## 3. The brief

Write this before the first call that changes anything, save it with `story action=open`, and
keep to it. A few lines.

```
For:        <name>, <profession> <level>, <faction>, <species>
Here:       <place>, <who holds it>, <indoors/outdoors, day/night>, <who is nearby>
Premise:    one sentence. Why does this happen to this character, here, now?
Hook:       how it reaches them (a comm call, a stranger's whisper, a mail, a found object)
Journey:    where it sends them, in one to three legs, and what each leg adds
Turn:       what changes: a betrayal, a discovery, a choice
Ending A/B: how it ends if they fight or help; how it ends if they refuse or walk away
Witnesses:  what other players nearby will see, and how they can join or be kept out
Limits:     no rewards beyond <...>; nothing in <...>; stop if they say stop
```

If you cannot fill in Premise from what `situation` told you, you have not looked enough.

## 4. Build up

A story that happens on the spot is an ambush, not a story. Give it shape:

1. **Hook.** Small and personal. One line, one comm call, one mail. Let the player answer or
   ignore it.
2. **Journey.** Send them somewhere with a waypoint and a reason: `chronicle` puts the legs in
   their journal with waypoints (guide `swg-source-chronicles`). Something should be learned or
   change on each leg.
3. **Scene.** At the place, stage the encounter (guide `swg-source-scenes`). The people there
   should already have been mentioned.
4. **Turn and ending.** Then narrate the outcome (`narrate`) and leave a thread for another
   day: a name, a debt, a warning.

To point a player at a place without writing a quest, give them a waypoint: `player
action=waypoint planet=<planet> x=<x> z=<z> name="The old well"`. It stays in their datapad until
you take it back (`player action=waypoint_remove waypoint=<id>`, or `undo`), so take back the
ones a finished story no longer needs. Where the story needs the player to decide, ask in a window
(`ask`, guide `swg-source-scenes`).

Short is fine. Hook, one leg, one scene, an ending is a complete story in fifteen minutes.

## 5. While it runs

- Read `scene_events` and take what the player says and does seriously. If they refuse,
  bargain or attack the wrong person, that is now the story. Use Ending B; do not force A.
- Read `situation` again when the player has travelled, or when `near` events show someone new
  has arrived.
- Keep the names, facts and promises you have made, and note them in the story as you make them.
  Contradicting yourself breaks it faster than anything.

## 6. Tone

- The setting is Star Wars at the time of the Galactic Civil War: worn, dangerous, ordinary people
  under occupation and rebellion. No modern idiom, no jokes about the game, no mention of being
  an AI, a game master or a tool.
- NPCs want things: money, safety, revenge, to be left alone. They are not there to hand out
  tasks.
- Never decide what the player's character thinks, feels or does.
- Do not use the films' main characters as actors. A comm call from a known figure is a rare
  thing; keep it rare.
- Small stakes told well beat galaxy-saving plots.
