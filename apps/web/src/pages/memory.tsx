// A list of lessons, each one line of how this server wants its agents to work, given to
// the next run of its scope after the prompt. Written, retired and restored by a person. The limits
// (how many, how long, no character's name) are the service's: a lesson is advice, and changes
// nothing the service allows.
import { useState } from "react";
import { toast } from "sonner";
import { Empty } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, type Lesson } from "@/lib/api";
import { ago, when } from "@/lib/format";

function LessonRow({ l, actions, onChanged }: { l: Lesson; actions: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      await api.lessonAction(l.n, l.state === "active" ? "retire" : "restore");
      toast.success(l.state === "active" ? "Retired: the next run no longer gets it" : "Restored: the next run gets it again");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
      <span className={l.state === "retired" ? "text-muted-foreground line-through" : ""}>{l.text}</span>
      <span className="text-xs text-muted-foreground">
        no. {l.n} · {l.source === "person" ? `written by ${l.by}` : `from proposal ${l.proposal ?? ""}, approved by ${l.by}`}, {when(l.created)} ({ago(l.created)}) · given to {l.given} run{l.given === 1 ? "" : "s"}
        {l.feedback.length ? ` · rests on feedback ${l.feedback.join(", ")}` : ""}
        {l.retiredBy ? ` · retired by ${l.retiredBy}` : ""}
      </span>
      <span className="ml-auto">
        <Button size="sm" variant="outline" disabled={busy || !actions} onClick={() => void flip()}>
          {l.state === "active" ? "Retire" : "Restore"}
        </Button>
      </span>
    </div>
  );
}

/** The lessons of one scope, or of one name with its tools, active first. */
export function LessonList({ lessons, actions, onChanged, toolOfLesson }: { lessons: Lesson[]; actions: boolean; onChanged: () => void; toolOfLesson?: (l: Lesson) => string | undefined }) {
  const active = lessons.filter((l) => l.state === "active");
  return (
    <>
      {lessons.length ? (
        <div className="flex flex-col divide-y rounded-lg border">
          {[...active, ...lessons.filter((l) => l.state === "retired")].map((l) => (
            <div key={l.n} className="flex flex-wrap items-center gap-2">
              {toolOfLesson?.(l) ? (
                <Badge variant="outline" className="ml-3">
                  {toolOfLesson(l)}
                </Badge>
              ) : null}
              <div className="min-w-0 flex-1">
                <LessonRow l={l} actions={actions} onChanged={onChanged} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Empty>No lesson yet.</Empty>
      )}
      {lessons.some((l) => l.state === "retired") ? <Badge variant="outline">retired lessons are kept, struck through, and can be restored</Badge> : null}
    </>
  );
}
