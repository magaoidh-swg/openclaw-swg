import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Toaster } from "@/components/ui/sonner";
import { api } from "@/lib/api";
import { has, missingText, navFor, needOf } from "@/lib/features";
import { LiveProvider, useLive } from "@/lib/live";
import { ServerProvider, useServer } from "@/lib/server";
import { Page } from "@/components/rows";
import { AgainProvider } from "@/components/password-again";
import { cn } from "@/lib/utils";
import { NAV } from "@/lib/words";
import { WordsPage } from "@/pages/words";
import { ArcPage, ArcsPage } from "@/pages/arcs";
import { WorldPage } from "@/pages/world";
import { ApprovalsPage, useWaitingApprovals } from "@/pages/approvals";
import { NewsPage } from "@/pages/news";
import { ResourcesPage } from "@/pages/resources";
import { SettingsPage } from "@/pages/settings";
import { PromptsPage } from "@/pages/prompts";
import { FeedbackPage } from "@/pages/feedback";
import { MemoryPage } from "@/pages/memory";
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
import { TeamPage } from "@/pages/team";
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

/** The Modes, Agents and Names pages' old addresses (#328): the Team page, at the card or the name they pointed at. */
function ToTeam({ page }: { page: "modes" | "agents" | "names" }) {
  return <Navigate to={teamAddress(page, useLocation().hash)} replace />;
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
  const { connected } = useLive();
  const server = useServer();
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
                    end={item.to === "/"}
                    title={item.about}
                    className={({ isActive }) => cn("rounded-md py-1 text-muted-foreground transition-colors hover:text-foreground md:-mx-2 md:px-2", isActive && "font-medium text-foreground md:bg-muted")}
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
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ForThisServer>
        <Routes>
          <Route path="/" element={<NowPage />} />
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
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/changes" element={<ChangesPage />} />
          <Route path="/rules" element={<RulesPage />} />
          <Route path="/team" element={<TeamPage />} />
          {/* the pages the Team page replaced (#328) */}
          <Route path="/modes" element={<ToTeam page="modes" />} />
          <Route path="/agents" element={<ToTeam page="agents" />} />
          <Route path="/names" element={<ToTeam page="names" />} />
          <Route path="/connect" element={<ConnectPage />} />
          <Route path="/tells" element={<TellsPage />} />
          <Route path="/turns" element={<TurnsPage />} />
          <Route path="/usage" element={<ModelUsePage />} />
          <Route path="/given" element={<GivenPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/prompts" element={<PromptsPage />} />
          <Route path="/feedback" element={<FeedbackPage />} />
          <Route path="/memory" element={<MemoryPage />} />
          <Route path="/words" element={<WordsPage />} />
          <Route path="/tools/:name" element={<ToolPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </ForThisServer>
      </main>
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
                <Shell onSignOut={auth ? () => api.logout().finally(() => setSignedIn(false)) : undefined} />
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
