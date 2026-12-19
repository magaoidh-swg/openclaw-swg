// Roadmap (issue #191, slice 5): the arcs of a year. A year view on a wide screen (bars on months,
// the events on a lane of their own, a line at now) and, on every screen, the list. What each bar is,
// its estimates and the conflicts are the service's (packages/core/roadmap.ts); this page draws them
// and offers a person's acts: put on and take off the roadmap, arm a chain, change the dates, and
// archive the year. An agent's own `arc action=schedule` waits for a person; a person's here does not.
// The themes have a row each in the year and a list of their own (#486): how each stands, its windows, and its switch.
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { DataList } from "@/components/data-table";
import { Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Content, type RoadmapBar, type RoadmapEvent, type RoadmapTheme, type RoadmapView, type ThemeSpan } from "@/lib/api";
import { ThemeSwitch } from "@/components/theme-time";
import { useLoad } from "@/lib/live";
import { at, datesProblem, dayWords, fieldToIso, isoToField, KIND_WORDS, MONTHS, placeOn, spanWords } from "@/lib/roadmap";
import { cn } from "@/lib/utils";
import { act } from "@/pages/operate";
import { PageFormLines, usePageForm } from "@/components/page-form";
import { datesForm } from "@/lib/plain-forms";

const KIND_STYLE: Readonly<Record<RoadmapBar["kind"], string>> = {
  ran: "bg-muted-foreground/60",
  running: "bg-primary",
  scheduled: "border-2 border-primary bg-primary/20",
  estimated: "border-2 border-dashed border-primary/70 bg-primary/10",
  draft: "bg-[repeating-linear-gradient(45deg,var(--muted-foreground)_0_2px,transparent_2px_6px)] opacity-60",
  missed: "bg-muted line-through opacity-60",
  unplanned: "border border-dashed border-muted-foreground/60",
};

function YearView({ d }: { d: RoadmapView }) {
  const nowAt = new Date(d.now).getUTCFullYear() === d.year ? at(d.now, d.year) : undefined;
  return (
    <div className="hidden overflow-hidden rounded-lg border md:block" aria-label={`The year ${d.year}`}>
      <div className="grid grid-cols-[12rem_1fr] border-b text-xs text-muted-foreground">
        <span className="px-2 py-1">{d.year}</span>
        <div className="grid grid-cols-12">
          {MONTHS.map((m) => (
            <span key={m} className="border-l px-1 py-1">
              {m}
            </span>
          ))}
        </div>
      </div>
      <Lane title="Server events (lore)" nowAt={nowAt}>
        {d.events.map((e) => {
          const p = placeOn({ kind: "scheduled", from: e.from, ...(e.to !== undefined ? { to: e.to } : {}) }, d.year);
          return p ? (
            <span key={`${e.id}-${e.from}`} title={`${e.title}: ${eventWords(e)}`} className={cn("absolute top-1 h-4 truncate rounded bg-amber-500/30 px-1 text-[10px] leading-4", e.ended && "opacity-60")} style={{ left: `${p.left}%`, width: `${p.width}%` }}>
              {e.title}
            </span>
          ) : null;
        })}
      </Lane>
      {/* the themes (#486): a row each, as an arc has, so that two at once are both seen */}
      {d.themes.map((t) => (
        <Lane key={`theme-${t.id}`} title={`${t.title} (theme)`} href={`/lore/${t.id}`} nowAt={nowAt}>
          {t.spans.length ? (
            t.spans.map((x, i) => {
              // a span with no start (a theme with no time, or one only with an end) is drawn from the start of the year
              const p = placeOn({ kind: "scheduled", from: Math.max(x.from ?? Number.NEGATIVE_INFINITY, Date.UTC(d.year, 0, 1)), ...(x.to !== undefined ? { to: x.to } : {}) }, d.year);
              return p ? (
                <span
                  key={i}
                  title={`${t.title}: ${t.words}. Its time: ${t.time}`}
                  className={cn("absolute top-1 h-4 rounded bg-sky-500/40", t.entry === "draft" && "bg-[repeating-linear-gradient(45deg,var(--muted-foreground)_0_2px,transparent_2px_6px)]", (t.state !== "in_force" || t.open) && "opacity-50")}
                  style={{ left: `${p.left}%`, width: `${p.width}%` }}
                />
              ) : null;
            })
          ) : (
            <span className="absolute top-1 truncate px-1 text-[10px] text-muted-foreground">{t.open ? `no date of its own: ${t.time}` : `not in ${d.year}`}</span>
          )}
        </Lane>
      ))}
      {d.bars.map((b) => {
        const p = placeOn(b, d.year);
        return (
          <Lane key={b.id} title={b.title} href={`/arcs/${b.id}`} nowAt={nowAt}>
            {p ? (
              <span
                title={`${b.title}: ${KIND_WORDS[b.kind]}. ${spanWords(b)}. ${b.status}`}
                className={cn("absolute top-1 h-4 rounded", KIND_STYLE[b.kind], p.open && "opacity-50")}
                style={{ left: `${p.left}%`, width: `${p.width}%` }}
              >
                {p.estimatedAt !== undefined && b.kind === "running" ? <span className="absolute inset-y-0 right-0 border-l-2 border-dashed border-background bg-primary/40" style={{ left: `${(p.estimatedAt / p.width) * 100}%` }} /> : null}
              </span>
            ) : (
              <span className="absolute top-1 text-[10px] text-muted-foreground">no date the service can give</span>
            )}
          </Lane>
        );
      })}
    </div>
  );
}

/** A server event's window in words: its dates, whether it comes back, whether it is ended. */
const eventWords = (e: RoadmapEvent): string => `${spanWords({ kind: "scheduled", from: e.from, ...(e.to !== undefined ? { to: e.to } : {}) })}${e.repeat ? ", every year" : ""}${e.ended ? " (ended)" : ""}`;

/** The server events of the year shown and of the next, on every screen: the year view has them on a lane, a narrow screen has no year view. */
function Events({ d }: { d: RoadmapView }) {
  if (!d.events.length && !d.eventsNext.length) return null;
  const row = (e: RoadmapEvent) => (
    <li key={`${e.id}-${e.from}`} className="flex flex-wrap items-center gap-2 px-3 py-2">
      <Link to={`/lore/${e.id}`} className="font-medium underline-offset-4 hover:underline">
        {e.title}
      </Link>
      {e.repeat ? <Badge variant="outline">every year</Badge> : null}
      {e.ended ? <Badge variant="outline">ended</Badge> : null}
      <span className="text-sm text-muted-foreground">{spanWords({ kind: "scheduled", from: e.from, ...(e.to !== undefined ? { to: e.to } : {}) })}</span>
    </li>
  );
  return (
    <Section title="Server events">
      <p className="text-sm text-muted-foreground">From the lore, by their dates: one that comes back every year has a window in each year. They start and stop by themselves; nothing here is put on the roadmap.</p>
      {d.events.length ? <ul className="flex flex-col divide-y rounded-lg border">{d.events.map(row)}</ul> : <p className="text-sm text-muted-foreground">None in {d.year}.</p>}
      {d.eventsNext.length ? (
        <>
          <p className="text-sm font-medium">In {d.year + 1}</p>
          <ul className="flex flex-col divide-y rounded-lg border">{d.eventsNext.map(row)}</ul>
        </>
      ) : null}
    </Section>
  );
}

/** How a theme stands, as its badge says it. */
const THEME_STATE_WORDS: Readonly<Record<RoadmapTheme["state"], string>> = { in_force: "in force", off: "off", waiting: "waits for room", coming: "coming", out: "out of its time", over: "over", unknown: "cannot be read" };

/** A span of a theme's time in words. */
const themeSpanWords = (x: ThemeSpan): string => (x.from === undefined ? (x.to === undefined ? "always" : `until ${dayWords(x.to)}`) : spanWords({ kind: "scheduled", from: x.from, ...(x.to !== undefined ? { to: x.to } : {}) }));

/**
 * The themes, on every screen: how each stands now, its time in words, its windows this year and next, and its
 * switch. A theme is in force when it is approved, switched on, and its time has come, and while there is room for
 * it on its planets (#486).
 */
function Themes({ d, onChanged }: { d: RoadmapView; onChanged: () => void }) {
  const [many, setMany] = useState("");
  const [busy, setBusy] = useState(false);
  if (!d.themes.length) return null;
  const n = Number(many);
  const save = async () => {
    setBusy(true);
    try {
      await api.saveSchedule({ themesAtOnce: n });
      toast.success(`At most ${n} theme${n === 1 ? "" : "s"} in force on one planet at once`);
      setMany("");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const canon = (t: RoadmapTheme) => t.entry === "approved" || t.entry === "active";
  return (
    <Section title="Themes">
      <p className="text-sm text-muted-foreground">
        From the lore. A theme is told to agents only while it is in force: approved, switched on, and its time has come (its dates, its season each year, an event, an arc or a fact of the game). Off takes it out of force at once and keeps its time and its text; archiving is for a theme that is not wanted any more. At most {d.themesAtOnce} in force on one planet at once: over it, the ones that began first stay, and the others wait.
      </p>
      <ul className="flex flex-col divide-y rounded-lg border">
        {d.themes.map((t) => (
          <li key={t.id} className="flex flex-col gap-1 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/lore/${t.id}`} className="font-medium underline-offset-4 hover:underline">
                {t.title}
              </Link>
              <Badge variant={t.state === "in_force" ? "default" : "outline"}>{canon(t) ? THEME_STATE_WORDS[t.state] : t.entry}</Badge>
              {t.planets.length ? <span className="text-xs text-muted-foreground">{t.planets.join(", ")}</span> : <span className="text-xs text-muted-foreground">everywhere</span>}
            </div>
            <p className="text-sm">{canon(t) ? t.words : `${t.entry}: not told to agents`}</p>
            <p className="text-xs text-muted-foreground">
              Its time: {t.time}
              {t.spans.length && !(t.spans.length === 1 && t.spans[0]?.from === undefined && t.spans[0]?.to === undefined) ? `. In ${d.year}: ${t.spans.map(themeSpanWords).join("; ")}` : ""}
              {t.next.length ? `. In ${d.year + 1}: ${t.next.map(themeSpanWords).join("; ")}` : ""}
              {t.open ? ". It also waits for what no date says, so these are the most it can be" : ""}
              {t.problem ? `. Its time cannot be read: ${t.problem}` : ""}
            </p>
            {canon(t) && t.state !== "over" ? (
              <div>
                <ThemeSwitch id={t.id} title={t.title} on={t.on} size="sm" onChanged={onChanged} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {d.actions ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Label htmlFor="themes-at-once">Themes at once, on one planet</Label>
          <Input id="themes-at-once" className="w-24" type="number" min={1} max={50} placeholder={String(d.themesAtOnce)} value={many} onChange={(e) => setMany(e.target.value)} />
          <Button size="sm" variant="outline" disabled={busy || !Number.isInteger(n) || n < 1 || n > 50 || n === d.themesAtOnce} onClick={() => void save()}>
            Save
          </Button>
        </div>
      ) : null}
    </Section>
  );
}

function Lane({ title, href, nowAt, children }: { title: string; href?: string; nowAt: number | undefined; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[12rem_1fr] border-b last:border-b-0">
      <span className="truncate px-2 py-1 text-xs">{href ? <Link to={href}>{title}</Link> : <span className="text-muted-foreground">{title}</span>}</span>
      <div className="relative h-6">
        {nowAt !== undefined ? <span className="absolute inset-y-0 w-px bg-red-500" style={{ left: `${nowAt}%` }} aria-hidden /> : null}
        {children}
      </div>
    </div>
  );
}

/**
 * "Change the dates": not before, start by, end by, saved as a person's edit of the arc. Its own address
 * (`/roadmap/<arc id>`), drawn above the list and not in a dialog (#481 review): a link opens it, and so can the Writer
 * (open_entry), and the Writer's panel beside it stays usable while it is open.
 */
function DatesEditor({ b, onClose, onSaved }: { b: RoadmapBar; onClose: () => void; onSaved: () => void }) {
  const content = useLoad(() => api.get<{ arc: Content }>(`arcs/${encodeURIComponent(b.id)}`), [b.id], { keyed: true });
  return (
    <Card aria-label={`The dates of ${b.title}`}>
      <CardContent className="flex flex-col gap-3 pt-4">
        <div className="flex flex-col gap-1">
          <h3 className="font-medium">Change the dates of {b.title}</h3>
          <p className="text-sm text-muted-foreground">Saved as your edit of the arc (a new version in its history). The schedule reads the new dates within a minute. Empty: no such date.</p>
        </div>
        <Loading of={content}>{(c: { arc: Content }) => <DatesForm key={c.arc.id} arc={c.arc} onClose={onClose} onSaved={onSaved} />}</Loading>
      </CardContent>
    </Card>
  );
}

function DatesForm({ arc, onClose, onSaved }: { arc: Content; onClose: () => void; onSaved: () => void }) {
  const data = (() => {
    try {
      return JSON.parse(arc.data) as Record<string, unknown> & { schedule?: Record<string, unknown> };
    } catch {
      return {} as Record<string, unknown> & { schedule?: Record<string, unknown> };
    }
  })();
  // what is saved: what the Writer's proposals are shown beside
  const [saved] = useState(() => ({ not_before: isoToField(arc.starts), start_by: isoToField(typeof data.schedule?.startBy === "string" ? data.schedule.startBy : undefined), end_by: isoToField(arc.ends) }));
  const [notBefore, setNotBefore] = useState(saved.not_before);
  const [startBy, setStartBy] = useState(saved.start_by);
  const [endBy, setEndBy] = useState(saved.end_by);
  const [busy, setBusy] = useState(false);
  const problem = datesProblem(notBefore, startBy, endBy);
  // the Writer proposes dates beside the saved ones; the person uses them, and saves (lib/plain-forms.ts, #481)
  const form = datesForm(arc.id);
  const writer = usePageForm(
    form,
    { not_before: notBefore, start_by: startBy, end_by: endBy },
    (next) => {
      setNotBefore(next.not_before ?? "");
      setStartBy(next.start_by ?? "");
      setEndBy(next.end_by ?? "");
    },
    { saved },
  );
  const save = async () => {
    setBusy(true);
    try {
      const schedule = { ...(data.schedule ?? {}) } as Record<string, unknown>;
      const by = fieldToIso(startBy);
      if (by) schedule.startBy = by;
      else delete schedule.startBy;
      const next = { ...data, ...(Object.keys(schedule).length ? { schedule } : {}) };
      if (!Object.keys(schedule).length) delete (next as Record<string, unknown>).schedule;
      await api.saveContent({ id: arc.id, kind: arc.kind, title: arc.title, summary: arc.summary, text: arc.text, data: next, starts: fieldToIso(notBefore) ?? "", ends: fieldToIso(endBy) ?? "" });
      toast.success("Saved: the schedule reads the new dates within a minute");
      onSaved();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-3">
      {(
        [
          ["Not before", notBefore, setNotBefore, "The window opens."],
          ["Start by", startBy, setStartBy, "Not started by then: missed."],
          ["End by", endBy, setEndBy, "It expires then, in whatever phase."],
        ] as const
      ).map(([label, value, set, hint]) => (
        <div key={label} className="flex flex-col gap-1">
          <Label htmlFor={`d-${label}`}>{label}</Label>
          <Input id={`d-${label}`} type="date" value={value} onChange={(e) => set(e.target.value)} />
          <span className="text-xs text-muted-foreground">{hint}</span>
        </div>
      ))}
      {problem ? <p className="text-sm text-destructive">{problem}</p> : null}
      <PageFormLines form={form} writer={writer} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={busy || !!problem} onClick={() => void save()}>
          Save the dates
        </Button>
      </div>
    </div>
  );
}

/** "Arm the chain": the approved arcs that follow this one, each ticked, armed one by one. */
function ChainDialog({ b, d, onClose, onDone }: { b: RoadmapBar; d: RoadmapView; onClose: () => void; onDone: () => void }) {
  const chain = d.chains[b.id] ?? [];
  const titleOf = (id: string) => d.bars.find((x) => x.id === id)?.title ?? id;
  const [ticked, setTicked] = useState<string[]>(chain);
  const [busy, setBusy] = useState(false);
  const arm = async () => {
    setBusy(true);
    let armed = 0;
    for (const id of [b.id, ...ticked]) {
      const r = await act("arc", { action: "schedule", arc: id });
      if (r && !r.isError) armed += 1;
    }
    toast.success(`${armed} arc${armed === 1 ? "" : "s"} put on the roadmap`);
    setBusy(false);
    onDone();
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Put {b.title} and what follows it on the roadmap</DialogTitle>
          <DialogDescription>Each starts by itself when its schedule allows: a follower only after the arc it follows ends as it asks. Each is logged with your name.</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1 text-sm">
          <li>
            <input type="checkbox" checked disabled aria-label={b.title} /> {b.title}
          </li>
          {chain.map((id) => (
            <li key={id}>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={ticked.includes(id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, id] : ticked.filter((x) => x !== id))} />
                {titleOf(id)}
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void arm()}>
            Put {1 + ticked.length} on the roadmap
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** How an arc stands on the roadmap, as its badge and the list's select say it. */
const stateWord = (kind: RoadmapBar["kind"]): string => (kind === "unplanned" ? "not on the roadmap" : kind);

function Row({ b, d, onChanged }: { b: RoadmapBar; d: RoadmapView; onChanged: () => void }) {
  const [dialog, setDialog] = useState<"chain" | undefined>();
  const [busy, setBusy] = useState(false);
  const run = async (action: "schedule" | "unschedule", done: string) => {
    setBusy(true);
    const r = await act("arc", { action, arc: b.id }, done);
    setBusy(false);
    if (r && !r.isError) onChanged();
  };
  const armed = b.kind === "scheduled" || b.kind === "estimated";
  const may = b.kind === "unplanned";
  return (
    <li className="flex flex-col gap-1 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/arcs/${b.id}`} className="font-medium underline-offset-4 hover:underline">
          {b.title}
        </Link>
        <Badge variant={b.kind === "running" ? "default" : "outline"}>{stateWord(b.kind)}</Badge>
        <span className="text-sm text-muted-foreground">{spanWords(b)}</span>
      </div>
      <p className="text-sm">{b.status}</p>
      {b.follows.length ? (
        <p className="text-xs text-muted-foreground">
          follows {b.follows.map((f) => `${f.titles.join(" or ")}${f.outcomes.length ? ` (${f.outcomes.join(" or ")})` : ""}${f.afterDays ? `, ${f.afterDays} day(s) after` : ""}`).join("; ")}
        </p>
      ) : null}
      {b.openEnded ? <p className="text-xs text-muted-foreground">{b.openEnded}: no end this application can estimate</p> : null}
      {b.warnings?.length ? (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-amber-700 dark:text-amber-400" aria-label="Its dates overlap what is planned">
          {b.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      {d.actions && (armed || may) ? (
        <div className="flex flex-wrap gap-2">
          {armed ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run("unschedule", "Taken off the roadmap: it no longer starts by itself")}>
              Take off the roadmap
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run("schedule", "On the roadmap: it starts by itself when its schedule allows")}>
              Put on the roadmap
            </Button>
          )}
          {may && d.chains[b.id]?.length ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog("chain")}>
              Arm the chain ({1 + (d.chains[b.id]?.length ?? 0)})
            </Button>
          ) : null}
          <Button size="sm" variant="outline" disabled={busy} asChild>
            <Link to={`/roadmap/${encodeURIComponent(b.id)}`}>Change the dates</Link>
          </Button>
        </div>
      ) : null}
      {dialog === "chain" ? <ChainDialog b={b} d={d} onClose={() => setDialog(undefined)} onDone={onChanged} /> : null}
    </li>
  );
}

function Archive({ d, onDone }: { d: RoadmapView; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const titles = d.archivable.map((id) => d.bars.find((b) => b.id === id)?.title ?? id);
  if (!d.actions || !d.archivable.length) return null;
  const archive = async () => {
    setBusy(true);
    try {
      for (const id of d.archivable) await api.setContentState(id, "archived");
      toast.success(`${d.archivable.length} arc${d.archivable.length === 1 ? "" : "s"} of ${d.year} archived`);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    setAsking(false);
  };
  return asking ? (
    <Card>
      <CardContent className="flex flex-col gap-2 pt-4 text-sm">
        <p>These arcs of {d.year} ended, were cancelled or were missed. Archived, they leave the roadmap and the lore&apos;s lists; their runs and logs are kept.</p>
        <ul className="list-disc pl-5">
          {titles.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={() => void archive()}>
            Archive {titles.length}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAsking(false)}>
            Keep them
          </Button>
        </div>
      </CardContent>
    </Card>
  ) : (
    <div>
      <Button variant="outline" onClick={() => setAsking(true)}>
        Archive the year ({titles.length})
      </Button>
    </div>
  );
}

/** Whether a person may change an arc's dates here: one on the roadmap, or one that may be put there. */
const datesEditable = (b: RoadmapBar, d: RoadmapView): boolean => d.actions && (b.kind === "scheduled" || b.kind === "estimated" || b.kind === "unplanned");

export function RoadmapPage() {
  // `/roadmap/<arc id>`: that arc's dates are open above the list (the arc must be one whose dates can be changed here)
  const { id } = useParams();
  const navigate = useNavigate();
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [archived, setArchived] = useState(false);
  const view = useLoad(() => api.roadmap(year, archived), [year, archived]);
  return (
    <Page
      title="Roadmap"
      hint="The arcs of a year: what ran, what runs, what is on the roadmap and what follows what. Here you put an arc on the roadmap, change its dates, and archive a year. An arc on the roadmap starts by itself when its schedule allows. A dashed bar is only an estimate; the warnings below may be what you meant."
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" aria-label="The year before" onClick={() => setYear(year - 1)}>
          ‹
        </Button>
        <span className="font-medium">{year}</span>
        <Button size="sm" variant="outline" aria-label="The year after" onClick={() => setYear(year + 1)}>
          ›
        </Button>
        <label className="ml-2 flex items-center gap-1 text-sm">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived
        </label>
      </div>
      <Loading of={view}>
        {(d: RoadmapView) => (
          <>
            <p className="text-sm text-muted-foreground">
              {d.schedule.held ? `The schedule is held since ${d.schedule.held.since.slice(0, 16).replace("T", " ")} (${d.schedule.held.why}). ` : d.schedule.on ? "The schedule runs. " : "The schedule is switched off on the Settings page. "}
              {d.counts.running} running, {d.counts.scheduled} on the roadmap and not started, {d.counts.waiting} free to start but waiting for something. This server runs {d.schedule.atOnce} at once (Settings).
            </p>
            {id !== undefined
              ? (() => {
                  const b = d.bars.find((x) => x.id === id);
                  if (!b || !datesEditable(b, d))
                    return (
                      <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">
                        No arc of {d.year} on this roadmap has the id {JSON.stringify(id)} and dates that can be changed here.{" "}
                        <Link className="underline underline-offset-4" to="/roadmap">
                          Back to the roadmap
                        </Link>
                      </p>
                    );
                  return <DatesEditor key={b.id} b={b} onClose={() => void navigate("/roadmap")} onSaved={() => view.reload()} />;
                })()
              : null}
            {d.conflicts.length || d.bars.some((b) => b.warnings?.length) ? (
              <Section title="What will not go as planned">
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-amber-700 dark:text-amber-400">
                  {d.conflicts.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                  {d.bars
                    .filter((b) => b.warnings?.length)
                    .map((b) => (
                      <li key={`draft-${b.id}`}>The draft {b.title}: its dates overlap what is planned. Its row below says what, before anyone approves it.</li>
                    ))}
                </ul>
              </Section>
            ) : null}
            <YearView d={d} />
            <p className="hidden text-xs text-muted-foreground md:block">{Object.entries(KIND_WORDS).map(([, w]) => w).join(" · ")} · the red line is now</p>
            <Section title={`Every arc of ${d.year}`}>
              <DataList
                rows={d.bars}
                rowKey={(b) => b.id}
                text={(b) => `${b.title} ${b.id} ${b.status} ${b.summary}`}
                find="Title or status, e.g. harvest"
                filters={[
                  { id: "state", label: "State", value: (b) => stateWord(b.kind) },
                  { id: "planet", label: "Planet", value: (b) => b.planets },
                ]}
                sorts={[
                  { id: "start", label: "Earliest first", reverse: "Latest first", value: (b) => b.from ?? b.estimatedFrom ?? b.window?.from },
                  { id: "title", label: "By title, A to Z", reverse: "By title, Z to A", value: (b) => b.title },
                ]}
                empty={`No arc in ${d.year}. Write one on the Server lore page, with a not before date in this year.`}
              >
                {(rows) => (
                  <ul className="flex flex-col divide-y rounded-lg border">
                    {rows.map((b) => (
                      <Row key={b.id} b={b} d={d} onChanged={() => view.reload()} />
                    ))}
                  </ul>
                )}
              </DataList>
            </Section>
            <Events d={d} />
            <Themes d={d} onChanged={() => view.reload()} />
            <Archive d={d} onDone={() => view.reload()} />
          </>
        )}
      </Loading>
    </Page>
  );
}
