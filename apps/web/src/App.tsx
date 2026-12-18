import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { BrowserRouter, NavLink, Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Toaster } from "@/components/ui/sonner";
import { api } from "@/lib/api";
import { has, missingText, navFor, needOf } from "@/lib/features";
import { LiveProvider, useLive } from "@/lib/live";
import { ServerProvider, useAccess, useServer, useTester } from "@/lib/server";
import { Page } from "@/components/rows";
import { AgainProvider } from "@/components/password-again";
import { WriterButton, WriterPanel } from "@/components/writer-panel";
import { WriterProvider } from "@/components/writer-provider";
import { cn } from "@/lib/utils";
import { NAV } from "@/lib/words";
import { aboutFor, movedTo, RECORDS } from "@/lib/nav";
import { SetupPage, useSetupOffered } from "@/pages/setup";
import { WordsPage } from "@/pages/words";
import { ArcPage, ArcsPage } from "@/pages/arcs";
import { WorldPage } from "@/pages/world";
import { ApprovalsPage, useWaitingApprovals } from "@/pages/approvals";
import { NewsPage } from "@/pages/news";
import { ResourcesPage } from "@/pages/resources";
import { SettingsPage } from "@/pages/settings";
import { FeedbackPage } from "@/pages/feedback";
import { RulesPage } from "@/pages/rules";
import { LoreItemPage, LoreNewPage, LorePage } from "@/pages/lore";
import { TicketPage, TicketsPage } from "@/pages/tickets";
import { ActivityPage, CharacterPage, CharactersPage, EventsPage, NowPage, StoriesPage, StoryPage } from "@/pages/records";
import { ChangesPage, ToolPage, ToolsPage } from "@/pages/operate";
import { StudioPage } from "@/pages/studio";
import { GivenPage } from "@/pages/given";
import { AuditPage } from "@/pages/audit";
import { ConnectPage } from "@/pages/connect";
import { ModelUsePage } from "@/pages/usage";
import { TellsPage } from "@/pages/names";
import { AgentsPage } from "@/pages/team";
import { teamAddress } from "@/lib/team";
import { RoadmapPage } from "@/pages/roadmap";
import { TurnsPage } from "@/pages/turns";

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api.login(password);
      onSignedIn();
    } catch {
      setError("Wrong password.");
    }
  }
  return (
    <div className="grid min-h-svh place-items-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>swg-gamemaster</CardTitle>
          <CardDescription>Sign in as the server's operator.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-3" onSubmit={submit}>
            <Label htmlFor="password">Operator password</Label>
            <Input id="password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
            <Button type="submit">Sign in</Button>
            <p className="min-h-5 text-sm text-destructive" role="alert">
              {error}
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/** An entry of the lore at its old address, /canon/<id>. */
function OldLoreItem() {
  const id = useLocation().pathname.split("/").pop() ?? "";
  return <Navigate to={`/lore/${id}`} replace />;
}

/** Home: the first-run setup while a new installation has nothing set up yet (#329), else what happens now. */
function Home() {
  const offered = useSetupOffered();
  if (offered === undefined) return null;
  return offered ? <Navigate to="/setup" replace /> : <NowPage />;
}

/** The Modes and Names pages' old addresses (#328): the Agents page, at the agent or the name they pointed at. */
function ToAgents({ page }: { page: "modes" | "names" }) {
  return <Navigate to={teamAddress(page, useLocation().hash)} replace />;
}

/** An address of a page that became a part of another (#329) or moved (#425): Records, Prompts, Memory, Team. */
function Moved() {
  const { pathname, hash } = useLocation();
  return <Navigate to={movedTo(pathname, hash) ?? "/"} replace />;
}

/** Records (#329): one page with a tab for each record this server keeps; each tab keeps its own address. */
function RecordsLayout() {
  const server = useServer();
  const { pathname } = useLocation();
  const tabs = RECORDS.filter((t) => has(server, t.needs));
  const access = useAccess();
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <nav aria-label="Records" className="flex flex-wrap gap-1 border-b px-4 pt-4 md:px-6">
        <span className="mr-2 self-center text-sm font-semibold">Records</span>
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            title={aboutFor(t, (needs) => has(server, needs), undefined, access)}
            className={({ isActive }) => cn("-mb-px rounded-t-md border border-transparent px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground", (isActive || pathname.startsWith(`${t.to}/`)) && "border-border border-b-background bg-background font-medium text-foreground")}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}

/** The page at this address, or why this server does not have it. Nothing until the service has said what the server has. */
function ForThisServer({ children }: { children: ReactNode }) {
  const server = useServer();
  const needs = needOf(NAV, useLocation().pathname);
  if (has(server, needs)) return children;
  if (server === undefined || needs === undefined) return null;
  return (
    <Page title="Not on this server" hint={missingText(needs, server)}>
      <p className="text-sm text-muted-foreground">
        One instance of this application serves one game server, and it shows the pages that server&apos;s tools make possible. Everything it can do is on the{" "}
        <NavLink className="underline underline-offset-4" to="/tools">
          Tools page
        </NavLink>
        .
      </p>
    </Page>
  );
}

function Shell({ onSignOut }: { onSignOut?: () => void }) {
  const { pathname } = useLocation();
  const { connected } = useLive();
  const server = useServer();
  const tester = useTester();
  // how many calls wait for a person: shown beside "Approvals", so it is seen from every page
  const waiting = useWaitingApprovals();
  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <aside className="z-10 flex shrink-0 flex-col gap-3 border-b bg-background px-4 py-3 md:sticky md:top-0 md:h-svh md:w-52 md:overflow-y-auto md:border-r md:border-b-0">
        <div className="flex items-center justify-between gap-2">
          <NavLink to="/" className="font-semibold tracking-tight">
            swg-gamemaster
          </NavLink>
          <span className={cn("text-xs", connected ? "text-emerald-600" : "text-muted-foreground")} title={connected ? "Live: the pages update by themselves" : "Not connected"}>
            ● {connected ? "live" : "offline"}
          </span>
        </div>
        <WriterButton />
        <nav className="flex flex-wrap gap-x-8 gap-y-3 text-sm md:flex-col md:gap-4" aria-label="Pages">
          {navFor(NAV, server).map((group) => (
            <div key={group.group} className="flex flex-col gap-1">
              <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase" title={group.about}>
                {group.group}
              </span>
              <div className="flex flex-wrap gap-x-3 gap-y-1 md:flex-col md:gap-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    // In-game agents (/agents) is not lit on External agents (/agents/external), its own item (#510)
                    end={item.to === "/" || item.to === "/agents"}
                    title={aboutFor(item, (needs) => has(server, needs), tester)}
                    className={({ isActive }) => cn("rounded-md py-1 text-muted-foreground transition-colors hover:text-foreground md:-mx-2 md:px-2", (isActive || item.tabs?.some((tab) => pathname === tab.to || pathname.startsWith(`${tab.to}/`))) && "font-medium text-foreground md:bg-muted")}
                  >
                    {item.label}
                    {item.to === "/approvals" && waiting > 0 ? (
                      <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white tabular-nums" title={`${waiting} waiting for a person`} aria-label={`${waiting} waiting`}>
                        {waiting}
                      </span>
                    ) : null}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        {onSignOut ? (
          <div className="md:mt-auto">
            <Button variant="outline" size="sm" onClick={onSignOut}>
              Sign out
            </Button>
          </div>
        ) : null}
      </aside>
      {/* The page area is a container: a page's columns follow its width, not the window's, so that they stay right
          when the Writer's panel stands beside it (#481). */}
      <main className="@container/main flex min-h-0 min-w-0 flex-1 flex-col">
        <ForThisServer>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/author" element={<StudioPage />} />
          <Route path="/author/:conversation" element={<StudioPage />} />
          <Route path="/lore" element={<LorePage />} />
          <Route path="/lore/new" element={<LoreNewPage />} />
          <Route path="/lore/:id" element={<LoreItemPage />} />
          {/* the page's old address (#331) */}
          <Route path="/canon" element={<Navigate to="/lore" replace />} />
          <Route path="/canon/new" element={<Navigate to="/lore/new" replace />} />
          <Route path="/canon/:id" element={<OldLoreItem />} />
          <Route path="/arcs" element={<ArcsPage />} />
          <Route path="/roadmap" element={<RoadmapPage />} />
          <Route path="/arcs/:id" element={<ArcPage />} />
          <Route path="/approvals" element={<ApprovalsPage />} />
          <Route path="/tickets" element={<TicketsPage />} />
          <Route path="/tickets/:id" element={<TicketPage />} />
          <Route path="/world" element={<WorldPage />} />
          <Route path="/news" element={<NewsPage />} />
          <Route path="/resources" element={<ResourcesPage />} />
          <Route path="/stories" element={<StoriesPage />} />
          <Route path="/stories/:id" element={<StoryPage />} />
          <Route path="/characters" element={<CharactersPage />} />
          <Route path="/characters/:name" element={<CharacterPage />} />
          <Route path="/rules" element={<RulesPage />} />
          <Route path="/agents" element={<AgentsPage />} />
          <Route path="/agents/external" element={<AgentsPage key="external" group="external" />} />
          {/* its address before (#425), and the pages it replaced (#328) */}
          <Route path="/team" element={<Moved />} />
          <Route path="/modes" element={<ToAgents page="modes" />} />
          <Route path="/names" element={<ToAgents page="names" />} />
          <Route path="/connect" element={<ConnectPage />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/words" element={<WordsPage />} />
          <Route path="/glossary" element={<Navigate to="/words" replace />} />
          {/* Records (#329): a tab for each, at its own address */}
          <Route element={<RecordsLayout />}>
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/tells" element={<TellsPage />} />
            <Route path="/turns" element={<TurnsPage />} />
            <Route path="/changes" element={<ChangesPage />} />
            <Route path="/given" element={<GivenPage />} />
            <Route path="/feedback" element={<FeedbackPage />} />
            <Route path="/usage" element={<ModelUsePage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/audit" element={<AuditPage />} />
          </Route>
          {/* pages that became a part of another (#329) */}
          <Route path="/records" element={<Moved />} />
          <Route path="/prompts" element={<Moved />} />
          <Route path="/memory" element={<Moved />} />
          <Route path="/tools/:name" element={<ToolPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </ForThisServer>
      </main>
      <WriterPanel />
    </div>
  );
}

export default function App() {
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  // false when the server has no operator password: there is nothing to sign out of
  const [auth, setAuth] = useState(true);
  useEffect(() => {
    api.me().then(
      (m) => {
        setAuth(m.auth !== false);
        setSignedIn(m.signedIn);
      },
      () => setSignedIn(false),
    );
    const out = () => setSignedIn(false);
    window.addEventListener("gm:signed-out", out);
    return () => window.removeEventListener("gm:signed-out", out);
  }, []);
  if (signedIn === undefined) return null;
  return (
    <>
      <Toaster />
      {signedIn ? (
        <BrowserRouter>
          <LiveProvider>
            <ServerProvider>
              <AgainProvider>
                <WriterProvider>
                  <Shell onSignOut={auth ? () => api.logout().finally(() => setSignedIn(false)) : undefined} />
                </WriterProvider>
              </AgainProvider>
            </ServerProvider>
          </LiveProvider>
        </BrowserRouter>
      ) : (
        <SignIn onSignedIn={() => setSignedIn(true)} />
      )}
    </>
  );
}
