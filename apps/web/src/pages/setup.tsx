// The first-run setup (#329): from an empty installation to an agent that answers a tell, in five
// steps. Each step says what is true on this server now and is marked done when it is; nothing is
// set here that is not set on its own page too (Rules, Settings, Team). The service offers it on the
// first page while the store holds no name and no turn (packages/core/setup.ts); it is reachable from
// Settings at any time.
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { Page } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, studio, type NameList, type Overview, type StudioSettings } from "@/lib/api";
import { bridgeWords } from "@/lib/login";
import { useLoad } from "@/lib/live";
import { gameStep, setupSteps, SUGGESTED_NAMES, type StepId } from "@/lib/setup";
import { cn } from "@/lib/utils";
import { teamTitle } from "@/lib/team";
import { forwardedLine, FORWARDING_UNKNOWN, offeredName } from "@/lib/names";
import { NameForm } from "@/pages/names";
import { ACCESS_WORDS, accessOf, reachWords, type Reach, type WebAccess } from "@/lib/access";
import { ReachNotes } from "@/components/reach-notes";
import { Choice } from "@/pages/rules";
import { ProviderCard } from "@/pages/settings";

interface SetupView {
  names: number;
  turns: number;
  done: boolean;
  offered: boolean;
  open: boolean;
  /** How this web application is reached (#386). */
  access?: WebAccess;
  /** Who may reach it (#419): the address list and the address this page was seen from. */
  reach?: Reach;
}

/** Whether the first page opens the setup: undefined until the service has said. */
export function useSetupOffered(): boolean | undefined {
  const [offered, setOffered] = useState<boolean>();
  useEffect(() => {
    api.get<SetupView>("setup").then(
      (s) => setOffered(s.offered),
      () => setOffered(false),
    );
  }, []);
  return offered;
}

function StepCard({ n, title, done, now, open, onOpen, children }: { n: number; title: string; done: boolean; now: string; open: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <Card className={cn(done && !open && "opacity-80")}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <span className="text-muted-foreground tabular-nums">{n}.</span> {title}
          {done ? <Badge>done</Badge> : <Badge variant="outline">to do</Badge>}
          {open ? null : (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={onOpen}>
              {done ? "Show" : "Do it"}
            </Button>
          )}
        </CardTitle>
        <CardDescription className={done ? "" : "text-foreground"}>{now}</CardDescription>
      </CardHeader>
      {open ? <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent> : null}
    </Card>
  );
}

/** Who can reach this web application (#386), before the steps: what it lets this page do, and the three ways it can be set. */
function AccessCard({ access, reach }: { access: WebAccess | undefined; reach?: Reach }) {
  if (!access) return null;
  const now = ACCESS_WORDS[access];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          This web application: {now.title.toLowerCase()}
        </CardTitle>
        <CardDescription>{now.means}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-1 text-sm text-muted-foreground">
        <ReachNotes words={reachWords(access, reach)} />
        <p>The person who runs this application chooses one of three in its configuration; no page changes it:</p>
        <ul className="list-disc pl-5">
          <li>
            <span className="font-medium text-foreground">Behind a password</span> (<span className="font-mono text-xs">SWG_MCP_WEB_PASSWORD</span>): a sign-in, and the owner&apos;s controls ask for the password again.
          </li>
          <li>
            <span className="font-medium text-foreground">Declared private</span> (<span className="font-mono text-xs">SWG_MCP_WEB=private</span>): no password, and the owner&apos;s controls work, for a web application nobody but the owner can reach.
          </li>
          <li>
            <span className="font-medium text-foreground">Open</span> (<span className="font-mono text-xs">SWG_MCP_WEB=open</span>): no password, and the owner&apos;s controls are refused, because anyone who reaches it could be using it.
          </li>
        </ul>
      </CardContent>
    </Card>
  );
}

export function SetupPage() {
  const navigate = useNavigate();
  const overview = useLoad(() => api.get<Overview>("overview"), []);
  const rules = useLoad(() => api.ruleset().catch(() => undefined), []);
  const names = useLoad(() => api.names().catch(() => undefined), []);
  const turns = useLoad(() => api.turns().catch(() => undefined), []);
  const view = useLoad(() => api.get<SetupView>("setup"), []);
  const [settings, setSettings] = useState<StudioSettings>();
  const [studioDown, setStudioDown] = useState(false);
  useEffect(() => {
    studio.settings().then(setSettings, () => setStudioDown(true));
  }, []);
  const o = overview.data;
  const words = o ? bridgeWords(o.bridge) : undefined;
  const steps = setupSteps({
    ...(o ? { game: gameStep(o, words?.text) } : {}),
    ...(rules.data ? { rulesetFrom: rules.data.from, ruleset: rules.data.rulesets.find((r) => r.id === rules.data?.ruleset)?.label ?? rules.data.ruleset } : {}),
    ...(settings && !studioDown ? { providers: settings.providers } : {}),
    names: names.data?.names ?? [],
    turns: turns.data?.turns ?? [],
  });
  const [opened, setOpened] = useState<StepId>();
  const open = opened ?? steps.find((s) => !s.done)?.id;
  const finish = async (how: string) => {
    try {
      await api.setupDone(true);
      toast.success(how);
      navigate("/");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  // an agent that does nothing but requests (Core3's Game Master) is offered no name here (who may use it is the ruleset's), but one it already has is listed (#330, #510)
  const inside = (names.data?.modes ?? []).filter((m) => m.inside && (!m.forStaff || names.data?.names.some((n) => n.mode === m.name)));
  const step = (id: StepId) => steps.find((s) => s.id === id) as (typeof steps)[number];
  const chatNames = names.data?.chatNames?.length ? names.data.chatNames : names.data?.chatName ? [names.data.chatName] : [];
  return (
    <Page
      title="Set this server up"
      hint="Five steps from a new installation to an agent that answers a player in game. Each says what is true on this server now; a step that is done is marked so, and every one of them can be changed later on its own page."
    >
      <AccessCard access={accessOf(view.data)} reach={view.data?.reach} />
      {steps.map((s, i) => (
        <StepCard key={s.id} n={i + 1} title={s.title} done={s.done} now={s.now} open={open === s.id} onOpen={() => setOpened(s.id)}>
          {s.id === "game" ? (
            <>
              <p>
                This application reaches the game through the game's container (the setting <span className="font-mono text-xs">SWG_MCP_SERVER_CONTAINER</span>), and asks the game&apos;s GM bridge what it is. Installing the bridge is in the bridge&apos;s own guide; what this server has is on the{" "}
                <Link to="/">Home page</Link>.
              </p>
              {words?.lacks.length ? <p className="text-amber-700 dark:text-amber-400">Not in this game&apos;s bridge yet: {words.lacks.join("; ")}.</p> : null}
              <div>
                <Button size="sm" variant="outline" onClick={() => overview.reload()}>
                  Ask the game again
                </Button>
              </div>
            </>
          ) : s.id === "rules" ? (
            rules.data ? (
              <>
                <Choice
                  v={rules.data}
                  onSaved={() => {
                    rules.reload();
                    setOpened(undefined);
                  }}
                />
                {view.data?.open ? <p className="text-muted-foreground">This web application has no password: a looser ruleset than Official is set in the service&apos;s configuration (SWG_MCP_RULESET), as the Rules page says.</p> : null}
              </>
            ) : (
              <p>This server has no ruleset.</p>
            )
          ) : s.id === "key" ? (
            settings && !studioDown ? (
              <>
                <p>The agents answer players with a hosted model: an API key from Anthropic is the recommended one (xAI&apos;s is offered the same way). It is kept encrypted and never shown again. Which model does which job, and each agent&apos;s own, are on Settings and on the Agents page.</p>
                <div className="grid gap-3 @min-[49rem]/main:grid-cols-2">
                  {settings.providers
                    .filter((p) => p.id === "anthropic" || p.id === "xai")
                    .map((p) => (
                      <ProviderCard key={`${p.id}-${p.has_key}-${p.key_hint}`} provider={p} onSaved={setSettings} />
                    ))}
                </div>
                {view.data?.open ? (
                  <p className="text-muted-foreground">
                    This web application has no password, so a key is not saved here: set <span className="font-mono text-xs">GM_MODEL_API_KEY</span> in the stack&apos;s <span className="font-mono text-xs">.env</span> and start the Studio again, or set a password for the web application.
                  </p>
                ) : null}
              </>
            ) : (
              <p>The Studio service is not answering: start it, then come back here.</p>
            )
          ) : s.id === "names" ? (
            names.data && names.data.intake !== "off" ? (
              <>
                <p>
                  A name is what a player types after /tell. This service&apos;s setting chatNames says the game hands over tells for {chatNames.join(", ")}: give each agent one of them. Who may use each, its limits and its model are on its tab of the{" "}
                  <Link to="/agents">In-game agents page</Link>.
                </p>
                <p className="text-muted-foreground">{FORWARDING_UNKNOWN}</p>
                {inside.map((m) => {
                  const list = names.data as NameList;
                  const own = list.names.filter((n) => n.mode === m.name).map((n) => n.name);
                  const offered = offeredName(SUGGESTED_NAMES[m.name] ?? "", chatNames, list.names.map((n) => n.name));
                  return (
                    <div key={m.name} className="flex flex-col gap-2 rounded-md border p-3">
                      <p className="font-medium">{teamTitle(m.name, m.title)}</p>
                      {own.length ? (
                        <p className="text-muted-foreground">Named: {forwardedLine(own, chatNames, list.heard)}</p>
                      ) : (
                        <>
                          {offered.note ? (
                            <p className="rounded-md border border-amber-500/60 bg-amber-500/10 p-2 text-sm" role="alert">
                              {offered.note}
                            </p>
                          ) : null}
                          <NameForm list={list} agent={m.name} suggest={offered.name} onSaved={() => names.reload()} />
                        </>
                      )}
                    </div>
                  );
                })}
              </>
            ) : (
              <p>This application does not read this game&apos;s tells, so no name in game reaches an agent here. A Core3 server keeps its agent&apos;s name in its own settings (Core3.AgentChat.Name).</p>
            )
          ) : (
            <>
              {step("tell").done ? null : <p>{step("tell").now}</p>}
              <p className="text-muted-foreground">
                Every tell and what was decided about it is on <Link to="/tells">Records, Tells</Link>; every answer on <Link to="/turns">Records, Turns</Link>.
              </p>
              <div>
                <Button size="sm" variant="outline" onClick={() => turns.reload()}>
                  Look again
                </Button>
              </div>
            </>
          )}
        </StepCard>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!steps.every((s) => s.done)} onClick={() => void finish("This server is set up.")}>
          Done
        </Button>
        <Button variant="outline" onClick={() => void finish("The setup is put away: it is on the Settings page when you want it.")}>
          {steps.every((s) => s.done) ? "Close" : "Skip it for now"}
        </Button>
      </div>
    </Page>
  );
}
