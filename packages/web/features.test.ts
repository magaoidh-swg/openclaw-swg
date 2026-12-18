// What an instance has (features.ts), and what the web application shows of it
// (apps/web/src/lib/features.ts, apps/web/src/lib/nav.ts): one application, the pages of this server.
import { describe, expect, it } from "vitest";
import { FEATURES as SHOWN, FEATURE_WORDS, has, missingText, navFor, needOf, TOOL_GROUPS, toolGroup } from "../../apps/web/src/lib/features.ts";
import { movedTo, NAV, RECORDS } from "../../apps/web/src/lib/nav.ts";
import { createDockerClient } from "../docker-engine/docker.ts";
import * as core3 from "../../drivers/core3/tools.ts";
import * as source from "../../drivers/swg-source/tools.ts";
import { FEATURES, featuresOf } from "./features.ts";

const docker = createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 });
const names = (tools: ReadonlyArray<{ name: string }>) => tools.map((t) => t.name);
const pages = (features: readonly string[] | undefined, driver = "test") => navFor(NAV, { driver, features }).flatMap((g) => g.items.map((i) => i.label));

describe("what an instance has", () => {
  it("is read from the tools and from the parts the service was given, never from the driver's name", () => {
    expect(featuresOf({ tools: [] })).toEqual([]);
    expect(featuresOf({ tools: ["story"] })).toEqual(["stories", "characters"]);
    expect(featuresOf({ tools: ["lore"] })).toEqual(["lore"]);
    expect(featuresOf({ tools: ["lore", "draft"] })).toEqual(["studio", "lore", "usage"]);
    expect(featuresOf({ tools: ["arc", "world", "news", "ticket", "approval", "grant", "events", "inspect"] })).toEqual(["arcs", "approvals", "tickets", "world", "news", "characters", "events", "budgets"]);
    // the journal is shown only where the service can read it for the page
    expect(featuresOf({ tools: ["undo"] })).toEqual([]);
    expect(featuresOf({ tools: ["undo"], changes: true })).toEqual(["changes"]);
    expect(featuresOf({ tools: [], changes: true, modes: true, agents: true, maps: true })).toEqual(["modes", "agents", "map"]);
    // the Tells and Agents pages come with the service's own intake of the game's inbox
    expect(featuresOf({ tools: ["tell"] })).toEqual([]);
    expect(featuresOf({ tools: [], tells: true })).toEqual(["tells", "names"]);
    expect(featuresOf({ tools: [], tells: true, turns: true })).toEqual(["tells", "names", "turns", "usage"]);
  });

  it("the SWG Source driver's tools give every feature, with the parts its service has", () => {
    const tools = [...names(source.createTools(source.resolveSettings({}), docker)), "approval", "ticket"];
    expect(featuresOf({ tools, modes: true, agents: true, maps: true, changes: true, tells: true, turns: true, resources: true })).toEqual([...FEATURES]);
    // the resource report needs a database the service can read: the tool alone does not make the page
    expect(featuresOf({ tools, modes: true, agents: true, maps: true, changes: true, tells: true, turns: true })).toEqual(FEATURES.filter((f) => f !== "resources"));
    expect(featuresOf({ tools: [], resources: true })).toEqual([]);
  });

  it("the Core3 driver's tools give approvals, a record of what was given and of characters; its service adds modes and agents", () => {
    const tools = [...names(core3.createTools(core3.resolveSettings({}), docker)), "guide"];
    expect(featuresOf({ tools })).toEqual(["approvals", "characters", "budgets"]);
    expect(featuresOf({ tools, modes: true, agents: true })).toEqual(["approvals", "characters", "budgets", "modes", "agents"]);
  });
});

describe("the Tools page", () => {
  it("groups a tool by its whole name, on either driver", () => {
    expect(toolGroup("story")).toBe("Tell a story");
    expect(toolGroup("scene_events")).toBe("Tell a story");
    expect(toolGroup("events")).toBe("See the server");
    expect(toolGroup("guide")).toBe("Look things up");
    expect(toolGroup("grant")).toBe("Everything else");
    expect(toolGroup("nge_story")).toBe("Everything else");
    const groups = (tools: ReadonlyArray<{ name: string }>) => TOOL_GROUPS.filter((g) => tools.some((t) => toolGroup(t.name) === g));
    expect(groups(source.createTools(source.resolveSettings({}), docker))).toEqual([...TOOL_GROUPS]);
    expect(groups(core3.createTools(core3.resolveSettings({}), docker))).toEqual(["See the server", "Look things up", "Everything else"]);
  });
});

describe("the navigation of this server", () => {
  it("the web application knows the features the service answers from, each with its words", () => {
    expect([...SHOWN]).toEqual([...FEATURES]);
    expect(Object.keys(FEATURE_WORDS).sort()).toEqual([...FEATURES].sort());
    // every page's need is a feature, a tab of Records included, and every feature but the map and the names (parts of pages: the names are on the Agents page, #328) has a page
    const needed = new Set(NAV.flatMap((g) => g.items.flatMap((i) => [i, ...(i.tabs ?? [])]).flatMap((i) => (i.needs ? [i.needs] : []))));
    expect([...needed].sort()).toEqual(FEATURES.filter((f) => f !== "map" && f !== "names").sort());
  });

  it("shows every page when the server has everything, and when the service did not say", () => {
    const all = NAV.flatMap((g) => g.items.map((i) => i.label));
    expect(pages(FEATURES)).toEqual(all);
    expect(pages(undefined)).toEqual(all);
    expect(navFor(NAV, { features: FEATURES }).map((g) => g.group)).toEqual(NAV.map((g) => g.group));
  });

  it("hides what the server does not have, and a group that is left empty", () => {
    expect(pages(["lore"])).toEqual(["Home", "Lore", "Records", "Settings", "Glossary"]);
    expect(navFor(NAV, { features: [] }).map((g) => g.group)).toEqual(["Home", "Records", "Setup"]);
    expect(RECORDS.filter((t) => has({ features: ["usage"] }, t.needs)).map((t) => t.label)).toContain("Model use");
    // Home, Records (with its activity), Settings and the words are on every server
    for (const features of [[], ["lore"], [...FEATURES]]) for (const page of ["Home", "Records", "Settings", "Glossary"]) expect(pages(features)).toContain(page);
  });

  it("shows only what needs nothing until the service has answered", () => {
    expect(navFor(NAV, undefined).flatMap((g) => g.items.map((i) => i.label))).toEqual(["Home", "Records", "Settings", "Glossary"]);
    expect(has(undefined, "lore")).toBe(false);
    expect(has(undefined, undefined)).toBe(true);
    expect(has({ features: ["lore"] }, "lore")).toBe(true);
    expect(has({ features: ["lore"] }, "arcs")).toBe(false);
  });

  it("knows what the page at an address needs, and says so when the server does not have it", () => {
    expect(needOf(NAV, "/")).toBeUndefined();
    expect(needOf(NAV, "/tools/status")).toBeUndefined();
    expect(needOf(NAV, "/settings")).toBeUndefined();
    expect(needOf(NAV, "/arcs")).toBe("arcs");
    expect(needOf(NAV, "/arcs/the-spice-war")).toBe("arcs");
    expect(needOf(NAV, "/lore/new")).toBe("lore");
    expect(needOf(NAV, "/author/c-1")).toBe("studio");
    expect(needOf(NAV, "/arcsenal")).toBeUndefined();
    expect(needOf(NAV, "/nowhere")).toBeUndefined();
    expect(missingText("arcs", { driver: "core3", features: [] })).toBe("This server does not have arcs: this application has no tools for it on this kind of game server.");
    expect(missingText("lore", {})).toBe("This server does not have lore.");
    expect(needOf(NAV, "/resources")).toBe("resources");
    // a tab of Records needs its own feature at its own address
    expect(needOf(NAV, "/turns")).toBe("turns");
    expect(needOf(NAV, "/activity")).toBeUndefined();
    expect(needOf(NAV, "/audit")).toBe("audit");
    expect(missingText("resources", { driver: "swg-source", features: [] })).toBe("This server does not have a resource report: the game's database is not set in the service's settings, or it has never been readable.");
    expect(pages(["resources"])).toContain("Resources");
    expect(pages(["news"])).not.toContain("Resources");
  });
});

describe("the navigation after #329", () => {
  it("groups the pages by what a person came to do, with Records one page of tabs", () => {
    expect(NAV.map((g) => g.group)).toEqual(["Home", "In the game", "Write", "Team", "Records", "Setup"]);
    expect(NAV.find((g) => g.group === "Records")?.items.map((i) => i.label)).toEqual(["Records"]);
    expect(RECORDS.map((t) => t.label)).toEqual(["Activity", "Tells", "Turns", "Changes", "Given", "Feedback", "Model use", "Game log", "Audit"]);
    // the pages that went: Modes, Names (#328), Team by that name (#425), Prompts, Memory, Tools and Now by that name
    const labels = NAV.flatMap((g) => g.items.map((i) => i.label));
    for (const gone of ["Modes", "Team", "Names", "Prompts", "Memory", "Tools", "Now"]) expect(labels).not.toContain(gone);
    // the agents' page is called Agents, at /agents (#425)
    expect(NAV.find((g) => g.group === "Team")?.items.map((i) => [i.label, i.to])).toEqual([["In-game agents", "/agents"], ["External agents", "/agents/external"], ["Rules", "/rules"]]);
  });

  it("opens every old address at its new place", () => {
    expect(movedTo("/records", "")).toBe("/activity");
    expect(movedTo("/memory", "")).toBe("/agents");
    expect(movedTo("/prompts", "")).toBe("/agents");
    expect(movedTo("/prompts", "#name-holocron")).toBe("/agents#name-holocron");
    expect(movedTo("/prompts", "#story")).toBe("/agents/external#author");
    expect(movedTo("/prompts", "#review")).toBe("/feedback");
    expect(movedTo("/team", "#support")).toBe("/agents#support");
    expect(movedTo("/agents", "")).toBeUndefined();
  });
});

describe("Model use on a server with a runner and no authoring tools (#370)", () => {
  it("is a feature of the Studio's jobs or of the runner's turns, never of the driver's name", () => {
    const core3Tools = [...names(core3.createTools(core3.resolveSettings({}), docker)), "guide"];
    // a Core3 server whose agents answer players: its turns are answered by the Studio's answer job
    expect(featuresOf({ tools: core3Tools, modes: true, agents: true, tells: true, turns: true })).toContain("usage");
    expect(featuresOf({ tools: [], turns: true })).toEqual(["turns", "usage"]);
    // the authoring tools alone are model calls too
    expect(featuresOf({ tools: ["lore", "draft"] })).toContain("usage");
    // neither: nothing calls a model, and nothing is counted
    expect(featuresOf({ tools: core3Tools, modes: true, agents: true })).not.toContain("usage");
  });

  it("shows the Model use tab where there are turns and no Studio, and needs that feature at its address", () => {
    const core3 = { driver: "core3", features: ["approvals", "characters", "budgets", "modes", "agents", "tells", "names", "turns", "usage"] };
    expect(RECORDS.filter((t) => has(core3, t.needs)).map((t) => t.label)).toEqual(["Activity", "Tells", "Turns", "Given", "Feedback", "Model use"]);
    expect(needOf(NAV, "/usage")).toBe("usage");
    // the page by its address gives the reason that is true: nothing here calls a model (#370)
    expect(missingText("usage", { driver: "core3", features: [] })).toBe("This server does not have a record of what this application's models used: no agent of this application answers players in game here (the service does not read the game's tells), and there is no writing in the Studio.");
  });
});
