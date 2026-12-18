// "Describe what you want": the Writer fills in the form a person has open (#433). The box is a small chat with
// the Studio in which the Writer holds one tool more, set_fields, which runs here in the page on the form's own
// state. It saves nothing and approves nothing: the person reads the form, edits it and saves it. The rules of a
// value the Writer sets are in lib/form-tools.ts; how the turn spans two requests is in the gm-studio skill.
import { useEffect, useMemo, useRef, useState } from "react";
import { AssistantRuntimeProvider, useAuiState } from "@assistant-ui/react";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { studio } from "@/lib/api";
import { FORM_STEPS, problemWords, SET_FIELDS } from "@/lib/form-tools";
import { useHas } from "@/lib/server";

/** What the form answers when the Writer sets values in it. */
export interface FormToolAnswer {
  /** For the Writer: the form read back. */
  answer: string;
  /** For the person: what was set, in words. */
  line: string;
}

export interface DescribeBoxProps {
  /** The kind of entry the form holds. */
  kind: string;
  /** The form's fields the Writer is shown, as they are now. */
  fields: () => Record<string, string>;
  /** Sets values in the form. Rejects with the reason, as the person reads it, when they are refused. */
  apply: (args: unknown) => Promise<FormToolAnswer>;
  /** A new ask begins: what the last one set can no longer be taken back. */
  onAsk: () => void;
  /** Takes back what the Writer set since the last ask. Undefined: nothing to take back. */
  undo?: () => void;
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

interface Line {
  text: string;
  refused: boolean;
}

function Box(props: DescribeBoxProps) {
  const { onAsk, undo } = props;
  const [lines, setLines] = useState<Line[]>([]);
  const [problem, setProblem] = useState("");
  // Read when a request is sent, so that typing in the form does not start the thread again.
  const now = useRef(props);
  now.current = props;
  // The Studio's conversation this box talks in: made with the first ask.
  const conversation = useRef("");
  const body = useMemo(
    () => ({
      job: "chat",
      get conversation() {
        return conversation.current;
      },
      get form() {
        return { kind: now.current.kind, fields: now.current.fields() };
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
        getModelContext: () => ({
          tools: {
            [SET_FIELDS.name]: {
              type: "frontend",
              description: SET_FIELDS.description,
              parameters: SET_FIELDS.parameters,
              execute: async (args: unknown) => {
                try {
                  const done = await now.current.apply(args);
                  setLines((all) => [...all, { text: done.line, refused: false }]);
                  return done.answer;
                } catch (e) {
                  const refusal = e instanceof FormToolRefusal ? e : new FormToolRefusal(String(e), String(e));
                  setLines((all) => [...all, { text: refusal.line, refused: true }]);
                  // thrown: the Writer reads it as the tool's error, and sets the value again
                  throw new Error(refusal.answer);
                }
              },
            },
          },
        }),
      }),
    [runtime],
  );
  async function ask(text: string) {
    setProblem("");
    setLines([]);
    onAsk();
    if (!conversation.current) conversation.current = (await studio.create("Filling in a lore entry")).id;
    runtime.thread.append({ role: "user", content: [{ type: "text", text }] });
  }
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Asking lines={lines} problem={problem} onProblem={setProblem} ask={ask} stop={() => runtime.thread.cancelRun()} undo={undo} />
    </AssistantRuntimeProvider>
  );
}

/** A refusal of the form, said twice: to the Writer, and to the person. */
export class FormToolRefusal extends Error {
  readonly answer: string;
  readonly line: string;
  constructor(answer: string, line: string) {
    super(answer);
    this.answer = answer;
    this.line = line;
  }
}

function Asking({ lines, problem, onProblem, ask, stop, undo }: { lines: Line[]; problem: string; onProblem: (problem: string) => void; ask: (text: string) => Promise<void>; stop: () => void; undo?: () => void }) {
  const [text, setText] = useState("");
  const [starting, setStarting] = useState(false);
  const running = useAuiState((s) => s.thread.isRunning);
  // the Writer's last words of this ask: what it set, and what it could not
  const said = useAuiState((s) => {
    const last = s.thread.messages.at(-1);
    if (!last || last.role !== "assistant") return "";
    return last.content.map((part) => (part.type === "text" ? part.text : "")).join("").trim();
  });
  const busy = starting || running;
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
  return (
    <section aria-label="Describe what you want" className="flex flex-col gap-2 rounded-lg border border-dashed p-3">
      <Label htmlFor="describe">Describe what you want</Label>
      <Textarea id="describe" rows={2} maxLength={2000} placeholder="What the entry is about, in a sentence or two. For example: a spice shortage on Tatooine, smugglers profit, the Hutts are nervous." value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      <p className="text-xs text-muted-foreground">The Writer fills in the title, the summary and the text below. It saves nothing: read what it wrote, change it, then save it yourself.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => void send()} disabled={busy || !text.trim()}>
          {busy ? "The Writer is working…" : "Fill in the form"}
        </Button>
        {running ? (
          <Button type="button" variant="ghost" size="sm" onClick={stop}>
            Stop
          </Button>
        ) : null}
        {undo && !busy ? (
          <Button type="button" variant="outline" size="sm" onClick={undo}>
            Undo what the Writer set
          </Button>
        ) : null}
      </div>
      <div aria-live="polite" className="flex flex-col gap-1 text-xs">
        {lines.map((line, i) => (
          <p key={i} className={line.refused ? "text-destructive" : "text-muted-foreground"}>
            {line.text}
          </p>
        ))}
        {said && !running ? <p>The Writer: {said}</p> : null}
        {problem ? (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        ) : null}
      </div>
    </section>
  );
}
