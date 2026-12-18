// "Describe what you want": the Writer fills in the form a person has open (#433). The box is a small chat with
// the Studio in which the Writer holds the form's tools, which run here in the page on the form's own state. It
// saves nothing and approves nothing: the person reads the form, edits it and saves it. What a tool does to a
// value is lib/form-tools.ts; what the form remembers of it is lib/form-state.ts; how the turn spans two requests
// is in the gm-studio skill. The Writer's thinking is shown as the Studio page's chat shows it (components/reasoning.tsx):
// one folded line, closed until it is clicked, as the model streams it and never stored (#470).
// A form can also ask through the box for one thing with tools and a model job of its own (`Writer.ask`): a
// suggestion for one field is asked that way (lib/suggest.ts), in the same conversation.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AssistantRuntimeProvider, TextMessagePartProvider, useAuiState } from "@assistant-ui/react";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { MarkdownText } from "@/components/markdown-text";
import { ReasoningContent, ReasoningRoot, ReasoningText, ReasoningTrigger } from "@/components/reasoning";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { studio } from "@/lib/api";
import { askIn, type FormAsk } from "@/lib/form-ask";
import { canUndo, type Step } from "@/lib/form-state";
import { FORM_STEPS, problemWords, type FormTool } from "@/lib/form-tools";
import { inOrder } from "@/lib/in-order";
import { useHas } from "@/lib/server";
import { lastWords } from "@/lib/writer-said";

/** What the Studio is told of the form a turn comes from. */
export interface FormShown {
  /** The kind of entry the form holds: a kind of lore entry, or `news` for a headline. */
  kind: string;
  /** The entry's id, when the form changes one that is saved. */
  entry?: string;
  /** The form's fields, as they are now. */
  fields: Record<string, string>;
}

/** A request with a job and tools of its own, in place of the form's: a suggestion for one field. */
export interface OwnTurn {
  job: "suggest";
  tools: readonly FormTool[];
}

/** The Writer as the form can ask it, where the box is there. */
export interface Writer {
  /** Asks in the box's conversation. `own`: with these tools and this job; without it, as the box itself asks. */
  ask: (text: string, own?: OwnTurn) => void;
}

export interface DescribeBoxProps {
  /** The form as it is when a request is sent. */
  form: () => FormShown;
  /** The model job the turn runs as (Settings): a story's and an arc's have their own. */
  job: "chat" | "story" | "arc";
  /** The form tools the Writer holds on this form. */
  tools: readonly FormTool[];
  /** Runs one on the form: answers what the Writer reads. Rejects with what the Writer reads when it is refused. */
  run: (tool: string, args: unknown) => Promise<string>;
  /** What the Writer did in the newest request, oldest first: a line each. */
  steps: readonly Step[];
  /** A new request begins. */
  onAsk: () => void;
  /** Takes one of the Writer's changes back. */
  onUndo: (id: number) => void;
  /** Takes back everything of the newest request. */
  onUndoAll: () => void;
  /** An example of what to type, as the field's placeholder. */
  placeholder: string;
  /** What the person does with the form after: "save it yourself", "publish it yourself". */
  after: string;
  /** The name of the Studio's conversation the box talks in. */
  title: string;
  /** The Writer can be asked from the form (the box is there and the Studio answers), or no longer. */
  onWriter?: (writer: Writer | undefined) => void;
  /** The Writer started or stopped working. */
  onBusy?: (busy: boolean) => void;
}

/** The box, on a server that has the Studio and where it answers. Otherwise nothing. */
export function DescribeBox(props: DescribeBoxProps) {
  const has = useHas()("studio");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!has) return;
    let current = true;
    // asked once: a Studio that is down or has no agent shows no box, and the form works without it
    studio.info().then(
      (info) => current && setReady(info.ready),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [has]);
  return has && ready ? <Box {...props} /> : null;
}

function Box(props: DescribeBoxProps) {
  const [problem, setProblem] = useState("");
  // Read when a request is sent, so that typing in the form does not start the thread again.
  const now = useRef(props);
  now.current = props;
  // The Studio's conversation this box talks in: made with the first ask, and not listed on the Studio page
  // because every ask in it comes with a form; a new one when the last ask is long ago (lib/form-ask.ts).
  const conversation = useRef<FormAsk | undefined>(undefined);
  // The request being answered has a job and tools of its own (a suggestion), until the next ask.
  const own = useRef<OwnTurn | undefined>(undefined);
  const line = useRef(inOrder());
  const body = useMemo(
    () => ({
      get job() {
        return own.current?.job ?? now.current.job;
      },
      get conversation() {
        return conversation.current?.id ?? "";
      },
      get form() {
        return now.current.form();
      },
    }),
    [],
  );
  const runtime = useDataStreamRuntime({
    api: "/studio/chat",
    protocol: "data-stream",
    credentials: "same-origin",
    body,
    // each form tool call ends a request and begins another (the page ran the tool): 2 by default
    maxSteps: FORM_STEPS,
    onError: (e) => setProblem(problemWords(e)),
  });
  useEffect(
    () =>
      runtime.registerModelContextProvider({
        // read at each request: the tools follow the form's kind and the lists this server gave
        getModelContext: () => ({
          tools: Object.fromEntries(
            (own.current?.tools ?? now.current.tools).map((tool) => [
              tool.name,
              {
                type: "frontend" as const,
                description: tool.description,
                parameters: tool.parameters,
                // a refusal is thrown: the Writer reads it as the tool's error, and sets the value again
                // one after another, so that each answer reads the form back with what the calls before it set (#501)
                execute: (args: unknown) => line.current(() => now.current.run(tool.name, args)),
              },
            ]),
          ),
        }),
      }),
    [runtime],
  );
  const ask = useCallback(
    async (text: string, turn?: OwnTurn) => {
      setProblem("");
      own.current = turn;
      now.current.onAsk();
      const at = Date.now();
      conversation.current = { id: askIn(conversation.current, at) ?? (await studio.create(now.current.title)).id, at };
      runtime.thread.append({ role: "user", content: [{ type: "text", text }] });
    },
    [runtime],
  );
  // the form may ask too, while the box is there
  useEffect(() => {
    const report = now.current.onWriter;
    report?.({
      ask: (text, turn) => {
        ask(text, turn).catch((e: unknown) => {
          setProblem(problemWords(e));
          now.current.onBusy?.(false);
        });
      },
    });
    return () => report?.(undefined);
  }, [ask]);
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Asking {...props} problem={problem} onProblem={setProblem} ask={ask} stop={() => runtime.thread.cancelRun()} />
    </AssistantRuntimeProvider>
  );
}

function Asking({ steps, placeholder, after, onUndo, onUndoAll, onBusy, problem, onProblem, ask, stop }: DescribeBoxProps & { problem: string; onProblem: (problem: string) => void; ask: (text: string) => Promise<void>; stop: () => void }) {
  const [text, setText] = useState("");
  const [starting, setStarting] = useState(false);
  const running = useAuiState((s) => s.thread.isRunning);
  // the Writer's last words of this ask: what it set, and what it could not (lib/writer-said.ts)
  const said = useAuiState((s) => {
    const last = s.thread.messages.at(-1);
    if (!last || last.role !== "assistant") return "";
    return lastWords(last.content);
  });
  // the Writer's thinking in this ask, where its model streams any: every piece so far, and whether more is coming
  const thought = useAuiState((s) => {
    const last = s.thread.messages.at(-1);
    if (!last || last.role !== "assistant") return "";
    return last.content
      .map((part) => (part.type === "reasoning" ? part.text.trim() : ""))
      .filter(Boolean)
      .join("\n\n");
  });
  const thinking = useAuiState((s) => s.thread.isRunning && s.thread.messages.at(-1)?.content.at(-1)?.type === "reasoning");
  const busy = starting || running;
  useEffect(() => onBusy?.(busy), [busy, onBusy]);
  async function send() {
    const wanted = text.trim();
    if (!wanted || busy) return;
    setStarting(true);
    try {
      await ask(wanted);
      setText("");
    } catch (e) {
      onProblem(problemWords(e));
    } finally {
      setStarting(false);
    }
  }
  const open = steps.filter(canUndo);
  return (
    <section aria-label="Describe what you want" className="flex flex-col gap-2 rounded-lg border border-dashed p-3">
      <Label htmlFor="describe">Describe what you want</Label>
      <Textarea id="describe" rows={2} maxLength={2000} placeholder={placeholder} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      <p className="text-xs text-muted-foreground">The Writer fills in the form below. It saves nothing: read what it wrote, change it, then {after}.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => void send()} disabled={busy || !text.trim()}>
          {busy ? "The Writer is working…" : "Fill in the form"}
        </Button>
        {running ? (
          <Button type="button" variant="ghost" size="sm" onClick={stop}>
            Stop
          </Button>
        ) : null}
        {open.length > 1 && !busy ? (
          <Button type="button" variant="outline" size="sm" onClick={onUndoAll}>
            Undo all
          </Button>
        ) : null}
      </div>
      {thought ? (
        <ReasoningRoot variant="ghost" className="mb-0">
          <ReasoningTrigger active={thinking} className="py-0.5 text-xs" />
          <ReasoningContent aria-busy={thinking}>
            <ReasoningText className="text-xs whitespace-pre-wrap">{thought}</ReasoningText>
          </ReasoningContent>
        </ReasoningRoot>
      ) : null}
      <div aria-live="polite" className="flex flex-col gap-1 text-xs">
        {steps.length ? (
          <ul aria-label="What the Writer did" className="flex flex-col gap-1">
            {steps.map((step) => (
              <li key={step.id} className="flex flex-wrap items-center gap-2">
                <span className={step.refused ? "text-destructive" : step.undone ? "text-muted-foreground line-through" : "text-muted-foreground"}>{step.line}</span>
                {step.undone ? <span className="text-muted-foreground">Taken back.</span> : null}
                {step.stale && !step.undone ? <span className="text-muted-foreground">Its row has moved since: change it by hand.</span> : null}
                {canUndo(step) && !busy ? (
                  <Button type="button" variant="outline" size="xs" aria-label={`Undo: ${step.line}`} onClick={() => onUndo(step.id)}>
                    Undo
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {said && !running ? (
          // drawn as the Studio's chat draws a reply: the Writer answers in Markdown (#478)
          <div aria-label="What the Writer said" className="flex flex-col gap-0.5 [&_.aui-md-ol]:my-1 [&_.aui-md-p]:my-1 [&_.aui-md-ul]:my-1">
            <p className="font-medium">The Writer:</p>
            <TextMessagePartProvider text={said}>
              <MarkdownText />
            </TextMessagePartProvider>
          </div>
        ) : null}
        {problem ? (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        ) : null}
      </div>
    </section>
  );
}
