// "When it is in force": a theme's time on the Server lore page (#486), in dates, pickers and numbers. The words are
// the schedule every timed kind shares (packages/core/when.ts): from and until, every year, during an event,
// with an arc, after an arc, until a fact of the game. All of them must hold at once. Nothing here is JSON a
// person types; the service checks it on save and again when the theme is approved. And the theme's switch, On
// and Off, on the Server lore page and the Roadmap: a person's, and not a field of the entry.
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { WriterMark } from "@/components/writer-mark";
import { PlanetSelect } from "@/components/planet-picker";
import { WarUntilFields } from "@/components/war-until";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type ArcOutcome, type Content } from "@/lib/api";
import { useLoad } from "@/lib/live";
import { dataOf, detailsOf } from "@/lib/form-changes";
import { problemOf, type FieldProblem } from "@/lib/lore-form";
import type { WarRegion } from "@/lib/arc-form";
import { followChoices, readSchedule, writeSchedule, type FollowForm, type ScheduleForm } from "@/lib/schedule";
import { HEADLINE_MAX, headlineSet, headlinesOf, themeTimeLine, type HeadlineKey } from "@/lib/theme-time";

const num = (value: string) => (value === "" || Number.isNaN(Number(value)) ? undefined : Math.floor(Number(value)));

function outcomesIn(c: Content | undefined): ArcOutcome[] {
  try {
    const v = JSON.parse(c?.data ?? "{}") as { outcomes?: ArcOutcome[] };
    return Array.isArray(v.outcomes) ? v.outcomes : [];
  } catch {
    return [];
  }
}

const Row = ({ children }: { children: React.ReactNode }) => <div className="flex flex-wrap items-center gap-2">{children}</div>;
const Words = ({ children }: { children: React.ReactNode }) => <span className="text-muted-foreground">{children}</span>;
const Why = ({ of }: { of?: FieldProblem }) =>
  of ? (
    <p role="alert" className="basis-full text-xs text-destructive">
      {of.problem}
    </p>
  ) : null;

export function ThemeTime({
  data,
  starts,
  ends,
  problems,
  onData,
  onStarts,
  onEnds,
}: {
  data: string;
  starts: string;
  ends: string;
  problems: readonly FieldProblem[];
  onData: (data: string) => void;
  onStarts: (local: string) => void;
  onEnds: (local: string) => void;
}) {
  const arcs = useLoad(() => api.get<Content[]>("content?kind=arc"), []);
  const events = useLoad(() => api.get<Content[]>("content?kind=event"), []);
  const s = readSchedule(data);
  const set = (patch: Partial<ScheduleForm>) => onData(writeSchedule(data, { ...s, ...patch }));
  // which fact of the game its until reads: the form holds the choice until a type or a region is picked (#499)
  const [factKind, setFactKind] = useState<"resource" | "war">(s.until?.kind ?? "resource");
  const fact = s.until?.kind ?? factKind;
  const regions = useLoad(() => (fact === "war" ? api.warRegions().then((r) => r.regions, () => [] as WarRegion[]) : Promise.resolve([] as WarRegion[])), [fact]);
  const others = (arcs.data ?? []).filter((a) => a.state !== "archived");
  const titles = useMemo(() => new Map([...(arcs.data ?? []), ...(events.data ?? [])].map((c) => [c.id, c.title])), [arcs.data, events.data]);
  // the form edits the first arc it follows; more, set by the Writer, are kept as they are and said in the sentence
  const follow: FollowForm = s.follows?.[0] ?? { arc: [] };
  const setFollow = (patch: Partial<FollowForm>) => {
    const next = { ...follow, ...patch };
    set({ follows: next.arc.length ? [next, ...(s.follows ?? []).slice(1)] : (s.follows ?? []).slice(1), ...(next.arc.length ? {} : { maxDays: undefined }) });
  };
  const followed = others.find((a) => a.id === follow.arc[0]);
  const headlines = headlinesOf(data);
  const setHeadline = (which: HeadlineKey, text: string) => {
    const next = headlineSet(detailsOf(data), which, text);
    onData(Object.keys(next).length ? dataOf(next) : "");
  };
  const wrong = (field: string) => problemOf(problems, field)?.empty === false;
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
      <div>
        <span className="flex items-baseline gap-2">
          <Label>When it is in force</Label>
          <WriterMark part="data.schedule" />
        </span>
        <p className="text-xs text-muted-foreground">Optional. A theme is told to agents only while it is in force: approved, switched on, and its time has come. Times are your browser&apos;s.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-2">
            <Label htmlFor="starts">From</Label>
            <WriterMark part="starts" />
          </span>
          <Input id="starts" type="datetime-local" value={starts} onChange={(e) => onStarts(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-2">
            <Label htmlFor="ends">Until</Label>
            <WriterMark part="ends" />
          </span>
          <Input id="ends" type="datetime-local" aria-invalid={wrong("ends")} value={ends} onChange={(e) => onEnds(e.target.value)} />
          <Why of={problemOf(problems, "ends")} />
        </div>
      </div>
      <label className="flex items-center gap-2" htmlFor="repeat">
        <input id="repeat" type="checkbox" aria-invalid={wrong("repeat")} checked={s.repeat === "yearly"} onChange={(e) => set({ repeat: e.target.checked ? "yearly" : undefined })} />
        Every year: the time from &quot;From&quot; to &quot;Until&quot; comes back each year by itself
      </label>
      <Why of={problemOf(problems, "repeat")} />
      <Row>
        <Words>Only while the event</Words>
        <Select value={s.during ?? "none"} onValueChange={(v) => set({ during: v === "none" ? undefined : v })}>
          <SelectTrigger className="w-64" aria-label="During the event">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">no event</SelectItem>
            {(events.data ?? []).map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.title} ({e.state})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Words>is in force</Words>
      </Row>
      <Row>
        <Words>Only while the arc</Words>
        <Select value={s.with ?? "none"} onValueChange={(v) => set({ with: v === "none" ? undefined : v })}>
          <SelectTrigger className="w-64" aria-label="With the arc">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">no arc</SelectItem>
            {others.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.title} ({a.state})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Words>runs</Words>
      </Row>
      <div className="flex flex-col gap-2">
        <Row>
          <Words>After the arc</Words>
          <Select value={follow.arc[0] ?? "none"} onValueChange={(v) => setFollow({ arc: v === "none" ? [] : [v], outcomes: [] })}>
            <SelectTrigger className="w-64" aria-label="After the arc">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">no arc</SelectItem>
              {others.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.title} ({a.state})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Words>ended, from</Words>
          <Input aria-label="Days after the arc ended" className="w-20" type="number" min={0} max={365} placeholder="0" disabled={!follow.arc.length} value={follow.afterDays ?? ""} onChange={(e) => setFollow({ afterDays: num(e.target.value) })} />
          <Words>days later, for</Words>
          <Input aria-label="For how many days" className="w-20" type="number" min={1} max={365} placeholder="30" disabled={!follow.arc.length} aria-invalid={wrong("theme-maxdays")} value={s.maxDays ?? ""} onChange={(e) => set({ maxDays: num(e.target.value) })} />
          <Words>days (empty: from then on).</Words>
          <Why of={problemOf(problems, "theme-maxdays")} />
        </Row>
        {followed ? (
          <Row>
            <Words>Only when it ended with (none ticked: any outcome):</Words>
            {followChoices(outcomesIn(followed)).map((o) => (
              <label key={o.id} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  aria-label={`After the arc: ${o.label}`}
                  checked={follow.outcomes?.includes(o.id) ?? false}
                  onChange={(e) => setFollow({ outcomes: e.target.checked ? [...(follow.outcomes ?? []), o.id] : (follow.outcomes ?? []).filter((x) => x !== o.id) })}
                />
                {o.label}
              </label>
            ))}
          </Row>
        ) : null}
      </div>
      <Row>
        <Words>Until</Words>
        <Select
          value={fact}
          onValueChange={(v) => {
            setFactKind(v as "resource" | "war");
            if (s.until && s.until.kind !== v) set({ until: undefined });
          }}
        >
          <SelectTrigger className="w-56" aria-label="Until: the fact of the game">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="resource">the resource</SelectItem>
            <SelectItem value="war">who holds a war region says</SelectItem>
          </SelectContent>
        </Select>
        {fact === "war" ? (
          <>
            <WarUntilFields
              label={(what) => `Until the war: ${what}`}
              regions={regions.data ?? []}
              value={{ ...(s.until?.region ? { region: s.until.region } : {}), ...(s.until?.side ? { side: s.until.side } : {}), ...(s.until?.share !== undefined ? { share: s.until.share } : {}) }}
              invalid={(what) => wrong(`theme-until-${what}`)}
              onChange={(patch) => set({ until: { ...s.until, kind: "war", ...patch } })}
            />
            <Why of={problemOf(problems, "theme-until-region")} />
            <Why of={problemOf(problems, "theme-until-side")} />
            <Why of={problemOf(problems, "theme-until-share")} />
            <Words>A fact of the game, read from the war score every few minutes: while it cannot be read, the theme is not in force.</Words>
          </>
        ) : (
          <>
            <Input aria-label="Until the resource type" className="w-40" placeholder="Oxaxis" value={s.until?.type ?? ""} onChange={(e) => set({ until: { ...s.until, kind: "resource", type: e.target.value.trim() } })} />
            <Words>is gone from</Words>
            <PlanetSelect label="Until the resource: its planet" className="w-44" none="every planet" value={s.until?.planet} disabled={!s.until?.type} onChange={(planet) => set({ until: { ...s.until, planet } })} />
            <Words>or has</Words>
            <Input aria-label="Until the resource: days left" className="w-20" type="number" min={1} max={21} placeholder="-" disabled={!s.until?.type} value={s.until?.days ?? ""} onChange={(e) => set({ until: { ...s.until, days: num(e.target.value) } })} />
            <Words>days left or fewer (empty: gone). A fact of the game, read from the resource report: with no reading, the theme is not in force.</Words>
          </>
        )}
      </Row>
      <p className="max-w-2xl text-xs text-muted-foreground" aria-label="What its time will do">
        {themeTimeLine({ data, starts, ends }, titles)}
      </p>
      <div className="flex flex-col gap-2 border-t pt-3">
        <span className="flex items-baseline gap-2">
          <Label>What the news says when it turns (optional)</Label>
          <WriterMark part="data.headlines" />
        </span>
        {(
          [
            ["begins", "When it begins", "Snow falls on Theed: the long winter has come."],
            ["ends", "When it ends", "The thaw reaches Theed."],
          ] as const
        ).map(([key, label, placeholder]) => (
          <div key={key} className="flex flex-col gap-1">
            <Label htmlFor={`headline-${key}`} className="text-xs">
              {label}
            </Label>
            <Input id={`headline-${key}`} maxLength={HEADLINE_MAX} placeholder={placeholder} aria-invalid={wrong(`headline-${key}`)} value={headlines[key] ?? ""} onChange={(e) => setHeadline(key, e.target.value)} />
            <Why of={problemOf(problems, `headline-${key}`)} />
          </div>
        ))}
        <p className="text-xs text-muted-foreground">Printed in the news of its planet (or everywhere) when the theme comes into force and when it goes out of it, once each time. Empty: nothing is said. A theme places nothing in the world: that is an arc&apos;s.</p>
      </div>
    </div>
  );
}

/** On and Off for a theme, by a person (#486): Off takes it out of force at once and keeps its time and its text; On brings it back. */
export function ThemeSwitch({ id, title, on, onChanged, size = "default" }: { id: string; title: string; on: boolean; onChanged: () => void; size?: "default" | "sm" }) {
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      const saved = await api.switchTheme(id, !on);
      toast.success(on ? `${title} is switched off: no agent is told it until it is switched on again` : `${title} is switched on${saved.when ? `: ${saved.when}` : ""}`);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Button size={size} variant="outline" disabled={busy} onClick={() => void flip()}>
      {on ? "Switch off" : "Switch on"}
    </Button>
  );
}
