// Conversations: what the names answered here keep of their talk with one character (issue #217).
// Each is the runner's Strands session, kept as rows of the store; here it is read as lines (never
// the system prompt, never the model's thinking) and forgotten. The keeping rule is the service's:
// a conversation nobody used for its name's days is forgotten by itself.
import { useState } from "react";
import { toast } from "sonner";
import { DataList, type ListSort } from "@/components/data-table";
import { Empty, Loading, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, type SessionLine, type SessionRow } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { lineLabel, sizeWords } from "@/lib/sessions";
import type { TableFilter } from "@/lib/table";
import { roleWord } from "@/lib/team";

function Lines({ k }: { k: string }) {
  const read = useLoad(() => api.readSession(k), [k]);
  return (
    <Loading of={read}>
      {(d: { lines: SessionLine[] }) =>
        d.lines.length ? (
          <div className="flex flex-col divide-y rounded-lg border text-sm">
            {d.lines.map((l, i) => (
              <div key={i} className={`flex gap-2 px-3 py-1.5 ${l.kind === "summary" ? "bg-muted" : ""}`}>
                <span className="w-28 shrink-0 text-xs text-muted-foreground">{lineLabel(l)}</span>
                <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${l.kind === "tool" || l.kind === "result" ? "font-mono text-xs" : ""}`}>{l.text}</span>
              </div>
            ))}
          </div>
        ) : (
          <Empty>Nothing was said yet.</Empty>
        )
      }
    </Loading>
  );
}

function Row({ s, actions, onChanged }: { s: SessionRow; actions: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const forget = async () => {
    setBusy(true);
    try {
      await api.forgetSessions({ session: s.id });
      toast.success("Forgotten: the next turn of this name starts a new conversation");
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-2 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="outline" className="capitalize">
          {s.name}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {s.agent ? `answered by ${roleWord(s.agent)} · ` : ""}
          {sizeWords(s.size)} · last used {when(s.updated)} ({ago(s.updated)})
        </span>
        <span className="ml-auto flex gap-1">
          <Button size="sm" variant="outline" onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Read"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy || !actions} onClick={() => void forget()}>
            Forget
          </Button>
        </span>
      </div>
      {open ? <Lines k={s.key} /> : null}
    </div>
  );
}

/** The most conversations the route gives for one character, newest first (packages/core/store.ts, `sessions`). */
const SESSIONS_MAX = 500;

const SESSION_FILTERS: TableFilter<SessionRow>[] = [{ id: "by", label: "Answered by", value: (s) => s.agent || undefined, word: (agent) => roleWord(agent) }];

const SESSION_SORTS: ListSort<SessionRow>[] = [
  { id: "used", label: "Used last", reverse: "Used first", value: (s) => s.updated, first: "desc" },
  { id: "name", label: "Name, A to Z", reverse: "Name, Z to A", value: (s) => s.name.toLowerCase() },
  { id: "size", label: "Longest", reverse: "Shortest", value: (s) => s.size, first: "desc" },
];

/** A character's kept conversations with the names answered here: the shared list inside the character's record (#489). */
export function ConversationsSection({ player }: { player: string }) {
  const list = useLoad(() => api.sessions({ player: player.toLowerCase() }), [player]);
  const [busy, setBusy] = useState(false);
  return (
    <Section title="Conversations with the agents' names">
      <p className="text-sm text-muted-foreground">
        What each name keeps of its talk with this character: the newest turns word for word and a summary of the older ones, as the Agents page sets. The next turn starts from it. One nobody used for the name&apos;s days is forgotten by itself; forget one here and the next turn starts
        afresh. Notes are kept apart, above.
      </p>
      <Loading of={list}>
        {(d: { actions: boolean; sessions: SessionRow[] }) => (
          <>
            <DataList
              inner
              rows={d.sessions}
              rowKey={(s) => s.key}
              filters={SESSION_FILTERS}
              sorts={SESSION_SORTS}
              sort={{ by: "used", dir: "desc" }}
              text={(s) => `${s.name} ${s.agent ? roleWord(s.agent) : ""}`}
              find="A name, e.g. holocron"
              empty="No conversation is kept with this character."
              note={d.sessions.length >= SESSIONS_MAX ? `The newest ${SESSIONS_MAX}` : undefined}
            >
              {(page) => (
                <div className="flex flex-col divide-y rounded-lg border">
                  {page.map((s) => (
                    <Row key={s.key} s={s} actions={d.actions} onChanged={() => list.reload()} />
                  ))}
                </div>
              )}
            </DataList>
            {d.sessions.length ? (
              <div>
                <Button
                  variant="outline"
                  disabled={busy || !d.actions}
                  onClick={() => {
                    setBusy(true);
                    void api
                      .forgetSessions({ player: player.toLowerCase() })
                      .then((r) => {
                        toast.success(`Forgotten: ${r.forgotten} kept conversation${r.forgotten === 1 ? "" : "s"}`);
                        list.reload();
                      })
                      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))
                      .finally(() => setBusy(false));
                  }}
                >
                  Forget every conversation of {player}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Loading>
    </Section>
  );
}
