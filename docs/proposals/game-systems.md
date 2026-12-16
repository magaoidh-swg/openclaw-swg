# What the game engine lets a game master drive

**Status: findings and proposal.** Each row says where it stands: **built** (a tool does it),
**possible** (the engine allows it; needs work in the bridge scripts only), **needs client data**
(new strings, datatable rows or templates that a client patch would carry), or **not possible**.
Findings were read in the SWG Source scripts and engine code. Rows marked *unverified* were not
confirmed in code or in game.

The rule for all of it: use the game's own systems, add nothing the client must be patched for,
and keep what the game master adds to the game as small as [the bridge](../design/gm-bridge-protocol.md).

## 1. Questions and short answers

| Question | Answer |
|---|---|
| Several waypoints? | One per task, made by the game when the task becomes active. A quest of several tasks is a route of several waypoints. More than one at a time is possible (the bridge makes and removes the extras itself). A waypoint may be on another planet |
| Several objectives at once? | The engine stores up to four tasks per phase, but the game's own creation always makes one task per phase, in sequence. Parallel tasks are possible from the bridge, with three engine bugs to work around (section 2.2). Not built |
| Quest chains? | Nothing built in. A chain is the game master giving the next chronicle when one completes. The bridge can see completion without touching the game's scripts (section 2.5). Not built: today an agent polls status |
| Several rewards? | Yes: up to five items in the quest's own reward container, credits as one of them, plus quest experience. Not built, and it has a catch (section 2.4). Simpler and safer: the game master grants rewards itself when the quest completes |
| Custom rewards? | Any existing item, static item, credits, experience, buff, badge or collection piece: `nge_grant` does these today. A reward that does not exist in the game needs client data |
| Hunting? | **Built.** A kill task counts the relic's creature or one the game master names, including creatures it spawns for the purpose |
| Finding items? | The stock "retrieve item" task has no code behind it. Possible from the bridge: an object the game master places reports when the player uses it or picks it up, and the bridge completes the task. Not built |
| Resources, crafting? | Craft tasks are **built** (the relic names the item). Resource crates can be given, and what spawns at a place can be read. A "gather 500 units of X" objective has no event to hang on. Survey and sampling do raise events |
| How much can we hook into? | Any script we attach to an object sees every event the game's own scripts see, without editing them (section 5) |

## 2. Chronicles in depth

### 2.1 What a chronicle is

| Term | Engine object | Limits |
|---|---|---|
| Chronicle | A `PlayerQuestObject` ("holocron"). When active it sits in a quest control device in the player's datapad | A player's journal lists at most 4 active ones; the cap is enforced by the menu and by our bridge, not by the engine function |
| Task | A row in that object: title, description, counter, waypoint. Twelve slots exist | **Never more than 12.** The engine does not check; a 13th writes past the end of an array. Our bridge refuses it |
| Phase | A group of up to 4 tasks that are active together | Stock creation: one task per phase |
| Relic | A slot of the collection book `saga_relic_book` | Decides the task's kind and default data; values set on the task override the relic's |

A task's title, description and journal waypoint are fixed at creation: the engine has no function
to change them later. The datapad waypoint and the kill target can be set until activation.

### 2.2 Tasks

| Kind | What completes it | Game master can set | Status |
|---|---|---|---|
| Kill | Kill credit for the named creature or social group | Count; the creature; a waypoint | **Built** |
| Kill, with a find chance | The same; each kill has a percent chance to count and shows a message | Count, chance, message | **Built.** No item is given: it is a counter and a message |
| Travel | Arriving within the radius of a location | Any coordinates on any ground planet, and the waypoint's name | **Built** |
| Message | A comm call from the relic's speaker, complete after six seconds; or a plain window, complete when OK is pressed | The text | **Built.** A plain window left open at logout never completes; `advance` clears it |
| Craft | Crafting a prototype of the relic's item | Count; a waypoint | **Built** |
| PvP | Kills in the war | Count | **Built** |
| Perform | Entertaining for a time in a place | | **Not usable as shipped**: the stock relics hold a value the code cannot read. Possible with one override. Not offered |
| Retrieve item | Nothing: there is no code | | **Possible** with a bridge script on the item (section 4) |
| Talk to someone | No such task | | A scene; the bridge completes a task with `advance` |

**How a kill counts** (verified in code): the player or their group must have done the most damage,
be within 128 m of the corpse, and NPCs must not have done more than 65 % of the damage. The
player need not land the last blow. Creatures the game master spawns count. Creatures spawned
through the Storyteller system never count.

**Parallel tasks** are **built** (`with_previous` on a task): the bridge rearranges the tasks on
the holocron before activation. Of the three faults in the game's handlers once tasks run side by
side: the journal marking only the first task active is corrected by the bridge's watcher; two
travel tasks on the same relic sharing one arrival is avoided by allowing one travel task among
tasks that are open together; a finished kill or craft task that keeps counting while its phase is
open has not been looked at in game. The client draws every open task on its own line in the quest
tracker, and shows the journey's waypoint.

### 2.3 Waypoints

One per task, created when the task becomes active and removed when it completes. The bridge can
put one on any task (**built**). On another planet it lights up when the player gets there.
*Unverified:* whether arriving on a planet re-activates it without a relog.

### 2.4 Rewards

| Reward | How the game pays it | Status |
|---|---|---|
| Quest experience | By the quest's level and weight, in the type that fits the class (combat, crafting, social) | **Built** (half the normal amount; see below) |
| Items in the quest | Up to five, of any existing kind, placed before activation; claimed from the quest's menu on completion | **Possible** |
| Credits | A stock "cash" item in the same container; it pays from a named account, so nobody is charged | **Possible** |
| Chronicle tokens | Silver always, gold by chance, for quests made by someone else | **Deliberately off** |
| A grant on completion | `nge_grant` when the game master sees the quest complete | **Built** (the agent does it by hand today) |

**Why a game-master quest carries the player's own account id.** The game decides "someone else's
quest" by comparing account ids. A quest credited to an author with no account counts as someone
else's: on completion the game opens its rating window, and the rating pays chronicler experience
and tokens to the author's object id, which is the player. With the player's own account id there
is no rating and no tokens, quest experience is half, and the journal still shows the chronicler's
name.

**The catch with items in the quest:** because the player is on record as the author, they can open
the quest and take the items out before finishing. Until the bridge can credit a quest to an
author object that is not a player (*unverified* whether the rating code tolerates one), rewards
are safer granted on completion.

### 2.5 Chains, and knowing when things happen

The game announces nothing when a chronicle completes. A script of ours attached to the holocron
would see what the game's own script sees, in the same order, without changing it:

| Moment | Seen as |
|---|---|
| Activated | The message `handleQuestHolocronActivated` |
| Progress on a task | The same messages the game's handler receives: kill credit, arrival, crafted prototype, message closed |
| Task complete, next task | No message. Compare the quest's phase after each of the above |
| Complete or abandoned | The holocron moves back to the inventory; one second later a reset message arrives. A value on the quest tells the two apart |
| Abandoned | Also a trigger on the player |
| Destroyed | The object's destroy trigger |

With that, the bridge can write `chronicle` events (activated, task complete, complete, abandoned)
to its event file, and the platform can start the next quest of a chain, pay a reward, or wake an
agent. **Possible; not built.**

### 2.6 What survives

Quest state is saved on the object, and travel targets are saved too: kill, travel and craft tasks
survive a restart and an absence. Lost at logout or restart: the six-second completion of a comm
call, a message window that was open, and a performance in progress. `advance` recovers each.

## 3. Other game systems

| System | What a game master could do with it | Status |
|---|---|---|
| **Mission terminals' missions** | Create a mission with a free-text target name, a place and a reward. Title and description must be existing strings | **Possible, limited.** *Unverified:* putting one straight into a player's mission list |
| **The main quest journal** (ground quests) | Nothing new: every quest is authored data plus client strings. No reusable generic quest exists in the data | **Needs client data** |
| **Loot and items** | Place a container with loot from an existing loot table; place any existing object with a script of ours; give any static item | **Possible** (items: **built** as `nge_grant`) |
| **Treasure maps** | The stock system exists | Not examined further |
| **Resources** | Read what is spawned at a place; give a crate of a named resource | **Possible** |
| **Survey and sampling** | Events fire on the survey tool and the player | **Possible** |
| **Collections** | Use existing slots as counters the player can see | **Possible** for existing slots; new ones **need client data** |
| **Buffs, badges, sounds, music, effects, fly text** | Feedback with existing assets | **Possible** (buffs and badges: **built**) |
| **Raid and invasion scripts** | Stock city raids driven by a datatable; the event team's invasion tool | **Possible** with the server setting that enables them. Only partly examined |
| **Storyteller props and NPCs** | Dress a place | **Possible**, but their NPCs give no kill credit |
| **Galactic Civil War score** | Add points for a side in a region; guards and banners follow | **Possible** (in the living-world proposal) |

## 4. Composite events

What the engine allows, put together. Each line is something the bridge can sense or do today, or
with a script of ours on an object.

| Element | Sensing | Acting |
|---|---|---|
| Combat | Kill credit; an actor's damage, thresholds and defeat | Spawn at a level and strength; start and stop a fight |
| Enemies | NPCs nearby and whether hostile | Any creature of the game's table, named and placed |
| NPCs | Speech heard, players near, gifts, emotes | Say, move, follow, face, react |
| Locations | Arrival at a place; the region and city a player is in | Waypoints; travel tasks |
| Finding objects | A placed object reports being used or taken (**possible**) | Place any existing object; loot containers |
| Resources | Survey and sample events; what spawns where (**possible**) | Give crates |
| Crafting | A crafted prototype | Craft tasks |
| The war | Region, planet and galaxy standing | Score nudges (**possible**) |

An event is then a plan over these: a chronicle for the spine, scenes at its stops, placed objects
to find, and the platform watching the events to move it along.

## 5. Hooking in without changing the game

How the engine runs scripts makes the add-on approach work (verified in engine code):

- Every object has a list of scripts. A script we attach goes to the end of the list.
- A trigger or a message runs in every script on the object, in order, until one returns
  "override". The game's scripts return "continue" for the events above, so ours runs after them
  and sees the result.
- Our scripts always return "continue". They observe; they never block the game's own handling.

So the bridge attaches a script to what it wants to watch (a player, an actor, a holocron, a
placed object) and edits none of the game's scripts. The one line in the game's player script that
attaches ours at login is the whole footprint there.

## 6. What can be known about a player

All read-only, all for a player who is online, unless marked.

| About | Available | Status |
|---|---|---|
| Class and level | Class, display name, trader type, level | **Built** (`nge_situation`) |
| Expertise | The trees and boxes chosen | **Possible** |
| Second careers | Pilot side and tier; beast master; politician; chronicler, with quests made and completed | **Possible** |
| Gear | Every worn item by slot, its name, required level; weapon damage and speed; lightsaber and crystals; armour class; set pieces | **Possible** (weapon template: **built**) |
| An out-of-scale weapon | Compare its damage with the game's balance table for its level | **Possible.** No marker for admin weapons exists |
| Money | Cash and bank | **Built** (`nge_inspect`) |
| Vehicles, mounts, pets, beasts, ships | From the datapad, by kind and name | **Possible** |
| Home | The declared residence; housing lots used | **Possible** (lots: **built**) |
| Houses, harvesters, factories owned | **Not possible** from the player: the game keeps only a lot count, and ownership on each structure | Would need the game master to keep its own list |
| Guild | Name, rank, title, leader, wars. Works offline | **Possible** (name: **built**) |
| City | Citizenship, mayor, militia. Works offline | **Possible** |
| Spouse | Name | **Possible** |
| Badges and places visited | Badge names; exploration badges are the only travel record | **Possible** (count: **built**) |
| Collections | Completed ones; kill counters | **Possible** |
| Quests done | Names of completed quests | **Built** (`nge_quest`) |
| War record | Rank, rating, lifetime points and kills, highest rank held | **Possible** |
| Bounties | On the player, and the ones they hunt | **Possible** |
| Age and time | Character age, time played, last login (offline too) | **Built** |
| Now | In combat, crafting, performing and what, swimming, mounted, piloting, in a camp, in which building, active buffs, missions held, waypoints set | Partly **built** |

**Does not exist in the game**, so the platform would have to record it itself if it is wanted: a
friends list, chat channels, a chosen title, a list of owned buildings, deaths, recent kills,
travel history, play sessions, who someone has grouped with, how many characters an account has.

Not to be shown to an agent: account names and ids.

## 7. What a design must not assume

- A chronicle task's text or journal waypoint can be changed after creation. It cannot.
- A chronicle can hold more than 12 tasks. It cannot, and trying corrupts memory.
- The game tells anyone when a chronicle completes. It does not; we have to watch.
- "Kill and loot" gives an item. It does not.
- "Retrieve item" works. It has no code.
- Level or planet requirements stop a player starting a chronicle. They are display only.
- A message task survives a logout. It does not.
- Storyteller NPCs can be quest targets. They give no credit.
- Rewards can be added to a running chronicle. They cannot.
- Mission or main-journal quest text can be free text. It cannot.
- The game knows what a player owns, where they have been or what they last killed. It does not.

## 8. What to build from this

1. **Chronicle events.** A bridge script on each game-master holocron writes activated, task
   complete, complete and abandoned to the event file. Ends polling; enables everything below.
2. **Rewards on completion.** A chronicle carries a reward list in the platform; the platform
   grants it when the complete event arrives.
3. **Chains.** A chronicle names what follows it; the platform gives the next one on completion.
4. **Find-an-object tasks.** A placed object with a bridge script; using it completes a task.
5. **A fuller picture of the player** in the situation report: expertise, second careers, gear
   with an out-of-scale check, vehicles and beasts, home, guild rank, city, war record, places
   visited.
6. **Parallel objectives**, after the client's display of them has been seen in game.

Items 2 and 3 need the platform's database ([platform proposal](platform.md)).
