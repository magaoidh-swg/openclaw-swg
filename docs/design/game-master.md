# How the game master works

The storytelling side of this server on SWG Source: what the parts are, which technology each
uses, where every piece of state lives, and what happens across a restart or a long absence.

Each part is marked **built** (in this repository and run in game) or **planned** (designed in
[proposals/living-world.md](../proposals/living-world.md), not written).

## 1. The short version

- An AI agent plans a story and directs it through this MCP server's tools.
- A **quest** the AI writes becomes an ordinary game object in the player's journal. From then on
  the **game** runs it and saves it. The AI is not needed for the player to progress, and the
  quest survives restarts and absences like any other quest.
- A **scene** (NPCs that talk and react) is live theatre. The AI drives it moment to moment, and it
  exists only while it is being played.
- The AI's **plan** (why this story, what comes next) and its **log** of what has happened are
  kept by this server in a small story store, so any agent can pick a story up on another day.
- This server never reads or writes the game's database. Whatever must last in the game is saved
  by the game itself, as game objects.

## 2. Layers

```mermaid
flowchart TB
    subgraph host["Agent host (any MCP client)"]
        agent["AI agent<br/>plans, writes, decides"]
        guides["Guides it loads:<br/>storytelling, chronicles, scenes"]
    end
    subgraph mcp["swg-gamemaster server (this repository)"]
        tools["Tools: nge_situation, nge_chronicle,<br/>nge_scene, nge_actor, nge_scene_events, nge_narrate"]
        guard["Checks: input, protected characters,<br/>owner confirmation"]
        journal[("Change journal<br/>file on disk")]
        store[("Store: stories, activity log<br/>PostgreSQL or a SQLite file")]
    end
    subgraph game["Game server (SWG Source)"]
        bridge["GM bridge<br/>Java scripts: gm_bridge, gm_bridge_player, gm_actor"]
        engine["Game engine<br/>combat AI, quests, waypoints, rewards"]
        events[("Event file<br/>what the bridge and actors report")]
        db[("Game database (Oracle)<br/>written only by the game")]
    end
    agent -- "MCP over HTTP (stateless)" --> tools
    guides -.-> agent
    tools --> guard
    guard -- "one console line per call" --> bridge
    bridge --> engine
    bridge --> events
    events -- "read" --> tools
    engine --> db
    tools --> journal
    tools --> store
```

| Layer | What it is | What it knows | Status |
|---|---|---|---|
| Agent | A language model on any MCP client. One with the main token holds every tool; one with a role's token (director, stage, storyteller, companion) holds only that role's | The story: premise, cast, what has happened in this conversation | Built (the host's part) |
| Guides | Three skills served by this server | How to read a situation, plan, write a chronicle, run a scene | Built |
| MCP server | TypeScript on Node, one instance per game server | It validates, forwards, reports, and journals changes | Built |
| Store | PostgreSQL, or one SQLite file beside the MCP server | Per story: the player, the brief, and a log of what happened (`nge_story`). Every tool call an agent made (`nge_activity`). Every event the game reported | Built |
| Web application | Pages and an API served by the same process, for the owner | Nothing of its own: it reads the store | Built, read-only |
| Arcs in the store | More tables in the same file | Arcs, phases, cast, world changes with their undo, who took part | Planned |
| GM bridge | Java scripts inside the game | How to do one safe thing per call: read the situation, build a chronicle, spawn an actor, make it speak | Built |
| Game engine | The game itself | Everything it always did: fights, quest tracking, waypoints, rewards, saving | Unchanged |

## 3. Technology choices

| Choice | Why |
|---|---|
| **MCP** as the interface | Any agent can connect, not one product. Tools describe themselves; guides and instructions travel with the server |
| **Stateless HTTP** for MCP | No per-client session: every call stands alone, so clients and agents can come and go. The server's own data sits behind the interface, as with any web service |
| **Roles by token** | A stage manager on a small model, or a storyteller facing players, gets a token that opens only its tools. The limit is in the server, not in the prompt |
| **Typed tools, not code** | One wrong call into the game engine stops a planet. Each tool takes checked values and maps to one bridge verb that validates again before touching the engine |
| **A console line per call** into the game | The game already has an admin console that can run a script method. Nothing is added to the engine, and there is no new network port |
| **Java scripts for the bridge** | The game's own script layer: reloadable without a rebuild, and it can call what the game's GM commands call |
| **An event file** for what comes back | Scripts can append to a file but cannot open sockets or query the database. The MCP server tails it |
| **The game's Chronicles system** for quests | It already gives journal entries, tasks, waypoints and counters, saved by the game. Nothing to build or keep in step. What it allows and where it stops is in [game-systems.md](../proposals/game-systems.md) |
| **One store, two backends** | PostgreSQL when the server runs as a platform with other readers and a growing log; one SQLite file (Node's built-in SQLite, no service, no extra dependency) when it runs alone. The same statements run on both, and numbered migrations bring either up to date at start. Kept apart from the game's database on purpose |
| **The game's database is never touched** | It belongs to the game. Reading it live gives stale answers and writing to it corrupts state the engine holds in memory |

## 4. Who decides what

Three kinds of content, and they must not be confused:

| Kind | Examples | Decided by | When | Needs the AI to keep running? |
|---|---|---|---|---|
| **Live** | What an NPC says in answer to the player; when a fight starts or stops; the closing narration | The AI | In the moment, seconds per decision | Yes |
| **Authored, then run by the game** | A chronicle's title, texts, tasks, waypoints and targets; a reaction loaded on an actor ("at half health, yield") | The AI, once | Before it is needed | No |
| **The game's own** | Combat moves and damage; counting kills; arriving at a waypoint; paying rewards; saving | The game engine | Always | No |

```mermaid
flowchart LR
    subgraph live["Live: AI in the loop"]
        say["NPC lines"]
        cue["Attack, stand down, flee"]
        narr["Narration"]
    end
    subgraph authored["Authored once by the AI, then run by the game"]
        quest["Chronicle quest:<br/>texts, tasks, waypoints"]
        react["Loaded reactions"]
    end
    subgraph own["The game's own"]
        fight["Combat"]
        track["Task tracking, waypoints"]
        reward["Rewards, saving"]
    end
    plan["The AI's brief"] --> quest
    plan --> say
    quest --> track
    react --> fight
    cue --> fight
    track --> reward
```

## 5. Where state lives

| State | Where | Survives a game restart | Survives an MCP restart | Player away for days |
|---|---|---|---|---|
| A chronicle quest: texts, tasks, waypoints | A holocron object in the player's datapad, saved by the game in its database | Yes | Yes | Yes: it is in the journal when they return |
| Progress in a chronicle: current task, kill counts | Values on that same object | Yes | Yes | Yes: they resume at the same task |
| Completed chronicle and its reward | The game | Yes | Yes | Yes |
| Scene actors (the NPCs) | Game memory only; not saved, and they remove themselves after their minutes | **No** | Yes, while they live | **No** |
| Reactions loaded on an actor | On the actor | No | Yes | No |
| The game's events, and which scene events an agent has been given | The store, read from the event file with its place saved | Yes | Yes | Yes |
| The event file | A log file in the game's folder | Yes | Yes | Yes |
| The change journal (what was done, for undo) | A file in the MCP state folder | Yes | Yes | Yes |
| The AI's brief and the log of a story | The store | Yes | Yes | Yes |
| The activity log: every tool call, its arguments and result | The store | Yes | Yes | Yes |
| What the AI did not write down | The agent's conversation on the host | Yes | Yes | Only if the host keeps that conversation |
| Arcs, phases, cast, ledger (planned) | The same store | Yes | Yes | Yes |

One row is the weak point today: scenes do not outlast a restart or an absence. The story store
remembers what was staged, so an agent can stage it again, but nothing does that by itself yet.
Section 8 says what that means in practice.

## 6. Flows

### 6.1 Looking before acting

```mermaid
sequenceDiagram
    participant A as AI agent
    participant M as MCP server
    participant G as Game (bridge)
    A->>M: nge_situation(player)
    M->>G: situation
    G-->>M: where, war, character, nearby
    M-->>A: report + the owner's setting note
    Note over A: writes the brief:<br/>premise, hook, journey, turn, endings
    A->>M: nge_story open (brief)
    Note over M: saved in the story store
```

### 6.2 A quest: authored once, run by the game

```mermaid
sequenceDiagram
    participant A as AI agent
    participant M as MCP server
    participant G as Game (bridge)
    participant E as Game engine
    participant P as Player
    A->>M: nge_chronicle create (title, texts, tasks)
    M->>G: draft, then one call per task
    Note over G: every relic checked<br/>before anything is created
    M->>G: start
    G->>E: build the holocron, activate it
    E-->>P: quest appears in the journal
    Note over A,M: the AI can stop here
    P->>E: reads the message, follows the waypoint, hunts
    E-->>P: task complete, next task, reward
    Note over E: saved by the game at every step
```

### 6.3 A scene: the AI in the loop

```mermaid
sequenceDiagram
    participant A as AI agent
    participant M as MCP server
    participant N as Actors (NPCs)
    participant P as Player
    A->>M: nge_scene (cast)
    M->>N: spawn, hold
    A->>M: nge_actor react (load instant reactions)
    A->>M: nge_actor say
    N-->>P: speaks
    loop until the story ends
        P->>N: speaks, comes near, attacks
        N-->>M: event (heard, near, attacked, half…)
        A->>M: nge_scene_events
        M-->>A: what happened
        A->>M: nge_actor (say, attack, calm, flee…)
    end
    A->>M: nge_narrate (ending, mail)
    A->>M: nge_actor leave
```

### 6.4 A quest and a scene together

```mermaid
sequenceDiagram
    participant A as AI agent
    participant M as MCP server
    participant E as Game
    participant P as Player
    A->>M: nge_chronicle create: message, travel, hunt(target = X)
    P->>E: travels to the waypoint
    A->>M: nge_chronicle status (polled)
    M-->>A: now on the hunt task
    A->>M: nge_scene: spawn X at the player
    P->>E: defeats them
    E-->>P: hunt counted, quest complete, reward
    A->>M: nge_narrate: what it meant
```

## 7. Lifecycles

### A chronicle

```mermaid
stateDiagram-v2
    [*] --> Draft: draft + tasks (kept on the player until start)
    Draft --> Active: start (game builds and activates it)
    Draft --> [*]: a task is refused, nothing is created
    Active --> Active: task completes (by the player, or advance)
    Active --> Complete: last task completes, reward paid
    Active --> Removed: abandon
    Complete --> [*]
    Removed --> [*]
    note right of Active
        Saved by the game.
        Survives restarts and absences.
    end note
```

### A scene actor

```mermaid
stateDiagram-v2
    [*] --> Holding: nge_scene (cannot be attacked)
    Holding --> Fighting: attack
    Fighting --> Holding: calm
    Fighting --> Defeated: health reaches zero
    Holding --> Gone: leave, flee, minutes run out
    Fighting --> Gone: flee
    Defeated --> [*]
    Gone --> [*]
    note right of Holding
        Not saved.
        A game restart removes it.
    end note
```

### An arc (planned)

```mermaid
stateDiagram-v2
    [*] --> Draft: the director writes it
    Draft --> Scheduled: the owner approves
    Scheduled --> Running: its start time
    Running --> Running: next phase (a time, a count, an outcome)
    Running --> Suspended: stop switch
    Suspended --> Running
    Running --> Ended: last phase, or cancelled (world changes undone)
    Ended --> Archived
    Archived --> Draft: run again from its template
```

## 8. What happens when

**The game server restarts.**
Chronicles are untouched: they are saved game objects, and each player is on the task they were
on. Scene actors are gone. A scene that was in progress has ended without an ending; nothing
re-stages it by itself. The MCP server keeps running and its tools work again once the game is up.

**The MCP server restarts.**
The game does not notice. Chronicles continue. Actors keep standing and reacting, because their
reactions are on them. Events the game wrote meanwhile are read when the server is back, from the
place it had saved, and `nge_scene_events` hands out what an agent has not yet been given. The
journal is intact.

**A player logs off in the middle of a story and returns days later.**
Their chronicle is in the journal at the task they left, with its waypoint. Anything that task
needs from the game alone (travel, a hunt of creatures that live there, a craft, a message) still
works with no AI present. What does not come back by itself is anything that needed the AI: the
NPCs of a scene, and creatures the AI spawned for a hunt. An agent that picks the story up reads
it from the story store (`nge_story list` shows open stories and whose player is online), sees
what was staged and what the current task needs, and stages it again. That pick-up is still
something an agent has to be asked or scheduled to do.

**Does the AI drive the whole quest?**
No. It writes the quest once. The game then runs and saves it. The AI is needed again only where
the quest was written to meet a scene, or for a task the AI completes itself (`advance`).

**So where is the progression?**

| Progression of | Stored in |
|---|---|
| A quest's tasks | The game's database, by the game, as part of the quest object |
| A story across several quests and scenes | The story store: its brief and its log |
| A world-wide arc with phases | Nothing yet; planned for the same store |

## 9. What is still open

The rest of the supporting service (actions in the web application, more records, one address)
is proposed in [platform.md](../proposals/platform.md), and content written by people with an
authoring AI in [studio.md](../proposals/studio.md).

Planned in the [proposal](../proposals/living-world.md), section 4, on top of the story store:

- a login is matched against open stories and wakes an agent, so the scene a returning player's
  task needs is staged again without anyone asking;
- arcs with phases, a clock, cast and a participation ledger;
- world changes recorded with their undo and reapplied after a game restart.

Until the first of these exists, the safe way to write a story that survives an absence is to make
every task something the game can finish alone, and to keep scenes as the optional live layer on
top.
