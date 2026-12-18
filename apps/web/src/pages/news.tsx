// News: what the server's NewsNet says. Each planet's edition as a player reads it, every headline
// with where it came from, and a form to write one. Most headlines are written by rule when an arc
// or a playable story moves; a person can write, change or remove any of them.
import { useState, type FormEvent } from "react";
import { useStore } from "zustand";
import { Link } from "react-router";
import { toast } from "sonner";
import { DataTable, type Column } from "@/components/data-table";
import { DescribeBox } from "@/components/describe-box";
import { WriterMark, WriterMarks } from "@/components/writer-mark";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, type Headline, type News } from "@/lib/api";
import { loginKept, loginNow, loginWords, type LoginView } from "@/lib/login";
import { createStoreOf } from "@/lib/form-store";
import { applied, refusedAnswer, toolAnswer } from "@/lib/form-tools";
import { modelWords, terminalWords, waitingOf, writtenBy } from "@/lib/news";
import { EMPTY_NEWS, NEWS_LIMITS, newsEntry, newsForm, newsProblems, newsReadBack, newsRefusedLine, newsSetLine, newsTool, setNewsFields } from "@/lib/news-form";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import type { TableFilter } from "@/lib/table";
import { NEWS_PLANETS, planetLabel } from "@/lib/words";

const TEXT_MAX = NEWS_LIMITS.text;
/** The headline form's one tool: the planets are the ones its own list offers. */
const NEWS_TOOLS = [newsTool(NEWS_PLANETS)];
/** The planet menu's entry for a headline that is news on every planet. */
const EVERYWHERE = "everywhere";

const says = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The planet menu: everywhere, the game's planets, and a planet a headline already names that the list does not have. */
function PlanetMenu({ id, value, onChange, also }: { id?: string; value: string; onChange: (planet: string) => void; also?: string }) {
  const planets = also && !NEWS_PLANETS.includes(also) ? [...NEWS_PLANETS, also] : NEWS_PLANETS;
  return (
    <Select value={value || EVERYWHERE} onValueChange={(v) => onChange(v === EVERYWHERE ? "" : v)}>
      <SelectTrigger id={id} className="w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={EVERYWHERE}>Everywhere</SelectItem>
        {planets.map((p) => (
          <SelectItem key={p} value={p}>
            {planetLabel(p)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Where a headline came from, with a link to the arc or the story. */
function Source({ h }: { h: Headline }) {
  const by = h.byModel ? `${writtenBy(h)} ` : "";
  if (h.sourceKind === "arc") {
    return (
      <span>
        {by}the arc <Link className="underline underline-offset-4" to={`/arcs/${h.sourceId}`}>{h.sourceTitle ?? h.sourceId}</Link>
      </span>
    );
  }
  if (h.sourceKind === "resources") {
    return (
      <span>
        {writtenBy(h)} <Link className="underline underline-offset-4" to="/resources">{h.sourceId}</Link>
      </span>
    );
  }
  if (h.sourceKind === "story") {
    return (
      <span>
        {by}the story <Link className="underline underline-offset-4" to={`/stories/${h.sourceId}`}>{h.sourceTitle ?? h.sourceId}</Link>
      </span>
    );
  }
  return <span className="text-muted-foreground">{writtenBy(h)}</span>;
}

function HeadlineState({ h }: { h: Headline }) {
  const word = headlineState(h);
  return <Badge variant={h.state === "removed" ? "outline" : word === "news" ? "default" : "secondary"}>{word}</Badge>;
}

/** What a headline's badge says. */
const headlineState = (h: Headline) => (h.state === "removed" ? "removed" : h.state === "waiting" ? "waits for you" : h.live ? "news" : "no longer news");

/** The headers of the list of every headline; its rows are `HeadlineRow`, which keeps what is being edited. */
const HEADLINE_COLUMNS: Column<Headline>[] = [
  { id: "state", head: "State", cell: () => null },
  { id: "headline", head: "Headline, and where it came from", sort: (h) => h.text, cell: () => null },
  { id: "where", head: "Where", sort: (h) => planetLabel(h.planet), cell: () => null },
  { id: "written", head: "Written", sort: (h) => h.created, first: "desc", cell: () => null },
  { id: "until", head: "News until", sort: (h) => h.expires, first: "desc", cell: () => null },
  { id: "actions", head: "", cell: () => null },
];

const HEADLINE_FILTERS: TableFilter<Headline>[] = [
  { id: "state", label: "State", value: headlineState },
  { id: "where", label: "Where", value: (h) => h.planet || EVERYWHERE, word: (p) => planetLabel(p === EVERYWHERE ? "" : p) },
  { id: "from", label: "From", value: (h) => SOURCE_WORDS[h.sourceKind] },
];

const SOURCE_WORDS: Record<Headline["sourceKind"], string> = { arc: "an arc", story: "a story", operator: "a person here", agent: "an agent", resources: "the resource report" };

/** One headline's row: read, or being edited. */
function HeadlineRow({ h, onChanged }: { h: Headline; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(h.text);
  const [planet, setPlanet] = useState(h.planet);
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      setEditing(false);
      onChanged();
    } catch (e) {
      toast.error(says(e));
    } finally {
      setBusy(false);
    }
  };
  const open = () => {
    setText(h.text);
    setPlanet(h.planet);
    setDays("");
    setEditing(true);
  };
  return (
    <TableRow>
      <TableCell>
        <HeadlineState h={h} />
      </TableCell>
      <TableCell className="whitespace-normal">
        {editing ? (
          <div className="flex flex-col gap-2">
            <Textarea aria-label="Headline" rows={2} maxLength={TEXT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <PlanetMenu value={planet} onChange={setPlanet} also={h.planet} />
              <Input aria-label="News for this many more days" className="w-56" type="number" min={1} max={NEWS_LIMITS.days} placeholder="days from now (leave as it is)" value={days} onChange={(e) => setDays(e.target.value)} />
              <Button size="sm" disabled={busy || !text.trim()} onClick={() => run(() => api.editNews(h.id, { text, planet, ...(days ? { days: Number(days) } : {}) }), "Headline changed")}>
                Save
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div>{h.text}</div>
            <div className="text-xs text-muted-foreground">
              <Source h={h} />
            </div>
          </>
        )}
      </TableCell>
      <TableCell>{planetLabel(h.planet)}</TableCell>
      <TableCell className="text-muted-foreground tabular-nums" title={h.created}>
        {when(h.created)} <span className="text-xs">({ago(h.created)})</span>
      </TableCell>
      <TableCell className="text-muted-foreground tabular-nums" title={h.expires}>
        {when(h.expires)}
      </TableCell>
      <TableCell>
        {h.state !== "removed" && !editing ? (
          <div className="flex gap-2">
            {h.state === "waiting" ? (
              <Button size="sm" disabled={busy} onClick={() => run(() => api.publishNews(h.id), h.byModel ? "Published: it takes the place of the rule-made headline" : "Headline published")}>
                Publish
              </Button>
            ) : null}
            <Button size="sm" variant="outline" disabled={busy} onClick={open}>
              Edit
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api.removeNews(h.id), "Headline removed")}>
              Remove
            </Button>
          </div>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

/** The form to write a headline: its words, where it is news, and for how long. */
function WriteHeadline({ onWritten }: { onWritten: () => void }) {
  // The form is held in a store outside React (lib/form-store.ts): the Writer's form tool changes it from there (#433).
  const [store] = useState(() => createStoreOf(newsForm, EMPTY_NEWS));
  const draft = useStore(store, (state) => state.draft);
  const steps = useStore(store, (state) => state.steps);
  const turn = useStore(store, (state) => state.turn);
  const marks = useStore(store, (state) => state.marks);
  const set = store.getState().set;
  const [busy, setBusy] = useState(false);
  const problems = newsProblems(draft, NEWS_PLANETS);
  const wrong = (field: string) => problems.find((p) => p.field === field && !p.empty)?.problem;
  /** The Writer sets fields of the headline: the form's rules, then the service's check that saves nothing. Nothing is published. */
  async function writerRuns(_tool: string, args: unknown): Promise<string> {
    const done = await applied({
      now: () => store.getState().draft,
      build: (form) => setNewsFields(form, args, NEWS_PLANETS),
      check: (form) => api.checkNews(newsEntry(form)),
    });
    if (!done.ok) {
      store.getState().refuse(newsRefusedLine(done.problems));
      throw new Error(refusedAnswer(done.problems));
    }
    store.getState().write(done.draft, newsSetLine(done.set));
    return toolAnswer(
      Object.entries(newsReadBack(done.draft)).map(([name, value]) => `- ${name}: ${value}`),
      done.set,
      done.check,
    );
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.addNews(newsEntry(draft));
      toast.success("Headline published");
      store.getState().saved({ ...draft, text: "" });
      onWritten();
    } catch (err) {
      toast.error(says(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Write a headline</CardTitle>
        <CardDescription>One or two sentences, as a NewsNet bulletin would put it. It is published at once: characters that answer know it, agents read it, and the NewsNet terminals show it.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <WriterMarks marks={marks}>
          <DescribeBox
            form={() => ({ kind: "news", fields: newsReadBack(store.getState().draft) })}
            job="chat"
            tools={NEWS_TOOLS}
            run={writerRuns}
            steps={steps.filter((step) => step.turn === turn)}
            onAsk={() => store.getState().ask()}
            onUndo={(step) => store.getState().undo(step)}
            onUndoAll={() => store.getState().undoTurn()}
            placeholder="What happened, in a few words. For example: the harvest fair opens in Theed tomorrow, news on Naboo for three days."
            after="publish it yourself"
            title="Writing a headline"
          />
          <form className="flex flex-col gap-3" onSubmit={submit}>
            <div className="flex flex-col gap-1">
              <span className="flex items-baseline gap-2">
                <Label htmlFor="news-text">Headline</Label>
                <WriterMark part="text" />
              </span>
              <Textarea id="news-text" rows={2} maxLength={TEXT_MAX} placeholder="The harvest fair opens on the palace plaza in Theed." aria-invalid={Boolean(wrong("text"))} value={draft.text} onChange={(e) => set("text", e.target.value)} />
              <span className="text-xs text-muted-foreground tabular-nums">
                {draft.text.length} of {TEXT_MAX} characters
              </span>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex flex-col gap-1">
                <span className="flex items-baseline gap-2">
                  <Label htmlFor="news-planet">Where it is news</Label>
                  <WriterMark part="planet" />
                </span>
                <PlanetMenu id="news-planet" value={draft.planet} onChange={(planet) => set("planet", planet)} />
              </div>
              <div className="flex flex-col gap-1">
                <span className="flex items-baseline gap-2">
                  <Label htmlFor="news-days">News for how many days</Label>
                  <WriterMark part="days" />
                </span>
                <Input id="news-days" className="w-28" type="number" min={1} max={NEWS_LIMITS.days} placeholder={String(NEWS_LIMITS.daysDefault)} aria-invalid={Boolean(wrong("days"))} value={draft.days} onChange={(e) => set("days", e.target.value)} />
              </div>
              <Button type="submit" disabled={busy || problems.length > 0}>
                Publish
              </Button>
            </div>
            {wrong("days") ? (
              <p role="alert" className="text-xs text-destructive">
                {wrong("days")}
              </p>
            ) : null}
          </form>
        </WriterMarks>
      </CardContent>
    </Card>
  );
}

const LOGIN_MAX = 500;

/** The game's login message: what the game shows now, a form to set or clear it, and the switch that follows a running arc. */
function LoginMessage({ login, onChanged }: { login: LoginView; onChanged: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast.success(done);
      setText("");
      onChanged();
    } catch (e) {
      toast.error(says(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Login message</CardTitle>
        <CardDescription>
          {loginWords.about} {loginWords.saved}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="rounded-md border bg-muted/40 p-3" aria-label="The login message, as the game has it now">
          {loginNow(login)}
        </div>
        {login.kept ? (
          <div className="text-muted-foreground" title={login.kept.at}>
            {loginKept(login.kept)} {when(login.kept.at)} ({ago(login.kept.at)}).
          </div>
        ) : null}
        {login.has ? (
          <>
            <form
              className="flex flex-col gap-2"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                void run(() => api.setLogin(text), "Login message set");
              }}
            >
              <Label htmlFor="login-text">A new login message</Label>
              <Textarea id="login-text" rows={2} maxLength={LOGIN_MAX} placeholder="The server restarts tonight at 20:00 UTC for an update. It is back within half an hour." value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={busy || !text.trim()}>
                  Set for everyone
                </Button>
                <Button type="button" variant="outline" disabled={busy || !login.game?.set} onClick={() => void run(() => api.clearLogin(), "Login message cleared")}>
                  Clear
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {text.length} of {LOGIN_MAX} characters
                </span>
              </div>
            </form>
            <label className="flex items-start gap-2">
              <input className="mt-1" type="checkbox" checked={login.arc} disabled={busy} onChange={(e) => void run(() => api.setLoginArc(e.target.checked), e.target.checked ? "The login message follows the running arc" : "The login message no longer follows the arc")} />
              <span>
                Show the running arc&apos;s phase as the login message. <span className="text-muted-foreground">{loginWords.arc}</span>
              </span>
            </label>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** How many ended arcs a character that answers by itself remembers once their headlines have run out, and for how long. */
function Remembered({ past, onSaved }: { past: News["past"]; onSaved: () => void }) {
  const [count, setCount] = useState(String(past.count));
  const [days, setDays] = useState(String(past.days));
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.setNewsPast(Number(count), Number(days));
      const n = Number(count);
      toast.success(n ? `Characters remember the ${n === 1 ? "newest arc" : `newest ${n} arcs`} that ended on their planet within ${days} days` : "Characters remember no ended arc");
      onSaved();
    } catch (err) {
      toast.error(says(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">What characters remember after the news</CardTitle>
        <CardDescription>
          A headline stops being news after its days. A character that answers by itself still knows how the arcs on its planet ended: the newest few, each with the sentence it ended on (&quot;The Raids ended: Anchorhead held.&quot;). An arc a person
          cancelled is left out. Set Arcs to 0 and they remember none.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void save(e)}>
          <div className="flex flex-col gap-1">
            <Label htmlFor="past-count">Arcs</Label>
            <Input id="past-count" className="w-24" type="number" min={0} max={10} value={count} onChange={(e) => setCount(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="past-days">Ended within, in days</Label>
            <Input id="past-days" className="w-28" type="number" min={0} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
          </div>
          <Button type="submit" disabled={busy}>
            Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function NewsPage() {
  const [all, setAll] = useState(false);
  const news = useLoad(() => api.news(all), [all]);
  async function setModel(on: boolean) {
    try {
      await api.setNewsModel(on);
      toast.success(on ? "A model writes each new headline again, for you to publish" : "Headlines are written by rule only");
      news.reload();
    } catch (e) {
      toast.error(says(e));
    }
  }
  async function setNames(names: boolean) {
    try {
      await api.setNewsNames(names);
      toast.success(names ? "Characters are named in the news" : "Characters are described, not named");
      news.reload();
    } catch (e) {
      toast.error(says(e));
    }
  }
  return (
    <Page
      title="News"
      hint="What this server tells every player: each planet's NewsNet and the login message. Headlines are written by rule when something happens (an arc starts, a phase ends, a character finishes a story, a resource comes or goes); here you write one yourself, and change or remove any. A planet's edition is its six newest headlines, with those for everywhere."
    >
      <Loading of={news}>
        {(data: News) => (
          <>
            <Section title="Editions: what a player reads">
              <div className="grid gap-3 md:grid-cols-2">
                {data.editions.map((e) => (
                  <Card key={e.planet || EVERYWHERE}>
                    <CardHeader>
                      <CardTitle className="text-base">{e.planet ? e.title : "Everywhere"}</CardTitle>
                      <CardDescription>{e.planet ? `The edition on ${planetLabel(e.planet)}: its own headlines and those for everywhere.` : "The headlines every planet's edition carries. A planet with none of its own reads exactly this."}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      {e.text ? (
                        <div className="flex flex-col gap-2 rounded-md border bg-muted/40 p-3 text-sm" aria-label={`${e.title}, as a player reads it`}>
                          {e.text.split("\n\n").map((line, n) => (
                            <p key={n}>{line}</p>
                          ))}
                        </div>
                      ) : (
                        <Empty>No news. A NewsNet terminal shows the game&apos;s own war headline.</Empty>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            </Section>
            {waitingOf(data.headlines).length ? (
              <Section title="Waiting for you">
                <p className="text-sm text-muted-foreground">Headlines a model wrote. None reaches players until you publish it; publishing one takes the place of the rule-made headline it was written from. Edit it first if a word is wrong, or remove it.</p>
                <Card>
                  <CardContent>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>State</TableHead>
                          <TableHead>Headline, and where it came from</TableHead>
                          <TableHead>Where</TableHead>
                          <TableHead>Written</TableHead>
                          <TableHead>News until</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {waitingOf(data.headlines).map((h) => (
                          <HeadlineRow key={h.id} h={h} onChanged={news.reload} />
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </Section>
            ) : null}
            {data.login ? (
              <Section title="For everyone at login">
                <LoginMessage login={data.login} onChanged={news.reload} />
              </Section>
            ) : null}
            <Section title="Write">
              <WriteHeadline onWritten={news.reload} />
              <label className="flex items-start gap-2 text-sm">
                <input className="mt-1" type="checkbox" checked={data.names} onChange={(e) => void setNames(e.target.checked)} />
                <span>
                  Name characters in the news.{" "}
                  <span className="text-muted-foreground">
                    On: &quot;Kira and Tobin took part.&quot; Off: &quot;A smuggler and a pilot took part.&quot; A character is only ever named for taking part in an arc or finishing a story. The switch applies to headlines written from now on; change or remove
                    an older one below.
                  </span>
                </span>
              </label>
              {data.model ? (
                <label className="flex items-start gap-2 text-sm">
                  <input className="mt-1" type="checkbox" checked={data.model.since !== null} onChange={(e) => void setModel(e.target.checked)} />
                  <span>
                    A model writes the news. <span className="text-muted-foreground">{modelWords(data.model)}</span>
                  </span>
                </label>
              ) : null}
            </Section>
            <Section title="Every headline">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
                Show removed headlines too
              </label>
              <DataTable
                rows={data.headlines}
                rowKey={(h) => h.id}
                columns={HEADLINE_COLUMNS}
                row={(h) => <HeadlineRow h={h} onChanged={news.reload} />}
                filters={HEADLINE_FILTERS}
                text={(h) => `${h.text} ${h.sourceTitle ?? ""} ${planetLabel(h.planet)}`}
                find="Words of a headline, e.g. festival"
                empty="No headlines yet. One is written when an arc starts or a phase ends, and when a character finishes a playable story."
              />
            </Section>
            <Section title="How it reaches players">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Told by characters, read by agents, shown on NewsNet terminals</CardTitle>
                  <CardDescription>
                    A character that answers by itself, placed in a town or in a story&apos;s scene, knows the edition of its planet, so a player can ask it for news. Agents are given the edition before they act. The NewsNet terminals in the starports show it under Read Headline; with no news, a terminal shows the game&apos;s own war
                    headline. The game keeps an edition in memory only: it is sent again after a restart.
                  </CardDescription>
                </CardHeader>
                <CardContent className="text-sm" aria-label="This game's NewsNet terminals">
                  {terminalWords(data.bridge)}
                </CardContent>
              </Card>
              <Remembered key={`${data.past.count}-${data.past.days}`} past={data.past} onSaved={news.reload} />
            </Section>
          </>
        )}
      </Loading>
    </Page>
  );
}
