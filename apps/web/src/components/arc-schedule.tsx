// The schedule of the arcs, as a person changes it: the Settings page's switch and how many arcs it
// runs at once, and the warning on the Now page while Stop everything holds it. Releasing the hold
// is the arc tool's `release`, run as the operator, so it goes through the same guard as an agent's.
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type ScheduleView } from "@/lib/api";
import { when } from "@/lib/format";
import { useLoad, type Loaded } from "@/lib/live";
import { act } from "@/pages/operate";

/** Release the schedule held by Stop everything: the arc tool's `release`, as the operator. */
async function release(done: () => void): Promise<void> {
  const r = await act("arc", { action: "release" }, "The schedule is released: what was due starts within a minute, late, or is missed");
  if (r && !r.isError) done();
}

/** The schedule's state on the Settings page: what is saved, what is typed into "Arcs at once", and its save. */
export interface ScheduleState {
  view: Loaded<ScheduleView>;
  many: string;
  setMany: (value: string) => void;
  busy: boolean;
  save: (change: { on?: boolean; atOnce?: number; bar?: boolean }, done: string) => Promise<void>;
}

/** The words a saved switch is said in. */
export const switchedWords = (on: boolean): string => (on ? "Arcs start and end by their schedules again" : "No arc starts, ends or is missed by its schedule until this is on again");

/** The schedule's state, held by the Settings page so that its one form (#481) holds the schedule with the jobs. `on`: the server has arcs. */
export function useSchedule(on: boolean): ScheduleState {
  const view = useLoad(() => (on ? api.schedule() : Promise.reject(new Error("This server has no arcs."))), [on]);
  const [many, setMany] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(change: { on?: boolean; atOnce?: number; bar?: boolean }, done: string) {
    setBusy(true);
    try {
      await api.saveSchedule(change);
      toast.success(done);
      setMany("");
      view.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  }
  return { view, many, setMany, busy, save };
}

/**
 * The Settings page's section: whether arcs start and end by their schedules, and how many at once. What the Writer
 * set and proposed in it comes from the page's form (`lines`): the switch is saved as it is changed, so it is only
 * proposed, and Use is the switch's own save.
 */
export function ScheduleSettings({ s, lines }: { s: ScheduleState; lines?: ReactNode }) {
  const { view, many, setMany, busy, save } = s;
  const v = view.data;
  if (!v) return view.error ? <p className="text-sm text-muted-foreground">The schedule's settings cannot be read: {view.error}</p> : null;
  const n = Number(many);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Arcs on the roadmap</CardTitle>
        <CardDescription>
          An arc a person put on the roadmap is started by this server when its schedule allows, ended at its end by date, and marked missed when its window closes first, without anyone at the page. Nothing starts until a person puts it there, on the arc&apos;s page.
          {` ${v.armed} arc${v.armed === 1 ? " is" : "s are"} on the roadmap, ${v.running} running or paused.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {v.held ? <HeldLine view={v} onReleased={() => view.reload()} /> : null}
        {lines}
        <label className="flex items-start gap-2">
          <input
            className="mt-1"
            type="checkbox"
            checked={v.on}
            disabled={busy || !v.actions}
            onChange={(e) => void save({ on: e.target.checked }, switchedWords(e.target.checked))}
          />
          <span>
            Arcs start and end by their schedules
            <span className="block text-muted-foreground">
              When it is switched off, arcs on the roadmap wait and none expires by its date; running arcs keep their phases. {v.onBy ? `Last changed by ${v.onBy}, ${when(v.onSince ?? "")}.` : "It is on unless someone switches it off here."}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input
            className="mt-1"
            type="checkbox"
            checked={v.bar}
            disabled={busy || !v.actions}
            onChange={(e) => void save({ bar: e.target.checked }, e.target.checked ? "A phase's last hour shows the game's countdown bar to the characters of its ledger who are online" : "No countdown bar is shown for a phase's end; any that is up is closed within a minute")}
          />
          <span>
            The countdown bar in a phase&apos;s last hour
            <span className="block text-muted-foreground">
              In the last hour of a phase that ends after its days, the characters of its ledger who are online see the game&apos;s countdown bar: the phase&apos;s title and the seconds left. A character who logs in during that hour sees it with the time already gone; it is closed when the phase ends sooner (by its count, its fact, an advance or a cancel) and when this service stops, and after a restart for a phase that ended while it was down. Not shown while the Game master&apos;s narrate is switched off in Rules. Nobody outside the phase&apos;s ledger sees it. Off unless someone switches it on here.
            </span>
          </span>
        </label>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="arcs-at-once">Arcs at once</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input id="arcs-at-once" className="w-24" type="number" min={1} max={20} placeholder={String(v.atOnce)} value={many} disabled={!v.actions} onChange={(e) => setMany(e.target.value)} />
            <Button size="sm" variant="outline" disabled={busy || !v.actions || !Number.isInteger(n) || n < 1 || n > 20 || n === v.atOnce} onClick={() => void save({ atOnce: n }, `The schedule runs at most ${n} arc${n === 1 ? "" : "s"} at once`)}>
              Save
            </Button>
            <span className="text-muted-foreground">
              Now {v.atOnce}. The schedule starts no arc while this many run (those started by hand count); a person may still start more by hand.
            </span>
          </div>
        </div>
        {!v.actions ? <p className="text-muted-foreground">This server does not let the web application change its settings (SWG_MCP_WEB_ACTIONS).</p> : null}
      </CardContent>
    </Card>
  );
}

/** The schedule held by Stop everything: since when, by whom, why, and Release. */
function HeldLine({ view, onReleased }: { view: ScheduleView; onReleased: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!view.held) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
      <span>
        <span className="font-medium">The schedule is held</span> since {when(view.held.since)}, by {view.held.by}: {view.held.why}. No arc on the{" "}
        <Link className="underline underline-offset-4" to="/arcs">
          roadmap
        </Link>{" "}
        starts, expires or is missed until a person releases it.
      </span>
      {view.actions ? (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await release(onReleased);
            setBusy(false);
          }}
        >
          Release
        </Button>
      ) : null}
    </div>
  );
}

/** The Now page's line: a warning while the schedule is held, a note while it is switched off. Nothing otherwise. */
export function ScheduleLine() {
  const view = useLoad(() => api.schedule(), []);
  const v = view.data;
  if (!v) return null;
  if (v.held) return <HeldLine view={v} onReleased={() => view.reload()} />;
  if (!v.on && v.armed > 0)
    return (
      <p className="text-sm text-muted-foreground">
        Arcs do not start or end by their schedules: switched off on the{" "}
        <Link className="underline underline-offset-4" to="/settings">
          Settings page
        </Link>
        . {v.armed} on the roadmap wait{v.armed === 1 ? "s" : ""}.
      </p>
    );
  return null;
}
