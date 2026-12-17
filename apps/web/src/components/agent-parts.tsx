// The parts of an agent's settings that more than one page shows (#328): what of its calls waits for
// a person (its approval policy), what it may do alone and the pause, and the test list. The Team
// page shows them on each agent's card, Connect a coding agent on the Tester and Developer keys, the
// Feedback page beside Review feedback, and the Rules page the test list. Each is kept in the store
// and holds from the agent's next call on.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Expand, PlayerLink } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, type Mode, type ModeList } from "@/lib/api";
import { when } from "@/lib/format";
import { autonomyConfirm, countLine, parseNames, POLICIES, POLICY_WORDS, policySource, policyWords } from "@/lib/modes";
import { useAgain } from "@/components/password-again";

/** A part of a card: a small heading and what is under it. */
export const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1.5">
    <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
    {children}
  </div>
);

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
      toast.success(policy === null ? `${named}: what was chosen here is taken away. The policy shown now holds from its next call on.` : `${named}: ${policyWords(policy).label.toLowerCase()}, from its next call on.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const words = policyWords(mode.policy);
  return (
    <Part title="What waits for your approval">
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
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void save(null)} title="Take away what was chosen here: the settings file's policy, or the agent's own, stands again">
              Back to the default
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm font-medium">{words.label}</p>
      )}
      {confirming && mode.autonomy ? (
        <div className="flex flex-col gap-2 rounded-md border border-amber-500/50 p-3" role="alertdialog" aria-label={`Let ${named} act alone`}>
          <p className="text-sm whitespace-pre-line">{autonomyConfirm(named, mode.autonomy.rules ? [...mode.autonomy.may, mode.autonomy.rules] : mode.autonomy.may, mode.autonomy.counts)}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void save("autonomous")}>
              Let it act alone
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
              Keep it as it is
            </Button>
          </div>
        </div>
      ) : null}
      <p className="text-sm">{note ?? words.means}</p>
      {mode.policySaid ? (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          &quot;{policyWords(mode.policySaid).label}&quot; was chosen for this agent, which only the Developer and Tester keys are offered: it is held to &quot;{words.label.toLowerCase()}&quot; instead, so large rewards, protected characters and what reaches everyone still wait for you.
        </p>
      ) : null}
      {mode.throughTickets ? (
        <p className="text-sm">
          It changes the game only through a ticket: it writes the fix as a plan, and what waits for you is the plan as a whole, on the Approvals page and on the ticket&apos;s page. A change it tries to make any other way is refused.
          {mode.policy === "none" ? " With this policy a plan does not wait: it is kept as approved, and the ticket says that nobody was asked." : ""}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {policySource(mode, when)}
        {mode.policy !== mode.policyBuiltIn ? ` Its default is "${policyWords(mode.policyBuiltIn).label.toLowerCase()}".` : ""}
        {mode.free.length ? " Its own messages to a player never wait." : ""}
      </p>
      {mode.name === "developer" && mode.policy === "none" ? (
        <p className="text-xs text-muted-foreground">
          Safe only while no player&apos;s message can reach an agent that holds this key. If players can still write to it, choose &quot;Risky actions wait&quot; until a second agent answers them.
        </p>
      ) : null}
    </Part>
  );
}

/** What an agent may do alone, its counts today, and the switch that pauses it. */
export function Autonomy({ mode, title, actions, onSaved }: { mode: Mode; title?: string; actions: boolean; onSaved: (list: ModeList) => void }) {
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const named = title ?? mode.title;
  const auto = mode.autonomy;
  if (!auto) return null;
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
  const inUse = mode.policy === "autonomous";
  const list = (
    <>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
        {auto.may.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      {auto.rules ? <p className="text-sm">{auto.rules}</p> : null}
      {auto.counts.map((c) => (
        <p key={c.words} className="text-sm">
          {countLine(c)}
          {c.used >= c.perDay ? ": the rest of today waits for you." : "."}
        </p>
      ))}
    </>
  );
  return (
    <Part title="What it may do alone">
      {inUse ? (
        list
      ) : (
        <>
          <p className="text-sm">Nothing now: it acts alone only when what waits for your approval is &quot;{POLICY_WORDS.autonomous.label.toLowerCase()}&quot;.</p>
          <Expand summary="What it would do alone">{list}</Expand>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        The list comes with the agent and is not changed here. What it did alone is on the <Link to="/approvals">Approvals page</Link>, under Ran without asking.
      </p>
      {auto.paused ? (
        <p className="text-sm text-amber-600 dark:text-amber-400" role="status">
          Paused by {auto.paused.by}, {when(auto.paused.at)}
          {auto.paused.why ? `: ${auto.paused.why}` : ""}. Until it is resumed, it asks as under &quot;risky actions wait&quot;.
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
            <Input className="w-full md:w-72" aria-label={`Why ${named} is paused`} placeholder="Why (shown beside Resume)" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} />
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
