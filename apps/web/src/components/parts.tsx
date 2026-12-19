// A story's or an arc's parts as a list that folds (#590): each part folds to one line that says what plays out,
// and opens again with its button. The list has Collapse all and Expand all. Used by the story form (the lists
// drawn from a schema), the story's outline, the arc form's phases and the arc page's phases. Which parts are
// open is lib/parts-state.ts; the words and rules are lib/parts.ts.
import { ChevronRightIcon } from "lucide-react";
import { useContext, useId, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { marksWords, NO_MARKS, PART_WORDS, refusedIn, type PartLine, type PartMarks, type PartsTold } from "@/lib/parts";
import { PartsToldContext, PartWhereContext, type Parts } from "@/lib/parts-state";
import { cn } from "@/lib/utils";

/** Around a form: what it tells its folding lists to open (a refused save, a problem, a change of the Writer's). */
export function PartsTelling({ told, children }: { told: PartsTold; children: ReactNode }) {
  return <PartsToldContext.Provider value={told}>{children}</PartsToldContext.Provider>;
}

/** Collapse all and Expand all for a list, with how many of its parts are folded. Nothing for a list of one part. */
export function PartsBar({ parts, label, className }: { parts: Parts; label: string; className?: string }) {
  if (parts.count < 2) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-2 text-xs text-muted-foreground", className)} role="group" aria-label={`${label}: fold or open`}>
      <Button type="button" variant="outline" size="xs" disabled={parts.shut === parts.count} onClick={parts.closeAll}>
        {PART_WORDS.collapseAll}
      </Button>
      <Button type="button" variant="outline" size="xs" disabled={parts.shut === 0} onClick={parts.openAll}>
        {PART_WORDS.expandAll}
      </Button>
      {parts.shut ? <span>{PART_WORDS.folded(parts.shut, parts.count)}</span> : null}
    </div>
  );
}

/** The marks on a part's line: what the last save was refused for, what is wrong inside it and what is still to fill in, counted. */
function Marks({ marks }: { marks: PartMarks }) {
  return (
    <>
      {marks.refused ? (
        <Badge variant="destructive" data-part-mark="refused">
          {PART_WORDS.refused(marks.refused)}
        </Badge>
      ) : null}
      {marks.wrong ? (
        <Badge variant="destructive" data-part-mark="wrong">
          {PART_WORDS.wrong(marks.wrong)}
        </Badge>
      ) : null}
      {marks.empty ? (
        <Badge variant="outline" className="border-amber-500/60 text-amber-700 dark:text-amber-400" data-part-mark="empty">
          {PART_WORDS.empty(marks.empty)}
        </Badge>
      ) : null}
    </>
  );
}

/**
 * One part of a folding list. Its line is a real button (`aria-expanded`) with the part's number, kind and title;
 * folded, it says the facts of what plays out, and the marks of what is wrong inside it either way. What it holds
 * stays drawn while folded (only hidden), so its own lists and fields keep their state. `actions` (Up, Down,
 * Remove) sit beside the button, never inside it.
 */
export function Part({
  parts,
  i,
  name,
  line,
  marks = NO_MARKS,
  badge,
  extra,
  actions,
  className,
  tone,
  children,
}: {
  parts: Parts;
  i: number;
  /** What the part is called, for its number and a screen reader: "Step", "Phase". */
  name: string;
  line: PartLine;
  marks?: PartMarks;
  /** Drawn in place of the number's badge ("1" for a phase), when the list has its own. */
  badge?: ReactNode;
  /** More on the line, after the title: a state ("now", "over"), the mark of the Writer. */
  extra?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** "now": the part that runs; "past": one that is over. */
  tone?: "now" | "past";
  children: ReactNode;
}) {
  const id = useId();
  const open = parts.isOpen(i);
  const where = parts.where(i);
  // what the last save or the Writer's call was refused for, inside this part (#590)
  const told = useContext(PartsToldContext);
  const all: PartMarks = { ...marks, refused: refusedIn(told, where) };
  const marked = marksWords(all);
  const what = `${name.toLowerCase()} ${i + 1}${line.title ? `: ${line.title}` : ""}${marked ? `, ${marked}` : ""}`;
  return (
    <div data-part={where} className={cn("scroll-mt-4 rounded-md border", tone === "now" && "border-primary bg-primary/5", tone === "past" && "opacity-60", className)}>
      <div className="flex items-start gap-1 p-1.5">
        <button
          type="button"
          data-part-button
          aria-expanded={open}
          aria-controls={id}
          aria-label={open ? PART_WORDS.close(what) : PART_WORDS.open(what)}
          className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-1.5 py-1 text-left outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
          onClick={() => parts.toggle(i)}
        >
          <ChevronRightIcon aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            {badge ?? (
              <Badge variant={tone === "now" ? "default" : "secondary"}>
                {name} {i + 1}
              </Badge>
            )}
            {line.kind ? <Badge variant="outline">{line.kind}</Badge> : null}
            <span className={cn("min-w-0 font-medium break-words", !line.title && "text-muted-foreground italic")}>{line.title || "(no title yet)"}</span>
            {extra}
            <Marks marks={all} />
            {!open && line.facts.length ? <span className="w-full min-w-0 text-sm text-muted-foreground">{line.facts.join(" · ")}</span> : null}
          </span>
        </button>
        {actions ? <div className="flex shrink-0 flex-wrap items-center">{actions}</div> : null}
      </div>
      <div id={id} hidden={!open} className="border-t p-3">
        <PartWhereContext.Provider value={where}>{children}</PartWhereContext.Provider>
      </div>
    </div>
  );
}
