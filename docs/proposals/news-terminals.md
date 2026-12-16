# NewsNet terminals: can the game master write the news?

An assessment for issue #127. It asks two things. Can a starport's news terminal summarise what
players did lately, good or bad? And can an arc that moves through its phases be felt through
those terminals?

Short answer: yes to both. The game has the terminals and they already open a window of text. The
game master service already holds the facts. What is missing is one small script in the game and
a place in the service where the news is kept. No client file is needed.

## 1. What the game has

Looked up in the game's own files (the SWG Source scripts and tables):

| | |
|---|---|
| The object | `object/tangible/terminal/terminal_newsnet.iff`, a NewsNet terminal |
| Where | 23 of them in the game's buildout tables, on Tatooine, Naboo and Corellia, in and around the starports. A player meets one on arrival |
| Its script | `systems.gcw.newsnet_terminal` |
| What a player does | The radial menu has "Read Headline" |
| What it shows | A message window with one of nine fixed headlines, chosen by how the war stands for that terminal (from "the Rebellion is losing badly" to "winning"). Naboo and Corellia have their own edition; every other planet shares one |
| What else | It calls out "Extra! Extra!" lines in spatial chat every half minute or so |

The headline text is a string the client holds, picked by the server. So today the terminal can
say nothing about this server's own events.

Two facts make more possible:

- The window is opened by the server (`sui.msgbox`), and it takes plain text as well as a string
  from the client. The game master's "letter" of a playable story is shown the same way today.
- Triggers on an object run through its scripts in order, and a script can stop the ones after
  it. A script placed before the terminal's own can answer "Read Headline" itself when there is
  news, and let the game's headline through when there is none.

## 2. What the game master already knows

| Fact | Where it is | News in it |
|---|---|---|
| An arc began, a phase began or ended, and why | The arc's log | "The harvest fair opens in Theed", "The raiders at the river mouth are beaten" |
| How far a phase's count is | The arc's run | "Twelve of twenty raider camps cleared" |
| Who took part in a phase | The ledger | "Kira and Tobin rode with the barges" |
| A playable story was finished, failed or abandoned by a character | Stories in play | "A debt was settled on the palace plaza" |
| What a phase put into the world | World changes | "Tents on the palace plaza" |
| A push on the war score | World changes | "The garrison in Theed is reinforced" |
| A server event with its dates | The canon | "The Boonta Eve races start in three days" |

What it does not know: kills, trades and anything else players do outside an arc, a story or a
scene. The game reports none of that to the game master. So "what players did" means what they
did in the stories and arcs they took part in. That is also the right boundary: those are the
players who chose to be part of a told story.

## 3. The proposal

```mermaid
flowchart TD
    subgraph facts["What happened (already recorded)"]
        arc["Arc: a phase began or ended,<br/>its count, its outcome"]
        ledger["Ledger: who took part"]
        story["A playable story ended<br/>for a character"]
        person["A line an operator writes"]
    end
    facts --> edition["The news: up to six headlines<br/>for each planet, and for everywhere"]
    edition --> page["Web application: News<br/>read, edit, remove, approve"]
    edition --> term["NewsNet terminals:<br/>'Read Headline' shows them"]
    edition --> voice["Characters that answer<br/>know the news"]
    edition --> agents["Agents: in the situation report"]
```

### The news, kept by the service

- A **headline** is one or two sentences (up to 200 characters), with where it applies (a planet,
  or everywhere), what it came from (an arc's phase, a story, an operator), and when it stops
  being news (seven days by default).
- An **edition** is the newest six headlines for a planet, with those for everywhere mixed in.
- Headlines are made in two ways:
  - **By rule**, at once: when an arc starts, when a phase ends (with the outcome that was given),
    when a count passes a half and its end, when a playable story ends. The sentence is built
    from the titles the author wrote, so it reads as written by a person.
  - **By a model**, as a new job on the Settings page, "Writing the news": given the same facts,
    it writes them in the voice of a NewsNet bulletin. No tools, like a character's one line.
- **Who is named.** A character is named by first name, and only for taking part in an arc or
  finishing a story. A switch on the News page turns names off ("a smuggler", "two pilots").
- **Who decides.** Headlines made by rule are published at once. Headlines a model wrote wait
  for a person unless the page's switch says otherwise. A person can write, edit or remove any
  headline.

### Into the game

```mermaid
sequenceDiagram
    participant C as Game master service
    participant G as A planet's game server
    participant T as NewsNet terminal
    participant P as Player
    C->>G: bridge verb "news": this planet's edition (a few hundred characters)
    G->>G: kept in memory on the planet object, not saved
    P->>T: Read Headline
    T->>G: script gm.gm_news runs first
    alt there is news
        G-->>P: a window: "Theed NewsNet" and the headlines
    else there is none
        G-->>P: the game's own war headline, as today
    end
    Note over C,G: after a restart of the game the service sends the edition again, within a minute
```

| Part | Change |
|---|---|
| The game's scripts (the bridge's repository) | A new script `gm.gm_news`, about sixty lines. One line in the terminal's template puts it first in the script list. A bridge verb `news` (set, clear). The game's own `newsnet_terminal` script is not touched |
| The game's database | Nothing. The edition is kept in memory and sent again after a restart, as world changes are |
| The client | Nothing |
| The service | A `news` table; headlines made by rule from arc and story events; a tool `news` (list, add, remove, publish); the edition sent to each planet when it changes and after a restart |
| The web application | A page "News" under "In the game": the edition for each planet, each headline's source, edit and remove |
| The Studio | Optional: the job "Writing the news" |

### Also with no change to the game

- A **character that answers** is told the news with what else is true, so a player can ask the
  fair warden "any news?" and hear it.
- **Agents** read the edition in the situation report, and can refer to it in a scene.

## 4. Questions

| Question | Answer |
|---|---|
| What does a terminal show when there is no news? | The game's own war headline, exactly as today |
| What survives a restart of the game? | The news is in the service's database. The game holds only a copy in memory, which the service sends again |
| What if the service is down? | The terminals show the game's own headline until it is back |
| How much text fits? | The window scrolls. An edition is kept under about 900 characters, which is what one bridge call carries comfortably |
| Is a terminal placed by an arc possible? | Yes: a world change of kind `object` with the terminal's template gets the same script, so an arc can put a news stand in a town that has none |
| Can a player be embarrassed by it? | Only by what they did inside a story or an arc they joined. Names can be switched off, and a person can remove any headline |
| Can a model's text reach every player unread? | Only when the operator turns approval off |
| What does it cost? | Rule-made headlines: nothing. Model-made: one short request for each event, a few a day |

## 5. What it needs

- A change to the game's scripts, so a new build of the game image and a restart of the game,
  done with nobody online and after a backup. The rest is the service and the web application.
- Three steps, each useful by itself:
  1. The news in the service, made by rule, on a News page, and told to characters that answer
     and to agents. No game change.
  2. The terminals: the script, the template line, the bridge verb, the edition sent and kept.
  3. The model's voice, and approval.

## 6. Recommendation

Build it, in that order. Step 1 gives players the news through characters they can already talk
to, and gives the owner a page to see and steer it. Step 2 puts it where the issue asks for it.
The terminals are in every starport of three planets and do nothing else of interest today, so
the change makes an existing piece of the world come alive instead of adding a new one.
