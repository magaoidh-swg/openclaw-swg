// The rules behind the web application's forms (apps/web/src/lib/schema.ts): what is sent, and which fields show.
import { describe, expect, it } from "vitest";
import { belongsTo, fieldsShown, keepShown, oneOf, tidy, type FieldSpec } from "../../apps/web/src/lib/schema.ts";
import { createDockerClient } from "../docker-engine/docker.ts";
import { createTools, resolveSettings } from "../../drivers/swg-source/tools.ts";

const ngeTools = createTools(resolveSettings({ serverContainer: "nge" }), createDockerClient({ socketPath: "/nonexistent.sock", timeoutMs: 1000 }));

describe("what a form sends", () => {
  it("leaves out what is empty, and keeps a no and a zero", () => {
    expect(tidy({ title: "T", text: "", count: 0, find: false, tasks: [{ title: "a", relic: "" }, {}, ""], then: {}, args: { " name ": "x", "": "lost" } })).toEqual({
      title: "T",
      count: 0,
      find: false,
      tasks: [{ title: "a" }],
      args: { name: "x" },
    });
    expect(tidy({ a: "", b: [], c: {} })).toBeUndefined();
  });
});

describe("which fields show", () => {
  const story: Record<string, FieldSpec> = {
    action: { type: "string", enum: ["open", "note", "close", "list"] },
    player: { type: "string", description: "open: the character the story is for. list: only this character" },
    text: { type: "string", description: "note: what happened or what comes next. close: the outcome. Up to 1000 characters." },
    story: { type: "string", description: "note, close: the story id." },
    limit: { type: "integer", description: "How many, at most. Example: 10." },
  };

  it("reads from the descriptions which action a field belongs to", () => {
    expect(belongsTo(story)).toEqual({
      player: { by: "action", values: ["open", "list"] },
      text: { by: "action", values: ["note", "close"] },
      story: { by: "action", values: ["note", "close"] },
    });
  });

  it("shows the fields of the chosen action and those of every action", () => {
    expect(fieldsShown(story, ["action"], { action: "note" })).toEqual(["action", "text", "story", "limit"]);
    expect(fieldsShown(story, ["action"], { action: "list" })).toEqual(["action", "player", "limit"]);
    // nothing chosen: an action that must be given hides what depends on it; one with a default hides nothing
    expect(fieldsShown(story, ["action"], {})).toEqual(["action", "limit"]);
    expect(fieldsShown(story, [], {})).toEqual(["action", "player", "text", "story", "limit"]);
  });

  it("drops the values of fields that are no longer shown, and keeps details the schema does not name", () => {
    expect(keepShown(story, ["action"], { action: "list", player: "Pell", text: "left over", extra: 1 })).toEqual({ action: "list", player: "Pell", extra: 1 });
  });

  it("names one entry of a list", () => {
    expect([oneOf("tasks"), oneOf("beats"), oneOf("quests"), oneOf("types"), oneOf("cast"), oneOf("entries"), oneOf("choose")]).toEqual(["task", "beat", "quest", "type", "cast", "entry", "reward to choose"]);
  });
});

describe("the tools as they are", () => {
  it("every field that names an action or a kind in its description is one the form can place", () => {
    // A description that opens with "word: " where the word is no action or kind of that tool is shown always. This
    // test holds the count, so that a new wording which hides nothing is seen.
    let placed = 0;
    const walk = (properties: Record<string, FieldSpec>) => {
      placed += Object.keys(belongsTo(properties)).length;
      for (const spec of Object.values(properties)) {
        if (spec.properties) walk(spec.properties);
        if (spec.items?.properties) walk(spec.items.properties);
      }
    };
    for (const tool of ngeTools) walk((tool.parameters as { properties?: Record<string, FieldSpec> }).properties ?? {});
    expect(placed).toBeGreaterThan(60);
  });

  it("a field every action needs is never hidden", () => {
    for (const tool of ngeTools) {
      const parameters = tool.parameters as { properties?: Record<string, FieldSpec>; required?: string[] };
      const shown = fieldsShown(parameters.properties ?? {}, parameters.required ?? [], {});
      for (const name of parameters.required ?? []) expect(shown, `${tool.name}.${name}`).toContain(name);
    }
  });

  it("a field that names every action belongs to all of them", () => {
    const collection: Record<string, FieldSpec> = { action: { type: "string", enum: ["status", "slot", "add"] }, name: { type: "string", description: "status: the collection name. slot, add: the slot name." } };
    expect(belongsTo(collection)).toEqual({});
  });
});

describe("the forms the verbs of bridge 1 added", () => {
  const props = (tool: string) => (ngeTools.find((t) => t.name === tool)?.parameters as { properties: Record<string, FieldSpec> }).properties;
  const names = (v: unknown) => Object.keys((v as { properties: Record<string, FieldSpec> }).properties);
  /** The fields of one step of a story's quest, as the draft tool takes them. */
  const stepFields = () => {
    const data = props("draft").data as unknown as Nested;
    return (data.properties.quests?.items.properties.steps as unknown as { items: { properties: Record<string, FieldSpec> } }).items.properties;
  };
  type Nested = { properties: Record<string, { items: { required?: string[]; properties: Record<string, FieldSpec> } }> };

  it("a story's step editor shows a choice's question and options, and a branch's steps take every kind but another choice", () => {
    const data = props("draft").data as unknown as Nested;
    const step = (data.properties.quests?.items.properties.steps as unknown as { items: { required: string[]; properties: Record<string, FieldSpec> } }).items;
    expect(step.properties.kind?.enum).toEqual(["message", "go", "hunt", "find", "scene", "choice", "notice"]);
    expect(fieldsShown(step.properties, step.required, { kind: "choice" })).toEqual(["kind", "title", "text", "question", "options"]);
    // a choice's fields are not shown on any other step
    expect(fieldsShown(step.properties, step.required, { kind: "go" })).not.toContain("question");
    expect(fieldsShown(step.properties, step.required, { kind: "go" })).not.toContain("options");
    const option = (step.properties.options as unknown as { items: { properties: Record<string, FieldSpec> } }).items;
    expect(names(option)).toEqual(["label", "title", "text", "ends", "steps", "rewards", "choose"]);
    const branch = (option.properties.steps as unknown as { items: { required: string[]; properties: Record<string, FieldSpec> } }).items;
    expect(branch.properties.kind?.enum).toEqual(["message", "go", "hunt", "find", "scene", "notice"]);
    // a notice step (#556, #558) shows what the game is to notice, and none of it on any other step
    expect(fieldsShown(step.properties, step.required, { kind: "notice" })).toEqual(["kind", "title", "text", "notice", "quest", "task", "with", "slot", "value"]);
    expect(fieldsShown(step.properties, step.required, { kind: "go" })).not.toContain("slot");
    expect(fieldsShown(branch.properties, branch.required, { kind: "hunt" })).toEqual(fieldsShown(step.properties, step.required, { kind: "hunt" }));
    expect(names(branch)).not.toContain("options");
  });

  it("player shows the waypoint's fields for a waypoint, ask shows a list's choices with the rest of a question, news the login message's text", () => {
    const player = props("player");
    expect(fieldsShown(player, ["player", "action"], { action: "waypoint" })).toEqual(["player", "action", "planet", "x", "z", "name", "color"]);
    expect(fieldsShown(player, ["player", "action"], { action: "waypoint_remove" })).toEqual(["player", "action", "waypoint"]);
    expect(fieldsShown(player, ["player", "action"], { action: "waypoints" })).toEqual(["player", "action"]);
    expect(fieldsShown(player, ["player", "action"], { action: "warp" })).toEqual(["player", "action", "scene", "x", "y", "z"]);
    const ask = props("ask");
    expect(fieldsShown(ask, [], { action: "open" })).toEqual(["action", "player", "kind", "text", "title", "choices", "minutes"]);
    // a step shows its own kind's fields: a message has no place
    expect(fieldsShown(stepFields(), ["kind", "title", "text"], { kind: "message" })).toEqual(["kind", "title", "text", "message", "speaker"]);
    // kind chooses among a question's fields, so it stays in sight like every chooser; nothing of a question is sent with it
    expect(fieldsShown(ask, [], { action: "answer" })).toEqual(["action", "kind", "id", "wait_seconds"]);
    expect(fieldsShown(ask, [], { action: "list" })).toEqual(["action", "kind"]);
    const news = props("news");
    expect(fieldsShown(news, [], { action: "login_set" })).toEqual(["action", "text"]);
    expect(fieldsShown(news, [], { action: "login_read" })).toEqual(["action"]);
    // a world change's place on the map is a group of its own, for a character or an object
    expect(names(props("world").onMap)).toEqual(["name", "category"]);
    expect(fieldsShown(props("world"), [], { action: "place", kind: "gcw" })).not.toContain("onMap");
    expect(fieldsShown(props("world"), [], { action: "place", kind: "object" })).toContain("onMap");
  });
});
