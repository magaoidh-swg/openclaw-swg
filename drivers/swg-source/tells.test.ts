// The service's own intake of tells (tells.ts): the made-up game's chat server appends lines to
// an inbox file, the intake keeps each tell once and records what the names table decides.
import { OFFICIAL, PRESETS, type Switches } from "../../packages/core/ruleset.ts";
import { CUSTOM_BASE } from "../../packages/core/ruleset.fixture.ts";
import { tellRules, type TellRules } from "../../packages/core/route.ts";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openStore, type Store } from "../../packages/core/store.ts";
import type { TellName } from "../../packages/core/route.ts";
import { createTellIntake, INBOX_POSITION_KEY, parseTellIntake, type TellIntakeMode } from "./tells.ts";
import { resolveSettings } from "./tools.ts";
import { limitsOf } from "../../packages/core/turns.ts";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

const closers: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()?.();
});

/** The made-up game: its inbox file, who its admin table names, and the tells it was asked to send. */
function game() {
  const g = {
    file: undefined as Buffer | undefined,
    inode: 100,
    admins: ["mira"],
    down: false,
    asked: [] as string[],
    sent: [] as string[],
    reads: 0,
    /** The chat server writes a tell to a name. */
    tell(from: string, text: string, to = "Support", at = NOW, more: Record<string, unknown> = {}) {
      g.file = Buffer.concat([g.file ?? Buffer.alloc(0), Buffer.from(`${JSON.stringify({ ts: iso(at), type: "tell", from, to, text, ...more })}\n`)]);
    },
    exec: async (cmd: string[]) => {
      g.reads += 1;
      if (g.down) throw new Error("the container is not running");
      if (!g.file) return { code: 0, stdout: "MISSING\n", stderr: "" };
      const offset = Number(cmd[5]);
      const body = offset < g.file.length ? g.file.subarray(offset, offset + Number(cmd[6])) : Buffer.alloc(0);
      return { code: 0, stdout: `SIZE ${g.file.length} ${g.inode}\n${body.toString("utf8")}`, stderr: "" };
    },
    inspect: async (name: string) => {
      g.asked.push(name);
      if (g.down) throw new Error("the bridge did not answer");
      return `level=34 god=false admin=${g.admins.includes(name)}`;
    },
    sendTell: async (to: string, text: string) => {
      g.sent.push(`${to}: ${text}`);
    },
  };
  return g;
}

const NAMES: TellName[] = [
  { name: "Support", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: true, limits: limitsOf(undefined) },
  { name: "Writer", mode: "author", access: "staff", characters: [], on: true, greeting: "", answers: true, limits: limitsOf(undefined) },
  { name: "Closed", mode: "support", access: "everyone", characters: [], on: false, greeting: "", answers: true, limits: limitsOf(undefined) },
  // kept from before every name was answered here (#229): it waits for a person
  { name: "Old", mode: "support", access: "everyone", characters: [], on: true, greeting: "", answers: false, limits: limitsOf(undefined) },
];

async function boot(mode: TellIntakeMode = "on", file?: string, g = game(), rules?: () => Promise<TellRules | undefined>) {
  const store: Store = await openStore(file ? { file } : {});
  closers.push(() => store.close());
  if (!(await store.tellNames()).length) for (const n of NAMES) await store.saveTellName(n, "operator", iso(NOW));
  const clock = { now: NOW };
  const intake = createTellIntake({
    settings: { ...resolveSettings({}), tellIntake: mode, agentChatName: "Support" },
    store: async () => store,
    exec: g.exec,
    inspect: (name) => g.inspect(name),
    sendTell: (to, text) => g.sendTell(to, text),
    now: () => clock.now,
    ...(rules ? { rules } : {}),
  });
  const shown = async () => (await store.tells()).reverse().map((t) => `${t.from} -> ${t.to}: ${t.decision}${t.reason ? ` (${t.reason})` : ""}`);
  return { g, store, intake, clock, shown };
}

describe("the intake of tells under the ruleset (#324)", () => {
  const GM: TellName = { name: "GM", mode: "staff", access: "staff", characters: [], on: true, greeting: "", answers: true, limits: limitsOf(undefined) };
  const asRuleset = (ruleset: "official" | "personal" | "testing" | "custom", switches: Partial<Switches> = {}) => async () => tellRules({ ruleset, switches: { ...(ruleset === "custom" ? CUSTOM_BASE : PRESETS[ruleset]), ...switches } }, ["staff"]);

  it("under Official a tell to a name of an agent that does nothing but requests (Core3's Game master) is refused with a sentence, also from an admin; under Personal, Testing and Custom it is answered", async () => {
    expect(OFFICIAL.forSelf).toBe("nobody");
    for (const [ruleset, expected] of [["official", "refused (ruleset)"], ["personal", "routed"], ["testing", "routed"], ["custom", "routed"]] as const) {
      const g = game();
      const { intake, store, shown, clock } = await boot("on", undefined, g, asRuleset(ruleset));
      await store.saveTellName(GM, "operator", iso(NOW));
      await intake.round();
      g.tell("mira", "teleport me to Theed", "GM", clock.now);
      expect(await intake.round()).toBe(1);
      expect(await shown()).toEqual([`mira -> GM: ${expected}`]);
      // the refused admin is told why, once; the routed tell is for the runner (no desk here: recorded only)
      expect(g.sent).toEqual(ruleset === "official" ? ["mira: GM is not available on this server: its rules let nobody ask for things for themselves."] : []);
      if (ruleset === "official") expect((await store.tells())[0]?.note).toBe("GM's agent does nothing but requests, and this server's ruleset (Official) lets nobody ask for things for themselves");
    }
  });

  it("routes a tell to a Game Master name under every ruleset: it tells stories too, and the service refuses each request by its rule (#510)", async () => {
    for (const ruleset of ["official", "personal", "testing", "custom"] as const) {
      const g = game();
      const { intake, store, shown, clock } = await boot("on", undefined, g, asRuleset(ruleset));
      await store.saveTellName({ ...GM, mode: "gamemaster", access: "everyone" }, "operator", iso(NOW));
      await intake.round();
      g.tell("kira", "tell me a story", "GM", clock.now);
      expect(await intake.round()).toBe(1);
      expect(await shown()).toEqual(["kira -> GM: routed"]);
    }
  });

  it("under Personal and Testing a player who is not an admin reaches such a name for everyone; under a Custom for the team that name is refused", async () => {
    const open: TellName = { ...GM, name: "Genie", access: "everyone" };
    for (const [ruleset, expected] of [["personal", "routed"], ["testing", "routed"], ["custom", "refused (ruleset)"]] as const) {
      const g = game();
      const { intake, store, shown, clock } = await boot("on", undefined, g, asRuleset(ruleset));
      await store.saveTellName(open, "operator", iso(NOW));
      await intake.round();
      g.tell("kira", "give me a speeder", "Genie", clock.now);
      await intake.round();
      expect(await shown()).toEqual([`kira -> Genie: ${expected}`]);
    }
  });
});

describe("the intake of tells", () => {
  it("is switched by a setting: on (the default) or off; the values of the time of an agent host still read as on", () => {
    expect(resolveSettings({}).tellIntake).toBe("on");
    expect(resolveSettings({ tellIntake: "off" }).tellIntake).toBe("off");
    // a configuration file written before #229 keeps working
    expect(resolveSettings({ tellIntake: "record" }).tellIntake).toBe("on");
    expect(resolveSettings({ tellIntake: "answer-refusals" }).tellIntake).toBe("on");
    expect(parseTellIntake("loud")).toBe("on");
    expect(parseTellIntake("loud", "off")).toBe("off");
  });

  it("knows every name the game's chat server writes tells for: one by default, a list or a line as the game's setting is written", () => {
    expect(resolveSettings({}).chatNames).toEqual(["Holocron"]);
    expect(resolveSettings({ agentChatName: "Support" }).chatNames).toEqual(["Support"]);
    expect(resolveSettings({ chatNames: "Support, Writer,GM,support, no way" }).chatNames).toEqual(["Support", "Writer", "GM"]);
    expect(resolveSettings({ chatNames: ["Support", "GM"] }).chatNames).toEqual(["Support", "GM"]);
  });

  it("takes in nothing from before the first start, and then every tell as it is written", async () => {
    const g = game();
    g.tell("kira", "written before the service ever started");
    const { intake, store, shown } = await boot("on", undefined, g);
    expect(await intake.round()).toBe(0);
    expect(await shown()).toEqual([]);
    g.tell("Kira", "my quest item is gone", "support", NOW, { planet: "tatooine", x: 3470, z: -4850 });
    g.file = Buffer.concat([g.file as Buffer, Buffer.from('{"ts":"torn')]);
    expect(await intake.round()).toBe(1);
    expect(await store.tells()).toEqual([
      { n: expect.any(Number), key: expect.stringContaining(":kira:"), ts: iso(NOW), from: "kira", to: "support", text: "my quest item is gone", where: "tatooine 3470 -4850", name: "Support", mode: "support", decision: "routed", reason: "", note: "to Support (support), answered here" },
    ]);
    // nothing new: nothing kept, and nothing asked of the game
    expect(await intake.round()).toBe(0);
    expect(g.asked).toEqual([]);
    expect(g.sent).toEqual([]);
  });

  it("records the decision for each reason", async () => {
    const { g, intake, shown } = await boot();
    await intake.round();
    g.tell("kira", "hello");
    g.tell("kira", "hello", "Nobody");
    g.tell("kira", "hello", "Closed");
    g.tell("kira", "  ");
    g.tell("Support", "an echo of my own");
    g.tell("tobin", "draft a quest", "Writer");
    g.file = Buffer.concat([g.file as Buffer, Buffer.from('{"type":"login","from":"kira"}\nnot json\n')]);
    expect(await intake.round()).toBe(6);
    expect(await shown()).toEqual([
      "kira -> Support: routed",
      "kira -> Nobody: refused (no_name)",
      "kira -> Closed: refused (off)",
      "kira -> Support: refused (empty)",
      "support -> Support: refused (self)",
      "tobin -> Writer: refused (not_allowed)",
    ]);
  });

  it("a line with no name is a tell to the chat server's one agent name", async () => {
    const { g, intake, shown } = await boot();
    await intake.round();
    g.file = Buffer.from(`${JSON.stringify({ ts: iso(NOW), type: "tell", from: "kira", text: "hi" })}\n`);
    await intake.round();
    expect(await shown()).toEqual(["kira -> Support: routed"]);
  });

  it("a staff name refuses a player and accepts an admin, asking the game once in a few minutes", async () => {
    const { g, intake, store, clock } = await boot();
    await intake.round();
    g.tell("tobin", "draft a quest", "Writer");
    g.tell("Mira", "draft a quest", "Writer");
    g.tell("mira", "and another", "Writer");
    await intake.round();
    const rows = (await store.tells({ name: "writer" })).reverse();
    expect(rows.map((t) => `${t.from}: ${t.decision} ${t.note}`)).toEqual([
      "tobin: refused Writer answers the game's admins only, and tobin is not one",
      "mira: routed to Writer (author), answered here",
      "mira: routed to Writer (author), answered here",
    ]);
    expect(g.asked).toEqual(["tobin", "mira"]);
    // after a few minutes the game is asked again: an admin who was removed is refused
    clock.now += 4 * 60_000;
    g.admins = [];
    g.tell("mira", "one more", "Writer", clock.now);
    await intake.round();
    expect(g.asked).toEqual(["tobin", "mira", "mira"]);
    expect((await store.tells({ name: "Writer" }))[0]).toMatchObject({ from: "mira", decision: "refused", reason: "not_allowed" });
  });

  it("refuses what the game cannot confirm, and does not remember that it could not", async () => {
    const { g, intake, store } = await boot();
    await intake.round();
    g.inspect = async (name) => {
      g.asked.push(name);
      throw new Error("mira is offline");
    };
    g.tell("mira", "draft a quest", "Writer");
    await intake.round();
    expect((await store.tells())[0]).toMatchObject({ decision: "refused", reason: "not_allowed", note: expect.stringContaining("could not confirm") });
    g.inspect = async () => "god=false admin=true";
    g.tell("mira", "again", "Writer");
    await intake.round();
    expect((await store.tells())[0]).toMatchObject({ decision: "routed" });
  });

  it("takes a tell in once across a restart, and loses none written while it was stopped", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "gm-tells-")), "stories.db");
    const g = game();
    const first = await boot("on", file, g);
    await first.intake.round();
    g.tell("kira", "one");
    await first.intake.round();
    expect(JSON.parse((await first.store.kvGet(INBOX_POSITION_KEY)) ?? "{}")).toEqual({ offset: (g.file as Buffer).length, inode: "100" });
    // the service stops; a player writes meanwhile
    g.tell("kira", "two");
    const second = await boot("on", file, g);
    expect(await second.intake.round()).toBe(1);
    expect((await second.store.tells()).map((t) => t.text)).toEqual(["two", "one"]);
    // a new container: the file is new and shorter. It is read from its start, and a tell already kept is not kept twice
    g.inode = 101;
    g.file = undefined;
    g.tell("kira", "one");
    expect(await second.intake.round()).toBe(0);
    g.tell("kira", "three");
    expect(await second.intake.round()).toBe(1);
    expect((await second.store.tells()).map((t) => t.text)).toEqual(["three", "two", "one"]);
  });

  it("reads again what it could not keep", async () => {
    const { g, intake, store, shown } = await boot();
    await intake.round();
    g.tell("kira", "one");
    const tellNames = store.tellNames.bind(store);
    store.tellNames = async () => {
      throw new Error("the database is away");
    };
    await expect(intake.round()).rejects.toThrow("the database is away");
    store.tellNames = tellNames;
    // the game's container is away for a round: nothing is lost either
    g.down = true;
    await expect(intake.round()).rejects.toThrow("not running");
    g.down = false;
    expect(await intake.round()).toBe(1);
    expect(await shown()).toEqual(["kira -> Support: routed"]);
  });

  it("with the intake off, reads nothing", async () => {
    const { g, intake, store } = await boot("off");
    g.tell("kira", "hello");
    expect(await intake.round()).toBe(0);
    intake.start(500);
    intake.stop();
    expect(g.reads).toBe(0);
    expect(await store.tells()).toEqual([]);
    expect(await store.kvGet(INBOX_POSITION_KEY)).toBeUndefined();
  });

  it("says nothing for a name kept from before every name was answered here, and records why", async () => {
    const { g, intake, store } = await boot("on");
    await intake.round();
    g.tell("tobin", "anyone there?", "Old");
    await intake.round();
    expect(g.sent).toEqual([]);
    expect((await store.tells())[0]).toMatchObject({ decision: "refused", reason: "waiting", name: "Old", note: expect.stringContaining("waits for a person") });
  });

  it("tells a refused sender why once in ten minutes, and only for a name that exists", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "gm-tells-")), "stories.db");
    const g = game();
    const { intake, store, clock } = await boot("on", file, g);
    await intake.round();
    g.tell("tobin", "draft a quest", "Writer");
    g.tell("tobin", "please", "Writer");
    g.tell("tobin", "hello", "Nobody");
    g.tell("tobin", " ");
    g.tell("kira", "hello", "Closed");
    g.tell("kira", "a routed tell gets no answer in this step");
    await intake.round();
    expect(g.sent).toEqual(["tobin: Writer answers the server's team only.", "kira: Closed is not available right now."]);
    expect((await store.tells({ from: "tobin" })).map((t) => Boolean(t.answered))).toEqual([false, false, false, true]);
    // a restart inside the ten minutes: the store remembers that tobin was told
    clock.now += 5 * 60_000;
    const again = await boot("on", file, g);
    again.clock.now = clock.now;
    g.tell("tobin", "still here", "Writer", clock.now);
    await again.intake.round();
    expect(g.sent).toHaveLength(2);
    // after ten minutes they are told again
    again.clock.now += 6 * 60_000;
    g.tell("tobin", "and now?", "Writer", again.clock.now);
    await again.intake.round();
    expect(g.sent).toHaveLength(3);
    // a tell that waited longer than ten minutes to be read is recorded and not answered
    g.tell("mona", "from long ago", "Closed", again.clock.now - 11 * 60_000);
    await again.intake.round();
    expect(g.sent).toHaveLength(3);
    expect((await again.store.tells({ from: "mona" }))[0]).toMatchObject({ decision: "refused", reason: "off" });
  });

  it("a refusal that cannot be sent is not tried again", async () => {
    const { g, intake, store } = await boot("on");
    await intake.round();
    g.sendTell = async () => {
      throw new Error("tobin is offline");
    };
    g.tell("tobin", "hello", "Closed");
    expect(await intake.round()).toBe(1);
    expect((await store.tells())[0]?.answered).toBe(iso(NOW));
  });
});
