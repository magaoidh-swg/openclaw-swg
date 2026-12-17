// Feedback: what people said about finished work (tickets, stories, calls, the Studio's replies),
// each with the copy of what it was about. Open feedback is what a review reads; a person dismisses
// what needs no more thought, reopens it, or deletes it.
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Code, Empty, Expand, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, type Feedback } from "@/lib/api";
import { subjectLink, subjectWords, VERDICT_WORDS } from "@/lib/feedback";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { useHas } from "@/lib/server";
import { roleWord } from "@/lib/team";
import type { Feature } from "@/lib/features";
import { ReviewPart } from "./review-part";

/** What feedback can be given on, on this server: a ticket, a story and the Studio only where they exist. */
const feedbackOn = (there: (f: Feature) => boolean): string =>
  [there("tickets") ? "a ticket" : "", there("stories") ? "a story" : "", "a call an agent made", there("studio") ? "a reply of the Studio" : "", "an answer an agent gave in game"].filter(Boolean).join(", ");

const STATES = [
  ["open", "Open"],
  ["used", "Used"],
  ["dismissed", "Dismissed"],
  ["all", "All"],
] as const;

export function FeedbackPage() {
  const there = useHas();
  const [params, setParams] = useSearchParams();
  const state = params.get("state") ?? "open";
  const list = useLoad(() => api.feedback({ state }), [state]);
  const act = async (f: Feedback, what: "dismiss" | "reopen" | "delete", done: string) => {
    try {
      await api.feedbackAction(f.n, what);
      toast.success(done);
      list.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Page
      title="Feedback"
      hint={`What you and your team said about finished work: ${feedbackOn(there)}. Each keeps a copy of what it was about, so it outlives the record itself. Give feedback on the page of the thing itself${there("studio") ? "; Review feedback turns it into drafts for you to approve" : ""}.`}
      actions={
        <div className="flex flex-wrap gap-1">
          {STATES.map(([s, label]) => (
            <Button key={s} size="sm" variant={state === s ? "default" : "outline"} onClick={() => setParams(s === "open" ? {} : { state: s })}>
              {label}
            </Button>
          ))}
        </div>
      }
    >
      <ReviewPart onDecided={() => list.reload()} />
      <Section title={STATES.find(([s]) => s === state)?.[1] ?? "Open"}>
        <Loading of={list}>
          {(rows: Feedback[]) =>
            rows.length ? (
              <div className="flex flex-col gap-3">
                {rows.map((f) => {
                  const to = subjectLink(f.kind, f.subject);
                  return (
                    <div key={f.n} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={f.verdict === "good" ? "secondary" : f.verdict === "should_have_asked" ? "destructive" : "default"}>{VERDICT_WORDS[f.verdict] ?? f.verdict}</Badge>
                        <span className="font-medium">
                          on{" "}
                          {to ? (
                            <Link className="underline-offset-4 hover:underline" to={to}>
                              {subjectWords(f.kind, f.subject)}
                            </Link>
                          ) : (
                            subjectWords(f.kind, f.subject)
                          )}
                        </span>
                        {f.mode ? <Badge variant="outline">{f.name ? `${f.name}, ${roleWord(f.mode)}` : roleWord(f.mode)}</Badge> : null}
                        {f.state !== "open" ? <Badge variant="outline">{f.state}</Badge> : null}
                        <span className="text-muted-foreground" title={f.updated}>
                          {f.by}, {when(f.updated)} ({ago(f.updated)}) · no. {f.n}
                        </span>
                      </div>
                      {f.text ? <p className="whitespace-pre-wrap">{f.text}</p> : null}
                      <Expand summary="What it was about, as it stood then">
                        <Code>{f.context}</Code>
                      </Expand>
                      <div className="flex flex-wrap gap-2">
                        {f.state === "dismissed" ? (
                          <Button size="sm" variant="outline" onClick={() => void act(f, "reopen", "Open again")}>
                            Reopen
                          </Button>
                        ) : f.state === "open" ? (
                          <Button size="sm" variant="outline" onClick={() => void act(f, "dismiss", "Dismissed: a review leaves it out")}>
                            Dismiss
                          </Button>
                        ) : null}
                        <Button size="sm" variant="ghost" onClick={() => void act(f, "delete", "Deleted")}>
                          Delete
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty>{state === "open" ? "No open feedback. Say what you think of a ticket, a story, a call or a Studio reply on its own page." : "Nothing here."}</Empty>
            )
          }
        </Loading>
      </Section>
    </Page>
  );
}
