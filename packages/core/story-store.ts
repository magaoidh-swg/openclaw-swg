/**
 * The story store: what a storyteller must remember between calls, sessions and
 * days. One SQLite file beside the server (Node's built-in node:sqlite), or
 * memory when no file is configured. It holds the plan and the log of a story;
 * the game holds the quests and the world. Nothing here touches the game's
 * database.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";

export interface Story {
  id: string;
  player: string;
  title: string;
  status: "open" | "closed";
  brief: string;
  created: string;
  updated: string;
}

export interface StoryNote {
  ts: string;
  kind: string;
  text: string;
}

export const STORY_OPEN_MAX = 5;
export const STORY_BRIEF_MAX = 4000;
export const STORY_NOTE_MAX = 1000;
export const STORY_ID = /^[a-z0-9-]{3,48}$/;

export interface StoryStore {
  /** Where the data is: the file, or "memory". */
  readonly where: string;
  open(story: { id: string; player: string; title: string; brief: string }, now: string): Story;
  get(id: string): Story | undefined;
  list(filter: { player?: string; status?: "open" | "closed" }): Array<Story & { notes: number; lastNote?: string }>;
  setBrief(id: string, brief: string, now: string): void;
  note(id: string, kind: string, text: string, now: string): void;
  notes(id: string, last: number): StoryNote[];
  close(id: string, now: string): void;
  countOpen(player: string): number;
}

const SCHEMA = `
create table if not exists story (
  id text primary key,
  player text not null,
  title text not null,
  status text not null,
  brief text not null,
  created text not null,
  updated text not null
);
create index if not exists story_player on story (player, status);
create table if not exists story_note (
  n integer primary key autoincrement,
  story text not null references story (id),
  ts text not null,
  kind text not null,
  text text not null
);
create index if not exists story_note_story on story_note (story, n);
`;

/** Loaded through the runtime, so bundlers and test runners need not know the module. */
function sqlite(): typeof import("node:sqlite") {
  const mod = process.getBuiltinModule?.("node:sqlite") as typeof import("node:sqlite") | undefined;
  if (!mod) throw new Error("this Node has no built-in SQLite (node:sqlite needs Node 22.13 or newer)");
  return mod;
}

export function createStoryStore(file?: string): StoryStore {
  if (file) mkdirSync(dirname(file), { recursive: true });
  const db: DatabaseSync = new (sqlite().DatabaseSync)(file ?? ":memory:");
  db.exec(SCHEMA);
  const row = (r: unknown): Story => r as Story;

  return {
    where: file ?? "memory",

    open(s, now) {
      db.prepare("insert into story (id, player, title, status, brief, created, updated) values (?, ?, ?, 'open', ?, ?, ?)").run(s.id, s.player, s.title, s.brief, now, now);
      return row(db.prepare("select * from story where id = ?").get(s.id));
    },

    get(id) {
      const r = db.prepare("select * from story where id = ?").get(id);
      return r ? row(r) : undefined;
    },

    list(filter) {
      const where: string[] = [];
      const args: string[] = [];
      if (filter.player) {
        where.push("s.player = ?");
        args.push(filter.player);
      }
      if (filter.status) {
        where.push("s.status = ?");
        args.push(filter.status);
      }
      const sql =
        "select s.*, (select count(*) from story_note n where n.story = s.id) as notes, " +
        "(select max(ts) from story_note n where n.story = s.id) as lastNote from story s" +
        (where.length ? ` where ${where.join(" and ")}` : "") +
        " order by s.updated desc limit 50";
      return db.prepare(sql).all(...args).map((r) => {
        const v = r as unknown as Story & { notes: number; lastNote: string | null };
        return { ...v, notes: Number(v.notes), lastNote: v.lastNote ?? undefined };
      });
    },

    setBrief(id, brief, now) {
      db.prepare("update story set brief = ?, updated = ? where id = ?").run(brief, now, id);
    },

    note(id, kind, text, now) {
      db.prepare("insert into story_note (story, ts, kind, text) values (?, ?, ?, ?)").run(id, now, kind, text);
      db.prepare("update story set updated = ? where id = ?").run(now, id);
    },

    notes(id, last) {
      const rows = db.prepare("select ts, kind, text from story_note where story = ? order by n desc limit ?").all(id, last) as unknown as StoryNote[];
      return rows.reverse();
    },

    close(id, now) {
      db.prepare("update story set status = 'closed', updated = ? where id = ?").run(now, id);
    },

    countOpen(player) {
      const r = db.prepare("select count(*) as c from story where player = ? and status = 'open'").get(player) as { c: number };
      return Number(r.c);
    },
  };
}

/** A story id from its title: lower-case words joined by -, with a short suffix so two stories never collide. */
export function storyId(title: string, random: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
    .replace(/-+$/, "");
  const suffix = Math.floor(random * 36 ** 4)
    .toString(36)
    .padStart(4, "0");
  return `${slug || "story"}-${suffix}`;
}
