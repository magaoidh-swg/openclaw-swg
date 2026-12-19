// The News page's rules: what it says about the NewsNet terminals, about a model that writes the
// news, and which headlines wait for a person. No React and no imports, tested in
// packages/web/news.test.ts.

/** What the game's bridge said, as /api/news gives it. */
type Bridge = { bridge: number; hello: boolean; news: boolean } | undefined;
/** A headline, as far as these rules read it. */
interface Said {
  created: string;
  state: string;
  sourceKind: string;
  byModel?: boolean;
}

/** One sentence on whether this game's NewsNet terminals show the editions now. */
export function terminalWords(bridge: Bridge): string {
  if (!bridge) return "The game is not up, so it is not known whether its NewsNet terminals show the editions. The service sends each planet its edition within a minute of the planet being up.";
  if (bridge.news) return `This game's NewsNet terminals show each planet's edition under Read Headline. With no news, a terminal shows the game's own war headline, and so it does within 15 minutes when the game master stops sending.`;
  const runs = bridge.hello ? `bridge ${bridge.bridge}` : "bridge 0 (no hello)";
  return `This game's NewsNet terminals show the game's own war headline, not the editions: the game runs ${runs}, and the editions need bridge 9. Update the game's scripts; until then the news is told by characters and read by agents.`;
}

/** What the switch "A model writes the news" says it does, on or off. */
export function modelWords(model: { since: string | null }): string {
  return model.since
    ? "On. Each new headline made by rule is also given to the model of the job \"Writing the news\" (Settings page), and what it writes waits below until you publish it. Publishing it takes the place of the rule-made headline; nothing a model writes reaches players unread."
    : "Off. Headlines are written by rule only. Turned on, the model of the job \"Writing the news\" writes each new one again as a bulletin, for you to publish or remove.";
}

/** The headlines that wait for a person, oldest first: what a model wrote. */
export function waitingOf<T extends Said>(headlines: readonly T[]): T[] {
  return headlines.filter((h) => h.state === "waiting").sort((a, b) => (a.created < b.created ? -1 : a.created > b.created ? 1 : 0));
}

/** Where a headline came from, in words, for one a person or an agent wrote; the page links an arc's or a story's. */
export function writtenBy(h: Pick<Said, "sourceKind" | "byModel">): string {
  if (h.byModel) return "written again by a model, from the rule-made headline of";
  if (h.sourceKind === "operator") return "written here by a person";
  if (h.sourceKind === "agent") return "written by an agent";
  if (h.sourceKind === "resources") return "made by rule from the resource report, about";
  return "made by rule from";
}
