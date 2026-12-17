// The studio: a chat with the authoring agent, which drafts content for the canon. The model, its effort and
// thinking are chosen in the chat, for each conversation; Settings holds the keys and what a new one starts with.
import { AssistantRuntimeProvider, type ThreadMessageLike } from "@assistant-ui/react";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Thread } from "@/components/thread.aui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { studio, type Conversation, type StudioInfo, type StudioSettings } from "@/lib/api";
import { EFFORT_WORDS, MAKING, THINKING_WORDS, missing, starting, switchJob, switchProvider, usable, type ChatChoice, type Thinking } from "@/lib/chat-choice";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FeedbackBox } from "@/components/feedback";
import { SeasonForm } from "./season-form";

interface StoredPart {
  type: string;
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
  result?: string;
  isError?: boolean;
}

interface StoredMessage {
  n: number;
  role: "user" | "assistant";
  text: string;
  parts: StoredPart[];
  created: string;
}

/** A stored conversation as assistant-ui shows it: text, and each tool call with its result. */
function toThread(messages: StoredMessage[]): ThreadMessageLike[] {
  return messages.map((m): ThreadMessageLike => {
    if (m.role === "user") return { role: "user", id: String(m.n), content: m.text };
    const results = new Map(m.parts.filter((p) => p.type === "tool-result").map((p) => [p.id, p]));
    const calls = m.parts
      .filter((p) => p.type === "tool-call" && p.id && p.name)
      .map((p) => ({
        type: "tool-call" as const,
        toolCallId: p.id as string,
        toolName: p.name as string,
        args: (p.args ?? {}) as never,
        argsText: JSON.stringify(p.args ?? {}),
        result: results.get(p.id)?.result ?? "",
        isError: results.get(p.id)?.isError ?? false,
      }));
    return { role: "assistant", id: String(m.n), content: [...calls, { type: "text" as const, text: m.text }] };
  });
}

/** Feedback on the Studio's replies in this conversation, newest first: what was asked and answered is kept with it. */
function RepliesFeedback({ conversation, turns }: { conversation: string; turns: number }) {
  const [messages, setMessages] = useState<StoredMessage[]>([]);
  useEffect(() => {
    let current = true;
    fetch(`/studio/conversations/${conversation}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("gone"))))
      .then((d: { messages: StoredMessage[] }) => current && setMessages(d.messages))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [conversation, turns]);
  const replies = messages
    .map((m, i) => ({ m, asked: [...messages.slice(0, i)].reverse().find((x) => x.role === "user")?.text ?? "" }))
    .filter((r) => r.m.role === "assistant")
    .reverse()
    .slice(0, 5);
  if (!replies.length) return null;
  return (
    <details className="border-t px-3 py-2 text-sm">
      <summary className="cursor-pointer text-muted-foreground">Say what you think of a reply ({replies.length === 1 ? "the last one" : `the last ${replies.length}`})</summary>
      <div className="mt-2 flex max-h-72 flex-col gap-3 overflow-auto">
        {replies.map(({ m, asked }) => (
          <div key={m.n} className="flex flex-col gap-1 rounded-md border p-2">
            <p className="line-clamp-2 text-muted-foreground">{m.text || "(no words)"}</p>
            <FeedbackBox kind="studio_turn" subject={`${conversation}:${m.n}`} asked={asked} answered={m.text} />
          </div>
        ))}
      </div>
    </details>
  );
}

/** The model's list from its provider; a box to type an id in when the provider cannot list them. */
function ModelPicker({ provider, value, onChange }: { provider: string; value: string; onChange: (model: string) => void }) {
  const [models, setModels] = useState<string[]>();
  useEffect(() => {
    let current = true;
    setModels(undefined);
    studio.models(provider as never).then(
      (list) => current && setModels(list.models),
      () => current && setModels([]),
    );
    return () => {
      current = false;
    };
  }, [provider]);
  if (models === undefined) return <span className="text-xs text-muted-foreground">Listing its models…</span>;
  if (!models.length) return <Input className="h-8 w-56" aria-label="Model" placeholder="The model's id" value={value} onChange={(e) => onChange(e.target.value)} />;
  const list = value && !models.includes(value) ? [value, ...models] : models;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" className="max-w-64" aria-label="Model">
        <SelectValue placeholder="Choose a model" />
      </SelectTrigger>
      <SelectContent>
        {list.map((m) => (
          <SelectItem key={m} value={m}>
            {m}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** What the person is making, and the provider, model, effort and thinking of this conversation. */
function ChoiceBar({ choice, onChange, settings }: { choice: ChatChoice | undefined; onChange: (c: ChatChoice) => void; settings: StudioSettings | undefined }) {
  const providers = settings?.providers ?? [];
  const jobs = settings?.jobs ?? [];
  const job = choice?.job ?? "chat";
  const kind = providers.find((p) => p.id === choice?.provider);
  const offered = providers.filter((p) => usable(p) || p.id === choice?.provider);
  const problem = settings ? missing(choice, providers) : undefined;
  return (
    <div className="flex flex-col gap-1 border-b px-4 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">I am making</span>
        <div className="inline-flex overflow-hidden rounded-md border" role="radiogroup" aria-label="What you are making">
          {MAKING.map((m) => (
            <button
              key={m.job}
              role="radio"
              aria-checked={job === m.job}
              title={m.hint}
              className={cn("px-3 py-1", job === m.job ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
              onClick={() => choice && onChange(switchJob(choice, m.job, jobs, providers))}
            >
              {m.label}
            </button>
          ))}
        </div>
        {choice ? (
          <>
            <Select value={choice.provider} onValueChange={(v) => onChange(switchProvider(choice, v, providers))}>
              <SelectTrigger size="sm" aria-label="Provider">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {offered.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <ModelPicker provider={choice.provider} value={choice.model} onChange={(model) => onChange({ ...choice, model })} />
            {kind && kind.efforts.length > 1 ? (
              <Select value={choice.effort} onValueChange={(effort) => onChange({ ...choice, effort })}>
                <SelectTrigger size="sm" aria-label="Effort">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {kind.efforts.map((e) => (
                    <SelectItem key={e} value={e}>
                      {EFFORT_WORDS[e] ?? e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {kind?.thinking ? (
              <Select value={choice.thinking} onValueChange={(t) => onChange({ ...choice, thinking: t as Thinking })}>
                <SelectTrigger size="sm" aria-label="Thinking">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(THINKING_WORDS) as Thinking[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {THINKING_WORDS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </>
        ) : null}
      </div>
      <span className="text-xs text-muted-foreground">
        {problem ? <span className="text-destructive">{problem} </span> : null}
        {MAKING.find((m) => m.job === job)?.hint} Chosen for this conversation; new ones start from the models on the{" "}
        <Link className="underline" to="/settings">
          Settings
        </Link>{" "}
        page, where the keys are.
      </span>
    </div>
  );
}

function Chat({ conversation, initial, stored, onTurn, settings }: { conversation: string; initial: ThreadMessageLike[]; stored: unknown; onTurn: () => void; settings: StudioSettings | undefined }) {
  const [choice, setChoice] = useState<ChatChoice | undefined>(() => (settings ? starting(stored, settings.jobs, settings.providers) : undefined));
  useEffect(() => {
    if (settings && !choice) setChoice(starting(stored, settings.jobs, settings.providers));
  }, [settings, stored, choice]);
  // Read when a message is sent, so changing it does not start the thread again.
  const chosen = useRef<ChatChoice | undefined>(choice);
  chosen.current = choice;
  const body = useMemo(
    () => ({
      conversation,
      get job() {
        return chosen.current?.job ?? "chat";
      },
      // without a choice (the Settings could not be read) the Studio uses the job's model from Settings
      get choice() {
        return chosen.current && chosen.current.model.trim() ? { ...chosen.current, model: chosen.current.model.trim() } : undefined;
      },
    }),
    [conversation],
  );
  const runtime = useDataStreamRuntime({
    api: "/studio/chat",
    protocol: "data-stream",
    credentials: "same-origin",
    body,
    initialMessages: initial,
    onFinish: onTurn,
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  });
  // Write a season (issue #191, slice 7): the arc job is chosen for it, and the message is sent as the person's own.
  const season = (text: string) => {
    if (!choice || !settings) return;
    const arc = switchJob(choice, "arc", settings.jobs, settings.providers);
    chosen.current = arc;
    setChoice(arc);
    runtime.thread.append({ role: "user", content: [{ type: "text", text }] });
  };
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ChoiceBar choice={choice} onChange={setChoice} settings={settings} />
      <SeasonForm onSend={season} disabled={!choice || !settings} />
      <Thread />
    </AssistantRuntimeProvider>
  );
}

export function StudioPage() {
  const { conversation } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<StudioInfo>();
  const [problem, setProblem] = useState<string>();
  const [list, setList] = useState<Conversation[]>([]);
  const [initial, setInitial] = useState<{ id: string; messages: ThreadMessageLike[]; choice: unknown }>();
  // counted up when a turn ends, so the replies to give feedback on are read again
  const [turns, setTurns] = useState(0);

  const refresh = () => studio.conversations().then(setList, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
  const [settings, setSettings] = useState<StudioSettings>();
  useEffect(() => {
    studio.settings().then(setSettings, () => setSettings(undefined));
  }, []);

  useEffect(() => {
    studio.info().then(setInfo, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
    void refresh();
  }, []);

  useEffect(() => {
    if (!conversation) return;
    let current = true;
    fetch(`/studio/conversations/${conversation}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("That conversation no longer exists."))))
      .then((d: { conversation: Conversation; messages: StoredMessage[] }) => current && setInitial({ id: conversation, messages: toThread(d.messages), choice: d.conversation.choice }))
      .catch((e: unknown) => {
        toast.error(e instanceof Error ? e.message : String(e));
        navigate("/author", { replace: true });
      });
    return () => {
      current = false;
    };
  }, [conversation, navigate]);

  async function start() {
    try {
      const made = await studio.create("New conversation");
      await refresh();
      navigate(`/author/${made.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(id: string) {
    await studio.remove(id).catch(() => undefined);
    await refresh();
    if (id === conversation) navigate("/author");
  }

  const turnEnded = () => {
    void refresh();
    setTurns((n) => n + 1);
  };
  const ready = initial && initial.id === conversation;
  return (
    <div className="grid min-h-0 flex-1 md:grid-cols-[18rem_1fr]">
      <aside className="flex min-h-0 flex-col gap-3 border-b p-3 md:border-r md:border-b-0">
        <Button onClick={start}>New conversation</Button>
        <div className="text-xs text-muted-foreground">
          {info ? (
            <>
              <Badge variant={info.ready ? "secondary" : "destructive"}>{info.ready ? "agent ready" : "agent not ready"}</Badge>{" "}
              {info.tools.length} tools
              {info.problem ? <div className="mt-1 text-destructive">{info.problem}</div> : null}
            </>
          ) : problem ? (
            <span className="text-destructive">The studio service is not answering: {problem}</span>
          ) : (
            "Connecting to the studio…"
          )}
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <ul className="flex flex-col gap-1">
            {list.map((c) => (
              <li key={c.id} className={cn("group flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted", c.id === conversation && "bg-muted")}>
                <Link className="min-w-0 flex-1" to={`/author/${c.id}`}>
                  <div className="truncate">{c.title}</div>
                  <div className="text-xs text-muted-foreground">{ago(c.updated)}</div>
                </Link>
                <button className="text-xs text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive" onClick={() => remove(c.id)} aria-label={`Delete ${c.title}`}>
                  delete
                </button>
              </li>
            ))}
          </ul>
        </ScrollArea>
        <p className="text-xs text-muted-foreground">
          The agent reads the game and the canon and writes drafts. It cannot change the game or approve anything: drafts wait for you on the{" "}
          <Link className="underline" to="/canon?state=draft">
            Canon page
          </Link>
          .
        </p>
      </aside>
      <section className="flex min-h-[70svh] min-w-0 flex-col md:h-svh">
        {conversation ? (
          ready ? (
            <>
              <Chat key={initial.id} conversation={initial.id} initial={initial.messages} stored={initial.choice} onTurn={turnEnded} settings={settings} />
              <RepliesFeedback conversation={initial.id} turns={turns} />
            </>
          ) : (
            <p className="p-6 text-sm text-muted-foreground">Loading…</p>
          )
        ) : (
          <div className="m-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
            <h1 className="text-xl font-semibold tracking-tight">Write the world with the authoring AI</h1>
            <p className="text-sm text-muted-foreground">
              Tell it a story from start to end and it writes a complete, playable one: real places, real creatures, every line of every scene. Or ask for a theme, a server-wide event, an arc, a recurring character or a place. It checks the game for what exists, saves what it writes as a draft, and you approve it.
            </p>
            <Button onClick={start}>Start a conversation</Button>
          </div>
        )}
      </section>
    </div>
  );
}
