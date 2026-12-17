import { describe, expect, it } from "vitest";
import { checkIssue, checkPromptText, feedbackArg, inScope, newIssueUrl, ProposalProblem, scopeText, stripNames, whyArg } from "./proposals.ts";

describe("the review job's drafts (#144, slice 7)", () => {
  it("replaces every character name and the server's name, whole words in any case", () => {
    expect(stripNames("Kira and kira's friend tobin met Kirabelle on Made-up Galaxy.", ["kira", "tobin", "al"], "Made-up Galaxy")).toBe("<character> and <character>'s friend <character> met Kirabelle on <server name>.");
    // a name inside another word stays; a short one is not looked for; "this server" is not a name
    expect(stripNames("Akira asked Al.", ["kira", "al"], "this server")).toBe("Akira asked Al.");
    expect(stripNames("Vel-Ran and vel", ["vel-ran"])).toBe("<character> and vel");
  });

  it("opens GitHub's new-issue page with the text filled in, and sends nothing itself", () => {
    expect(newIssueUrl("A title", "Line one\nline two & more")).toBe("https://github.com/magaoidh-swg/swg-gamemaster/issues/new?title=A+title&body=Line+one%0Aline+two+%26+more");
  });

  it("holds the limits of a draft", () => {
    expect(checkIssue(" Title ", " Body ")).toEqual({ title: "Title", body: "Body" });
    expect(() => checkIssue("two\nlines", "b")).toThrow(ProposalProblem);
    expect(() => checkIssue("t", "x".repeat(6001))).toThrow("at most 6000 characters");
    expect(() => checkPromptText("x".repeat(8001))).toThrow("at most 8000 characters");
    expect(() => whyArg("")).toThrow("why:");
    expect(feedbackArg([3, 3, 4], new Set([3, 4]))).toEqual([3, 4]);
    expect(() => feedbackArg([], new Set([3]))).toThrow("feedback:");
    expect(() => feedbackArg([5], new Set([3]))).toThrow("feedback 5 is not open feedback of this review");
  });

  it("a run's scope: every row, one name's or one mode's", () => {
    expect(inScope({}, { name: "Support" })).toBe(true);
    expect(inScope({ name: "Support" }, { name: "Support" })).toBe(true);
    expect(inScope({ name: "Support" }, {})).toBe(false);
    expect(inScope({ mode: "gamemaster" }, { mode: "support" })).toBe(false);
    expect(scopeText({ mode: "support" })).toBe("the support mode");
  });
});
