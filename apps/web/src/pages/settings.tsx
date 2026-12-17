// Settings: where the models come from, and which model does which job.
//
// A provider is reached with an API key, or for a local one with its address. A key is stored on
// the server, encrypted, and is never sent back here: the page shows only whether one is set and
// how it ends. Each job then names a provider, one of the models it lists, and an effort.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Empty, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, studio, type JobSetting, type Overview, type ProviderSetting, type StudioSettings, type VoiceExam } from "@/lib/api";
import { BUILDER_TONE, builderWords } from "@/lib/login";
import { ScheduleSettings } from "@/components/arc-schedule";
import { useHas } from "@/lib/server";
import { holidayRows, type HolidaysView } from "@/lib/holidays";
import { useLoad } from "@/lib/live";
import { Link } from "react-router";
import { useAgain } from "@/components/password-again";

const EFFORT_LABEL: Record<string, string> = { default: "the provider's default", low: "low: fastest, cheapest", medium: "medium", high: "high", xhigh: "extra high", max: "maximum: slowest, dearest" };
const SOURCE_LABEL: Record<string, string> = { settings: "chosen here", inherited: "follows Studio chat", environment: "from the server's own configuration" };

/** One provider: its key and its address. The key field is write-only. */
function ProviderCard({ provider, onSaved }: { provider: ProviderSetting; onSaved: (s: StudioSettings) => void }) {
  const [key, setKey] = useState("");
  const [url, setUrl] = useState(provider.base_url ?? "");
  const [busy, setBusy] = useState(false);
  // A key, or a new address its requests go to, asks for the web application's password again (#277).
  const again = useAgain();
  const save = async (change: { api_key?: string; base_url?: string; clear_key?: boolean }, done: string) => {
    setBusy(true);
    try {
      onSaved(await again((password) => studio.saveProvider(provider.id, { ...change, ...(password ? { password } : {}) })));
      setKey("");
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const usable = (!provider.needs_key || provider.has_key) && (!provider.needs_url || Boolean(provider.base_url));
  const showKey = provider.needs_key || provider.id === "compatible";
  const showUrl = provider.needs_url || provider.default_url !== null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {provider.label} <Badge variant={usable ? "default" : "outline"}>{usable ? "ready" : "not set up"}</Badge>
        </CardTitle>
        <CardDescription>{provider.help}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {showKey ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`key-${provider.id}`}>
              API key{" "}
              {provider.key_source === "settings" ? <span className="font-normal text-muted-foreground">(one is set, ending {provider.key_hint})</span> : null}
              {provider.key_source === "environment" ? <span className="font-normal text-muted-foreground">(from the server's own configuration; a key saved here is used instead)</span> : null}
            </Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id={`key-${provider.id}`}
                className="max-w-md"
                type="password"
                autoComplete="off"
                placeholder={provider.has_key ? "Paste a new key to replace it" : "Paste the key"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <Button disabled={busy || !key.trim()} onClick={() => save({ api_key: key.trim() }, "Key saved")}>
                Save key
              </Button>
              {provider.key_source === "settings" ? (
                <Button variant="outline" disabled={busy} onClick={() => save({ clear_key: true }, "Key removed")}>
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
        {showUrl ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`url-${provider.id}`}>Address</Label>
            <div className="flex flex-wrap gap-2">
              <Input id={`url-${provider.id}`} className="max-w-md" placeholder={provider.default_url ?? "http://…"} value={url} onChange={(e) => setUrl(e.target.value)} />
              <Button variant="outline" disabled={busy || url.trim() === (provider.base_url ?? "")} onClick={() => save({ base_url: url.trim() }, "Address saved")}>
                Save address
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * What the exam of a character's voice found. A made-up character with five facts and a setting is asked eight
 * questions, four it can answer and four it cannot; the Studio grades each reply by rule, with no model.
 */
function ExamResult({ exam }: { exam: VoiceExam }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className={exam.ok ? "" : "text-destructive"}>
        {exam.problem
          ? `The model could not be asked (${exam.seconds} s): ${exam.problem}`
          : `${exam.passed} of ${exam.total} passed in ${exam.seconds} s (${exam.model}). A character must answer from what it knows, and say that it does not know the rest.`}
      </p>
      {exam.answers.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Asked</TableHead>
              <TableHead>It said</TableHead>
              <TableHead>Result</TableHead>
              <TableHead className="text-right">Time</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {exam.answers.map((a) => (
              <TableRow key={a.question}>
                <TableCell className="max-w-56 whitespace-normal align-top">
                  {a.question}
                  <div className="text-xs text-muted-foreground">{a.about}</div>
                </TableCell>
                <TableCell className="max-w-96 whitespace-normal align-top">{a.reply || "(nothing)"}</TableCell>
                <TableCell className="max-w-64 whitespace-normal align-top">
                  <Badge variant={a.passed ? "secondary" : "destructive"}>{a.passed ? "passed" : "failed"}</Badge>
                  <div className="text-xs text-muted-foreground">{a.why}</div>
                </TableCell>
                <TableCell className="text-right align-top">{a.seconds} s</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </div>
  );
}

/** Whether a job already runs the model this product recommends for it. */
function isRecommended(job: JobSetting): boolean {
  const r = job.recommended;
  return Boolean(r && r.provider === job.provider && r.model === job.model && r.effort === job.effort);
}

/** One job: which provider, which of its models, how much effort; and a button that tries it. */
function JobCard({ job, providers, onSaved }: { job: JobSetting; providers: ProviderSetting[]; onSaved: (s: StudioSettings) => void }) {
  const [provider, setProvider] = useState(job.provider);
  const [model, setModel] = useState(job.model);
  const [effort, setEffort] = useState(job.effort);
  const [models, setModels] = useState<string[]>([]);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState<{ ok: boolean; seconds: number; text: string }>();
  const [exam, setExam] = useState<VoiceExam>();
  const kind = providers.find((p) => p.id === provider);
  useEffect(() => {
    let current = true;
    setProblem(undefined);
    studio.models(provider).then(
      (list) => {
        if (!current) return;
        setModels(list.models);
        setProblem(list.problem ?? undefined);
      },
      (e: unknown) => current && setProblem(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      current = false;
    };
  }, [provider]);
  const changed = provider !== job.provider || model !== job.model || effort !== job.effort || job.source !== "settings";
  const efforts = kind?.efforts ?? ["default"];
  const act = async (work: () => Promise<StudioSettings>, done: string) => {
    setBusy(true);
    try {
      onSaved(await work());
      setTried(undefined);
      setExam(undefined);
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {job.label} <Badge variant="secondary">{SOURCE_LABEL[job.source] ?? job.source}</Badge>
          {job.ready ? null : <Badge variant="destructive">cannot run</Badge>}
        </CardTitle>
        <CardDescription>{job.help}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {job.problem ? <p className="text-sm text-destructive">{job.problem}</p> : null}
        {job.warning ? <p className="text-sm text-destructive">{job.warning} Choose a hosted model: the recommended one is below when its key is set.</p> : null}
        {job.recommended && !isRecommended(job) ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">
              Recommended: {job.recommended.model} ({providers.find((p) => p.id === job.recommended?.provider)?.label ?? job.recommended.provider}), effort {EFFORT_LABEL[job.recommended.effort] ?? job.recommended.effort}.
            </span>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => { const r = job.recommended; if (r) void act(() => studio.saveJob(job.job, { provider: r.provider, model: r.model, effort: r.effort }), "Saved"); }}>
              Use it
            </Button>
          </div>
        ) : null}
        <div className="grid gap-3 md:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label>Provider</Label>
            <Select
              value={provider}
              onValueChange={(v) => {
                setProvider(v as JobSetting["provider"]);
                setModel("");
                setEffort("default");
              }}
            >
              <SelectTrigger aria-label={`${job.label} provider`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {providers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`model-${job.job}`}>Model</Label>
            {models.length ? (
              <Select value={models.includes(model) ? model : ""} onValueChange={setModel}>
                <SelectTrigger id={`model-${job.job}`} aria-label={`${job.label} model`}>
                  <SelectValue placeholder={model || "Choose a model"} />
                </SelectTrigger>
                <SelectContent>
                  {models.map((m) => (
                    <SelectItem key={m} value={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input id={`model-${job.job}`} aria-label={`${job.label} model`} placeholder="The model's id" value={model} onChange={(e) => setModel(e.target.value)} />
            )}
            {problem ? <span className="text-xs text-muted-foreground">Its models could not be listed: {problem}</span> : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Effort</Label>
            <Select value={efforts.includes(effort) ? effort : "default"} onValueChange={(v) => setEffort(v as JobSetting["effort"])}>
              <SelectTrigger aria-label={`${job.label} effort`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {efforts.map((e) => (
                  <SelectItem key={e} value={e}>
                    {EFFORT_LABEL[e] ?? e}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={busy || !model.trim() || !changed} onClick={() => act(() => studio.saveJob(job.job, { provider, model: model.trim(), effort }), "Saved")}>
            Save
          </Button>
          <Button
            variant="outline"
            disabled={busy || changed}
            title={changed ? "Save first" : undefined}
            onClick={async () => {
              setBusy(true);
              setTried(undefined);
              setExam(undefined);
              try {
                // the voice is tried with questions: can the model keep a character to what it knows
                if (job.job === "voice") setExam(await studio.examVoice());
                else setTried(await studio.tryJob(job.job));
              } catch (e) {
                toast.error(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? (job.job === "voice" ? "Asking eight questions…" : "Working…") : "Try it"}
          </Button>
          {job.source === "settings" ? (
            <Button variant="ghost" disabled={busy} onClick={() => act(() => studio.clearJob(job.job), job.job === "chat" ? "Back to the server's own configuration" : "It follows Studio chat again")}>
              {job.job === "chat" ? "Use the server's own configuration" : "Follow Studio chat"}
            </Button>
          ) : null}
        </div>
        {tried ? (
          <p className={tried.ok ? "text-sm" : "text-sm text-destructive"}>
            {tried.ok ? `It answered in ${tried.seconds} s: ` : `It did not answer (${tried.seconds} s): `}
            {tried.text}
          </p>
        ) : null}
        {exam ? <ExamResult exam={exam} /> : null}
      </CardContent>
    </Card>
  );
}

/**
 * The game's shipped holidays (issue #154): which this game was started with the keys for, which run
 * now, and the events of the canon that name each. Read from the game; nothing is set here.
 */
function HolidaysSection() {
  const view = useLoad(() => api.get<HolidaysView>("holidays"), []);
  const v = view.data;
  return (
    <Section title="Holidays">
      <p className="text-sm text-muted-foreground">
        The game ships its holidays complete: decorations, vendors, quests and gifts. A holiday can run only on a game started with its key in the game&apos;s configuration ([GameServer], set before the start). An event of the canon that names one starts it on its start and stops it on its end; a holiday no event names is left to the game, whose own controller starts it about ten minutes after a start when its key is on.
      </p>
      {view.error ? <Empty>The holidays could not be read: {view.error}</Empty> : null}
      {v ? (
        <Card>
          <CardContent className="flex flex-col gap-2 text-sm">
            {v.missing ? <p className="text-muted-foreground">{v.missing}</p> : null}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Holiday</TableHead>
                  <TableHead>Started with its key</TableHead>
                  <TableHead>Runs now</TableHead>
                  <TableHead>Events that name it</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {holidayRows(v).map((r) => (
                  <TableRow key={r.key}>
                    <TableCell>
                      <div className="font-medium">{r.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{r.key}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.started === "on" ? "default" : "secondary"}>{r.started}</Badge>
                    </TableCell>
                    <TableCell>{r.running === undefined ? "not known" : r.running ? "yes" : "no"}</TableCell>
                    <TableCell>
                      {r.events.length ? (
                        <ul>
                          {r.events.map((e) => (
                            <li key={e.id}>
                              <Link className="underline" to={`/canon/${e.id}`}>
                                {e.title}
                              </Link>
                              {e.inForce ? " (in force)" : ""}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <div className="text-xs text-muted-foreground">{r.rule}</div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </Section>
  );
}

/**
 * Whether the game was started with the character builder switched on (issue #267), from what its bridge says (bridge 8
 * and later). A game the service cannot ask (down, or a server with no GM bridge) shows nothing here.
 */
function BuilderSection() {
  const overview = useLoad(() => api.get<Overview>("overview"), []);
  const words = builderWords(overview.data?.bridge);
  if (!words) return null;
  return (
    <Section title="The character builder">
      <p className={`text-sm ${BUILDER_TONE[words.level]}`} role={words.level === "credits" || words.level === "on" ? "alert" : undefined}>
        {words.text}.
      </p>
    </Section>
  );
}

export function SettingsPage() {
  const there = useHas();
  const [settings, setSettings] = useState<StudioSettings>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    studio.settings().then(setSettings, (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <Page title="Settings" hint="Where the models come from, which model does which job, and whether arcs start by their schedules. Changes apply to the next request; nothing needs a restart.">
      {/* read from the game: a warning comes first */}
      <BuilderSection />
      {there("arcs") ? (
        <Section title="Arcs">
          <ScheduleSettings />
        </Section>
      ) : null}
      {problem ? <Empty>The studio service is not answering: {problem}</Empty> : null}
      {settings?.warnings?.length ? (
        <div className="flex flex-col gap-2">
          {settings.warnings.map((w) => (
            <p key={w} className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm" role="alert">
              {w}
            </p>
          ))}
        </div>
      ) : null}
      {settings ? (
        <>
          <Section title="A model for each job">
            <p className="text-sm text-muted-foreground">
              For the Studio's jobs (Studio chat, a story, an arc) this is what a new conversation starts with: the chat itself can change the provider, the model, the effort and thinking for each conversation. A character answering a player always uses the model chosen here.
            </p>
            {settings.jobs_note ? <p className="text-sm text-muted-foreground">{settings.jobs_note}</p> : null}
            <div className="flex flex-col gap-3">
              {settings.jobs.map((job) => (
                // remount when what is stored changes, so the fields show it
                <JobCard key={`${job.job}-${job.provider}-${job.model}-${job.effort}-${job.source}`} job={job} providers={settings.providers} onSaved={setSettings} />
              ))}
            </div>
          </Section>
          <Section title="Providers">
            <p className="text-sm text-muted-foreground">
              The recommended set-up is a hosted model with an API key: Claude first, xAI when only its key is set. A key is stored on the server, encrypted, and is never shown again: this page only says whether one is set. Signing in with a subscription (Claude, ChatGPT, Grok) instead of a key is not offered: Anthropic does not allow it for an application of your own, and xAI bills its API apart from its subscriptions. A model on your own machine can be used, and is marked on each job it is known to be too small for.
            </p>
            <div className="grid gap-3 lg:grid-cols-2">
              {settings.providers.map((provider) => (
                <ProviderCard key={`${provider.id}-${provider.has_key}-${provider.key_hint}-${provider.base_url}`} provider={provider} onSaved={setSettings} />
              ))}
            </div>
          </Section>
          <Section title="Set elsewhere">
            <Card>
              <CardContent className="flex flex-col divide-y text-sm">
                {settings.elsewhere.map(([what, where]) => (
                  <div key={what} className="grid gap-1 py-2 md:grid-cols-[18rem_1fr] md:gap-3">
                    <span className="font-medium">{what}</span>
                    <span className="text-muted-foreground">{where}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </Section>
        </>
      ) : null}
      {/* read from the game, not from the studio: shown when the studio does not answer too */}
      <HolidaysSection />
    </Page>
  );
}
