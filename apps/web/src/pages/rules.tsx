// Rules: what this server allows at all, for everyone (#322). One choice, Official, Relaxed or Custom,
// and under Custom each switch. The service holds each switch on every call; loosening asks for the
// web application's password again, and an open deployment sets it in the configuration instead.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAgain } from "@/components/password-again";
import { TestCharacters } from "@/components/agent-parts";
import { useScrollToHash } from "@/hooks/use-scroll-to-hash";
import { api, type ModeList } from "@/lib/api";
import { useHas } from "@/lib/server";
import { when } from "@/lib/format";
import { useLoad } from "@/lib/live";
import { choiceButton, loosens, rulesSource, wouldChange, type RulesView } from "@/lib/rules";
import { ActionsOff } from "@/pages/operate";

type Change = { ruleset?: string | null; switches?: Record<string, string> };

function useSave(onSaved: (v: RulesView) => void) {
  const again = useAgain();
  const [busy, setBusy] = useState(false);
  const save = async (change: Change) => {
    setBusy(true);
    try {
      const v = await again((password) => api.saveRuleset({ ...change, ...(password ? { password } : {}) }));
      onSaved(v);
      toast.success(v.line ? `${v.line[0]?.toUpperCase()}${v.line.slice(1)}. It holds from the next call on.` : "Saved.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return { save, busy };
}

/**
 * The switches a server can use (#330): a rehearsal needs stories, and the test list a Tester key. One that cannot hold
 * anything on this server is not shown, here or in what a ruleset would change.
 */
export function useShownSwitches(): (v: RulesView) => RulesView {
  const there = useHas();
  const modes = useLoad(() => api.modes().catch(() => undefined), []);
  const tester = Boolean(modes.data?.modes.some((m) => m.name === "qa" && m.testCharacters));
  return (v) => ({ ...v, switches: v.switches.filter((s) => (s.id !== "rehearsals" || there("stories")) && (s.id !== "testList" || tester)) });
}

/** The three rulesets, each with what choosing it would change. */
export function Choice({ v: all, onSaved }: { v: RulesView; onSaved: (v: RulesView) => void }) {
  const { save, busy } = useSave(onSaved);
  const v = useShownSwitches()(all);
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {v.rulesets.map((r) => {
        const current = v.ruleset === r.id;
        const changes = r.id === "custom" ? [] : wouldChange(v, r.id);
        return (
          <Card key={r.id} className={current ? "border-primary" : undefined} aria-current={current ? "true" : undefined}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                {r.label}
                {current ? <Badge>This server</Badge> : null}
              </CardTitle>
              <CardDescription>{r.means}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {r.id === "custom" ? (
                <p className="text-sm">{current ? "Choose each switch below." : `Every switch starts as it is now, under ${v.rulesets.find((x) => x.id === v.ruleset)?.label ?? v.ruleset}, and you change the ones you want.`}</p>
              ) : current ? null : changes.length ? (
                <div className="flex flex-col gap-1">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Choosing it changes</p>
                  <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
                    {changes.map((c) => (
                      <li key={c.title}>
                        {c.title}: {c.from} → {c.to}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-sm">Choosing it changes no switch: they are already as it sets them.</p>
              )}
              {choiceButton(v, r) ? (
                <Button size="sm" variant={r.id === "relaxed" ? "outline" : "default"} disabled={busy} onClick={() => void save({ ruleset: r.id })}>
                  {choiceButton(v, r)}
                </Button>
              ) : null}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

/** One switch: what it does, its value, what each value means, and what a person sees when it refuses. */
function SwitchCard({ s, v, onSaved }: { s: RulesView["switches"][number]; v: RulesView; onSaved: (v: RulesView) => void }) {
  const { save, busy } = useSave(onSaved);
  const value = s.values.find((x) => x.value === s.value);
  const editable = v.actions && v.ruleset === "custom";
  return (
    <Card id={`switch-${s.id}`} className="scroll-mt-4">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {s.title}
          {editable ? null : <Badge variant="secondary">{value?.label ?? s.value}</Badge>}
          {s.held ? null : <Badge variant="outline">Not held by this version yet</Badge>}
        </CardTitle>
        <CardDescription>{s.what}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor={`value-${s.id}`} className="sr-only">
              {s.title}
            </Label>
            <Select value={s.value} disabled={busy} onValueChange={(x) => void save({ switches: { [s.id]: x } })}>
              <SelectTrigger id={`value-${s.id}`} className="w-64" aria-label={s.title}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {s.values.map((x) => (
                  <SelectItem key={x.value} value={x.value}>
                    {x.label}
                    {loosens(s, x.value) ? " (asks for the password)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
          {s.values.map((x) => (
            <div key={x.value} className="contents">
              <dt className={x.value === s.value ? "font-medium" : "text-muted-foreground"}>
                {x.label}
                {x.value === s.official ? " (Official)" : x.value === s.relaxed ? " (Relaxed)" : ""}
              </dt>
              <dd className={x.value === s.value ? "" : "text-muted-foreground"}>{x.means}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm">
          <span className="font-medium">When it refuses: </span>
          {s.refuses}
        </p>
        <p className="text-xs text-muted-foreground">
          {s.held ? "Checked " : "Saved and shown now; checked once this part is built: "}
          {s.heldWhere.charAt(0).toLowerCase() + s.heldWhere.slice(1)}
        </p>
      </CardContent>
    </Card>
  );
}

export function RulesPage() {
  const loaded = useLoad(() => api.ruleset(), []);
  const shown = useShownSwitches();
  const [saved, setSaved] = useState<RulesView>();
  useEffect(() => setSaved(undefined), [loaded.data]);
  const { save, busy } = useSave(setSaved);
  return (
    <Page
      title="Rules"
      hint="Choose what this server allows at all, for its agents, for the people who run it and for the programs connected to it: Official, Relaxed, or under Custom each switch on its own. Below them is the list of test characters. Every switch is checked on every call; none is a sentence in a prompt."
    >
      <Loading of={loaded}>
        {(first: RulesView) => {
          const v = shown(saved ?? first);
          const now = v.rulesets.find((r) => r.id === v.ruleset);
          return (
            <>
              {v.actions ? null : <ActionsOff />}
              <Section title="This server's ruleset">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg">{now?.label ?? v.ruleset}</CardTitle>
                    <CardDescription>{now?.means}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <p className="text-sm">{rulesSource(v, when)}</p>
                    {(v.notes ?? []).map((n) => (
                      <p key={n} className="text-sm text-amber-600 dark:text-amber-400" role="note">
                        {n}
                      </p>
                    ))}
                    {v.open ? (
                      <p className="text-sm text-amber-600 dark:text-amber-400" role="note">
                        This web application has no password, so here a rule can be made stricter and never looser: a choice that loosens one is refused. To loosen them, whoever runs this application sets SWG_MCP_RULESET (official,
                        relaxed or custom; under custom, the rules in the settings file) and then presses &quot;Use the configuration&quot; here, or sets a password (SWG_MCP_WEB_PASSWORD), which this page then asks for.
                      </p>
                    ) : v.access === "private" ? (
                      <p className="text-xs text-muted-foreground">This web application is declared private (SWG_MCP_WEB=private): only the owner can reach it, so making the rules looser asks for nothing more. Every change is recorded with who made it.</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">Making the rules looser (Relaxed, or a switch toward it) asks for the web application&apos;s password again. Making them stricter asks nothing.</p>
                    )}
                    {v.actions && v.from === "saved" ? (
                      <div>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void save({ ruleset: null })} title="Take away what was saved here: the configuration's ruleset, or Official, stands">
                          Use the configuration
                        </Button>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </Section>
              <Section title="Choose">
                <Choice v={v} onSaved={setSaved} />
              </Section>
              <Section title={v.ruleset === "custom" ? "The switches: choose each" : `The switches, as ${now?.label ?? v.ruleset} sets them`}>
                <div className="flex flex-col gap-4">
                  {v.switches.map((s) => (
                    <SwitchCard key={s.id} s={s} v={v} onSaved={setSaved} />
                  ))}
                </div>
              </Section>
              <TestList />
            </>
          );
        }}
      </Loading>
    </Page>
  );
}

/**
 * The test list (#328: from the Modes page): who a Tester key may change, and who the ruleset exempts. Kept with the QA
 * mode's settings; a server whose driver has no tester has none.
 */
function TestList() {
  const modes = useLoad(() => api.modes().catch(() => undefined), []);
  const [saved, setSaved] = useState<ModeList>();
  useEffect(() => setSaved(undefined), [modes.data]);
  const list = saved ?? modes.data;
  const qa = list?.modes.find((m) => m.name === "qa" && m.testCharacters);
  useScrollToHash(Boolean(qa));
  if (!list || !qa) return null;
  return (
    <section id="test-list" className="flex scroll-mt-4 flex-col gap-3">
      <h2 className="text-sm font-medium">The test list</h2>
      <Card>
        <CardContent className="flex flex-col gap-2 pt-6">
          <p className="text-sm">
            Characters made for trying a change: a coding agent with a Tester key may change them and nobody else, and the ruleset&apos;s switches do not hold them. Put the characters of a test account here, never a player&apos;s. A protected
            character cannot be one.
          </p>
          <TestCharacters mode={qa} actions={list.actions} onSaved={setSaved} />
        </CardContent>
      </Card>
    </section>
  );
}
