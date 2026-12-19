---
name: swg-source-scenes
description: Running a directed role-play scene on a SWG Source (NGE) server through the swg-gamemaster tools - spawn actors, load instant reactions, follow what the player says and does, speak and act for the NPCs, start and stop a fight on cue, narrate the ending, clean up. Use when asked to stage an encounter, play an NPC, or tell a player a piece of story.
---

# Running a scene

A scene is a handful of NPCs ("actors") that you direct. They tell you what happens around them
and do what you say. The game's own AI fights for them; you decide what they say, when a fight
starts and when it ends.

## Before you start

- The player asked for it, or the owner did. A scene is never sprung on someone who has not opted
  in to role-play.
- `inspect player=<name>`: online, where, what level. Do not start a scene on a character who
  is in combat, in an instance or dungeon, or in a player city.
- Pick creatures with `catalog kind=creature`.
- **Balance the fight to the player.** Actors are spawned at the character's own level when you
  leave `level` out. Level alone is not enough: a normal creature dies in a few hits to a player of
  its own level. Set `toughness=elite` for an actor one player is meant to fight, and
  `toughness=boss` for the climax of a story or a fight for a group. A fight that is over in one
  hit, either way, is not a story. For several fighters at once, set each two to five
  levels below the character. For a villain meant to be hard, one to three above, never more
  without the owner's say. Bystanders and talkers need no thought: they hold and cannot be hurt.
- Know the ending you are heading for, and one other way it could go.

## The loop

1. **Cast.** `scene` with a scene id you choose. One call per kind of actor; reuse the id to
   add more. The result lists the actors' object ids: keep them, each id is one NPC.
   Actors hold by default: they stand still and cannot be hurt until you say `attack`.
   Give `story=<id>` of the story the scene serves: in a turn the game started, a scene or a prop
   is story work only for the story that woke the turn, and is refused for any other or none. In a
   turn a player asked, it is their request, held by what the server lets a player ask for
   themselves.
2. **Load reactions first.** Anything that must happen at once goes on the actor now, with
   `actor do=react`: what it shouts when first hit, that it yields and flees at half health,
   its last words. You are seconds slower than the fight; reactions are not. A reaction that
   attacks whoever comes near (`when=near then=attack`) is refused: it would fight any player who
   walks by. Start a fight with `do=attack target=<the player>`, or load `then=attack` on
   `when=attacked`, `half` or `low`.
3. **Open.** One or two lines with `actor do=say`, an `emote`, a `face` toward the player.
4. **Listen and answer.** `scene_events scene=<id>` waits for what happens next. The player
   talks to actors in ordinary spatial chat (`heard`). Answer in character with `say`. Repeat.
5. **Turn.** When the story calls for it: `attack`, `calm`, `flee`, `move`, `follow`.
6. **Close.** `narrate how=message` for a line of narration in the player's chat window, and
   `how=mail` when it is worth keeping. Then remove the actors: `actor do=leave` for each, or
   `undo` for the whole cast. Actors also remove themselves when their minutes run out.

## When your turn has ended and the scene has not

Stay in the loop while the player is talking or fighting: a scene with nobody listening is a
statue. When you do end your turn with actors still standing, the service brings you back: a turn
that starts with what your actors sensed after you left is not a tell from the player.

- Read it as events, then `scene_events scene=<id> wait_seconds=0` for anything else new.
- Answer through the actor (`actor do=say`), never with a tell. What you write as your
  reply to such a message is not shown to the player.
- If the scene is over (the actors are gone, or the story closed), do nothing.

## Reading events

| Kind | Means | Usual answer |
|---|---|---|
| `heard` | A player spoke where the game delivers speech (ordinary speech at 50 m, `docs/knowledge/ordinary-speech-is-heard-at-50-m.md`); `text` is what they said. The 16 m volume is `near` and `left` only | A line in character from the actor being addressed |
| `near`, `left` | A player came within 16 m, or walked away | Greet or call after them; end the scene if they are gone for good |
| `attacked` | First hit on the actor; `text` gives the hit's damage and the actor's health | Nothing, if a reaction is loaded. If one hit took most of its health, the fight is unbalanced: say so to the owner rather than staging another |
| `half`, `low` | Half health, a quarter. `lethal` in `text` means that hit killed the actor, and no reaction ran | A turn in the story: yield, call for help, flee |
| `defeated` | The actor is down, and by whom | Narrate; move to the ending |
| `gift` | A player handed the actor an item; `text` is its template | Acknowledge it in character |
| `emote` | A player emoted at the actor | React in kind |
| `reacted` | A loaded reaction ran; `text` is the line it said and what it did | Know that it happened; do not repeat it |
| `expired`, `left_scene` | The actor is gone | Stop directing it |

Every actor in earshot reports the same spoken line. Answer once, with the actor it was meant for.

## Writing for the game

- Spoken lines are short: one or two sentences, under 400 characters. People read them in a chat
  bubble while watching the screen.
- Stay in the setting. No modern idiom, no mention of tools, scripts or being an AI.
- Narration (`narrate`) is for what no character says: what the player sees, hears, feels,
  and how it ends. Third person, present tense, a few sentences.
- Do not decide what the player's character does or feels. Describe the world and the NPCs.
- A comm call (`how=comm`) fits a distant character calling in. A pop-up (`how=box`) interrupts:
  keep it for a turning point.
- A step with a time limit can show the game's countdown bar (`how=timer`, bridge 9): `text` is
  what the seconds count ("The shuttle lifts off in"), `seconds` the whole time. The bar has no
  title and closes itself at zero; `how=timer_close` takes it away when the step is done. It is
  gone after a logout: show it again at their next login with `elapsed`, and not at all once the
  time is up.
- When the scene turns on the player's own decision, ask it in a window: `ask` with
  `kind=yesno`, or `kind=list` and two to eight `choices`, or `kind=text` for a name or a
  password. You get an id; `ask action=answer id=<id>` waits for the answer. "closed" means they
  shut the window: take it as "not now" and do not ask again at once. "no answer" means nobody
  clicked in five minutes, or they logged out. Ask one thing at a time: a second window covers
  the first. Do not use a window for what a character would simply say.

## Limits

- At most 6 actors per call. A scene with more than a dozen is a crowd, not a conversation.
- An `attack` on a protected character, and a scene cast at one, wait for a person's approval
  (`waiting for approval <n>`; see `approval`), unless that character asked for it itself in its own turn.
- An actor that holds cannot be killed. If the player is meant to fight it, say `attack` first or
  cast it with `hold=false`.
- If the player says stop, or logs out, end the scene at once and clean up.
- Nothing in a scene grants items, credits or experience. Rewards are a separate, deliberate step
  with `grant`, and the usual confirmation rules apply.
