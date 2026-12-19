import { randomUUID } from "node:crypto";
import { openStore } from "./store.js";

/** Arc clocks advance every due arc in the store, including arcs written by another test file. */
export async function openArcTestDatabase(url: string) {
  const { default: pg } = await import("pg");
  const schema = `arc_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  try {
    await admin.query(`create schema ${schema}`);
  } finally {
    await admin.end();
  }
  const isolated = new URL(url);
  isolated.searchParams.set("options", `-c search_path=${schema}`);
  return openStore({ databaseUrl: isolated.toString() });
}
