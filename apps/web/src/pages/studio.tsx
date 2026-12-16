// The studio: a chat with the authoring agent, which drafts content for the canon.
import { AssistantRuntimeProvider, type ThreadMessageLike } from "@assistant-ui/react";
import { useDataStreamRuntime } from "@assistant-ui/react-data-stream";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Thread } from "@/components/thread.aui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { studio, type Conversation, type StudioInfo } from "@/lib/api";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";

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

function Chat({ conversation, initial, onTurn }: { conversation: string; initial: ThreadMessageLike[]; onTurn: () => void }) {
  const runtime = useDataStreamRuntime({
    api: "/studio/chat",
    protocol: "data-stream",
    credentials: "same-origin",
    body: { conversation },
    initialMessages: initial,
    onFinish: onTurn,
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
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
  const [initial, setInitial] = useState<{ id: string; messages: ThreadMessageLike[] }>();

  const refresh = () => studio.conversations().then(setList, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));

  useEffect(() => {
    studio.info().then(setInfo, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
    void refresh();
  }, []);

  useEffect(() => {
    if (!conversation) return;
    let current = true;
    fetch(`/studio/conversations/${conversation}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("That conversation no longer exists."))))
      .then((d: { messages: StoredMessage[] }) => current && setInitial({ id: conversation, messages: toThread(d.messages) }))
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

  const ready = initial && initial.id === conversation;
  return (
    <div className="grid min-h-0 flex-1 md:grid-cols-[18rem_1fr]">
      <aside className="flex min-h-0 flex-col gap-3 border-b p-3 md:border-r md:border-b-0">
        <Button onClick={start}>New conversation</Button>
        <div className="text-xs text-muted-foreground">
          {info ? (
            <>
              <Badge variant={info.ready ? "secondary" : "destructive"}>{info.ready ? "agent ready" : "agent not ready"}</Badge>{" "}
              {info.provider} · {info.model} · {info.tools.length} tools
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
      <section className="flex min-h-[70svh] min-w-0 flex-col md:h-[calc(100svh-3.25rem)]">
        {conversation ? (
          ready ? (
            <Chat key={initial.id} conversation={initial.id} initial={initial.messages} onTurn={() => void refresh()} />
          ) : (
            <p className="p-6 text-sm text-muted-foreground">Loading…</p>
          )
        ) : (
          <div className="m-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
            <h1 className="text-xl font-semibold tracking-tight">Write the world with the authoring AI</h1>
            <p className="text-sm text-muted-foreground">
              Ask for a theme, a server-wide event, a recurring character, a place, or a template for a story, a scene or a quest. It checks the game for what exists, saves what it writes as a draft, and you approve it.
            </p>
            <Button onClick={start}>Start a conversation</Button>
          </div>
        )}
      </section>
    </div>
  );
}
