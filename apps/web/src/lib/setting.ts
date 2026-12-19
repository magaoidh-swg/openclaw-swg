// The setting offered to a server whose lore has none (#335): a draft for the owner to edit and approve. Until a
// setting is approved, a character that answers by itself knows only its own facts.

/** Whether the Server lore page offers the starting setting: no setting entry at all, in any state. */
export const offersSetting = (kinds: readonly string[]): boolean => !kinds.includes("setting");

/**
 * The draft: the era the game is set in, who rules, the war, and what an ordinary person has and has not heard of.
 * Written for a Star Wars Galaxies server of the game's own time; every line is the owner's to change.
 */
export const STARTING_SETTING = {
  kind: "setting",
  title: "The galaxy, the year after Yavin",
  summary: "When the game is set, who rules, the war, and what an ordinary person has and has not heard of.",
  text: [
    "The time: the year after the Battle of Yavin. The Galactic Empire rules the galaxy from Coruscant under the Emperor, through its Moffs, its governors and its stormtroopers. Lord Darth Vader is the Emperor's enforcer, feared everywhere and seen by almost no one.",
    "The war: the Rebel Alliance fights the Empire across the galaxy. The Empire calls its people traitors and terrorists; many ordinary people keep their heads down and take no side. Word has spread that rebels destroyed the Empire's great battle station at Yavin, though Imperial news says little of it.",
    "Everyday life: the Hutts run the crime of the Outer Rim, bounty hunters and smugglers work for whoever pays, and most people live by their trade far from the war. The Jedi are gone, hunted down long ago; most people think them a legend.",
    "What an ordinary person has heard of: the Emperor and Lord Vader, the Empire and the Rebellion, the Hutts, the battle at Yavin. What an ordinary person has not heard of: anything that has not happened yet, the names of the Rebellion's leaders, and the Emperor's secrets.",
  ].join("\n\n"),
} as const;
