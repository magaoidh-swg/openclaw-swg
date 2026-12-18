// Turns: every answer this application's own agent gave, or is giving, to a player who told one of
// the names that are answered here. Who asked, what they wrote, how it ended, what it used, and
// the tool calls the service recorded for it. Stop ends a running turn at once.
import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { toast } from "sonner";
import { FeedbackBox } from "@/components/feedback";
import { DataList } from "@/components/data-table";
import { CallsTable, Expand, Loading, Page, PlayerLink } from "@/components/rows";
import { useScrollToHash } from "@/hooks/use-scroll-to-hash";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Turn } from "@/lib/api";
import { GIVEN_SUMMARY, givenAbout, givenShown, givenWasCut } from "@/lib/given";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { TURN_STATE_WORDS, turnKindWords, turnStateWords, turnTokensText, UNKEPT, unkeptTurn } from "@/lib/names";
import { nameAnchor, roleWord } from "@/lib/team";
import { ActionsOff } from "@/pages/operate";

const ANY = "any";

const seconds = (t: Turn) => (t.started && t.ended ? Math.max(0, Math.round((Date.parse(t.ended) - Date.parse(t.started)) / 1000)) : undefined);

/** The calls the service recorded for one turn: read when a person opens it. */
function TurnCalls({ n }: { n: number }) {
  const detail = useLoad(() => api.turn(n), [n]);
  return <Loading of={detail}>{(d) => <CallsTable calls={d.calls} empty="It made no tool calls." />}</Loading>;
}

/** What the turn was given for itself (#436): read only when a person opens it, since it can be thousands of characters. */
function TurnGiven({ turn }: { turn: Turn }) {
  const detail = useLoad(() => api.turn(turn.n), [turn.n]);
  return (
    <Loading of={detail}>
      {(d) => (
        <>
          <p className="text-xs text-muted-foreground">{givenAbout(d.given, turn.prompt)}</p>
          {d.given !== undefined ? (
            <pre className="max-h-96 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap break-words" aria-label={`What turn ${turn.n} was given`}>
              {d.given}
            </pre>
          ) : null}
          {d.given !== undefined && givenWasCut(d.given) ? <p className="text-xs text-muted-foreground">It was longer than this application keeps: the end was cut, as the last line says.</p> : null}
        </>
      )}
    </Loading>
  );
}

/** Collapsed by default; its content is loaded when it is opened, not with every card. */
function GivenBox({ turn }: { turn: Turn }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="group" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-muted-foreground marker:text-muted-foreground">{GIVEN_SUMMARY}</summary>
      {open ? (
        <div className="mt-2 flex flex-col gap-2">
          <TurnGiven turn={turn} />
        </div>
      ) : null}
    </details>
  );
}

function TurnCard({ turn, actions, onChanged }: { turn: Turn; actions: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const words = turnStateWords(turn.state);
  const kind = turnKindWords(turn.kind);
  // a turn the game started sent nothing: what it ended with is its note
  const means = turn.quiet && turn.state === "done" ? "The model ended the turn: its answer is the note above, and nothing was sent to the player." : words.means;
  const live = turn.state === "queued" || turn.state === "running";
  const took = seconds(turn);
  const stop = async () => {
    setBusy(true);
    try {
      await api.stopTurn(turn.n);
      toast.success(`Turn ${turn.n} is stopped. ${turn.player} is told that a person stopped it.`);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <li className="flex scroll-mt-4 flex-col gap-2 p-4" id={`turn-${turn.n}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">Turn {turn.n}</span>
        <Badge variant={turn.state === "failed" || turn.state === "timed_out" || turn.state === "over_limit" ? "destructive" : live ? "default" : "secondary"} title={means}>
          {words.label}
        </Badge>
        {unkeptTurn(turn) ? (
          <Badge variant="destructive" title={UNKEPT.means}>
            {UNKEPT.label}
          </Badge>
        ) : null}
        <span className="text-sm">
          <PlayerLink player={turn.player} /> to{" "}
          <Link className="underline underline-offset-4" to={`/agents#${nameAnchor(turn.name)}`}>
            {turn.name}
          </Link>{" "}
          <span className="text-muted-foreground">({roleWord(turn.mode)})</span>
        </span>
        <span className="text-sm text-muted-foreground" title={turn.created}>
          {when(turn.created)}
        </span>
        {live && actions ? (
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void stop()}>
            Stop
          </Button>
        ) : null}
      </div>
      {turn.kind !== "tell" ? (
        <p className="text-xs text-muted-foreground">
          Started by {kind.label}
          {turn.about ? `: ${turn.about}` : ""}. {turn.quiet ? "Its answer is a note for you here: the player is sent nothing, and gets no notices." : "Its answer goes to the player, as the turn it answers did."}
        </p>
      ) : null}
      <p className="text-sm whitespace-pre-wrap break-words">
        <span className="text-muted-foreground">{kind.wrote}: </span>
        {turn.text}
      </p>
      {turn.reply ? (
        <p className="text-sm whitespace-pre-wrap break-words">
          <span className="text-muted-foreground">{turn.quiet ? `${turn.name}'s note: ` : turn.state === "done" ? `${turn.name} answered: ` : "The answer, not sent: "}</span>
          {turn.reply}
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {means}
        {turn.why && (turn.state !== "done" || unkeptTurn(turn)) ? ` ${turn.why.charAt(0).toUpperCase()}${turn.why.slice(1).replace(/\.$/, "")}.` : ""}
      </p>
      <p className="text-xs text-muted-foreground">
        {turn.calls} tool call{turn.calls === 1 ? "" : "s"}
        {turn.rehearsal ? (
          <Badge variant="outline" className="ml-2" title="It steered a rehearsal of a draft: nothing paid or kept">
            rehearsal
          </Badge>
        ) : null}
        {took !== undefined ? `, ${took} s` : ""}
        {turnTokensText(turn) ? `, ${turnTokensText(turn)}` : ""}
        {turn.model ? `, ${turn.model}` : ""}
        {turn.cost !== undefined ? `, about $${turn.cost < 0.01 ? turn.cost.toFixed(4) : turn.cost.toFixed(2)}` : ""}
        {turn.tells.length > 1 ? `; ${turn.tells.length} tells answered together` : ""}
      </p>
      {turn.prompt ? (
        <p className="text-xs text-muted-foreground">
          Ran with{" "}
          <Link className="underline underline-offset-2" to={`/agents#${nameAnchor(turn.name)}`}>
            {turn.prompt === "built-in" ? "the built-in prompt" : turn.prompt.startsWith("v") ? `prompt ${turn.prompt}` : turn.prompt}
          </Link>
          {turn.lessons?.length ? (
            <>
              {" and "}
              <Link className="underline underline-offset-2" to={`/agents#${nameAnchor(turn.name)}`}>
                lessons {turn.lessons.join(", ")}
              </Link>
            </>
          ) : (
            ", no lessons"
          )}
          .
        </p>
      ) : null}
      {givenShown(turn) ? <GivenBox turn={turn} /> : null}
      {turn.calls > 0 ? (
        <Expand summary="What it did">
          <TurnCalls n={turn.n} />
        </Expand>
      ) : null}
      {!live ? <FeedbackBox kind="turn" subject={String(turn.n)} /> : null}
    </li>
  );
}

/** The most turns the service gives: the list says so when it is reached. */
const TURNS_READ = 500;

export function TurnsPage() {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const name = params.get("name") ?? "";
  const state = params.get("state") ?? "";
  const player = params.get("player") ?? "";
  const turns = useLoad(() => api.turns({ name, state, player, limit: TURNS_READ }), [name, state, player]);
  const names = useLoad(() => api.names().catch(() => undefined), []);
  const pick = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== ANY) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next);
  };
  const answered = (names.data?.names ?? []).filter((n) => n.answers);
  // the Feedback and Agents pages link to one turn: the list opens the page it is on, and then the page scrolls to it
  const linked = /^#turn-(\d+)$/.exec(hash)?.[1];
  const page = params.get("page") ?? "";
  useScrollToHash(Boolean(turns.data), page);
  return (
    <Page title="Turns" hint="Every turn of the agents. Stop ends a running one at once.">
      {names.data && !answered.length ? (
        <p className="text-sm text-muted-foreground">
          No agent has a name in game yet. Add a name, or save one kept from before an update, on the{" "}
          <Link className="underline underline-offset-4" to="/agents">
            Agents page
          </Link>
          , and the Studio&apos;s runner answers its tells.
        </p>
      ) : null}
      <Loading of={turns}>
        {(list) => (
          <>
            <DataList
              rows={list.turns}
              rowKey={(t) => t.n}
              {...(linked ? { show: Number(linked) } : {})}
              text={(t) => `${t.n} ${t.player} ${t.name} ${t.text} ${t.reply ?? ""}`}
              find="Character or words, e.g. quest"
              filters={[{ id: "kind", label: "Started by", value: (t) => turnKindWords(t.kind).label }]}
              sorts={[{ id: "when", label: "Newest first", reverse: "Oldest first", value: (t) => t.created, first: "desc" }]}
              sort={{ by: "when", dir: "desc" }}
              empty={name || state || player ? "No turns match." : "No turn has run yet. A tell to an agent's name becomes a turn as soon as it is read."}
              note={list.turns.length >= TURNS_READ ? `The newest ${TURNS_READ}` : undefined}
              before={
                <>
                  <Select value={name || ANY} onValueChange={(v) => pick("name", v)}>
                    <SelectTrigger className="w-52" aria-label="Name">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY}>Name: all</SelectItem>
                      {(names.data?.names ?? []).map((n) => (
                        <SelectItem key={n.name} value={n.name}>
                          {n.name}
                        </SelectItem>
                      ))}
                      {name && !names.data?.names.some((n) => n.name.toLowerCase() === name.toLowerCase()) ? <SelectItem value={name}>{name}</SelectItem> : null}
                    </SelectContent>
                  </Select>
                  <Select value={state || ANY} onValueChange={(v) => pick("state", v)}>
                    <SelectTrigger className="w-64" aria-label="How it stands">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY}>How it stands: all</SelectItem>
                      {Object.entries(TURN_STATE_WORDS).map(([key, w]) => (
                        <SelectItem key={key} value={key}>
                          {w.label}
                        </SelectItem>
                      ))}
                      <SelectItem value={UNKEPT.filter}>{UNKEPT.label}</SelectItem>
                    </SelectContent>
                  </Select>
                  {player ? (
                    <Button size="sm" variant="outline" onClick={() => pick("player", "")}>
                      Only {player}: show everyone
                    </Button>
                  ) : null}
                </>
              }
            >
              {(rows) => (
                <ul className="flex flex-col divide-y rounded-lg border">
                  {rows.map((t) => (
                    <TurnCard key={t.n} turn={t} actions={list.actions} onChanged={turns.reload} />
                  ))}
                </ul>
              )}
            </DataList>
            {list.actions || !list.turns.length ? null : <ActionsOff />}
          </>
        )}
      </Loading>
    </Page>
  );
}
