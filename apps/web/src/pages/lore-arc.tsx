// The arc editors of the lore form: an arc's phases, what starts it from the resource market, and how it can end.
import { useState } from "react";
import { PlaceCheck, PlacePicker } from "@/components/place-picker";
import { PlanetSelect } from "@/components/planet-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { atRichest, outcomeId, PATTERN_SLOTS, patternFrom, setRichest, untilFrom, type Pattern } from "@/lib/arcs";
import { api, REWARD_KINDS, WORLD_KINDS, WORLD_WEATHERS, type ArcOutcome, type ArcPhase, type ArcReward, type WorldSpec } from "@/lib/api";
import { isRecord } from "@/lib/schema";
import { useLoad } from "@/lib/live";
import { payoutPreview, type TableRow } from "@/lib/payout";

/** An arc's details as the form keeps them: one string of the entry's data. */
function readData(data: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(data || "{}");
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

const EMPTY_PHASE: ArcPhase = { title: "", text: "" };

function readPhases(data: string): { rest: Record<string, unknown>; phases: ArcPhase[] } {
  try {
    const value = JSON.parse(data || "{}") as Record<string, unknown>;
    const { phases, ...rest } = value;
    return { rest, phases: Array.isArray(phases) && phases.length ? (phases as ArcPhase[]) : [{ ...EMPTY_PHASE }] };
  } catch {
    return { rest: {}, phases: [{ ...EMPTY_PHASE }] };
  }
}

/** The phases of an arc, in order. Each says what is true while it runs and what ends it. */
export function PhasesEditor({ data, onChange }: { data: string; onChange: (data: string) => void }) {
  const { rest, phases } = readPhases(data);
  const pattern = isRecord(rest.pattern);
  // the reward table by level: each character of a phase is paid inside it (#268)
  const table = useLoad(() => api.get<{ levels: TableRow[] }>("reward-table"), []);
  const write = (next: ArcPhase[]) => onChange(JSON.stringify({ ...rest, phases: next }));
  const change = (i: number, patch: Partial<ArcPhase>) =>
    write(
      phases.map((p, n) => {
        if (n !== i) return p;
        const merged: ArcPhase = { ...p, ...patch };
        if (merged.days === undefined) delete merged.days;
        if (merged.count === undefined) {
          delete merged.count;
          delete merged.counts;
          delete merged.atLeastDays;
        }
        if (merged.atLeastDays === undefined) delete merged.atLeastDays;
        if (!merged.rewards?.length) delete merged.rewards;
        if (!merged.world?.length) delete merged.world;
        if (!merged.onTime) delete merged.onTime;
        if (!merged.onCount) delete merged.onCount;
        if (!merged.until) {
          delete merged.until;
          delete merged.onFact;
        }
        if (!merged.onFact) delete merged.onFact;
        return merged;
      }),
    );
  const number = (value: string) => (value === "" || Number.isNaN(Number(value)) ? undefined : Number(value));
  // One world change of a phase. Changing its kind starts it again: the kinds share few fields.
  const world = (i: number, w: number, patch: Partial<WorldSpec>) =>
    change(i, {
      world: (phases[i]?.world ?? []).map((old, n) => {
        if (n !== w) return old;
        if (patch.kind && patch.kind !== old.kind) return patch.kind === "gcw" ? { kind: "gcw", side: "imperial" } : patch.kind === "weather" ? { kind: "weather", planet: old.planet, weather: "heavy" } : { kind: patch.kind, planet: old.planet, x: old.x, z: old.z };
        const merged: WorldSpec = { ...old, ...patch };
        for (const key of Object.keys(merged) as Array<keyof WorldSpec>) {
          if (merged[key] === undefined || merged[key] === "" || merged[key] === false) delete merged[key];
        }
        return merged;
      }),
    });
  const reward = (i: number, r: number, patch: Partial<ArcReward>) =>
    change(i, {
      rewards: (phases[i]?.rewards ?? []).map((old, n) => {
        if (n !== r) return old;
        const merged: ArcReward = { ...old, ...patch };
        if (merged.kind === "credits") delete merged.name;
        if (merged.kind === "buff" || merged.count === undefined) delete merged.count;
        return merged;
      }),
    });
  return (
    <div className="flex flex-col gap-3">
      <div>
        <Label>Phases</Label>
        <p className="text-xs text-muted-foreground">In order. A phase ends when its days are over, its count is reached, or the resource type it names is gone, whichever comes first. With none of them, it ends when you or an agent advance it.</p>
      </div>
      {phases.map((p, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-lg border p-3">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{i + 1}</Badge>
            <Input aria-label={`Phase ${i + 1} title`} placeholder="Title, e.g. The raids" maxLength={80} value={p.title} onChange={(e) => change(i, { title: e.target.value })} />
            <Button type="button" variant="ghost" size="sm" disabled={phases.length < 2} onClick={() => write(phases.filter((_, n) => n !== i))}>
              Remove
            </Button>
          </div>
          <Textarea aria-label={`Phase ${i + 1} text`} rows={3} maxLength={1500} placeholder="What is true while this phase runs, and what the game master should stage." value={p.text} onChange={(e) => change(i, { text: e.target.value })} />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Ends after</span>
            <Input aria-label={`Phase ${i + 1} days`} className="w-20" type="number" min={0.1} max={60} step="any" value={p.days ?? ""} onChange={(e) => change(i, { days: number(e.target.value) })} />
            <span className="text-muted-foreground">days, or when</span>
            <Input aria-label={`Phase ${i + 1} count`} className="w-24" type="number" min={1} step={1} value={p.count ?? ""} onChange={(e) => change(i, { count: number(e.target.value), counts: p.counts ?? "" })} />
            <Input aria-label={`Phase ${i + 1} counts`} className="w-64" placeholder="raiders defeated by anyone" maxLength={60} disabled={p.count === undefined} value={p.counts ?? ""} onChange={(e) => change(i, { counts: e.target.value })} />
            <span className="text-muted-foreground">have been counted, but not before</span>
            <Input aria-label={`Phase ${i + 1} at least days`} className="w-20" type="number" min={0.1} max={60} step="any" disabled={p.count === undefined} value={p.atLeastDays ?? ""} onChange={(e) => change(i, { atLeastDays: number(e.target.value) })} />
            <span className="text-muted-foreground">days.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Or when the resource type</span>
            <Input
              aria-label={`Phase ${i + 1} until type`}
              className="w-36"
              placeholder={pattern ? "{type}" : "Oxaxis"}
              maxLength={60}
              value={p.until?.type ?? ""}
              onChange={(e) => change(i, { until: untilFrom(e.target.value, p.until?.days !== undefined ? "days" : "gone", p.until?.days, p.until?.planet ?? "") })}
            />
            <Select value={p.until?.days !== undefined ? "days" : "gone"} disabled={!p.until} onValueChange={(v) => change(i, { until: untilFrom(p.until?.type ?? "", v as "gone" | "days", p.until?.days, p.until?.planet ?? "") })}>
              <SelectTrigger className="w-44" aria-label={`Phase ${i + 1} until how`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gone">is gone</SelectItem>
                <SelectItem value="days">has days left, at most</SelectItem>
              </SelectContent>
            </Select>
            {p.until?.days !== undefined ? (
              <Input aria-label={`Phase ${i + 1} until days`} className="w-20" type="number" min={1} max={21} step={1} value={p.until.days} onChange={(e) => change(i, { until: untilFrom(p.until?.type ?? "", "days", number(e.target.value), p.until?.planet ?? "") })} />
            ) : null}
            <span className="text-muted-foreground">on</span>
            <PlanetSelect label={`Phase ${i + 1} until planet`} none="every planet" className="w-36" disabled={!p.until} value={p.until?.planet} onChange={(planet) => change(i, { until: untilFrom(p.until?.type ?? "", p.until?.days !== undefined ? "days" : "gone", p.until?.days, planet ?? "") })} />
            <span className="text-muted-foreground">, as the resource report reads it.</span>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <span className="text-muted-foreground">
              {p.rewards?.length ? "When it ends, everyone who took part is paid:" : "When it ends, those who took part are paid nothing."}
            </span>
            {(p.rewards ?? []).map((r, n) => (
              <div key={n} className="flex flex-wrap items-center gap-2">
                <Select value={r.kind} onValueChange={(v) => reward(i, n, { kind: v as ArcReward["kind"] })}>
                  <SelectTrigger className="w-36" aria-label={`Phase ${i + 1} reward ${n + 1} kind`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REWARD_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {k === "static_item" ? "item" : k}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {r.kind === "credits" ? null : (
                  <Input
                    aria-label={`Phase ${i + 1} reward ${n + 1} name`}
                    className="w-64"
                    placeholder={r.kind === "static_item" ? "item_stimpack_a_02_01" : r.kind === "xp" ? "quest_combat" : "a buff name"}
                    maxLength={200}
                    value={r.name ?? ""}
                    onChange={(e) => reward(i, n, { name: e.target.value })}
                  />
                )}
                {r.kind === "buff" ? null : (
                  <Input aria-label={`Phase ${i + 1} reward ${n + 1} amount`} className="w-28" type="number" min={1} step={1} placeholder={r.kind === "static_item" ? "how many" : "amount"} value={r.count ?? ""} onChange={(e) => reward(i, n, { count: number(e.target.value) })} />
                )}
                <Button type="button" variant="ghost" size="sm" onClick={() => change(i, { rewards: (p.rewards ?? []).filter((_, x) => x !== n) })}>
                  Remove
                </Button>
              </div>
            ))}
            <div>
              <Button type="button" variant="outline" size="sm" disabled={(p.rewards?.length ?? 0) >= 5} onClick={() => change(i, { rewards: [...(p.rewards ?? []), { kind: "credits" }] })}>
                Add a reward
              </Button>
            </div>
            {payoutPreview(p.rewards ?? [], table.data?.levels ?? []).map((row) => (
              <p key={row.level} className={row.cut ? "text-xs text-amber-700 dark:text-amber-400" : "text-xs text-muted-foreground"}>
                A level {row.level} character who took part receives {row.text}
                {row.cut ? ": the credits and experience above the reward table for that level are not paid." : "."}
              </p>
            ))}
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <span className="text-muted-foreground">{p.world?.length ? "While it runs, the world holds (placed when the phase begins, taken out when it ends):" : "While it runs, nothing is put into the world."}</span>
            {(p.world ?? []).map((w, n) => {
              const label = (what: string) => `Phase ${i + 1} world ${n + 1} ${what}`;
              const text = (key: "planet" | "name" | "mobile" | "cast" | "template" | "region" | "about" | "lair", placeholder: string, className: string) => (
                <Input aria-label={label(key)} className={className} placeholder={placeholder} value={w[key] ?? ""} onChange={(e) => world(i, n, { [key]: e.target.value })} />
              );
              const num = (key: "x" | "z" | "count" | "radius" | "points" | "yaw" | "level", placeholder: string) => (
                <Input aria-label={label(key)} className="w-24" type="number" step={1} placeholder={placeholder} value={w[key] ?? ""} onChange={(e) => world(i, n, { [key]: number(e.target.value) })} />
              );
              const tick = (key: "attackable" | "wander" | "listens" | "answers", words: string) => (
                <label className="flex items-center gap-1">
                  <input type="checkbox" aria-label={label(key)} checked={w[key] === true} onChange={(e) => world(i, n, { [key]: e.target.checked })} />
                  {words}
                </label>
              );
              return (
                <div key={n} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                  <Select value={w.kind} onValueChange={(v) => world(i, n, { kind: v as WorldSpec["kind"] })}>
                    <SelectTrigger className="w-36" aria-label={label("kind")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WORLD_KINDS.map((k) => (
                        <SelectItem key={k} value={k}>
                          {k === "npc" ? "characters" : k === "object" ? "an object" : k === "weather" ? "weather" : k === "lair" ? "a lair" : "war score"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {w.kind === "gcw" ? (
                    <>
                      <Select value={w.side ?? "imperial"} onValueChange={(v) => world(i, n, { side: v as "imperial" | "rebel" })}>
                        <SelectTrigger className="w-32" aria-label={label("side")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="imperial">Empire</SelectItem>
                          <SelectItem value="rebel">Rebellion</SelectItem>
                        </SelectContent>
                      </Select>
                      {num("points", "points")}
                      {text("region", "gcw_region_tatooine_9", "w-56")}
                    </>
                  ) : w.kind === "weather" ? (
                    <>
                      <PlanetSelect label={label("planet")} className="w-36" value={w.planet} onChange={(planet) => world(i, n, { planet })} />
                      <Select value={w.weather ?? "heavy"} onValueChange={(v) => world(i, n, { weather: v as WorldSpec["weather"] })}>
                        <SelectTrigger className="w-32" aria-label={label("weather")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {WORLD_WEATHERS.map((k) => (
                            <SelectItem key={k} value={k}>
                              {k}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <span className="basis-full text-xs text-muted-foreground">The whole planet&apos;s weather while the phase runs. The game does not keep it over a restart: this server sets it again.</span>
                    </>
                  ) : (
                    <>
                      {w.kind === "lair" ? (
                        <>
                          {text("lair", "lair type, e.g. bantha_herd", "w-52")}
                          {num("level", "level")}
                        </>
                      ) : w.kind === "npc" ? (
                        text("mobile", "creature, e.g. tusken_raider", "w-52")
                      ) : (
                        text("template", "object/static/….iff", "w-80")
                      )}
                      {w.kind === "npc" ? text("cast", "or a cast id", "w-40") : null}
                      {w.kind === "lair" ? null : text("name", "name shown", "w-40")}
                      {pattern && atRichest(w) ? null : (
                        <>
                          <PlanetSelect label={label("planet")} className="w-36" value={w.planet} onChange={(planet) => world(i, n, { planet })} />
                          {num("x", "x")}
                          {num("z", "z")}
                        </>
                      )}
                      {w.kind === "npc" ? (
                        <>
                          {num("count", "how many")}
                          {num("radius", "spread, m")}
                          {tick("wander", "walk around")}
                          {tick("attackable", "can be fought")}
                          {tick("listens", "an agent speaks through it")}
                          {tick("answers", "answers players by itself")}
                          {w.answers ? (
                            <Textarea
                              aria-label={label("about")}
                              className="basis-full"
                              rows={3}
                              maxLength={1000}
                              placeholder={"Who it is, on the first line (not needed with a cast id).\nThen one line for each thing it knows. Asked for more, it says it does not know."}
                              value={w.about ?? ""}
                              onChange={(e) => world(i, n, { about: e.target.value })}
                            />
                          ) : null}
                        </>
                      ) : w.kind === "lair" ? (
                        <span className="basis-full text-xs text-muted-foreground">The game&apos;s own hunting ground: its creatures come back when killed. Outside towns; players can destroy it, and then it is back after the planet starts again.</span>
                      ) : (
                        num("yaw", "facing")
                      )}
                    </>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => change(i, { world: (p.world ?? []).filter((_, x) => x !== n) })}>
                    Remove
                  </Button>
                  {w.kind !== "gcw" && w.kind !== "weather" && pattern ? (
                    <label className="flex basis-full items-center gap-1">
                      <input type="checkbox" aria-label={label("at the richest point")} checked={atRichest(w)} onChange={(e) => change(i, { world: (p.world ?? []).map((old, x) => (x === n ? setRichest(old, e.target.checked) : old)) })} />
                      at the new type&apos;s richest point (the planet&apos;s game server finds it when the draft is written)
                    </label>
                  ) : null}
                  {w.kind === "gcw" || w.kind === "weather" || (pattern && atRichest(w)) ? null : (
                    <div className="basis-full">
                      <PlacePicker label="Pick the place from the game's map" planet={w.planet} onPick={(place) => world(i, n, { planet: place.planet, x: place.x, z: place.z })} />
                      <PlaceCheck planet={w.planet} x={w.x} z={w.z} onUse={(x, z) => world(i, n, { x, z })} />
                    </div>
                  )}
                </div>
              );
            })}
            <div>
              <Button type="button" variant="outline" size="sm" disabled={(p.world?.length ?? 0) >= 8} onClick={() => change(i, { world: [...(p.world ?? []), { kind: "npc" }] })}>
                Add a world change
              </Button>
            </div>
          </div>
        </div>
      ))}
      <div>
        <Button type="button" variant="outline" size="sm" disabled={phases.length >= 12} onClick={() => write([...phases, { ...EMPTY_PHASE }])}>
          Add a phase
        </Button>
      </div>
      <OutcomesEditor rest={rest} phases={phases} onChange={(nextRest, nextPhases) => onChange(JSON.stringify({ ...nextRest, phases: nextPhases }))} />
    </div>
  );
}

/** The ways an arc can end, and which one its last phase gives on its count and on time. */
/**
 * An arc pattern (#172): the arc is not run itself; when the resource report shows a new type of
 * these classes, the service writes a draft of it with the slots filled in, for a person.
 */
export function PatternEditor({ data, onChange }: { data: string; onChange: (data: string) => void }) {
  const details = readData(data);
  const pattern = isRecord(details.pattern) ? (details.pattern as unknown as Pattern) : undefined;
  const write = (next: Pattern | undefined) => {
    const { pattern: _old, ...rest } = details;
    onChange(JSON.stringify(next ? { ...rest, pattern: next } : rest));
  };
  const [classes, setClasses] = useState((pattern?.classes ?? []).join(", "));
  const update = (patch: { classes?: string; planet?: string; rare?: boolean; minDays?: number | undefined }) =>
    write(patternFrom(patch.classes ?? classes, patch.planet ?? pattern?.planet ?? "", patch.rare ?? pattern?.rare === true, "minDays" in patch ? patch.minDays : pattern?.minDays));
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <label className="flex items-center gap-2">
        <input type="checkbox" aria-label="A pattern for a resource's life" checked={pattern !== undefined} onChange={(e) => write(e.target.checked ? patternFrom(classes, "", false, undefined) : undefined)} />
        <Label>A pattern for a resource&apos;s life</Label>
      </label>
      <p className="text-xs text-muted-foreground">
        A resource type&apos;s name is made up by the game when the type appears, so an arc about one is written as a pattern, with blanks (slots) for the name, its planet and its richest spot. A pattern is approved once and never runs itself: each time a new type fits, a draft of this arc is
        written with the blanks filled in, and waits for you here. A pattern has no schedule; give the draft one when you approve it.
      </p>
      {pattern ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground">New types of the classes</span>
            <Input
              aria-label="Pattern classes"
              className="w-72"
              placeholder="iron_kammris, fiberplast_naboo"
              value={classes}
              onChange={(e) => {
                setClasses(e.target.value);
                update({ classes: e.target.value });
              }}
            />
            <span className="text-muted-foreground">on</span>
            <PlanetSelect label="Pattern planet" none="any planet" className="w-36" value={pattern.planet} onChange={(planet) => update({ planet: planet ?? "" })} />
            <label className="flex items-center gap-1">
              <input type="checkbox" aria-label="Pattern rare only" checked={pattern.rare === true} onChange={(e) => update({ rare: e.target.checked })} />
              rare only
            </label>
            <span className="text-muted-foreground">with at least</span>
            <Input aria-label="Pattern days left" className="w-20" type="number" min={1} max={21} step={1} placeholder="3" value={pattern.minDays ?? ""} onChange={(e) => update({ minDays: e.target.value === "" ? undefined : Number(e.target.value) })} />
            <span className="text-muted-foreground">days left.</span>
          </div>
          <p className="text-xs text-muted-foreground">The classes are the game&apos;s names for them, as the Resources page shows them under each type. Write these slots in the title, the summary, the text and the phases:</p>
          <ul className="grid gap-x-4 text-xs sm:grid-cols-2">
            {PATTERN_SLOTS.map(([slot, means]) => (
              <li key={slot}>
                <span className="font-mono">{slot}</span> <span className="text-muted-foreground">{means}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function OutcomesEditor({ rest, phases, onChange }: { rest: Record<string, unknown>; phases: ArcPhase[]; onChange: (rest: Record<string, unknown>, phases: ArcPhase[]) => void }) {
  const outcomes: ArcOutcome[] = Array.isArray(rest.outcomes) ? (rest.outcomes as ArcOutcome[]) : [];
  const last = phases.length - 1;
  const lastPhase = phases[last];
  const write = (next: ArcOutcome[], patch?: Partial<ArcPhase>) => {
    const { outcomes: _old, ...others } = rest;
    const ids = next.map((o) => o.id);
    // what the last phase gives must stay one of them
    const lp: ArcPhase = { ...(lastPhase ?? { title: "", text: "" }), ...patch };
    if (lp.onTime && !ids.includes(lp.onTime)) delete lp.onTime;
    if (lp.onCount && !ids.includes(lp.onCount)) delete lp.onCount;
    if (!lp.onTime) delete lp.onTime;
    if (!lp.onCount) delete lp.onCount;
    if (lp.onFact && !ids.includes(lp.onFact)) delete lp.onFact;
    if (!lp.onFact) delete lp.onFact;
    onChange(next.length ? { ...others, outcomes: next } : others, phases.map((p, n) => (n === last ? lp : p)));
  };
  const label = (i: number, text: string) =>
    write(outcomes.map((o, n) => (n !== i ? o : { label: text, id: !o.id || o.id === outcomeId(o.label) ? outcomeId(text) : o.id })));
  const pick = (key: "onTime" | "onCount" | "onFact", value: string) => write(outcomes, { [key]: value === "none" ? undefined : value });
  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <Label>How it can end</Label>
      <p className="text-xs text-muted-foreground">
        Optional: 2 to 6 outcomes, such as &quot;Anchorhead held&quot; and &quot;Anchorhead fell&quot;. Then the last phase ends with one of them, and an arc that follows this one can start only on the outcome it names. Whoever advances the last phase chooses it; on its count or when its days run out, the rule below chooses.
      </p>
      {outcomes.map((o, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <Input aria-label={`Outcome ${i + 1}`} className="w-64" placeholder="Anchorhead held" maxLength={60} value={o.label} onChange={(e) => label(i, e.target.value)} />
          <span className="font-mono text-xs text-muted-foreground">{o.id || "…"}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => write(outcomes.filter((_, n) => n !== i))}>
            Remove
          </Button>
        </div>
      ))}
      <div>
        <Button type="button" variant="outline" size="sm" disabled={outcomes.length >= 6} onClick={() => write([...outcomes, { id: "", label: "" }])}>
          Add an outcome
        </Button>
      </div>
      {outcomes.length && lastPhase ? (
        <div className="flex flex-wrap items-center gap-2">
          {(["onCount", "onTime", "onFact"] as const).map((key) =>
            (key === "onCount" ? lastPhase.count !== undefined : key === "onTime" ? lastPhase.days !== undefined : lastPhase.until !== undefined) ? (
              <span key={key} className="inline-flex items-center gap-2">
                <span className="text-muted-foreground">{key === "onCount" ? `When phase ${last + 1}'s count is reached, it ends with` : key === "onTime" ? `When phase ${last + 1}'s days run out, it ends with` : `When phase ${last + 1}'s resource type is gone, it ends with`}</span>
                <Select value={lastPhase[key] ?? "none"} onValueChange={(v) => pick(key, v)}>
                  <SelectTrigger className="w-48" aria-label={key === "onCount" ? "The outcome on its count" : key === "onTime" ? "The outcome when its days run out" : "The outcome on its fact"}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">no outcome</SelectItem>
                    {outcomes
                      .filter((o) => o.id)
                      .map((o) => (
                        <SelectItem key={o.id} value={o.id}>
                          {o.label || o.id}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </span>
            ) : null,
          )}
        </div>
      ) : null}
    </div>
  );
}
