// The parts of an agent's settings that more than one page shows (#328, #425): a section with its
// heading, a list marked with ticks and crosses, what of its calls waits for a person (its approval
// policy), what it does alone and the pause, and the test list. The Agents page shows them in each
// agent's tab, Connect a coding agent on the Tester and Developer keys, the Feedback page beside
// Review feedback, and the Rules page the test list. Each is kept in the store and holds from the
// agent's next call on.
import { useEffect, useState, type ReactNode } from "react";
import { Check, Minus, X } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PlayerLink } from "@/components/rows";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type Mode, type ModeList } from "@/lib/api";
import { when } from "@/lib/format";
import { countCap, countLine, parseNames, POLICIES, POLICY_WORDS, policySource, policyWords } from "@/lib/modes";
import { useAgain } from "@/components/password-again";

/** A part of an agent's settings: a small heading and what is under it. `aside`: a link or a count beside the heading. */
export const Part = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <div className="flex flex-col gap-2">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h4>
      {aside ? <span className="text-xs text-muted-foreground">{aside}</span> : null}
    </div>
    {children}
  </div>
);

/**
 * A list of what is allowed and what is refused (#425): a green tick, a red cross, or no mark for a line that is
 * neither. The mark is read out as a word, never by its colour alone.
 */
export function Marks({ items }: { items: ReadonlyArray<{ text: ReactNode; mark?: "yes" | "no"; key?: string }> }) {
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {items.map((item, i) => (
        <li key={item.key ?? i} className="flex gap-2">
          {item.mark === "yes" ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : item.mark === "no" ? <X className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden /> : <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground/60" aria-hidden />}
          <span>
            {item.mark ? <span className="sr-only">{item.mark === "yes" ? "Allowed: " : "Refused: "}</span> : null}
            {item.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What of the agent's calls waits for a person, and the choice of another. `title`: the agent's name, for what is said.
 * `note`: what waits for this agent in its own words, in place of the policy's general sentence (the Writer's drafts).
 */
export function Policy({ mode, title, actions, onSaved, note }: { mode: Mode; title?: string; actions: boolean; onSaved: (list: ModeList) => void; note?: string }) {
  const [busy, setBusy] = useState(false);
  const named = title ?? mode.title;
  // Acting alone is confirmed once, with the list it allows in front of the person.
  const [confirming, setConfirming] = useState(false);
  // A policy that lets the agent act with nobody asked asks for the web application's password again (#277).
  const again = useAgain();
  const save = async (policy: string | null) => {
    setConfirming(false);
    setBusy(true);
    try {
      onSaved(await again((password) => api.saveMode(mode.name, { policy, ...(password ? { password } : {}) })));
      toast.success(policy === null ? `${named}: back to the default, from its next call on.` : `${named}: ${policyWords(policy).label.toLowerCase()}, from its next call on.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const words = policyWords(mode.policy);
  // where the policy comes from is said only when it is not the agent's own default
  const source = mode.policyFrom === "saved" || mode.policyFrom === "file" ? policySource(mode, when) : "";
  const builtIn = mode.policy !== mode.policyBuiltIn ? `Default: ${policyWords(mode.policyBuiltIn).label.toLowerCase()}.` : "";
  return (
    <Part title="Approval policy">
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={`policy-${mode.name}`} className="sr-only">
            Approval policy of {named}
          </Label>
          <Select value={confirming ? "autonomous" : mode.policy} disabled={busy} onValueChange={(v) => (v === "autonomous" && mode.policy !== "autonomous" ? setConfirming(true) : void save(v))}>
            <SelectTrigger id={`policy-${mode.name}`} className="w-56" aria-label={`Approval policy of ${named}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {POLICIES.filter((p) => (mode.policies ?? POLICIES).includes(p) || p === mode.policy).map((p) => (
                <SelectItem key={p} value={p}>
                  {POLICY_WORDS[p].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {mode.policyFrom === "saved" ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(null)}>
              Back to the default
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm font-medium">{words.label}</p>
      )}
      <AlertDialog open={confirming && Boolean(mode.autonomy)} onOpenChange={(open) => (open ? undefined : setConfirming(false))}>
        <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Let {named} act alone?</AlertDialogTitle>
            <AlertDialogDescription>It does this with nobody asked. Everything held still waits for you.</AlertDialogDescription>
          </AlertDialogHeader>
          {mode.autonomy ? (
            <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
              <Marks items={mode.autonomy.may.map((text) => ({ text, mark: "yes" as const, key: text }))} />
              {mode.autonomy.rules ? <p className="text-sm text-muted-foreground">{mode.autonomy.rules}</p> : null}
              {mode.autonomy.counts.map((c) => (
                <p key={c.words} className="text-sm text-muted-foreground">
                  {countCap(c)}
                </p>
              ))}
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void save("autonomous")}>
              Let it act alone
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p className="text-sm text-muted-foreground">{note ?? words.means}</p>
      {mode.policySaid ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          &quot;{policyWords(mode.policySaid).label}&quot; is offered to the Developer and Tester keys only: this agent is held to &quot;{words.label.toLowerCase()}&quot;.
        </p>
      ) : null}
      {mode.throughTickets ? (
        <p className="text-sm text-muted-foreground">
          It changes the game only through a ticket&apos;s plan, which waits as a whole.{mode.policy === "none" ? " With this policy a plan does not wait: the ticket says that nobody was asked." : ""}
        </p>
      ) : null}
      {source || builtIn ? <p className="text-xs text-muted-foreground">{[source, builtIn].filter(Boolean).join(" ")}</p> : null}
      {mode.name === "developer" && mode.policy === "none" ? (
        <p className="text-xs text-muted-foreground">
          Safe only while no player&apos;s message can reach an agent that holds this key. If players can still write to it, choose &quot;Risky actions wait&quot; until a second agent answers them.
        </p>
      ) : null}
    </Part>
  );
}

/**
 * What an agent does alone, its counts today, and the pause. Shown only while the agent acts alone or is paused: what it
 * would do alone is in front of the person when they choose that policy, in the confirm.
 */
export function Autonomy({ mode, title, actions, onSaved }: { mode: Mode; title?: string; actions: boolean; onSaved: (list: ModeList) => void }) {
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const named = title ?? mode.title;
  const auto = mode.autonomy;
  if (!auto || (mode.policy !== "autonomous" && !auto.paused)) return null;
  const pause = async (paused: boolean) => {
    setBusy(true);
    try {
      onSaved(await api.saveMode(mode.name, { paused, ...(paused && why.trim() ? { why: why.trim() } : {}) }));
      toast.success(paused ? `${named} asks again for everything risky, until it is resumed.` : `${named} acts alone inside its list again.`);
      setWhy("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Part title="Acts alone" aside={<Link to="/approvals">Ran without asking</Link>}>
      <Marks items={auto.may.map((text) => ({ text, mark: "yes" as const, key: text }))} />
      {auto.rules ? <p className="text-sm text-muted-foreground">{auto.rules}</p> : null}
      {auto.counts.map((c) => (
        <p key={c.words} className="text-sm">
          {countLine(c)}
          {c.used >= c.perDay ? ": the rest of today waits for you." : "."}
        </p>
      ))}
      {auto.paused ? (
        <p className="text-sm text-amber-600 dark:text-amber-400" role="status">
          Paused by {auto.paused.by}, {when(auto.paused.at)}
          {auto.paused.why ? `: ${auto.paused.why}` : ""}. Until it is resumed, it asks as under &quot;{POLICY_WORDS.risky.label.toLowerCase()}&quot;.
        </p>
      ) : null}
      {actions ? (
        auto.paused ? (
          <div>
            <Button size="sm" disabled={busy} onClick={() => void pause(false)}>
              Resume
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor={`pause-${mode.name}`}>Reason</Label>
            <Input id={`pause-${mode.name}`} className="w-full md:w-72" placeholder="It moved a player into a wall" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} />
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void pause(true)}>
              Pause
            </Button>
          </div>
        )
      ) : null}
    </Part>
  );
}

/** The characters a Tester key may change, and that the ruleset exempts: one list, typed as names. `mode`: the QA mode, which holds it. */
export function TestCharacters({ mode, actions, onSaved }: { mode: Mode; actions: boolean; onSaved: (list: ModeList) => void }) {
  const list = mode.testCharacters;
  const saved = (list?.names ?? []).join(", ");
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState(false);
  // under a ruleset that holds the test list, adding a character asks for the password again (#323)
  const again = useAgain();
  // what was saved (here or by someone else) replaces what is typed only when it changes
  useEffect(() => setText(saved), [saved]);
  if (!list) return null;
  const typed = parseNames(text);
  const changed = typed.names.join(",").toLowerCase() !== list.names.join(",").toLowerCase();
  const save = async (names: string[] | null) => {
    setBusy(true);
    try {
      onSaved(await again((password) => api.saveMode(mode.name, { testCharacters: names, ...(password ? { password } : {}) })));
      toast.success(names === null ? "The test list is the settings file's again." : names.length ? `Test characters: ${names.join(", ")}. From the next call on.` : "No test characters: a Tester key can change nobody.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-1.5">
      {list.names.length ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {list.names.map((n) => (
            <PlayerLink key={n} player={n} />
          ))}
        </div>
      ) : (
        <p className="text-sm">None yet: a Tester key can read everything and change nobody.</p>
      )}
      <p className="text-xs text-muted-foreground">
        {list.from === "saved" ? "Chosen here." : list.from === "file" ? "From this server's settings file. Saving a list here replaces it." : "Add the first names of characters made for testing."} A protected character cannot be a test
        character.
      </p>
      {actions ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="test-characters">First names, with commas or spaces between them</Label>
          <Textarea id="test-characters" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Testa, Testb" />
          {typed.bad.length ? (
            <p className="text-sm text-destructive" role="alert">
              Not a character&apos;s first name: {typed.bad.join(", ")}. Letters, &apos; and - only.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || !changed || typed.bad.length > 0} onClick={() => void save(typed.names)}>
              Save the list
            </Button>
            {list.from === "saved" ? (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(null)}>
                Back to the settings file&apos;s list
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
