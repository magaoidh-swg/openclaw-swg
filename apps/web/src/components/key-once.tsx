// The one time a connection key is on the screen: the key, and the configuration a program takes
// to connect with it. Used by the Agents page and Connect a coding agent.
import { toast } from "sonner";
import { Code } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { NewAgent } from "@/lib/api";
import { harnessConfigs, keyKindOf } from "@/lib/agents";

export async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied.`);
  } catch {
    toast.error("This browser did not let the page copy it. Select the text and copy it by hand.");
  }
}

export function KeyOnce({ made, onDone }: { made: NewAgent; onDone: () => void }) {
  const kind = keyKindOf(made.agent);
  const name = kind?.label ?? made.agent.name;
  const configs = harnessConfigs(window.location.origin, made.token);
  return (
    <Card className="border-amber-500/60" role="status">
      <CardHeader>
        <CardTitle className="text-base">{kind ? `Your ${kind.label}: copy it now` : `Connect a program as ${made.agent.name}: copy this now`}</CardTitle>
        <CardDescription>
          This is the only time the key is shown: the server keeps a fingerprint of it and cannot show it again. If it is lost, make a new one. Whoever has it can do what the {name} may do
          {kind ? ` (${kind.may.replace(/\.$/, "").toLowerCase()})` : ""}, so put it only where the coding agent runs.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {configs.map((c) => (
          <div key={c.label} className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{c.label}</span>
            <p className="text-xs text-muted-foreground">{c.about}</p>
            <Code>{c.text}</Code>
            <div>
              <Button size="sm" variant="outline" onClick={() => void copy(c.text, c.label)}>
                Copy
              </Button>
            </div>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">The address is where this page was opened from; use the one the coding agent can reach.</p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-key">The key alone</Label>
          <div className="flex flex-wrap gap-2">
            <Input id="new-key" readOnly className="max-w-xl font-mono text-xs" value={made.token} onFocus={(e) => e.target.select()} />
            <Button size="sm" variant="outline" onClick={() => void copy(made.token, "The key")}>
              Copy the key
            </Button>
          </div>
        </div>
        <div className="border-t pt-3">
          <Button size="sm" variant="outline" onClick={onDone}>
            I have copied it: hide it
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
