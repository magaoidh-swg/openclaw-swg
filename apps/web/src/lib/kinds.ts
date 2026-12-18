// The kinds of lore entry, each said in the same four parts: what it is, who it reaches, which of the game's
// systems carries it, and what a player sees (#430). The Lore form, the Lore list and the Glossary read this one
// text. No React and no import, so it is tested as it is (packages/web/kinds.test.ts).
//
// Every sentence here is held to the service's code. Where each comes from:
// - setting, theme: `lore` and `situation` in drivers/swg-source/gm.ts; `everyoneKnows` in packages/core/voice-world.ts.
// - event: `inForce` and `toldAs` in packages/core/when.ts (two weeks ahead; every year); `endOver` in packages/core/when-clock.ts;
//   packages/core/holidays.ts; packages/core/attendance.ts.
// - cast: the world change's `cast` in drivers/swg-source/gm.ts; `answer` in drivers/swg-source/voice.ts.
// - place: `canonPlaceLines` behind `catalog kind=place` in drivers/swg-source/gm.ts (approved places only).
// - story: packages/core/plan.ts and drivers/swg-source/storyrun.ts.
// - the three templates: only `lore kind=<kind>` reads them; nothing in the service runs one.
// - arc: packages/core/arc.ts, packages/core/arc-clock.ts, `ledgerReason` and `payNow` in drivers/swg-source/gm.ts.
/** The kinds of lore entry, as the service names them (CONTENT_KINDS in packages/core/store.ts; the test holds them equal). */
export type ContentKind = "setting" | "theme" | "event" | "cast" | "place" | "story" | "story_template" | "scene_template" | "chronicle_template" | "arc";

export interface KindWords {
  /** What the kind is called on the pages. */
  label: string;
  /** What it is, in one line. */
  what: string;
  /** Who it reaches. */
  reaches: string;
  /** The game system that carries it to them. */
  carriedBy: string;
  /** What a player sees. */
  sees: string;
  /** A made-up entry of this kind, as the form's placeholders: its title, its summary, the opening of its text. */
  example: { title: string; summary: string; text: string };
}

/** The four parts, in the order every page shows them. */
export const KIND_PARTS = [
  { key: "what", label: "What it is" },
  { key: "reaches", label: "Who it reaches" },
  { key: "carriedBy", label: "Game system" },
  { key: "sees", label: "What a player sees" },
] as const satisfies ReadonlyArray<{ key: keyof KindWords; label: string }>;

const NONE = "None: background the agents read when they write and answer.";
const NOBODY = "Nobody directly.";

export const KINDS: Record<ContentKind, KindWords> = {
  setting: {
    label: "setting",
    what: "What is always true of this server's world: the era, who rules, the war.",
    reaches: NOBODY,
    carriedBy: NONE,
    sees: "Nothing by itself. A character that answers by itself speaks from it, and agents read it before they write or stage anything.",
    example: {
      title: "The galaxy after the Death Star",
      summary: "The Empire rules, the Rebellion has just won at Yavin, and Jedi are a rumour.",
      text: "It is the months after the Battle of Yavin. The Empire holds the cities of Naboo and Corellia; the Outer Rim answers to the Hutts. Nobody an ordinary person knows has seen a Jedi.",
    },
  },
  theme: {
    label: "theme",
    what: "A mood or a subject that colours every story for a while.",
    reaches: NOBODY,
    carriedBy: NONE,
    sees: "Nothing by itself. While it is in force (its time has come, switched on), agents are told it with every character's situation on its planets, and a character that answers by itself knows it. Its headlines are news as it begins and ends.",
    example: {
      title: "The Spice Shortage",
      summary: "Spice is scarce on Tatooine and Rori: prices climb, and smugglers grow bold.",
      text: "A Hutt convoy was lost off Rori. Cantinas water their drinks, dealers ask double, and every smuggler with a ship is offered a run. Stories this month can turn on what is missing.",
    },
  },
  event: {
    label: "server event",
    what: "Something that happens on set dates, once or every year: a festival, a race, a gathering.",
    reaches: "Nobody directly. Everyone when it names one of the game's holidays; those who come to its herald when it counts attendance.",
    carriedBy: "None by itself: agents are told of it from two weeks before it starts until it ends, each year when it comes back every year. It can start one of the game's own holidays, and place a herald (a character spawned in the world).",
    sees: "Only what agents stage for it. With a holiday: the game's decorations, vendors and quests for its dates. With attendance: a herald at its place, and the event token at their next login after it ends.",
    example: {
      title: "The Boonta Eve races",
      summary: "Three days of swoop races outside Mos Espa, with the Hutts taking bets.",
      text: "From the 12th to the 14th the old podracing circuit outside Mos Espa is open. Racers, gamblers and pickpockets fill the town, and Jabba's people keep the peace their own way.",
    },
  },
  cast: {
    label: "character",
    what: "A recurring character of yours: who they are, how they talk, what they want and know.",
    reaches: "Nobody until it is placed. Then the one character a scene is staged for, or everyone who walks up to it where a world change put it.",
    carriedBy: "A character spawned in the world: by an agent in a scene, by a playable story's scene that names this entry, or as a world change, such as one an arc's phase lists.",
    sees: "A named character standing in the world, who speaks. One placed to answer replies to what a player says to it, a line at a time, from what its entry says it knows.",
    example: {
      title: "Vess Tarkin",
      summary: "A nervous moisture farmer east of Mos Eisley who owes the smuggler Dravis money.",
      text: "Proud, tired, speaks in short sentences and never names Dravis aloud. Wants the debt gone without her neighbours hearing of it. Trusts nobody in a uniform.",
    },
  },
  place: {
    label: "place",
    what: "A named spot: a planet and coordinates where a player can stand.",
    reaches: NOBODY,
    carriedBy: "None: background. Once approved, agents find it by name among the places of the game's map.",
    sees: "Nothing by itself: what an agent sets there, such as a waypoint, a scene or a quest's goal.",
    example: {
      title: "The old well outside Anchorhead",
      summary: "A dry well a few hundred metres east of Anchorhead, where farmers meet out of sight.",
      text: "A stone ring half buried in sand, with a broken vaporator beside it. Nobody comes here by accident. Good for a quiet meeting or an ambush; no cover from the south.",
    },
  },
  story: {
    label: "playable story",
    what: "A complete story for one character: one to five quests, each of up to ten steps.",
    reaches: "One character: the one you start it for. Each start is that character's own copy.",
    carriedBy: "The quest journal (the game's Chronicles quests, one copy per character), with comm calls, waypoints, windows, and characters and creatures spawned for its steps.",
    sees: "Quests in their journal, one after the other: a comm call or a message, a waypoint to travel to, creatures to defeat, a thing to find, a scene whose characters say their lines, a choice in a window. Then its rewards, when it has any.",
    example: {
      title: "What Pell Owes",
      summary: "A farmer's call for help, an ambush at the old well, a strongbox, and a debt paid or kept.",
      text: "Pell Arvo owes Dravis four thousand credits. He calls the player on the comm, sends them to the well where the money was buried, and Dravis's collectors are already there.",
    },
  },
  story_template: {
    label: "story template",
    what: "The shape of a story with the names left open: the hook, the journey, the turn, the endings.",
    reaches: NOBODY,
    carriedBy: "None: background the agents read when they write a story.",
    sees: "Nothing by itself: the story an agent writes from it for one character.",
    example: {
      title: "A debt comes due",
      summary: "Someone owes, someone collects, and the player chooses a side.",
      text: "Hook: a frightened debtor asks for help. Journey: to where the money is hidden. Turn: the collector is there first, and has a better offer. Endings: the debt paid, or the debtor betrayed.",
    },
  },
  scene_template: {
    label: "scene template",
    what: "A cast, their lines and reactions and a kind of place, ready to be staged anywhere.",
    reaches: NOBODY,
    carriedBy: "None: background the agents read when they stage a scene.",
    sees: "Nothing by itself: the scene an agent stages from it, as characters spawned beside one player who speak and react.",
    example: {
      title: "A cantina shakedown",
      summary: "Two thugs lean on a frightened barkeep while the player watches.",
      text: "Cast: two thugs, one barkeep. The thugs demand this week's cut; the barkeep looks to the player. If the player speaks up, the thugs turn on them. If attacked, the smaller one runs.",
    },
  },
  chronicle_template: {
    label: "quest template",
    what: "A quest's tasks with the places and targets left open.",
    reaches: NOBODY,
    carriedBy: "None: background the agents read when they write a quest.",
    sees: "Nothing by itself: the quest an agent writes from it into one character's journal.",
    example: {
      title: "Scout, strike, report",
      summary: "Go to a camp, defeat its guards, call it in.",
      text: "Task 1: travel to a camp near the player. Task 2: defeat six of its guards. Task 3: a comm call from the one who sent them. Reward: credits in scale with the player's level.",
    },
  },
  arc: {
    label: "arc",
    what: "A shared state of the world for many players, in phases over days or weeks. Every story is written inside the phase that runs.",
    reaches: "Everyone on its planets meets what a phase places, and reads its headlines. A quest or a scene inside it reaches only the one character an agent stages it for. Only its sides and levels are told of it and paid by it.",
    carriedBy: "World changes (characters, objects, creatures, weather, a push on the war) and headlines. The arc itself puts no quest into anyone's journal.",
    sees: "What the running phase placed in the world; a headline when the arc starts, when a count passes half and when a phase ends; their own part when an agent stages one; the phase's rewards if they took part.",
    example: {
      title: "The Smuggler War",
      summary: "Someone is paying raiders to bleed the moisture farms around Anchorhead.",
      text: "Dravis, a smuggler pushed out of Mos Eisley, wants the farmers' land for a landing field. He pays raiders to make the farms worthless, and waits for them to sell.",
    },
  },
};

/** The kinds in the groups the chooser offers them in. Every kind is in exactly one. */
export const KIND_GROUPS: ReadonlyArray<{ title: string; kinds: readonly ContentKind[] }> = [
  { title: "Background", kinds: ["setting", "theme"] },
  { title: "Characters and places", kinds: ["cast", "place"] },
  { title: "Playable content", kinds: ["story", "arc"] },
  { title: "Schedules and events", kinds: ["event"] },
  { title: "Templates", kinds: ["story_template", "scene_template", "chronicle_template"] },
];

/**
 * An arc, exactly: the owner's question ("a quest everyone gets, a quest of each character's own, or something
 * above that?") and what a phase does in the game. Shown beside the arc's form and in the Glossary.
 */
export const ARC_FACTS: ReadonlyArray<{ label: string; text: string }> = [
  { label: "Is it a quest?", text: "No. An arc gives nobody a journal quest, neither one for everyone nor one each. It is the layer above: what is true of the world while it runs." },
  { label: "Beside a playable story", text: "A playable story is one character's own quests, run step by step by this application. An arc has phases, not steps: agents write each character's part, a quest or a scene of their own, inside the phase that runs." },
  { label: "A phase begins", text: "Its world changes are placed for everyone, and every agent on its planets is told the phase's text. The news says the arc has begun, or how the phase before ended." },
  { label: "Who took part", text: "Those in the phase's ledger: a character someone counted or credited, or who completed a quest written for the arc. An agent's line is written only when the game reported something that character did in the phase; otherwise it waits for a person." },
  { label: "A phase ends", text: "After its days, at its count, when the fact of the game it waits for is true, or when someone advances it. Its world changes are taken out and a headline is written." },
  { label: "Payout", text: "Everyone in the ledger gets the phase's rewards once: at once when online, otherwise at their next login. They are cut to the reward table for the character's level and stop at the arc's budget, unless this server's rules turn the reward caps and budgets off." },
];

/** The kinds that are templates, and what "Use this template" starts from one: a new playable story with its words. */
export const TEMPLATE_KINDS: readonly ContentKind[] = ["story_template", "scene_template", "chronicle_template"];
export const isTemplate = (kind: ContentKind): boolean => TEMPLATE_KINDS.includes(kind);

/** The new-entry form as "Use this template" opens it: a playable story that starts with the template's words. */
export function fromTemplate(template: { kind: ContentKind; title: string; summary: string; text: string }): { kind: ContentKind; title: string; summary: string; text: string } | undefined {
  if (!isTemplate(template.kind)) return undefined;
  return { kind: "story", title: "", summary: template.summary, text: template.text };
}
