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
    expect([oneOf("tasks"), oneOf("beats"), oneOf("quests"), oneOf("types"), oneOf("cast"), oneOf("entries")]).toEqual(["task", "beat", "quest", "type", "cast", "entry"]);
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
