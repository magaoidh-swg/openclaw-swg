// Prompts: the text each of the Studio's jobs and each name answered here works from, in versions.
// A person edits it, saves a version, reads the difference, makes one live, and goes back to an
// earlier one or the built-in one (a name's is its mode's prompt). Nothing is deleted. What a job or
// a name may do is not in its prompt: a header no version changes is written above it, and the
// role's tools and limits in the service hold the limit.
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useScrollToHash } from "@/hooks/use-scroll-to-hash";
import { api, studio, type BuiltInPrompt, type NamePromptView, type PromptSlotView, type PromptsView } from "@/lib/api";
import { ago, when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { diffLines, diffWords, foldDiff, promptStanding } from "@/lib/prompts";
import { cn } from "@/lib/utils";

/** Two texts line by line: what was taken out, and what was added. */
function Diff({ before, after, label }: { before: string; after: string; label: string }) {
  const d = diffLines(before, after);
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground">
        {label}: {diffWords(d)}.
      </p>
      <pre className="max-h-96 overflow-auto rounded-md border bg-muted/30 p-2 text-xs leading-5 whitespace-pre-wrap">
        {foldDiff(d).map((l, i) =>
          l.kind === "skip" ? (
            <div key={i} className="text-muted-foreground italic">
              {`  … ${l.count} line${l.count === 1 ? "" : "s"} the same`}
            </div>
          ) : (
            <div key={i} className={cn(l.kind === "add" && "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", l.kind === "del" && "bg-red-500/15 text-red-800 line-through dark:text-red-300")}>
              {l.kind === "add" ? "+ " : l.kind === "del" ? "- " : "  "}
              {l.text || " "}
            </div>
          ),
        )}
      </pre>
    </div>
  );
}

/** What a card shows of a prompt that is not a person's: its built-in text and hash, what the service writes above it, and its latest runs. */
interface Slot {
  slot: string;
  /** The card's anchor: the job ("story"), or name-<name> */
  id: string;
  label: string;
  text: string;
  hash: string;
  /** What is above the text, which no version changes. */
  header: string;
  runs: Array<{ at: string; prompt: string; ok: boolean; turn?: number }>;
}

const JOB_HEADER =
  "Below a header the Studio writes, which no version changes: the job is connected as the author role, reads the game and the canon, saves drafts, and cannot approve anything or change the game. A text that says otherwise changes nothing it may do.";
const NAME_HEADER =
  "Below the service's part, which no version changes: who the turn answers and its limits, the mode's tools and limits, and the rules every agent connected to this server is told, with the list of guides. A text that says otherwise changes nothing the name may do: the service refuses the call.";

const jobSlot = (b: BuiltInPrompt): Slot => ({ slot: b.slot, id: b.job, label: b.label, text: b.text, hash: b.hash, header: JOB_HEADER, runs: b.runs });
const nameSlot = (n: NamePromptView): Slot => ({ slot: n.slot, id: `name-${n.name.toLowerCase()}`, label: `${n.name} (the ${n.mode} mode)`, text: n.text, hash: n.hash, header: NAME_HEADER, runs: n.runs });

function SlotCard({ builtIn, view, actions, onSaved }: { builtIn: Slot; view: PromptSlotView; actions: boolean; onSaved: (v: PromptSlotView) => void }) {
  const standing = promptStanding(builtIn, view.versions, view.live);
  const [text, setText] = useState(standing.text);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState<{ version: number; against: "live" | "built-in" }>();
  const act = async (work: () => Promise<PromptSlotView>, done: string) => {
    setBusy(true);
    try {
      onSaved(await work());
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const shown = compare ? view.versions.find((v) => v.version === compare.version) : undefined;
  return (
    <Card id={builtIn.id} className="scroll-mt-4">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {builtIn.label} <Badge variant={standing.current ? "default" : "secondary"}>{standing.words}</Badge>
        </CardTitle>
        <CardDescription>
          {view.live ? `Live since ${when(view.live.since)}, made live by ${view.live.by}. ` : "No version is live: the job uses the text this release ships. "}
          The next run of the job reads it; a run that has started keeps the text it started with.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {standing.builtInChanged && standing.current ? (
          <div role="alert" className="flex flex-col gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2">
            <p>
              <span className="font-medium">The built-in text changed</span> since version {standing.current.version} was written from it: a release brought a new one. Nothing changed by itself: the job still uses version {standing.current.version}. Read what the release changed, and write a new version from it, or go back to
              the built-in one.
            </p>
            <Diff before={view.versions.find((v) => v.version === standing.current?.version)?.text ?? ""} after={builtIn.text} label={`Version ${standing.current.version} against the new built-in text`} />
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label className="font-medium" htmlFor={`text-${builtIn.id}`}>
            The text
          </label>
          <p className="text-xs text-muted-foreground">{builtIn.header}</p>
          <Textarea id={`text-${builtIn.id}`} rows={14} maxLength={8000} className="font-mono text-xs" value={text} disabled={!actions} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <Input className="w-full md:w-96" aria-label="Why (optional)" placeholder="Why, in a few words (optional)" maxLength={300} value={why} disabled={!actions} onChange={(e) => setWhy(e.target.value)} />
            <Button
              size="sm"
              disabled={busy || !actions || !text.trim() || text === standing.text}
              onClick={() =>
                void act(async () => {
                  const v = await api.savePrompt(builtIn.slot, { text, base: builtIn.hash, ...(why.trim() ? { why: why.trim() } : {}) });
                  setWhy("");
                  return v;
                }, "Saved as a new version. It is not live until you make it live.")
              }
            >
              Save as a new version
            </Button>
            {text !== standing.text ? (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setText(standing.text)}>
                Undo my edits
              </Button>
            ) : null}
            <span className="text-xs text-muted-foreground">{text.length.toLocaleString("en-US")} of 8,000 characters</span>
          </div>
          {text !== standing.text ? <Diff before={standing.text} after={text} label={`Your edit against ${standing.words}`} /> : null}
        </div>

        <div className="flex flex-col gap-2">
          <p className="font-medium">Versions</p>
          {view.versions.length ? (
            <div className="flex flex-col divide-y rounded-md border">
              {view.versions.map((v) => {
                const isLive = view.live?.version === v.version;
                return (
                  <div key={v.version} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <Badge variant={isLive ? "default" : "outline"}>
                      {`version ${v.version}`}
                      {isLive ? ", live" : ""}
                    </Badge>
                    <span className="text-muted-foreground">
                      {v.by}, {when(v.created)} ({ago(v.created)}){v.why ? `: ${v.why}` : ""}
                      {v.baseHash !== builtIn.hash ? " · written from an older built-in text" : ""}
                    </span>
                    <span className="ml-auto flex flex-wrap gap-2">
                      {!isLive ? (
                        <Button size="sm" variant="outline" disabled={busy || !actions} onClick={() => void act(() => api.setLivePrompt(builtIn.slot, v.version), `Version ${v.version} is live: the next run uses it`)}>
                          Make live
                        </Button>
                      ) : null}
                      {!isLive && view.live ? (
                        <Button size="sm" variant="ghost" onClick={() => setCompare(compare?.version === v.version && compare.against === "live" ? undefined : { version: v.version, against: "live" })}>
                          Against the live one
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" onClick={() => setCompare(compare?.version === v.version && compare.against === "built-in" ? undefined : { version: v.version, against: "built-in" })}>
                        Against the built-in one
                      </Button>
                      <Button size="sm" variant="ghost" disabled={!actions} onClick={() => setText(v.text)}>
                        Edit from it
                      </Button>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty>No version yet: the job uses the built-in text. Edit it above and save it as a version.</Empty>
          )}
          {shown && compare ? (
            <Diff before={compare.against === "live" ? standing.text : builtIn.text} after={shown.text} label={`Version ${shown.version} against ${compare.against === "live" ? standing.words : "the built-in one"}`} />
          ) : null}
          {view.live ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={busy || !actions} onClick={() => void act(() => api.setLivePrompt(builtIn.slot, null), "Back to the built-in text: the next run uses it")}>
                Back to the built-in one
              </Button>
              <span className="text-xs text-muted-foreground">The versions stay, and any of them can be made live again.</span>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <p className="font-medium">Its latest runs</p>
          {builtIn.runs.length ? (
            <ul className="flex flex-col gap-0.5">
              {builtIn.runs.map((r, i) => (
                <li key={i} className="text-muted-foreground">
                  {when(r.at)}
                  {r.turn !== undefined ? (
                    <>
                      {" "}
                      (
                      <Link className="underline underline-offset-2" to={`/turns#turn-${r.turn}`}>
                        turn {r.turn}
                      </Link>
                      )
                    </>
                  ) : null}
                  : ran with <span className="text-foreground">{r.prompt === "not recorded" ? "a prompt not recorded (before versions were kept)" : r.prompt}</span>
                  {r.ok ? "" : ", and failed"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No run yet.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** The cards of one section: each slot with its stored versions, kept fresh after a save. */
function Cards({ slots, views, actions, saved, onSaved }: { slots: Slot[]; views: PromptsView; actions: boolean; saved: Record<string, PromptSlotView>; onSaved: (slot: string, v: PromptSlotView) => void }) {
  return (
    <div className="flex flex-col gap-4">
      {slots.map((b) => {
        const view = saved[b.slot] ?? [...views.slots, ...views.names].find((s) => s.slot === b.slot) ?? { slot: b.slot, versions: [] };
        return (
          <SlotCard
            // a new version or a new live one starts the editor again from what runs now
            key={`${b.slot}-${view.live?.version ?? 0}-${view.versions.length}`}
            builtIn={b}
            view={view}
            actions={actions}
            onSaved={(v) => onSaved(b.slot, v)}
          />
        );
      })}
    </div>
  );
}

export function PromptsPage() {
  const built = useLoad(() => studio.prompts(), []);
  const stored = useLoad(() => api.prompts(), []);
  const [saved, setSaved] = useState<Record<string, PromptSlotView>>({});
  // the Names page links to a name's card
  useScrollToHash(Boolean(stored.data));
  return (
    <Page
      title="Prompts"
      hint="The text each of the Studio's jobs and each name answered here works from. Save an edit as a version, read the difference, and make it live; an earlier version or the built-in one is a click away. What a job or a name may do is not in its prompt: the service holds that."
    >
      <Loading of={stored}>
        {(views: PromptsView) => (
          <>
            {!views.actions ? <p className="text-sm text-muted-foreground">This server does not let the web application change its prompts (SWG_MCP_WEB_ACTIONS): they can be read here.</p> : null}
            <Section title="The names in game">
              <p className="text-sm text-muted-foreground">
                What the runner's turns for each name answered here work from. A name starts with its mode's prompt; a version is this server's own. An agent connected from outside is given the mode's prompt, never these.
              </p>
              {views.names.length ? (
                <Cards
                  slots={views.names.map(nameSlot)}
                  views={views}
                  actions={views.actions}
                  saved={saved}
                  onSaved={(slot, v) => {
                    setSaved((s) => ({ ...s, [slot]: v }));
                    stored.reload();
                  }}
                />
              ) : (
                <Empty>
                  No name is answered here. On the <Link to="/names">Names page</Link>, a name with “Answered here” on gets a prompt of its own.
                </Empty>
              )}
            </Section>
            <Loading of={built}>
              {(jobs) => (
                <Section title="The Studio's jobs">
                  <Cards
                    slots={jobs.map(jobSlot)}
                    views={views}
                    actions={views.actions}
                    saved={saved}
                    onSaved={(slot, v) => {
                      setSaved((s) => ({ ...s, [slot]: v }));
                      built.reload();
                    }}
                  />
                </Section>
              )}
            </Loading>
          </>
        )}
      </Loading>
    </Page>
  );
}
