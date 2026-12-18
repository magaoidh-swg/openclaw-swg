// Players: what the names answered here remember about one character (issue #217). Notes, one line
// each, written by a name's agent (the tool notes) or by a person here; read, changed and deleted
// here. The limits are the service's (packages/core/notes.ts): this page only shows them.
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { DataList } from "@/components/data-table";
import { Loading, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type NoteList, type PlayerNote } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { byCharacter, characterKey, NOTE_LIMITS, notesLine } from "@/lib/notes";

function NoteRow({ x, actions, onChanged }: { x: PlayerNote; actions: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(x.text);
  const [busy, setBusy] = useState(false);
  const act = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await what();
      toast.success(done);
      setEditing(false);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
      {editing ? (
        <Input className="min-w-0 flex-1" aria-label={`Note ${x.n}`} maxLength={NOTE_LIMITS.text} value={text} onChange={(e) => setText(e.target.value)} />
      ) : (
        <span className="min-w-0 flex-1">{x.text}</span>
      )}
      <span className="text-xs text-muted-foreground">
        no. {x.n} · {x.source === "agent" ? `kept by ${x.by}${x.turn !== undefined ? ` in turn ${x.turn}` : ""}` : `written by ${x.by}`}, {when(x.updated)} ({ago(x.updated)})
      </span>
      <span className="flex gap-1">
        {editing ? (
          <>
            <Button size="sm" disabled={busy || !text.trim()} onClick={() => void act(() => api.editNote(x.n, text.trim()), "Changed: the next conversation gets it so")}>
              Save
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => (setText(x.text), setEditing(false))}>
              Cancel
            </Button>
          </>
        ) : (
          <Button size="sm" variant="outline" disabled={busy || !actions} onClick={() => setEditing(true)}>
            Change
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy || !actions} onClick={() => void act(() => api.deleteNote(x.n), "Deleted: no conversation gets it any more")}>
          Delete
        </Button>
      </span>
    </div>
  );
}

function AddNote({ names, actions, player: fixed, onAdded }: { names: string[]; actions: boolean; player?: string; onAdded: () => void }) {
  const [player, setPlayer] = useState(fixed ?? "");
  const [name, setName] = useState(names[0] ?? "");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const who = characterKey(fixed ?? player);
  const add = async () => {
    if (!who) return;
    setBusy(true);
    try {
      await api.addNote({ player: who, name, text: text.trim() });
      toast.success("Kept: the next conversation with this name starts with it");
      setText("");
      onAdded();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  if (!names.length) return <p className="text-sm text-muted-foreground">No agent has a name in game yet: a note belongs to one of the names on the Agents page.</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fixed === undefined ? <Input className="w-40" aria-label="The character" placeholder="Character, e.g. kira" value={player} disabled={!actions} onChange={(e) => setPlayer(e.target.value)} /> : null}
      <Select value={name} onValueChange={setName} disabled={!actions}>
        <SelectTrigger className="w-40" aria-label="For the name">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {names.map((n) => (
            <SelectItem key={n} value={n}>
              {`For ${n}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input className="min-w-0 flex-1" aria-label="The note" placeholder="Prefers to be called Captain." maxLength={NOTE_LIMITS.text} value={text} disabled={!actions} onChange={(e) => setText(e.target.value)} />
      <Button disabled={busy || !actions || !who || !name || !text.trim()} onClick={() => void add()}>
        Keep it
      </Button>
    </div>
  );
}

/**
 * Notes about players: on the Characters page every character that has notes, or one looked up; on a
 * character's page (`player`) that character's only.
 */
export function PlayersSection({ player }: { player?: string } = {}) {
  const looked = player !== undefined ? characterKey(player) : undefined;
  const list = useLoad(() => api.notes(looked), [looked]);
  return (
    <Section title={player !== undefined ? "Notes about this character" : "Notes about characters"}>
      <p className="text-sm text-muted-foreground">
        {player !== undefined
          ? "One line each, for one of the agents' names in game. Every conversation of that name with this character starts with them."
          : "Notes of one line about a character, each for one of the agents' names in game: the agent keeps them itself, or you write one here. Every conversation of that name with the character starts with them. A note is advice to the agent: it gives nobody a tool or a right."}{" "}
        At most {NOTE_LIMITS.perName} for one character and one name.
      </p>
      <Loading of={list}>
        {(d: NoteList) => {
          const groups = byCharacter(d.notes);
          // a name as the Agents page writes it, for a note keyed in lower case
          const shown = (key: string) => d.names.find((n) => n.toLowerCase() === key) ?? key;
          return (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Write a note</CardTitle>
                  <CardDescription>One thing about one character, for one name, up to {NOTE_LIMITS.text} characters.</CardDescription>
                </CardHeader>
                <CardContent>
                  <AddNote names={d.names} actions={d.actions} {...(looked ? { player: looked } : {})} onAdded={() => list.reload()} />
                  {!d.actions ? <p className="mt-2 text-sm text-muted-foreground">This server does not let the web application change its memory (SWG_MCP_WEB_ACTIONS): it can be read here.</p> : null}
                </CardContent>
              </Card>
              <DataList
                rows={groups}
                rowKey={(g) => g.player}
                prefix="notes."
                inner={player !== undefined}
                text={(g) => `${g.player} ${g.names.map((nm) => `${shown(nm.name)} ${nm.notes.map((x) => x.text).join(" ")}`).join(" ")}`}
                find="Character or words of a note, e.g. captain"
                filters={[{ id: "name", label: "Name", value: (g) => g.names.map((nm) => shown(nm.name)) }]}
                empty={looked ? `No notes about ${looked}.` : "No notes yet."}
              >
                {(page) =>
                  page.map((g) => (
                    <Card key={g.player}>
                      <CardHeader>
                        <CardTitle className="text-base capitalize">{player !== undefined ? g.player : <Link to={`/characters/${encodeURIComponent(g.player)}`}>{g.player}</Link>}</CardTitle>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-3">
                        {g.names.map((nm) => (
                          <div key={nm.name} className="flex flex-col gap-1">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline">{shown(nm.name)}</Badge>
                              <span className="text-xs text-muted-foreground">{notesLine(nm.notes.length, shown(nm.name))}</span>
                            </div>
                            <div className="flex flex-col divide-y rounded-lg border">
                              {nm.notes.map((x) => (
                                <NoteRow key={`${x.n}:${x.updated}`} x={x} actions={d.actions} onChanged={() => list.reload()} />
                              ))}
                            </div>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  ))
                }
              </DataList>
            </>
          );
        }}
      </Loading>
    </Section>
  );
}
