// A person's feedback on finished work: good, not good, or (on a call that ran without asking)
// should have asked, with a sentence. One per person and subject: saving again replaces it. The
// service keeps a copy of what it is about. "Should have asked" pauses that mode's autonomy.
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, type Feedback, type FeedbackKind, type FeedbackVerdict } from "@/lib/api";
import { VERDICT_WORDS } from "@/lib/feedback";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { cn } from "@/lib/utils";

export function FeedbackBox({ kind, subject, unasked = false, asked, answered, className }: { kind: FeedbackKind; subject: string; unasked?: boolean; asked?: string; answered?: string; className?: string }) {
  const mine = useLoad(() => api.feedback({ kind, subject, state: "all" }), [kind, subject]);
  const had = mine.data?.find((f) => f.by === "operator");
  const [verdict, setVerdict] = useState<FeedbackVerdict>();
  const [text, setText] = useState<string>();
  const [busy, setBusy] = useState(false);
  const chosen = verdict ?? had?.verdict;
  const words = text ?? had?.text ?? "";
  const save = async (v: FeedbackVerdict) => {
    setBusy(true);
    try {
      const r = await api.sendFeedback({ kind, subject, verdict: v, text: words.trim(), ...(asked !== undefined ? { asked, answered } : {}) });
      toast.success(r.paused ? `Kept. The ${r.paused} mode is paused: it asks you again for everything risky until you resume it (Modes or Now page).` : "Kept, with a copy of what it is about. It is on the Feedback page.");
      setVerdict(undefined);
      setText(undefined);
      mine.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const choices: FeedbackVerdict[] = unasked ? ["good", "not_good", "should_have_asked"] : ["good", "not_good"];
  return (
    <div className={cn("flex flex-col gap-2 text-sm", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">Your feedback:</span>
        {choices.map((v) => (
          <Button key={v} size="sm" variant={chosen === v ? "default" : "outline"} disabled={busy} onClick={() => (v === "good" ? void save(v) : setVerdict(v))}>
            {VERDICT_WORDS[v]}
          </Button>
        ))}
        {had ? (
          <span className="text-xs text-muted-foreground">
            You said {VERDICT_WORDS[had.verdict].toLowerCase()} on {when(had.updated)}
            {had.state !== "open" ? ` (${had.state})` : ""}.{" "}
            <Link className="underline underline-offset-4" to="/feedback?state=all">
              Feedback page
            </Link>
          </span>
        ) : null}
      </div>
      {verdict && verdict !== "good" ? (
        <div className="flex flex-col gap-2">
          <Textarea rows={2} maxLength={1000} aria-label="What was not good" placeholder={verdict === "should_have_asked" ? "What it should have asked you about, in a sentence or two" : "What was not good, in a sentence or two"} value={words} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy || !words.trim()} onClick={() => void save(verdict)}>
              Keep it
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setVerdict(undefined)}>
              Cancel
            </Button>
            {verdict === "should_have_asked" ? <span className="text-xs text-muted-foreground">This pauses what the mode may do alone, until a person resumes it.</span> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** One row of the Feedback page's list, as a person reads it. */
export type { Feedback };
