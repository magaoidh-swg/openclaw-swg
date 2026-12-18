// The form's tools of one request run one after another (apps/web/src/lib/in-order.ts, #501), so a tool's answer
// reads back the form with what the calls before it set.
import { describe, expect, it } from "vitest";
import { applied, type Built, type FormCheck } from "../../apps/web/src/lib/form-tools.ts";
import { inOrder } from "../../apps/web/src/lib/in-order.ts";

interface Form {
  title: string;
  quests: number;
}

/** A form's state and its two tools as a page runs them: built, checked by a service that takes a while, written. */
function page(checkTakes: Record<string, number>) {
  const state = { form: { title: "", quests: 0 } as Form };
  const check = (ms: number) => (): Promise<FormCheck> => new Promise((resolve) => setTimeout(() => resolve({ ok: true, problems: [] }), ms));
  const run = async (tool: string): Promise<string> => {
    const build = (form: Form): Built<Form> =>
      tool === "refused" ? { ok: false, problems: ["no"] } : { ok: true, draft: tool === "set_story" ? { ...form, quests: 1 } : { ...form, title: "Womp rats" }, set: [tool] };
    const done = await applied({ now: () => state.form, build, check: check(checkTakes[tool] ?? 0) });
    if (!done.ok) throw new Error(done.problems.join(" "));
    state.form = done.draft;
    return `title ${JSON.stringify(done.draft.title)}, quests ${done.draft.quests}`;
  };
  return { state, run };
}

describe("the form's tools of one request", () => {
  it("started together and not in a line, the call that ends first answers without what the other set", async () => {
    const { run } = page({ set_story: 30, set_fields: 5 });
    const [story, fields] = await Promise.all([run("set_story"), run("set_fields")]);
    expect(fields).toBe('title "Womp rats", quests 0');
    expect(story).toBe('title "Womp rats", quests 1');
  });

  it("in a line, the second call's answer holds what the first set, however long each check takes", async () => {
    const { run, state } = page({ set_story: 30, set_fields: 5 });
    const line = inOrder();
    const [story, fields] = await Promise.all([line(() => run("set_story")), line(() => run("set_fields"))]);
    expect(story).toBe('title "", quests 1');
    expect(fields).toBe('title "Womp rats", quests 1');
    expect(state.form).toEqual({ title: "Womp rats", quests: 1 });
  });

  it("a call that is refused goes to its own caller, and the next one still runs", async () => {
    const { run } = page({});
    const line = inOrder();
    const refused = line(() => run("refused"));
    const fields = line(() => run("set_fields"));
    await expect(refused).rejects.toThrow("no");
    expect(await fields).toBe('title "Womp rats", quests 0');
  });
});
