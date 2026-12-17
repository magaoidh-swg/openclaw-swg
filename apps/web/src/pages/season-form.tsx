// "Write a season" in the Studio (issue #191, slice 7): a theme, the months and how many arcs. The
// arc job drafts them, linked one after the other; a person approves and arms them afterwards.
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SEASON_ARCS, seasonMessage, seasonProblem } from "@/lib/season";

const nextMonth = (): string => {
  const d = new Date();
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, "0")}`;
};

export function SeasonForm({ onSend, disabled }: { onSend: (text: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState("");
  const [from, setFrom] = useState(nextMonth);
  const [to, setTo] = useState(nextMonth);
  const [arcs, setArcs] = useState(3);
  if (!open) {
    return (
      <div className="px-3 pt-2">
        <Button size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
          Write a season
        </Button>
      </div>
    );
  }
  const send = () => {
    const season = { theme, from, to, arcs };
    const problem = seasonProblem(season);
    if (problem) {
      toast.error(problem);
      return;
    }
    onSend(seasonMessage(season));
    setOpen(false);
    setTheme("");
  };
  return (
    <div className="mx-3 mt-2 flex flex-col gap-2 rounded-lg border p-3 text-sm" role="group" aria-label="Write a season">
      <p className="text-muted-foreground">
        Linked arcs over a few months, drafted by the arc job from one theme. Each is a draft on the Canon page: you approve them, and arm the first with its chain on the Roadmap page.
      </p>
      <label className="flex flex-col gap-1">
        What the season is about
        <Input value={theme} maxLength={300} placeholder="The smugglers of Tatooine are squeezed by the Empire" onChange={(e) => setTheme(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1">
          First month
          <Input type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          Last month
          <Input type="month" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          Arcs
          <Input type="number" min={SEASON_ARCS.min} max={SEASON_ARCS.max} value={arcs} onChange={(e) => setArcs(Number(e.target.value))} className="w-20" />
        </label>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={send}>
          Draft the season
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Not now
        </Button>
      </div>
    </div>
  );
}
