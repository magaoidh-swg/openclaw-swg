import { useEffect, useState, type FormEvent } from "react";
import { BrowserRouter, NavLink, Navigate, Route, Routes } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Toaster } from "@/components/ui/sonner";
import { api } from "@/lib/api";
import { LiveProvider, useLive } from "@/lib/live";
import { cn } from "@/lib/utils";
import { ArcPage, ArcsPage } from "@/pages/arcs";
import { WorldPage } from "@/pages/world";
import { SettingsPage } from "@/pages/settings";
import { CanonItemPage, CanonNewPage, CanonPage } from "@/pages/canon";
import { ActivityPage, CharacterPage, CharactersPage, EventsPage, NowPage, StoriesPage, StoryPage } from "@/pages/records";
import { ChangesPage, ToolPage, ToolsPage } from "@/pages/operate";
import { StudioPage } from "@/pages/studio";

const NAV = [
  { to: "/", label: "Now" },
  { to: "/author", label: "Studio" },
  { to: "/canon", label: "Canon" },
  { to: "/arcs", label: "Arcs" },
  { to: "/world", label: "World" },
  { to: "/stories", label: "Stories" },
  { to: "/characters", label: "Characters" },
  { to: "/activity", label: "Activity" },
  { to: "/events", label: "Events" },
  { to: "/changes", label: "Changes" },
  { to: "/tools", label: "Tools" },
  { to: "/settings", label: "Settings" },
];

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

function Shell({ onSignOut }: { onSignOut?: () => void }) {
  const { connected } = useLive();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <span className="font-semibold tracking-tight">swg-gamemaster</span>
        <nav className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} className={({ isActive }) => cn("text-muted-foreground transition-colors hover:text-foreground", isActive && "font-medium text-foreground")}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <span className={cn("text-xs", connected ? "text-emerald-600" : "text-muted-foreground")} title={connected ? "Live" : "Not connected"}>
          ● {connected ? "live" : "offline"}
        </span>
        {onSignOut ? (
          <Button variant="outline" size="sm" onClick={onSignOut}>
            Sign out
          </Button>
        ) : null}
      </header>
      <main className="flex min-h-0 flex-1 flex-col">
        <Routes>
          <Route path="/" element={<NowPage />} />
          <Route path="/author" element={<StudioPage />} />
          <Route path="/author/:conversation" element={<StudioPage />} />
          <Route path="/canon" element={<CanonPage />} />
          <Route path="/canon/new" element={<CanonNewPage />} />
          <Route path="/canon/:id" element={<CanonItemPage />} />
          <Route path="/arcs" element={<ArcsPage />} />
          <Route path="/arcs/:id" element={<ArcPage />} />
          <Route path="/world" element={<WorldPage />} />
          <Route path="/stories" element={<StoriesPage />} />
          <Route path="/stories/:id" element={<StoryPage />} />
          <Route path="/characters" element={<CharactersPage />} />
          <Route path="/characters/:name" element={<CharacterPage />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/changes" element={<ChangesPage />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/tools/:name" element={<ToolPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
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
            <Shell onSignOut={auth ? () => api.logout().finally(() => setSignedIn(false)) : undefined} />
          </LiveProvider>
        </BrowserRouter>
      ) : (
        <SignIn onSignedIn={() => setSignedIn(true)} />
      )}
    </>
  );
}
