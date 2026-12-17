// Names and Tells. A name is what a player types after /tell: it is bound to one mode and says who
// may use it. The service reads the game's tells itself and records, for each, the name it went
// to or why it was refused, and this application's own agent answers it (the Turns page). A name
// kept from before every name was answered here (issue #229) waits for a person to save it.
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Empty, Loading, Page, PlayerLink, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, studio, type JobSetting, type NameList, type Tell, type TellName } from "@/lib/api";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { ACCESS, ACCESS_WORDS, accessText, accessWords, answeredHere, decisionText, intakeText, keptNote, LIMIT_WORDS, nameProblem, rulesetNote, STARTS, STARTS_WORDS, startsWords, unpricedLimitText, waitingNamesText, waitingText } from "@/lib/names";
import { ActionsOff } from "@/pages/operate";

type Limits = Record<(typeof LIMIT_WORDS)[number]["key"], string>;
type Form = { name: string; mode: string; access: string; characters: string; on: boolean; greeting: string; limits: Limits; level: string; events: string[]; starts: string };
const NO_LIMITS: Limits = { seconds: "", calls: "", tokens: "", perDay: "", dayTokens: "", eventsPerDay: "", cost: "", dayCost: "", keepTurns: "", summariseAfter: "", idleHours: "", keepDays: "" };
const EMPTY: Form = { name: "", mode: "", access: "everyone", characters: "", on: true, greeting: "", limits: NO_LIMITS, level: "", events: [], starts: "stories" };
const formOf = (n: TellName, modes: NameList["modes"]): Form => ({
  name: n.name,
  // a name kept from before the update may be bound to a mode this application cannot answer: a person chooses again
  mode: modes.some((m) => m.name === n.mode && m.inside) ? n.mode : "",
  access: n.access,
  characters: n.characters.join(", "),
  on: n.on,
  greeting: n.greeting,
  level: n.level ? String(n.level) : "",
  events: n.events ?? [],
  starts: n.starts ?? "stories",
  // a limit the service did not send (an older service) stays empty: the default
  limits: Object.fromEntries(LIMIT_WORDS.map((l) => [l.key, n.limits[l.key] === undefined ? "" : String(n.limits[l.key])])) as Limits,
});
/** The limits a person typed, as numbers; an empty box keeps the default. */
const limitsOfForm = (l: Limits) => Object.fromEntries(Object.entries(l).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)]));

/** The form a name is added and changed with. `old`: the name being changed, whose name stays as it is. */
function NameForm({ list, old, answer, onSaved, onCancel }: { list: NameList; old?: TellName; answer?: JobSetting; onSaved: () => void; onCancel?: () => void }) {
  const [form, setForm] = useState<Form>(old ? formOf(old, list.modes) : { ...EMPTY, name: list.names.length ? "" : list.chatName });
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }));
  const problem = nameProblem(form, list.modes, list.rules);
  const id = old ? `name-${old.name}` : "name-new";
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.saveName({ name: form.name.trim(), mode: form.mode, access: form.access, characters: form.access === "list" ? form.characters : "", on: form.on, greeting: form.greeting, limits: limitsOfForm(form.limits), ...(form.access === "staff" && form.level.trim() ? { level: Number(form.level) } : {}), ...(list.eventKinds?.length ? { events: form.events } : {}), ...(list.words?.[form.mode] ? { starts: form.starts } : {}) });
      toast.success(old ? `${form.name} is saved.` : `${form.name.trim()} is added.`);
      // a cents limit that cannot be applied to the model that answers is said now, not found later (#288)
      const unpriced = unpricedLimitText({ ...old?.limits, ...limitsOfForm(form.limits) }, answer);
      if (unpriced) toast.warning(`${form.name.trim()}: ${unpriced}`);
      if (!old) setForm(EMPTY);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };
  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-name`}>Name in game</Label>
          <Input id={`${id}-name`} className="w-56" maxLength={40} placeholder={list.chatName || "Support"} disabled={old !== undefined} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-mode`}>Mode</Label>
          <Select value={form.mode} onValueChange={(mode) => set({ mode })}>
            <SelectTrigger id={`${id}-mode`} className="w-48" aria-label="Mode">
              <SelectValue placeholder="Choose a mode" />
            </SelectTrigger>
            <SelectContent>
              {list.modes
                .filter((m) => m.inside)
                .map((m) => (
                  <SelectItem key={m.name} value={m.name}>
                    {m.title}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-access`}>Who may use it</Label>
          <Select value={form.access} onValueChange={(access) => set({ access })}>
            <SelectTrigger id={`${id}-access`} className="w-60" aria-label="Who may use it">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACCESS.map((a) => (
                <SelectItem key={a} value={a}>
                  {ACCESS_WORDS[a].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={form.on} onChange={(e) => set({ on: e.target.checked })} />
          Switched on
        </label>
      </div>
      <p className="text-sm text-muted-foreground">{accessWords(form.access).means}</p>
      {list.words?.[form.mode] ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-starts`}>What a tell may start</Label>
          <Select value={form.starts} onValueChange={(starts) => set({ starts })}>
            <SelectTrigger id={`${id}-starts`} className="w-60" aria-label="What a tell may start">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STARTS.map((s) => (
                <SelectItem key={s} value={s}>
                  {STARTS_WORDS[s].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-muted-foreground">{startsWords(form.starts).means}</span>
        </div>
      ) : null}
      {form.access === "staff" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-level`}>Lowest admin level</Label>
          <Input id={`${id}-level`} className="w-40" type="number" inputMode="numeric" min={0} max={100} placeholder="any admin" value={form.level} onChange={(e) => set({ level: e.target.value })} />
          <span className="text-xs text-muted-foreground">The AdminLevel of the game&apos;s admin table. Empty or 0: any account in the table. A game whose bridge does not report levels refuses everyone when this is set.</span>
        </div>
      ) : null}
      {form.access === "list" ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-characters`}>Characters who may use it</Label>
          <Input id={`${id}-characters`} className="max-w-xl" placeholder="kira, tobin" value={form.characters} onChange={(e) => set({ characters: e.target.value })} />
          <span className="text-xs text-muted-foreground">First names, separated by commas or spaces.</span>
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-greeting`}>Greeting</Label>
        <Input id={`${id}-greeting`} className="max-w-xl" maxLength={200} placeholder="Hello. Tell me what happened, and I will look into it." value={form.greeting} onChange={(e) => set({ greeting: e.target.value })} />
        <span className="text-xs text-muted-foreground">One line the name opens a conversation with, when this application answers it: a new conversation, or a player back after the name's hours away.</span>
      </div>
      <div className="flex flex-col gap-2 rounded-md border p-3">
        <p className="text-sm font-medium">Its turns</p>
        <p className="text-sm text-muted-foreground">This application's own agent answers the name's tells, with the mode's tools, for the player who asked and nobody else.</p>
        {list.eventKinds && list.eventKinds.length > 0 && list.modes.find((m) => m.name === form.mode)?.events === true ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">The game's events that start a turn of this name</legend>
            <p className="text-xs text-muted-foreground">Each event starts at most one turn, about the character it names, only when this name takes a tell from that character and while the mode's agent is on, inside the turns a day started by events below. The turn's answer is not sent to anyone: it is its note on the Turns page. None ticked: events start nothing.</p>
            {list.eventKinds.map((k) => (
              <label key={k.kind} className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1" checked={form.events.includes(k.kind)} onChange={(e) => set({ events: e.target.checked ? [...form.events, k.kind] : form.events.filter((x) => x !== k.kind) })} />
                <span>
                  <span className="font-medium">{k.label}</span>
                  <span className="block text-xs text-muted-foreground">{k.means}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LIMIT_WORDS.map((l) => (
            <div key={l.key} className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-${l.key}`}>{l.label}</Label>
              <Input id={`${id}-${l.key}`} type="number" inputMode="numeric" min={l.min} max={l.max} placeholder="default" value={form.limits[l.key]} onChange={(e) => set({ limits: { ...form.limits, [l.key]: e.target.value } })} />
              <span className="text-xs text-muted-foreground">{l.means}</span>
            </div>
          ))}
        </div>
      </div>
      {problem && (form.name || form.mode) ? (
        <p className="text-sm text-amber-700 dark:text-amber-400" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || problem !== undefined}>
          {old ? "Save" : "Add this name"}
        </Button>
        {onCancel ? (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function NameRow({ name, list, answer, onChanged }: { name: TellName; list: NameList; answer?: JobSetting; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const mode = list.modes.find((m) => m.name === name.mode);
  const chatNames = list.chatNames?.length ? list.chatNames : [list.chatName];
  const written = chatNames.some((n) => n.toLowerCase() === name.name.toLowerCase());
  const remove = async () => {
    setBusy(true);
    try {
      await api.removeName(name.name);
      toast.success(`${name.name} is removed. The tells it took stay on the Tells page.`);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
    setAsking(false);
  };
  // Every player's kept conversation with this name (issue #217): the next turns start afresh. Notes are kept.
  const forget = async () => {
    setBusy(true);
    try {
      const r = await api.forgetSessions({ name: name.name });
      toast.success(`${name.name}: ${r.forgotten} kept conversation${r.forgotten === 1 ? "" : "s"} forgotten. Notes about players are kept.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <li className="flex flex-col gap-3 p-4" id={name.name.toLowerCase()}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-base font-medium">{name.name}</span>
        {name.on ? <Badge>switched on</Badge> : <Badge variant="outline">switched off</Badge>}
        {name.answers ? null : <Badge variant="destructive">waiting for a person</Badge>}
        {rulesetNote(name, mode, list.rules) ? <Badge variant="destructive">refused by the ruleset</Badge> : null}
        <span className="text-sm">
          <Link className="underline underline-offset-4" to={`/modes#${name.mode}`}>
            {mode?.title ?? name.mode}
          </Link>{" "}
          mode, for {accessText(name)}
        </span>
        {name.starts === "words" ? <Badge variant="secondary">{STARTS_WORDS.words.label}</Badge> : null}
        <Link className="text-sm text-muted-foreground underline-offset-4 hover:underline" to={`/tells?name=${encodeURIComponent(name.name)}`}>
          its tells
        </Link>
        {name.answers ? (
          <>
            <Link className="text-sm text-muted-foreground underline-offset-4 hover:underline" to={`/turns?name=${encodeURIComponent(name.name)}`}>
              its turns
            </Link>
            <Link className="text-sm text-muted-foreground underline-offset-4 hover:underline" to={`/prompts#name-${name.name.toLowerCase()}`}>
              its prompt
            </Link>
            <Link className="text-sm text-muted-foreground underline-offset-4 hover:underline" to="/memory">
              its lessons
            </Link>
          </>
        ) : null}
      </div>
      {rulesetNote(name, mode, list.rules) ? (
        <p className="text-sm text-destructive" role="note">
          {rulesetNote(name, mode, list.rules)}{" "}
          <Link className="underline underline-offset-4" to="/rules">
            Rules
          </Link>
        </p>
      ) : null}
      {keptNote(name, list.modes) ? (
        <p className="text-sm text-amber-700 dark:text-amber-400" role="note">
          {keptNote(name, list.modes)}{" "}
          {name.mode === "author" ? (
            <Link className="underline underline-offset-4" to="/studio">
              Studio
            </Link>
          ) : null}
        </p>
      ) : null}
      {name.answers ? (
        <p className="text-sm text-muted-foreground">
          Each answer at most {name.limits.seconds} seconds and {name.limits.calls} tool calls{name.limits.cost ? ` and ${name.limits.cost} cents` : ""}; {name.limits.perDay} answers for one player in a day
          {name.limits.dayTokens ? `; ${name.limits.dayTokens.toLocaleString("en")} tokens a day for the name` : ""}
          {name.limits.dayCost ? `; ${name.limits.dayCost.toLocaleString("en")} cents a day for the name` : ""}
          {mode?.events && list.eventKinds?.length
            ? `; the game's events: ${name.events?.length ? name.events.map((e) => list.eventKinds?.find((k) => k.kind === e)?.label.toLowerCase() ?? e).join(", ") : "none chosen"}`
            : ""}
          {mode?.events
            ? `; ${name.limits.eventsPerDay ? `${name.limits.eventsPerDay} turns a day started by the game's events, while its mode's agent is on${name.on ? "" : " (switched off for players' tells: events still reach it)"}` : "the game's events start no turn (0 a day)"}`
            : ""}
          . A conversation keeps its newest {name.limits.keepTurns} turns word for word and is summarised past {name.limits.summariseAfter}
          {name.limits.idleHours ? `, or when a player is back after ${name.limits.idleHours} hours` : ""}; one nobody used for {name.limits.keepDays} days is forgotten.
        </p>
      ) : null}
      {name.answers ? null : (
        <p className="text-sm text-amber-700 dark:text-amber-400" role="alert">
          {waitingText(name)}
          {mode?.inside ? "" : ` The ${mode?.title ?? name.mode} mode cannot be answered here: choose another.`}
          {list.actions ? " Press Change, check it, and save it." : ""}
        </p>
      )}
      {name.answers && unpricedLimitText(name.limits, answer) ? (
        <p className="text-sm text-amber-700 dark:text-amber-400" role="alert">
          {unpricedLimitText(name.limits, answer)}{" "}
          <Link className="underline underline-offset-4" to="/settings">
            Settings
          </Link>
        </p>
      ) : null}
      {name.greeting ? <p className="text-sm text-muted-foreground">Greeting: {name.greeting}</p> : null}
      {written ? null : (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          The game&apos;s chat server writes tells for {chatNames.join(", ")} only. A tell to {name.name} reaches nobody until the game&apos;s setting agentChatName lists it, and this service&apos;s setting chatNames too.
        </p>
      )}
      {mode ? null : <p className="text-sm text-amber-700 dark:text-amber-400">This server has no mode called {name.mode}: choose another.</p>}
      <p className="text-xs text-muted-foreground">
        Saved {when(name.updated)} by {name.updatedBy ?? "someone"}.
      </p>
      {!list.actions ? null : editing ? (
        <NameForm
          list={list}
          old={name}
          answer={answer}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
          onCancel={() => setEditing(false)}
        />
      ) : asking ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">Tells to {name.name} will then be recorded as refused: no such name. To stop it for a while, switch it off instead.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void remove()}>
              Remove {name.name}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            Change
          </Button>
          <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
            Remove
          </Button>
          {name.answers ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void forget()}>
              Forget its conversations
            </Button>
          ) : null}
        </div>
      )}
    </li>
  );
}

/**
 * The model that answers players, when it is known to be too small for it (the Studio's list): said here as well as on
 * Settings, because a name answered here is where players meet it. Nothing is shown when the Studio does not answer.
 */
function AnswerModelWarning({ list }: { list: NameList }) {
  const settings = useLoad(() => studio.settings().catch(() => undefined), []);
  const job = settings.data?.jobs.find((j) => j.job === "answer");
  if (!job?.warning || !list.names.some((n) => n.answers)) return null;
  return (
    <p className="rounded-lg border border-destructive p-3 text-sm text-destructive">
      The names answered here are answered by {job.model}. {job.warning}{" "}
      <Link className="underline underline-offset-4" to="/settings">
        Choose another model on Settings
      </Link>
      .
    </p>
  );
}

export function NamesPage() {
  const loaded = useLoad(() => api.names(), []);
  // The model that answers players here: whether it has a price, for the names' cents limits (#288). The Studio may not answer.
  const settings = useLoad(() => studio.settings().catch(() => undefined), []);
  const answer = settings.data?.jobs.find((j) => j.job === "answer");
  return (
    <Page title="Names" hint="The names players can tell in game. Each is bound to one mode and says who may use it: the service decides where a tell goes from this page and from what the game says about the sender, never from the tell's words.">
      <Loading of={loaded}>
        {(list: NameList) => (
          <>
            <p className="text-sm text-muted-foreground">
              {intakeText(list.intake)} Every tell and what was decided about it is on the{" "}
              <Link className="underline underline-offset-4" to="/tells">
                Tells page
              </Link>
              .
            </p>
            {waitingNamesText(list.names) ? (
              <p className="rounded-lg border border-amber-500/60 bg-amber-500/10 p-3 text-sm" role="alert">
                {waitingNamesText(list.names)}
              </p>
            ) : null}
            <AnswerModelWarning list={list} />
            <Section title="The names of this server">
              {list.names.length ? (
                <ul className="flex flex-col divide-y rounded-lg border">
                  {list.names.map((n) => (
                    <NameRow key={n.name} name={n} list={list} answer={answer} onChanged={loaded.reload} />
                  ))}
                </ul>
              ) : (
                <Empty>
                  No name is set up yet, so every tell is recorded as refused: no such name. The game&apos;s chat server writes tells for the name {list.chatName}: add it below, bound to the mode its tells should reach.
                </Empty>
              )}
            </Section>
            {list.actions ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Add a name</CardTitle>
                  <CardDescription>
                    The name must be one the game&apos;s chat server writes tells for: {(list.chatNames?.length ? list.chatNames : [list.chatName]).join(", ")} (the game&apos;s setting agentChatName). A mode that holds every tool can never be bound to a name everyone may use; the Sandbox, which gives the one who asks what they ask for, only as widely as this server&apos;s ruleset lets it (the Rules page).
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <NameForm list={list} answer={answer} onSaved={loaded.reload} />
                </CardContent>
              </Card>
            ) : (
              <ActionsOff />
            )}
          </>
        )}
      </Loading>
    </Page>
  );
}

const ANY = "any";

export function TellsPage() {
  const [params, setParams] = useSearchParams();
  const name = params.get("name") ?? "";
  const decision = params.get("decision") ?? "";
  const query = new URLSearchParams();
  if (name) query.set("name", name);
  if (decision) query.set("decision", decision);
  query.set("limit", "300");
  const tells = useLoad(() => api.get<Tell[]>(`tells?${query}`), [params.toString()]);
  const names = useLoad(() => api.names().catch(() => undefined), []);
  const pick = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== ANY) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };
  return (
    <Page title="Tells" hint="Every tell a player sent to one of this server's names, newest first: who sent it, the name it went to, or why it was refused. A routed tell became a turn: its answer is on the Turns page.">
      {names.data ? <p className="text-sm text-muted-foreground">{intakeText(names.data.intake)}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={name || ANY} onValueChange={(v) => pick("name", v)}>
          <SelectTrigger className="w-52" aria-label="Name">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Every name</SelectItem>
            {(names.data?.names ?? []).map((n) => (
              <SelectItem key={n.name} value={n.name}>
                {n.name}
              </SelectItem>
            ))}
            {name && !names.data?.names.some((n) => n.name.toLowerCase() === name.toLowerCase()) ? <SelectItem value={name}>{name}</SelectItem> : null}
          </SelectContent>
        </Select>
        <Select value={decision || ANY} onValueChange={(v) => pick("decision", v)}>
          <SelectTrigger className="w-52" aria-label="Decision">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Routed and refused</SelectItem>
            <SelectItem value="routed">Routed to a name</SelectItem>
            <SelectItem value="refused">Refused</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Loading of={tells}>
        {(rows) =>
          rows.length ? (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>From</TableHead>
                    <TableHead>To</TableHead>
                    <TableHead className="w-1/3">What they wrote</TableHead>
                    <TableHead className="w-1/3">Decision</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((t) => (
                    <TableRow key={t.n} className="align-top">
                      <TableCell className="text-muted-foreground" title={t.ts}>
                        {when(t.ts)}
                      </TableCell>
                      <TableCell>
                        <PlayerLink player={t.from} />
                        {t.where ? <div className="text-xs text-muted-foreground">{t.where}</div> : null}
                      </TableCell>
                      <TableCell>{t.name ?? t.to}</TableCell>
                      <TableCell className="whitespace-normal break-words">{t.text || <span className="text-muted-foreground">(nothing)</span>}</TableCell>
                      <TableCell className="whitespace-normal">
                        <Badge variant={t.decision === "routed" ? "default" : "outline"}>{decisionText(t)}</Badge>
                        <div className="pt-1 text-sm text-muted-foreground">
                          {answeredHere(t) ? (
                            <Link className="underline underline-offset-4" to={`/turns?player=${encodeURIComponent(t.from)}`}>
                              Answered by this application: its turn
                            </Link>
                          ) : t.decision === "routed" ? (
                            "Recorded only, before every name was answered here: nothing here answered it."
                          ) : (
                            `${t.note.charAt(0).toUpperCase()}${t.note.slice(1)}.`
                          )}
                          {t.answered ? ` The sender was told why at ${when(t.answered)}.` : ""}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty>{name || decision ? "No tells match." : "No tell has been taken in yet. A tell written before this service first started is not read."}</Empty>
          )
        }
      </Loading>
    </Page>
  );
}
