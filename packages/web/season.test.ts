import { describe, expect, it } from "vitest";
import { lastDay, monthWords, seasonMessage, seasonProblem } from "../../apps/web/src/lib/season.ts";

describe('"Write a season" in the Studio (#191, slice 7)', () => {
  const season = { theme: "the smugglers of Tatooine", from: "2027-01", to: "2027-05", arcs: 3 };

  it("checks what a person asks for", () => {
    expect(seasonProblem(season)).toBeUndefined();
    expect(seasonProblem({ ...season, theme: " a " })).toBe("Say what the season is about, in a few words.");
    expect(seasonProblem({ ...season, to: "2026-12" })).toBe("The last month comes before the first.");
    expect(seasonProblem({ ...season, to: "2028-01" })).toBe("A season is at most 12 months.");
    expect(seasonProblem({ ...season, from: "2027-13" })).toBe("Choose the first and the last month.");
    expect(seasonProblem({ ...season, arcs: 7 })).toBe("A season is 2 to 6 arcs.");
  });

  it("asks the arc job for linked drafts inside the season, after reading the roadmap, and to arm nothing", () => {
    const m = seasonMessage(season);
    expect(m.split("\n")[0]).toBe("Write a season: the smugglers of Tatooine. It runs from January 2027 to May 2027, as 3 linked arcs, one after the other.");
    // the roadmap for the season's own months, not the next ninety days (#318)
    expect(m).toContain("arc action=roadmap from=2027-01-01 to=2027-05-31");
    expect(lastDay("2028-02")).toBe("2028-02-29");
    expect(lastDay("2027-04")).toBe("2027-04-30");
    expect(m).toContain("Each later one follows the one before (schedule.follows");
    expect(m).toContain("none starts after May 2027");
    expect(m).toContain("Approve and arm nothing");
    // the season's themes with their times, as drafts beside its arcs (#486)
    expect(m).toContain("its own draft of kind theme with its time: starts and ends inside the season (January 2027 to May 2027), or schedule.with an arc's id");
    expect(m).toContain("then the themes, with their ids and their times");
    expect(seasonMessage({ ...season, to: "2027-01" }).split("\n")[0]).toContain("It runs in January 2027");
    expect(monthWords("2027-02")).toBe("February 2027");
  });
});
