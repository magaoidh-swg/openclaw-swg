// "When it runs": an arc's schedule on the Server lore page, in dates, numbers and pickers. The service
// checks it when it is saved and again when it is approved; nothing here is JSON a person types.
import { useMemo, useState } from "react";
import { WriterMark } from "@/components/writer-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type ArcOutcome, type Content } from "@/lib/api";
import { useLoad } from "@/lib/live";
import { ARC_LIMITS, arcProblems } from "@/lib/arc-form";
import { followChoices, readSchedule, writeSchedule, type FollowForm, type ScheduleForm } from "@/lib/schedule";

const toLocal = (iso?: string) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (local: string) => (local ? new Date(local).toISOString() : undefined);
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
/** Why a field of the schedule would be refused, under it. */
const Why = ({ children }: { children: string | undefined }) =>
  children ? (
    <p role="alert" className="basis-full text-xs text-destructive">
      {children}
    </p>
  ) : null;

export function WhenItRuns({
  id,
  data,
  starts,
  ends,
  onData,
  onStarts,
  onEnds,
}: {
  id?: string;
  data: string;
  starts: string;
  ends: string;
  onData: (data: string) => void;
  onStarts: (local: string) => void;
  onEnds: (local: string) => void;
}) {
  const arcs = useLoad(() => api.get<Content[]>("content?kind=arc"), []);
  const events = useLoad(() => api.get<Content[]>("content?kind=event"), []);
  const s = readSchedule(data);
  // the same rules as the rest of the arc form (lib/arc-form.ts): what the service would refuse, said on the field
  const problems = useMemo(() => arcProblems({ title: "-", summary: "-", text: "-", data, starts, ends }), [data, starts, ends]);
  const why = (...paths: string[]) => problems.find((p) => paths.includes(p.path))?.why;
  const set = (patch: Partial<ScheduleForm>) => onData(writeSchedule(data, { ...s, ...patch }));
  const others = (arcs.data ?? []).filter((a) => a.id !== id && a.state !== "archived");
  // A row added and not yet given its arc is kept here: the arc's fields keep only follows that name one.
  const [blank, setBlank] = useState(0);
  const kept = s.follows ?? [];
  const follows: FollowForm[] = [...kept, ...Array.from({ length: blank }, () => ({ arc: [] as string[] }))];
  const setFollow = (i: number, patch: Partial<FollowForm>) => {
    if (i >= kept.length) setBlank((n) => Math.max(0, n - 1));
    set({ follows: [...kept, ...(i >= kept.length ? [{ arc: [] as string[] }] : [])].map((f, n) => (n === Math.min(i, kept.length) ? { ...f, ...patch } : f)) });
  };
  const removeFollow = (i: number) => (i >= kept.length ? setBlank((n) => Math.max(0, n - 1)) : set({ follows: kept.filter((_, n) => n !== i) }));
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
      <div>
        <span className="flex items-baseline gap-2">
          <Label>When it runs</Label>
          <WriterMark part="data.schedule" />
        </span>
        <p className="text-xs text-muted-foreground">
Optional. Once the arc is on the roadmap, it starts by itself when all of this is true. Times are your browser&apos;s.
        </p>
      </div>
      {/* The page area, not the window: with the Writer's panel open the three dates stack (#586). */}
      <div className="grid min-w-0 gap-3 @min-[49rem]/main:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-2">
            <Label htmlFor="not-before">Not before</Label>
            <WriterMark part="starts" />
          </span>
          <Input id="not-before" type="datetime-local" value={starts} onChange={(e) => onStarts(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="start-by">Start by (else it is missed)</Label>
          <Input id="start-by" type="datetime-local" aria-invalid={why("data.schedule.startBy") !== undefined} value={toLocal(s.startBy)} onChange={(e) => set({ startBy: fromLocal(e.target.value) })} />
          <Why>{why("data.schedule.startBy")}</Why>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-2">
            <Label htmlFor="end-by">End by (it expires then)</Label>
            <WriterMark part="ends" />
          </span>
          <Input id="end-by" type="datetime-local" aria-invalid={why("ends") !== undefined} value={ends} onChange={(e) => onEnds(e.target.value)} />
          <Why>{why("ends")}</Why>
        </div>
      </div>
      <Row>
        <Words>It expires</Words>
        <Input aria-label="At most days" className="w-20" type="number" min={1} max={ARC_LIMITS.scheduleMaxDays} placeholder="30" aria-invalid={why("data.schedule.maxDays") !== undefined} value={s.maxDays ?? ""} onChange={(e) => set({ maxDays: num(e.target.value) })} />
        <Words>days after it started, at most (1 to {ARC_LIMITS.scheduleMaxDays}).</Words>
        <Why>{why("data.schedule.maxDays")}</Why>
      </Row>
      <Row>
        <Words>It starts when at least</Words>
        <Input aria-label="Players online, at least" className="w-20" type="number" min={0} max={ARC_LIMITS.schedulePlayers} placeholder="5" aria-invalid={why("data.schedule.players.min") !== undefined} value={s.players?.min ?? ""} onChange={(e) => set({ players: { ...s.players, min: num(e.target.value) } })} />
        <Words>and at most</Words>
        <Input aria-label="Players online, at most" className="w-20" type="number" min={0} max={ARC_LIMITS.schedulePlayers} placeholder="40" aria-invalid={why("data.schedule.players.max") !== undefined} value={s.players?.max ?? ""} onChange={(e) => set({ players: { ...s.players, max: num(e.target.value) } })} />
        <Words>characters have been online for</Words>
        <Input aria-label="Players online, for minutes" className="w-20" type="number" min={0} max={ARC_LIMITS.scheduleMinutes} placeholder="10" aria-invalid={why("data.schedule.players.minutes") !== undefined} value={s.players?.minutes ?? ""} onChange={(e) => set({ players: { ...s.players, minutes: num(e.target.value) } })} />
        <Words>minutes.</Words>
        <Why>{why("data.schedule.players.min", "data.schedule.players.max", "data.schedule.players.minutes")}</Why>
      </Row>
      <div className="flex flex-col gap-2">
        <Words>It starts only after:</Words>
        {follows.map((f, i) => {
          const followed = others.find((a) => a.id === f.arc[0]);
          return (
            <div key={i} className="flex flex-col gap-2 rounded-md border p-2">
              <Row>
                <Select value={f.arc[0] ?? ""} onValueChange={(v) => setFollow(i, { arc: [v], outcomes: [] })}>
                  <SelectTrigger className="w-64" aria-label={`Follows ${i + 1}: the arc`}>
                    <SelectValue placeholder="an arc" />
                  </SelectTrigger>
                  <SelectContent>
                    {others.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.title} ({a.state})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Words>ended, and</Words>
                <Input aria-label={`Follows ${i + 1}: days after`} className="w-20" type="number" min={0} max={ARC_LIMITS.scheduleAfterDays} placeholder="2" aria-invalid={why(`data.schedule.follows.${i}.afterDays`) !== undefined} value={f.afterDays ?? ""} onChange={(e) => setFollow(i, { afterDays: num(e.target.value) })} />
                <Words>days more.</Words>
                <Button type="button" variant="ghost" size="sm" onClick={() => removeFollow(i)}>
                  Remove
                </Button>
                <Why>{why(`data.schedule.follows.${i}.arc`, `data.schedule.follows.${i}.afterDays`)}</Why>
              </Row>
              {followed ? (
                <Row>
                  <Words>Only when it ended with (none ticked: any outcome):</Words>
                  {followChoices(outcomesIn(followed)).map((o) => (
                    <label key={o.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        aria-label={`Follows ${i + 1}: ${o.label}`}
                        checked={f.outcomes?.includes(o.id) ?? false}
                        onChange={(e) => setFollow(i, { outcomes: e.target.checked ? [...(f.outcomes ?? []), o.id] : (f.outcomes ?? []).filter((x) => x !== o.id) })}
                      />
                      {o.label}
                    </label>
                  ))}
                </Row>
              ) : null}
            </div>
          );
        })}
        <div>
          <Button type="button" variant="outline" size="sm" disabled={follows.length >= ARC_LIMITS.scheduleFollows || !others.length} onClick={() => setBlank((n) => n + 1)}>
            Add an arc it follows
          </Button>
        </div>
      </div>
      {others.length ? (
        <Row>
          <Words>Not while these run:</Words>
          {others.map((a) => (
            <label key={a.id} className="flex items-center gap-1">
              <input
                type="checkbox"
                aria-label={`Not with ${a.title}`}
                checked={s.notWith?.includes(a.id) ?? false}
                onChange={(e) => set({ notWith: e.target.checked ? [...(s.notWith ?? []), a.id] : (s.notWith ?? []).filter((x) => x !== a.id) })}
              />
              {a.title}
            </label>
          ))}
        </Row>
      ) : null}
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
        <label className="flex items-center gap-1">
          <input type="checkbox" aria-label="It expires when the event ends" disabled={!s.during} checked={s.endsWithEvent === true} onChange={(e) => set({ endsWithEvent: e.target.checked })} />
          and it expires when the event ends
        </label>
      </Row>
      <Row>
        <Words>It stands still while fewer than</Words>
        <Input aria-label="Hold below players" className="w-20" type="number" min={1} max={ARC_LIMITS.schedulePlayers} placeholder="2" aria-invalid={why("data.schedule.hold.playersBelow") !== undefined} value={s.hold?.playersBelow ?? ""} onChange={(e) => set({ hold: { ...s.hold, playersBelow: num(e.target.value) } })} />
        <Words>characters are online for</Words>
        <Input aria-label="Hold for minutes" className="w-20" type="number" min={0} max={ARC_LIMITS.scheduleMinutes} placeholder="10" aria-invalid={why("data.schedule.hold.minutes") !== undefined} value={s.hold?.minutes ?? ""} onChange={(e) => set({ hold: { ...s.hold, minutes: num(e.target.value) } })} />
        <Words>minutes (empty: it never stands still for that).</Words>
        <Why>{why("data.schedule.hold.playersBelow", "data.schedule.hold.minutes")}</Why>
      </Row>
      <label className="flex items-center gap-2">
        <input type="checkbox" aria-label="Repeats every year" checked={s.repeat === "yearly"} onChange={(e) => set({ repeat: e.target.checked ? "yearly" : undefined })} />
        Every year: when it is over, next year&apos;s draft is written for a person to approve
      </label>
    </div>
  );
}
