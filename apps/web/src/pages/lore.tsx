// The lore: what people and the Writer have written about the world, and its state.
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { DataList } from "@/components/data-table";
import { Loading, Page, Section, StateBadge } from "@/components/rows";
import { PlaceCheck, PlacePicker } from "@/components/place-picker";
import { PlanetSelect, usePlanets, WhereItApplies } from "@/components/planet-picker";
import { outsidePlanets, planetsBadge, scopeFor, whereOptions } from "@/lib/scope";
import { Group, Pairs } from "@/components/schema-form";
import { KindsTable } from "@/pages/words";
import { ARC_FACTS, KIND_GROUPS, KIND_PARTS, KINDS } from "@/lib/words";
import { fromTemplate, isTemplate } from "@/lib/kinds";
import { formProblems, problemOf, stillNeeded, used, type FieldProblem } from "@/lib/lore-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { HOLIDAY_OPTIONS, holidayRows, type HolidaysView } from "@/lib/holidays";
import { atRichest, outcomeId, PATTERN_SLOTS, patternFrom, setRichest, untilFrom, type Pattern } from "@/lib/arcs";
import { WhenItRuns } from "@/components/when-it-runs";
import { api, CONTENT_KINDS, REWARD_KINDS, WORLD_KINDS, WORLD_WEATHERS, type ArcOutcome, type ArcPhase, type ArcReward, type Content, type ContentHistory, type ContentKind, type ContentState, type WorldSpec } from "@/lib/api";
import { ago, authorWord, kindLabel, when } from "@/lib/format";
import { isRecord, tidy, type FieldSpec } from "@/lib/schema";
import { useLoad } from "@/lib/live";
import { offersSetting, STARTING_SETTING } from "@/lib/setting";
import { payoutPreview, type TableRow } from "@/lib/payout";
import { ActionsOff, act, useTools } from "@/pages/operate";
import { endedLine, endedOf, planSteps, rehearsalLine, rehearsalsOn, type Rehearsal } from "@/lib/rehearsal";
import { ATTENDANCE_MINUTES, attendanceState, attendeeWords, resultWords, EVENT_TOKEN_OPTIONS, HERALD_REACH, newAttendance, tokensFor, type AttendanceFields, type AttendanceView } from "@/lib/attendance";

/** What a person can do with a piece of content in each state. */
const NEXT: Record<ContentState, Array<{ to: ContentState; label: string }>> = {
  draft: [{ to: "approved", label: "Approve" }, { to: "archived", label: "Archive" }],
  approved: [{ to: "active", label: "Switch on" }, { to: "draft", label: "Send back to draft" }, { to: "archived", label: "Archive" }],
  active: [{ to: "ended", label: "End" }],
  ended: [{ to: "archived", label: "Archive" }, { to: "active", label: "Switch on again" }],
  archived: [{ to: "draft", label: "Reopen as draft" }],
};

/** What the lore is for, in one line: the list page and the new-entry page say the same. */
const LORE_LINE = "Write lore entries for this server. They power dynamic, AI-driven quests and events through the game's own systems.";

export function LorePage() {
  const [params, setParams] = useSearchParams();
  const state = params.get("state") ?? "all";
  const where = params.get("planet") ?? "all";
  const { planets } = usePlanets();
  const query = new URLSearchParams({ ...(state === "all" ? {} : { state }), ...(where === "all" ? {} : { planet: where }) }).toString();
  const content = useLoad(() => api.get<Content[]>(`content${query ? `?${query}` : ""}`), [query]);
  const choose = (key: "state" | "planet", value: string) => {
    const next = new URLSearchParams(params);
    if (value === "all") next.delete(key);
    else next.set(key, value);
    next.delete("page");
    setParams(next);
  };
  return (
    <Page
      title="Lore"
      hint={LORE_LINE}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Select value={where} onValueChange={(v) => choose("planet", v)}>
            <SelectTrigger className="w-44" aria-label="Where it applies">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {whereOptions(planets ?? []).map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={state} onValueChange={(v) => choose("state", v)}>
            <SelectTrigger className="w-36" aria-label="State">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {["all", "draft", "approved", "active", "ended", "archived"].map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button asChild>
            <Link to="/lore/new">Write</Link>
          </Button>
        </div>
      }
    >
      <details className="rounded-lg border px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">The ten kinds of entry: who each reaches, and the game system that carries it</summary>
        <div className="mt-3">
          <KindsTable />
        </div>
      </details>
      <Loading of={content}>
        {(rows) => (
          <>
            {state === "all" && where === "all" && offersSetting(rows.map((c) => c.kind)) ? <StartingSetting /> : null}
            <DataList
              // by kind, in the order the kinds are explained: a page of the list is whole sections, or the part of one that fits
              rows={[...rows].sort((x, y) => CONTENT_KINDS.indexOf(x.kind) - CONTENT_KINDS.indexOf(y.kind))}
              rowKey={(c) => c.id}
              filters={[
                { id: "kind", label: "Kind", value: (c) => c.kind, word: (k) => kindLabel(k as ContentKind) },
                { id: "by", label: "Written by", value: (c) => authorWord(c.author) },
              ]}
              text={(c) => `${c.title} ${c.summary} ${c.id}`}
              find="Title or summary, e.g. cantina"
              empty="Nothing written yet. Write the first piece here, or ask the Writer in the Studio."
            >
              {(shown) =>
                CONTENT_KINDS.filter((k) => shown.some((c) => c.kind === k)).map((kind) => (
                  <Section key={kind} title={`${kindLabel(kind)}: ${KINDS[kind].what}`}>
                    <div className="grid gap-3 md:grid-cols-2">
                      {shown
                        .filter((c) => c.kind === kind)
                        .map((c) => (
                          <Link key={c.id} to={`/lore/${c.id}`} className="group">
                            <Card className="h-full transition-colors group-hover:border-primary">
                              <CardHeader>
                                <CardTitle className="flex items-center justify-between gap-2 text-base">
                                  <span>{c.title}</span>
                                  <StateBadge state={c.state} />
                                </CardTitle>
                                <CardDescription>{c.summary}</CardDescription>
                              </CardHeader>
                              <CardContent className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                {planetsBadge(c.planets) ? <Badge variant="secondary">{planetsBadge(c.planets)}</Badge> : null}
                                <Badge variant="outline">written by {authorWord(c.author)}</Badge>
                                {c.starts ? <span>{when(c.starts)}{c.ends ? ` to ${when(c.ends)}` : ""}</span> : null}
                                {c.warnings?.length ? <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">dates overlap what is planned</Badge> : null}
                                <span>updated {ago(c.updated)}</span>
                              </CardContent>
                            </Card>
                          </Link>
                        ))}
                    </div>
                  </Section>
                ))
              }
            </DataList>
          </>
        )}
      </Loading>
    </Page>
  );
}

/** Offered while the lore has no setting: one draft that says the era, for the owner to edit and approve. */
function StartingSetting() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    try {
      const saved = await api.saveContent({ ...STARTING_SETTING });
      toast.success("A draft setting is saved: read it, change what is not true of your server, and approve it");
      void navigate(`/lore/${saved.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Start with a setting</CardTitle>
        <CardDescription>
          Saves a draft of the game&apos;s own era for you to edit and approve. Until a setting is approved, a character that answers by itself knows only its own facts.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button disabled={busy} onClick={() => void start()}>
          Save a draft setting
        </Button>
      </CardContent>
    </Card>
  );
}

interface Draft {
  kind: ContentKind;
  title: string;
  summary: string;
  text: string;
  data: string;
  starts: string;
  ends: string;
  /** Where it applies: `on` when the person chose "on these planets"; none ticked is everywhere. */
  where: { on: boolean; planets: string[] };
}

const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (local: string) => (local ? new Date(local).toISOString() : undefined);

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
function PhasesEditor({ data, onChange }: { data: string; onChange: (data: string) => void }) {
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
function PatternEditor({ data, onChange }: { data: string; onChange: (data: string) => void }) {
  const details = readDetails(data);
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

/** The details a kind is known to carry, as fields. Every other detail is a name and a value. */
const DETAILS: Partial<Record<ContentKind, Array<{ key: string; label: string; help?: string; number?: boolean; placeholder: string }>>> = {
  cast: [
    { key: "mobile", label: "Appears as", help: "The game's name for the creature it is when placed.", placeholder: "noble" },
    { key: "mood", label: "Bearing (optional)", help: "How it stands or sits, by the game's name.", placeholder: "npc_sitting_chair" },
  ],
  place: [
    { key: "planet", label: "Planet", placeholder: "tatooine" },
    { key: "x", label: "X", help: "East to west.", number: true, placeholder: "3900" },
    { key: "z", label: "Z", help: "North to south. In game, /loc shows both.", number: true, placeholder: "-4600" },
  ],
};

/** The details a kind carries as a list of short lines: one row each, no JSON. */
const LISTS: Partial<Record<ContentKind, Array<{ key: string; label: string; help: string; add: string; placeholder: string; max: number; length: number }>>> = {
  cast: [
    {
      key: "knows",
      label: "What it knows",
      help: "Short facts, one a row: all it knows of this server when it answers players by itself.",
      add: "Add a fact",
      placeholder: "The well went dry nine days ago.",
      max: 20,
      length: 300,
    },
  ],
};

/** What is wrong with a field, under it: red when what is written is wrong, quiet while nothing is written yet. */
function Problem({ of }: { of?: FieldProblem }) {
  return of ? (
    <p role={of.empty ? undefined : "alert"} className={`text-xs ${of.empty ? "text-muted-foreground" : "text-destructive"}`}>
      {of.problem}
    </p>
  ) : null;
}

/** A list of short lines, a row each. An empty row is kept while it is being written and left out when the entry is saved. */
function Lines({ id, label, value, add, placeholder, max, length, onChange }: { id: string; label: string; value: string[]; add: string; placeholder: string; max: number; length: number; onChange: (value: string[]) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {value.map((line, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input id={`${id}-${i}`} aria-label={`${label} ${i + 1}`} className="max-w-2xl" maxLength={length} placeholder={placeholder} value={line} onChange={(e) => onChange(value.map((old, n) => (n === i ? e.target.value : old)))} />
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(value.filter((_, n) => n !== i))}>
            Remove
          </Button>
        </div>
      ))}
      <div>
        <Button type="button" variant="outline" size="sm" disabled={value.length >= max} onClick={() => onChange([...value, ""])}>
          {add}
        </Button>
      </div>
    </div>
  );
}

function readDetails(data: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(data || "{}");
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

/** A lore entry's details: fields for what its kind is known to carry, and a name with a value for anything else. */
/** An event that is one of the game's shipped holidays (#154): started on its start and stopped on its end, when this game has the key. */
function HolidayPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const view = useLoad(() => api.get<HolidaysView>("holidays"), []);
  const row = view.data ? holidayRows(view.data).find((r) => r.key === value) : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <Label>One of the game&apos;s holidays</Label>
      <Select value={value || "none"} onValueChange={(v) => onChange(v === "none" ? "" : v)}>
        <SelectTrigger className="w-72" aria-label="The game's holiday">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">none: the event is words only</SelectItem>
          {HOLIDAY_OPTIONS.map(([key, name]) => (
            <SelectItem key={key} value={key}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {value ? (
        <p className="max-w-xl text-xs text-muted-foreground">
          {row?.started === "off" ? "This game was not started with this holiday's key, so it cannot run here: saving will say so." : "Starts on the event's start and stops on its end."}
        </p>
      ) : null}
    </div>
  );
}

/**
 * An event that counts attendance (#325): a herald placed at its place, the rule (minutes within reach, or a word said to
 * the herald), and the one token every account that comes gets when it ends.
 */
function AttendanceEditor({ value, holiday, problems, onChange }: { value: unknown; holiday?: string; problems: readonly FieldProblem[]; onChange: (value: AttendanceFields | undefined) => void }) {
  const on = isRecord(value);
  const a = (on ? value : newAttendance()) as AttendanceFields;
  const herald = isRecord(a.herald) ? a.herald : {};
  const reward = isRecord(a.reward) ? a.reward : newAttendance().reward;
  const set = (next: Partial<AttendanceFields>) => onChange({ ...a, ...next });
  const tokens = tokensFor(holiday);
  const token = EVENT_TOKEN_OPTIONS.find((t) => t.kind === reward.kind && t.name === reward.name);
  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" aria-label="Count attendance" checked={on} onChange={(e) => onChange(e.target.checked ? newAttendance() : undefined)} />
        Count attendance, and give everyone who came the same token
      </label>
      <p className="max-w-2xl text-xs text-muted-foreground">
        Whoever stays within {HERALD_REACH} m of the herald for the minutes below, or says its word, attended. Each account is paid once, at its next login after the event ends.
      </p>
      {on ? (
        <>
          <PlacePicker planet={typeof herald.planet === "string" ? herald.planet : undefined} onPick={(p) => set({ herald: { ...herald, planet: p.planet, x: p.x, z: p.z } })} />
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="herald-planet">The herald&apos;s planet</Label>
              <PlanetSelect id="herald-planet" label="The herald's planet" className="w-48" value={typeof herald.planet === "string" ? herald.planet : undefined} onChange={(planet) => set({ herald: { ...herald, planet } })} />
              <Problem of={problemOf(problems, "herald-planet")} />
            </div>
            {(["x", "z"] as const).map((k) => (
              <div key={k} className="flex flex-col gap-1.5">
                <Label htmlFor={`herald-${k}`}>{k}</Label>
                <Input id={`herald-${k}`} className="w-28" type="number" min={-8000} max={8000} step={1} placeholder={k === "x" ? "3520" : "-4800"} aria-invalid={problemOf(problems, `herald-${k}`)?.empty === false} value={typeof herald[k] === "number" ? herald[k] : ""} onChange={(e) => set({ herald: { ...herald, [k]: e.target.value === "" || Number.isNaN(Number(e.target.value)) ? undefined : Number(e.target.value) } })} />
                <Problem of={problemOf(problems, `herald-${k}`)} />
              </div>
            ))}
          </div>
          <PlaceCheck planet={herald.planet} x={herald.x} z={herald.z} onUse={(x, z) => set({ herald: { ...herald, x, z } })} />
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="herald-mobile">The herald&apos;s creature</Label>
              <Input id="herald-mobile" className="w-48" placeholder="commoner" value={herald.mobile ?? ""} onChange={(e) => set({ herald: { ...herald, mobile: e.target.value.trim().toLowerCase() } })} />
              <Problem of={problemOf(problems, "herald-mobile")} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="herald-name">Its name over its head</Label>
              <Input id="herald-name" className="w-48" placeholder="Herald" value={herald.name ?? ""} onChange={(e) => set({ herald: { ...herald, name: e.target.value } })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="attendance-minutes">Minutes within reach</Label>
              <Input id="attendance-minutes" className="w-28" type="number" min={1} max={240} placeholder="10" value={a.minutes ?? ATTENDANCE_MINUTES} onChange={(e) => set({ minutes: e.target.value === "" ? undefined : Number(e.target.value) })} />
              <Problem of={problemOf(problems, "attendance-minutes")} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="attendance-word">Or its word (optional)</Label>
              <Input id="attendance-word" className="w-40" placeholder="present" value={a.word ?? ""} onChange={(e) => set({ word: e.target.value.trim() || undefined })} />
              <Problem of={problemOf(problems, "attendance-word")} />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5">
              <Label>The token every attendee gets</Label>
              <Select value={`${reward.kind}:${reward.name}`} onValueChange={(v) => {
                const [kind, name] = v.split(":");
                set({ reward: { kind: kind ?? "badge", name: name ?? "", count: kind === "badge" ? 1 : (reward.count ?? 1) } });
              }}>
                <SelectTrigger className="w-[26rem]" aria-label="The token every attendee gets">
                  <SelectValue placeholder="Choose a token" />
                </SelectTrigger>
                <SelectContent>
                  {tokens.map((t) => (
                    <SelectItem key={t.name} value={`${t.kind}:${t.name}`}>
                      {t.label} (worth {t.worth.toLocaleString("en-US")} each)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {reward.kind === "static_item" ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="attendance-count">How many each</Label>
                <Input id="attendance-count" className="w-24" type="number" min={1} max={50} placeholder="5" value={reward.count ?? 1} onChange={(e) => set({ reward: { ...reward, count: Number(e.target.value) || 1 } })} />
              </div>
            ) : null}
          </div>
          <p className="max-w-2xl text-xs text-muted-foreground">
            {token ? `${token.label} counts ${token.worth.toLocaleString("en-US")} credits' worth each against the budgets.` : "This token is not one this page offers: saving says whether the ruleset allows it."}
          </p>
        </>
      ) : null}
    </div>
  );
}

/** Who came to an event, by character (never by account), and what was paid; a person may close it before its end. */
function EventAttendance({ id }: { id: string }) {
  const loaded = useLoad(() => api.get<{ attendance: AttendanceView | null; canClose: boolean }>(`events/${id}/attendance`), [id]);
  const [busy, setBusy] = useState(false);
  const v = loaded.data?.attendance;
  if (!v) return null;
  const close = async () => {
    if (!window.confirm("Close the event now? Its herald leaves, and every account that attended is paid once. It cannot be opened again.")) return;
    setBusy(true);
    try {
      toast.success((await api.closeEvent(id)).text);
      loaded.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Attendance">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {attendanceState(v)} {v.state === "waiting" || v.state === "closed" ? <span className="font-normal">{resultWords(v.result)}</span> : null}
          </CardTitle>
          <CardDescription>
            Counted: {v.rule}. Every account that attended gets {v.reward}, once.{v.herald ? ` The herald: ${v.herald}.` : ""}
            {v.opened ? ` Opened ${when(v.opened)}.` : ""}
            {v.closed ? ` Closed ${when(v.closed)}.` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {v.warning ? <p className="text-amber-700 dark:text-amber-400">{v.warning}.</p> : null}
          {v.state === "closing" && v.result ? <p className="text-muted-foreground">{v.result}</p> : null}
          {v.attendees.length ? (
            <div className="flex flex-col divide-y">
              {v.attendees.map((a) => (
                <div key={a.character} className="flex flex-wrap items-center gap-3 py-2">
                  <Link className="font-medium text-primary underline-offset-4 hover:underline" to={`/characters/${a.character}`}>
                    {a.character}
                  </Link>
                  <span className="text-muted-foreground tabular-nums">{a.minutes} min within reach</span>
                  {a.said ? <Badge variant="secondary">said the word</Badge> : null}
                  <Badge variant={a.paid ? "default" : a.attended ? "secondary" : "outline"}>{attendeeWords(a)}</Badge>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground">Nobody has come near the herald yet.</p>
          )}
          {v.payouts.length ? (
            <div className="flex flex-col gap-1">
              <p className="font-medium">Paid</p>
              {v.payouts.map((p) => (
                <p key={p.character}>
                  {p.character}: {p.result ?? "waiting for their next login"}
                </p>
              ))}
            </div>
          ) : null}
          {loaded.data?.canClose && (v.state === "open" || v.state === "closing") ? (
            <div>
              <Button variant="outline" disabled={busy} onClick={() => void close()}>
                Close it now and pay
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </Section>
  );
}

function DetailsEditor({ kind, data, problems, onChange }: { kind: ContentKind; data: string; problems: readonly FieldProblem[]; onChange: (data: string) => void }) {
  const held = readDetails(data);
  const lists = LISTS[kind] ?? [];
  // a list has rows of its own below: it is not one of the "other details"
  const known = [...(DETAILS[kind] ?? []), ...lists.map((list) => ({ ...list, number: false, list: true }))];
  const fields = known.filter((field) => !("list" in field));
  const write = (next: Record<string, unknown>) => onChange(JSON.stringify(next));
  const set = (key: string, value: unknown) => {
    const next = { ...held };
    if (value === undefined || value === "") delete next[key];
    else next[key] = value;
    write(next);
  };
  const own = (key: string) => kind === "event" && (key === "holiday" || key === "attendance");
  const fixed = Object.fromEntries(Object.entries(held).filter(([key]) => known.some((k) => k.key === key) || own(key)));
  // an event's holiday and its attendance have their own fields above
  const others = Object.fromEntries(Object.entries(held).filter(([key]) => !known.some((k) => k.key === key) && !own(key)));
  return (
    <div className="flex flex-col gap-4">
      {kind === "event" ? <HolidayPicker value={typeof held.holiday === "string" ? held.holiday : ""} onChange={(v) => set("holiday", v || undefined)} /> : null}
      {kind === "event" ? <AttendanceEditor value={held.attendance} holiday={typeof held.holiday === "string" ? held.holiday : undefined} problems={problems} onChange={(v) => set("attendance", v)} /> : null}
      {kind === "place" ? <PlacePicker planet={typeof held.planet === "string" ? held.planet : undefined} onPick={(p) => write({ ...held, planet: p.planet, x: p.x, z: p.z })} /> : null}
      {kind === "place" ? <PlaceCheck planet={held.planet} x={held.x} z={held.z} onUse={(x, z) => write({ ...held, x, z })} /> : null}
      {fields.length ? (
        <div className="flex flex-wrap gap-4">
          {fields.map((field) => (
            <div key={field.key} className="flex min-w-40 flex-col gap-1.5">
              <Label htmlFor={`detail-${field.key}`}>{field.label}</Label>
              {field.key === "planet" ? (
                <PlanetSelect id={`detail-${field.key}`} label={field.label} className="w-56" value={typeof held.planet === "string" ? held.planet : undefined} onChange={(planet) => set("planet", planet)} />
              ) : field.number ? (
                <Input id={`detail-${field.key}`} className="w-32" type="number" min={-8000} max={8000} step={1} placeholder={field.placeholder} aria-invalid={problemOf(problems, `detail-${field.key}`)?.empty === false} value={typeof held[field.key] === "number" ? (held[field.key] as number) : ""} onChange={(e) => set(field.key, e.target.value === "" || Number.isNaN(Number(e.target.value)) ? undefined : Number(e.target.value))} />
              ) : (
                <Input id={`detail-${field.key}`} className="w-56" placeholder={field.placeholder} aria-invalid={problemOf(problems, `detail-${field.key}`)?.empty === false} value={typeof held[field.key] === "string" ? (held[field.key] as string) : ""} onChange={(e) => set(field.key, e.target.value.trim().toLowerCase())} />
              )}
              {problemOf(problems, `detail-${field.key}`) ? <Problem of={problemOf(problems, `detail-${field.key}`)} /> : field.help ? <p className="max-w-64 text-xs text-muted-foreground">{field.help}</p> : null}
            </div>
          ))}
        </div>
      ) : null}
      {lists.map((list) => {
        const held_ = held[list.key];
        const lines = Array.isArray(held_) ? held_.filter((line): line is string => typeof line === "string") : [];
        return (
          <div key={list.key} className="flex flex-col gap-1.5">
            <Label>{list.label} (optional)</Label>
            <p className="max-w-2xl text-xs text-muted-foreground">{list.help}</p>
            <Lines id={`detail-${list.key}`} label={list.label} value={lines} add={list.add} placeholder={list.placeholder} max={list.max} length={list.length} onChange={(next) => write({ ...held, [list.key]: next })} />
          </div>
        );
      })}
      <div className="flex flex-col gap-1.5">
        <Label>Other details (optional)</Label>
        <p className="text-xs text-muted-foreground">Facts an agent gets with this entry, each with a name.</p>
        <Pairs id="detail" value={others} placeholders={{ name: "faction", value: "hutt" }} onChange={(more) => write({ ...fixed, ...more })} />
      </div>
    </div>
  );
}

/** A story's quests and their steps, as the fields the Studio fills in. Closed until asked for: most stories are changed by telling the Studio. */
function StoryEditor({ id, data, problem, onChange }: { id?: string; data: string; problem?: FieldProblem; onChange: (data: string) => void }) {
  const tools = useTools();
  const [open, setOpen] = useState(false);
  const all = tools?.tools.find((t) => t.name === "draft")?.parameters.properties?.data?.properties;
  const spec: FieldSpec | undefined = all?.quests ? { type: "object", additionalProperties: false, required: ["quests"], properties: { quests: all.quests, ...(all.level ? { level: all.level } : {}), ...(all.by ? { by: all.by } : {}), ...(all.for ? { for: all.for } : {}) } } : undefined;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {id ? "To change the quests and steps, tell the Studio what should be different: it revises this same draft." : "The Studio writes a story's quests and steps from your telling."}
      </p>
      {spec ? (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(!open)}>
            {open ? "Close the steps" : id ? "Change the steps by hand" : "Write the steps by hand"}
          </Button>
        </div>
      ) : null}
      <Problem of={problem} />
      {open && spec ? <Group id="story" spec={spec} value={readDetails(data)} onChange={(v) => onChange(JSON.stringify(isRecord(v) ? v : {}))} /> : null}
    </div>
  );
}

/** A kind in its four parts, beside the form: what it is, who it reaches, the game system that carries it, what a player sees. */
function KindCard({ kind }: { kind: ContentKind }) {
  const words = KINDS[kind];
  return (
    <Card className="lg:sticky lg:top-4 lg:order-last">
      <CardHeader>
        <CardTitle className="text-base first-letter:uppercase">{words.label}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <dl className="flex flex-col gap-3">
          {KIND_PARTS.map((part) => (
            <div key={part.key} className="flex flex-col gap-0.5">
              <dt className="text-xs font-medium text-muted-foreground">{part.label}</dt>
              <dd>{words[part.key]}</dd>
            </div>
          ))}
        </dl>
        {kind === "arc" ? (
          <dl className="flex flex-col gap-3 border-t pt-4">
            {ARC_FACTS.map((fact) => (
              <div key={fact.label} className="flex flex-col gap-0.5">
                <dt className="text-xs font-medium text-muted-foreground">{fact.label}</dt>
                <dd>{fact.text}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Editor({ initial, id, own, onSaved }: { initial: Draft; id?: string; own?: string[]; onSaved: (c: Content) => void }) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const dated = draft.kind === "event";
  const example = KINDS[draft.kind].example;
  // what is wrong as it stands, said on each field while the person types; the service still decides on save
  const problems = formProblems(draft);
  const needed = stillNeeded(problems);
  const wrong = (field: string) => problemOf(problems, field)?.empty === false;
  async function save() {
    setSaving(true);
    try {
      const data = draft.kind === "arc" ? (draft.data.trim() ? (JSON.parse(draft.data) as unknown) : undefined) : tidy(readDetails(draft.data));
      const scope = draft.kind === "place" || draft.kind === "story" || !draft.where.on ? null : scopeFor(draft.where.planets);
      const saved = await api.saveContent({ id, kind: draft.kind, title: draft.title, summary: draft.summary, text: draft.text, data, starts: fromLocal(draft.starts), ends: fromLocal(draft.ends), scope });
      toast.success(id ? "Saved as a new version" : "Draft created");
      onSaved(saved);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <KindCard kind={draft.kind} />
      <Card>
        <CardContent className="flex flex-col gap-4">
          {id ? null : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="kind">Kind</Label>
              <Select value={draft.kind} onValueChange={(v) => set("kind", v as ContentKind)}>
                <SelectTrigger id="kind" className="w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KIND_GROUPS.map((group) => (
                    <SelectGroup key={group.title}>
                      <SelectLabel>{group.title}</SelectLabel>
                      {group.kinds.map((k) => (
                        <SelectItem key={k} value={k}>
                          {kindLabel(k)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor="title">Title</Label>
              <span className="text-xs text-muted-foreground tabular-nums">{used(draft.title, "title")}</span>
            </div>
            <Input id="title" placeholder={example.title} aria-invalid={wrong("title")} value={draft.title} onChange={(e) => set("title", e.target.value)} />
            <Problem of={problemOf(problems, "title")} />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor="summary">Summary</Label>
              <span className="text-xs text-muted-foreground tabular-nums">{used(draft.summary, "summary")}</span>
            </div>
            <Input id="summary" placeholder={example.summary} aria-invalid={wrong("summary")} value={draft.summary} onChange={(e) => set("summary", e.target.value)} />
            {problemOf(problems, "summary") ? <Problem of={problemOf(problems, "summary")} /> : <p className="text-xs text-muted-foreground">What an agent sees when it skims the lore.</p>}
          </div>
          <WhereItApplies kind={draft.kind} data={draft.data} value={draft.where} own={own} onChange={(where) => set("where", where)} />
          {draft.kind === "arc" && draft.where.on && outsidePlanets(draft.data, draft.where.planets).length ? (
            <div role="alert" className="text-xs text-destructive">
              Outside the planets ticked, so it would be refused on save: {outsidePlanets(draft.data, draft.where.planets).join("; ")}. Move it, or tick its planet.
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor="text">Text</Label>
              <span className="text-xs text-muted-foreground tabular-nums">{used(draft.text, "text")}</span>
            </div>
            <Textarea id="text" rows={12} placeholder={example.text} aria-invalid={wrong("text")} value={draft.text} onChange={(e) => set("text", e.target.value)} />
            {problemOf(problems, "text") ? <Problem of={problemOf(problems, "text")} /> : <p className="text-xs text-muted-foreground">Written for a game master who was not in the room.</p>}
          </div>
          {dated ? (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="starts">Starts</Label>
                <Input id="starts" type="datetime-local" value={draft.starts} onChange={(e) => set("starts", e.target.value)} />
                <Problem of={problemOf(problems, "starts")} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ends">Ends</Label>
                <Input id="ends" type="datetime-local" aria-invalid={wrong("ends")} value={draft.ends} onChange={(e) => set("ends", e.target.value)} />
                <Problem of={problemOf(problems, "ends")} />
              </div>
            </div>
          ) : null}
          {draft.kind === "arc" ? (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="audience">Who it is for (optional)</Label>
                <Input
                  id="audience"
                  maxLength={200}
                  placeholder="Rebel characters on Tatooine"
                  value={typeof readDetails(draft.data).audience === "string" ? (readDetails(draft.data).audience as string) : ""}
                  onChange={(e) => {
                    const { audience: _, ...rest } = readDetails(draft.data);
                    set("data", JSON.stringify(e.target.value ? { ...rest, audience: e.target.value } : rest));
                  }}
                />
                <p className="text-xs text-muted-foreground">Empty: everyone. Agents are told it; this application does not check it.</p>
              </div>
              <PatternEditor data={draft.data} onChange={(data) => set("data", data)} />
              <PhasesEditor data={draft.data} onChange={(data) => set("data", data)} />
              {isRecord(readDetails(draft.data).pattern) ? null : <WhenItRuns id={id} data={draft.data} starts={draft.starts} ends={draft.ends} onData={(data) => set("data", data)} onStarts={(v) => set("starts", v)} onEnds={(v) => set("ends", v)} />}
            </>
          ) : draft.kind === "story" ? (
            <StoryEditor id={id} data={draft.data} problem={problemOf(problems, "story")} onChange={(data) => set("data", data)} />
          ) : (
            <DetailsEditor kind={draft.kind} data={draft.data} problems={problems} onChange={(data) => set("data", data)} />
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={save} disabled={saving || needed.length > 0}>
              {id ? "Save a new version" : "Create draft"}
            </Button>
            {needed.length ? (
              <ul aria-label="Still needed" className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <li>Still needed:</li>
                {needed.map((label) => (
                  <li key={label}>
                    <Badge variant="outline">{label}</Badge>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

const EMPTY_DRAFT: Draft = { kind: "theme", title: "", summary: "", text: "", data: "", starts: "", ends: "", where: { on: false, planets: [] } };

/** The new-entry form as "Use this template" opens it: a playable story that starts with the template's summary and text. */
function FromTemplate({ id, onSaved }: { id: string; onSaved: (c: Content) => void }) {
  const source = useLoad(() => api.get<{ content: Content }>(`content/${id}`), [id]);
  return (
    <Loading of={source}>
      {({ content }) => {
        const start = fromTemplate(content);
        return (
          <>
            <p className="text-sm text-muted-foreground">
              {start ? (
                <>
                  From the {kindLabel(content.kind)} <Link className="underline underline-offset-4" to={`/lore/${content.id}`}>{content.title}</Link>: put in the names, then add the steps.
                </>
              ) : (
                `${content.title} is not a template, so the form starts empty.`
              )}
            </p>
            <Editor initial={{ ...EMPTY_DRAFT, ...(start ?? {}) }} onSaved={onSaved} />
          </>
        );
      }}
    </Loading>
  );
}

export function LoreNewPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const asked = params.get("kind");
  const from = params.get("from");
  const kind = (CONTENT_KINDS as readonly string[]).includes(asked ?? "") ? (asked as ContentKind) : "theme";
  const saved = (c: Content) => void navigate(`/lore/${c.id}`);
  return (
    <Page title="New lore entry" hint={LORE_LINE}>
      {from && /^[a-z0-9-]{3,60}$/.test(from) ? <FromTemplate id={from} onSaved={saved} /> : <Editor initial={{ ...EMPTY_DRAFT, kind }} onSaved={saved} />}
    </Page>
  );
}

/** Start an approved story for a character: its quests go into their journal and the server runs it from there. */
function StartStory({ id }: { id: string }) {
  const tools = useTools();
  const navigate = useNavigate();
  const [player, setPlayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  if (!tools) return null;
  if (!tools.actions) return <ActionsOff />;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Start it for a character</CardTitle>
        <CardDescription>The first quest goes into their journal. A character who is offline gets it at their next login.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Input aria-label="Character to start the story for" className="w-56" placeholder="kira" value={player} onChange={(e) => setPlayer(e.target.value)} />
          <Button
            disabled={busy || !player.trim()}
            onClick={async () => {
              setBusy(true);
              const r = await act("story", { action: "start", plan: id, player: player.trim() });
              setBusy(false);
              if (!r || r.isError) return;
              setSaid(r.text);
              const story = /as story (\S+):/.exec(r.text)?.[1];
              if (story) await navigate(`/stories/${story}`);
            }}
          >
            Start
          </Button>
        </div>
        {said ? <p className="text-sm text-muted-foreground">{said}</p> : null}
      </CardContent>
    </Card>
  );
}

/** Rehearse a story in game for a test or team character (#334): one step alone, or the whole story, nothing paid or kept. */
function RehearseStory({ content }: { content: Content }) {
  const tools = useTools();
  const rules = useLoad(() => api.ruleset().catch(() => undefined), []);
  const running = useLoad(() => api.get<{ rehearsals: Rehearsal[]; ended?: Rehearsal[] }>("rehearsals").catch(() => ({ rehearsals: [] as Rehearsal[], ended: [] as Rehearsal[] })), []);
  const steps = planSteps(content.data);
  const [player, setPlayer] = useState("");
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string>();
  if (!tools) return null;
  const allowed = rehearsalsOn(rules.data);
  const mine = (running.data?.rehearsals ?? []).filter((r) => r.content === content.id);
  const past = endedOf(running.data?.ended, content.id);
  const run = async (args: Record<string, unknown>) => {
    setBusy(true);
    const r = await act("story", args);
    setBusy(false);
    if (r && !r.isError) setSaid(r.text);
    running.reload();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Rehearse it in game</CardTitle>
        <CardDescription>
          Play it for one test or team character: nothing is paid or kept. Nothing is placed while another player is within 32 m.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {!allowed.on ? (
          <p className="text-muted-foreground">{allowed.why}</p>
        ) : !tools.actions ? (
          <ActionsOff />
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="Character to rehearse it with" className="w-56" placeholder="kira" value={player} onChange={(e) => setPlayer(e.target.value)} />
              <select aria-label="The step to try" className="h-9 rounded-md border bg-background px-2 text-sm" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
                {steps.map((st, i) => (
                  <option key={`${st.quest}-${st.step}`} value={i}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy || !player.trim() || !steps[pick]} onClick={() => void run({ action: "rehearse", plan: content.id, player: player.trim(), quest: steps[pick]?.quest, step: steps[pick]?.step })}>
                Try this step in game
              </Button>
              <Button size="sm" variant="outline" disabled={busy || !player.trim()} onClick={() => void run({ action: "rehearse", plan: content.id, player: player.trim() })}>
                Rehearse from the start
              </Button>
            </div>
          </div>
        )}
        {mine.map((r) => (
          <div key={r.id} className="flex flex-col gap-2 rounded-md border p-3">
            <p>{rehearsalLine(r, (iso) => when(iso))}</p>
            {tools.actions ? (
              <div className="flex flex-wrap gap-2">
                {allowed.on ? (
                  <>
                    <Button size="sm" variant="outline" disabled={busy} title="The step once more where the character stands now, from the draft as it is saved now" onClick={() => void run({ action: "rehearsal", player: r.player, move: "again" })}>
                      Again, where they stand
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void run({ action: "rehearsal", player: r.player, move: "next" })}>
                      Next step
                    </Button>
                    {r.mode === "step" ? (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => void run({ action: "rehearsal", player: r.player, move: "back" })}>
                        Step before
                      </Button>
                    ) : null}
                  </>
                ) : null}
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run({ action: "rehearsal", player: r.player, move: "end" })}>
                  End rehearsal
                </Button>
              </div>
            ) : null}
            {r.log.length ? (
              <ul className="list-disc pl-5 text-xs text-muted-foreground">
                {r.log.slice(-5).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
        {said ? <p className="text-muted-foreground">{said}</p> : null}
        {past.length ? (
          <div className="flex flex-col gap-2">
            <p className="font-medium">Ended rehearsals of this draft</p>
            {past.map((r) => (
              <details key={r.id} className="rounded-md border p-3" open={r === past[0]}>
                <summary className="cursor-pointer">{endedLine(r, (iso) => when(iso))}</summary>
                {r.log.length ? (
                  <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">
                    {r.log.slice(-8).map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                ) : null}
              </details>
            ))}
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">In game, the character steers it by a tell to a Sandbox name: again, next, back or end.</p>
      </CardContent>
    </Card>
  );
}

export function LoreItemPage() {
  const { id = "" } = useParams();
  const detail = useLoad(() => api.get<{ content: Content; history: ContentHistory[]; outline?: string }>(`content/${id}`), [id]);
  async function move(to: ContentState) {
    try {
      await api.setContentState(id, to);
      toast.success(`Now ${to}`);
      detail.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Loading of={detail}>
      {({ content: c, history, outline }) => (
        <Page
          title={
            <span className="inline-flex items-center gap-2">
              {c.title} <StateBadge state={c.state} />
            </span>
          }
          hint={
            <>
              {kindLabel(c.kind)}{planetsBadge(c.planets) ? ` · ${planetsBadge(c.planets)}` : ""} · version {c.version} · written by {authorWord(c.author)} · updated {ago(c.updated)}
            </>
          }
          actions={
            <div className="flex flex-wrap gap-2">
              {isTemplate(c.kind) && c.state !== "archived" ? (
                <Button asChild>
                  <Link to={`/lore/new?from=${c.id}`}>Use this template</Link>
                </Button>
              ) : null}
              {c.kind === "arc" && c.state !== "draft" ? (
                <Button asChild>
                  <Link to={`/arcs/${c.id}`}>The arc's run</Link>
                </Button>
              ) : null}
              {/* An arc is switched on by starting it on its own page. */}
              {NEXT[c.state]
                .filter((n) => !(c.kind === "arc" && n.to === "active"))
                .map((n, i) => (
                  <Button key={n.to} variant={i === 0 && c.kind !== "arc" && !isTemplate(c.kind) ? "default" : "outline"} onClick={() => move(n.to)}>
                    {n.label}
                  </Button>
                ))}
            </div>
          }
        >
          <p className="text-sm text-muted-foreground">
            {c.state === "draft" ? "A draft: in-game agents do not see it." : c.state === "approved" || c.state === "active" ? "In the lore: in-game agents read it." : "Kept, but not shown to in-game agents."}
          </p>
          {c.warnings?.length ? (
            <Section title="Its dates overlap what is planned">
              <Card className="border-amber-500">
                <CardContent className="flex flex-col gap-2 text-sm">
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-amber-700 dark:text-amber-400">
                    {c.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                  <p className="text-muted-foreground">A warning, not a refusal: approve it as it is if both should run, or change its dates below (When it runs). The Roadmap page shows it beside the others.</p>
                </CardContent>
              </Card>
            </Section>
          ) : null}
          {c.kind === "story" && (c.state === "approved" || c.state === "active") ? <StartStory id={c.id} /> : null}
          {c.kind === "story" && c.state !== "archived" ? <RehearseStory content={c} /> : null}
          {c.kind === "event" ? <EventAttendance id={c.id} /> : null}
          {c.kind === "story" && outline ? (
            <Section title="What happens, step by step">
              <Card>
                <CardContent className="text-sm leading-relaxed whitespace-pre-wrap">{outline}</CardContent>
              </Card>
            </Section>
          ) : null}
          <Editor key={c.version} id={c.id} own={c.planets} initial={{ kind: c.kind, title: c.title, summary: c.summary, text: c.text, data: c.data === "{}" ? "" : JSON.stringify(JSON.parse(c.data), null, 2), starts: toLocal(c.starts), ends: toLocal(c.ends), where: { on: Boolean(c.scope?.planets.length), planets: c.scope?.planets ?? [] } }} onSaved={() => detail.reload()} />
          <Section title="History">
            <Card>
              <CardContent className="flex flex-col divide-y text-sm">
                {history.map((h, i) => (
                  <div key={`${h.ts}-${i}`} className="flex flex-wrap items-center gap-3 py-2">
                    <span className="text-muted-foreground tabular-nums">{when(h.ts)}</span>
                    <Badge variant="secondary">{h.what}</Badge>
                    <span className="text-muted-foreground">by {h.who}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </Section>
        </Page>
      )}
    </Loading>
  );
}
