// The kinds of lore entry, each said in the same four parts: what it is, who it reaches, which of the game's
// systems carries it, and what a player sees (#430). The Server lore form, the Server lore list and the Glossary read this one
// text. No React and no import, so it is tested as it is (packages/web/kinds.test.ts).
//
// Every sentence here is held to the service's code. Where each comes from:
// - setting, theme: `lore` and `situation` in drivers/swg-source/gm.ts; `everyoneKnows` in packages/core/voice-world.ts.
// - event: `inForce` and `toldAs` in packages/core/when.ts (two weeks ahead; every year); `endOver` in packages/core/when-clock.ts;
//   packages/core/holidays.ts; packages/core/attendance.ts.
// - cast: the world change's `cast` in drivers/swg-source/gm.ts; `answer` in drivers/swg-source/voice.ts.
// - place: `canonPlaceLines` behind `catalog kind=place` in drivers/swg-source/gm.ts (approved places only).
// - story: packages/core/plan.ts and drivers/swg-source/storyrun.ts.
// - arc: packages/core/arc.ts, packages/core/arc-clock.ts, `ledgerReason` and `payNow` in drivers/swg-source/gm.ts.
// - an arc pattern: packages/core/pattern.ts (drafts written from the resource report).
// - the three retired templates (#482): RETIRED_KINDS in packages/core/store.ts; archived by store migration 46.
/** The kinds a new lore entry may have, as the service names them (CONTENT_KINDS in packages/core/store.ts; the test holds them equal). */
export type ContentKind = "setting" | "theme" | "event" | "cast" | "place" | "story" | "arc";
/** The three template kinds, retired (#482): the store keeps an entry of them archived, and the page opens it to be read. */
export type RetiredKind = "story_template" | "scene_template" | "chronicle_template";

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

/** How much of a setting or a theme agents are told: one rule for both kinds (#482, D5). */
const TOLD = "agents are told its summary with each situation on its planets and its whole text in the lore, and a character that answers by itself knows its whole text";
const NOBODY = "Nobody directly.";

export const KINDS: Record<ContentKind, KindWords> = {
  setting: {
    label: "setting",
    what: "What is always true of this server's world: the era, who rules, the war. It has no time: it holds until a person changes it.",
    reaches: NOBODY,
    carriedBy: "None: background, always. Agents read it when they write and answer.",
    sees: `Nothing by itself. Always, ${TOLD}.`,
    example: {
      title: "The galaxy after the Death Star",
      summary: "The Empire rules, the Rebellion has just won at Yavin, and Jedi are a rumour.",
      text: "It is the months after the Battle of Yavin. The Empire holds the cities of Naboo and Corellia; the Outer Rim answers to the Hutts. Nobody an ordinary person knows has seen a Jedi.",
    },
  },
  theme: {
    label: "theme",
    what: "What is true now and was not always: a mood or a subject that colours every story for its time.",
    reaches: NOBODY,
    carriedBy: "None: background, for its time. Agents read it when they write and answer.",
    sees: `Nothing by itself. While it is in force, ${TOLD}. Its headlines are news.`,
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
];

/**
 * An arc pattern (#482, D4): stored as an arc, shown as its own card beside the form and in the Server lore list. The one
 * template that earns its structure, because a rule fills it.
 */
export const ARC_PATTERN: Omit<KindWords, "example"> = {
  label: "arc pattern",
  what: "An arc with slots for a resource type's name, its planet and its richest point. It is never started itself.",
  reaches: "Nobody until a person approves a draft written from it; then what the arc reaches.",
  carriedBy: "The resource report: for each new resource type that fits, this application writes the arc as a draft with the slots filled in.",
  sees: "Nothing by itself. Each draft it writes waits for a person on the Server lore page, and then runs as any arc does.",
};

/** Whether an arc's data (as the form or the store holds it) makes it a pattern. */
export function isPattern(kind: string, data: string): boolean {
  if (kind !== "arc") return false;
  try {
    const value = JSON.parse(data) as unknown;
    return typeof value === "object" && value !== null && typeof (value as Record<string, unknown>).pattern === "object" && (value as Record<string, unknown>).pattern !== null;
  } catch {
    return false;
  }
}

/** What the page calls a retired template kind: kept to be read, never written again. */
export const RETIRED: Record<RetiredKind, { label: string }> = {
  story_template: { label: "story template (retired)" },
  scene_template: { label: "scene template (retired)" },
  chronicle_template: { label: "quest template (retired)" },
};

/** What a kind of lore entry is called on a page: "cast" is a character, a retired template says so; any other word as it is. */
export function kindWord(kind: string): string {
  if (Object.hasOwn(KINDS, kind)) return KINDS[kind as ContentKind].label;
  if (Object.hasOwn(RETIRED, kind)) return RETIRED[kind as RetiredKind].label;
  return kind.replace(/_/g, " ");
}

/** What the page says of an entry of a retired kind, above its words. */
export const RETIRED_NOTE =
  "Templates are retired: nothing in the game ran one. This entry is kept archived, with its words and its versions, and is not told to agents. To reuse its words, copy them into a new playable story or another entry.";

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
