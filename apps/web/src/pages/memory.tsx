// Memory: the server's lessons, each one line of how this server wants its agents to work, given to
// the next run of its scope after the prompt. Written, retired and restored by a person. The limits
// (how many, how long, no character's name) are the service's: a lesson is advice, and changes
// nothing the service allows.
import { useState } from "react";
import { toast } from "sonner";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Lesson, type LessonList } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { LESSON_LIMITS, SCOPES, scopeLine } from "@/lib/lessons";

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

export function MemoryPage() {
  const list = useLoad(() => api.lessons(), []);
  const [text, setText] = useState("");
  const [scope, setScope] = useState<string>("all");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      await api.addLesson({ text: text.trim(), scope });
      toast.success("Kept: the next run of its scope gets it");
      setText("");
      list.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Page
      title="Memory"
      hint="What this server has learned about how its agents should work, one line each. The next run of a lesson's scope is given it after its prompt, under “What this server has learned”. A lesson is advice: what an agent may do is held by the service, whatever a lesson says. A fact about the world belongs in the canon."
    >
      <Loading of={list}>
        {(d: LessonList) => (
          <>
            <Section title="Write a lesson">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">One behaviour, one line</CardTitle>
                  <CardDescription>
                    Up to {LESSON_LIMITS.text} characters. {LESSON_LIMITS.all} lessons at most for every job, {LESSON_LIMITS.scope} for one job. A lesson that names a character this server knows is refused: say &quot;a player&quot;. Retire one to make room; nothing is deleted.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={scope} onValueChange={setScope} disabled={!d.actions}>
                      <SelectTrigger className="w-56" aria-label="Who it is for">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SCOPES.map(([s, label]) => (
                          <SelectItem key={s} value={s}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input className="min-w-0 flex-1" aria-label="The lesson" placeholder="Players here are new: say where the shuttleport is." maxLength={LESSON_LIMITS.text} value={text} disabled={!d.actions} onChange={(e) => setText(e.target.value)} />
                    <Button disabled={busy || !d.actions || !text.trim()} onClick={() => void add()}>
                      Keep it
                    </Button>
                  </div>
                  {!d.actions ? <p className="text-sm text-muted-foreground">This server does not let the web application change its memory (SWG_MCP_WEB_ACTIONS): it can be read here.</p> : null}
                </CardContent>
              </Card>
            </Section>
            {SCOPES.map(([s, label]) => {
              const mine = d.lessons.filter((l) => l.scope === s);
              const active = mine.filter((l) => l.state === "active");
              return (
                <Section key={s} title={label}>
                  <p className="text-sm text-muted-foreground">{scopeLine(s, active.length)}</p>
                  {mine.length ? (
                    <div className="flex flex-col divide-y rounded-lg border">
                      {[...active, ...mine.filter((l) => l.state === "retired")].map((l) => (
                        <LessonRow key={l.n} l={l} actions={d.actions} onChanged={() => list.reload()} />
                      ))}
                    </div>
                  ) : (
                    <Empty>No lesson yet.</Empty>
                  )}
                  {mine.some((l) => l.state === "retired") ? <Badge variant="outline">retired lessons are kept, struck through, and can be restored</Badge> : null}
                </Section>
              );
            })}
          </>
        )}
      </Loading>
    </Page>
  );
}
