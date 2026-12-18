// World: what the game master has put into the world for everyone. Characters kept at a place,
// objects, pushes on a region's war score. An arc's phase lists them; one can be placed by hand
// from the Tools page (world). Here they are watched, looked at again, and taken out. What you do
// here runs at once: you are the person an agent's same call would wait for (Approvals).
import { useState } from "react";
import { Link } from "react-router";
import { Empty, Loading, Page, Section } from "@/components/rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { api, type WorldChange } from "@/lib/api";
import { waitingCount, waitingText, waitsForZone, ZONE_STATES, zoneOrder, zoneSince, zoneTitle, type ZoneLine } from "@/lib/zones";
import { ago, when } from "@/lib/format";
import { unsaidNote } from "@/lib/voice-lines";
import { useLoad } from "@/lib/live";
import { ActionsOff, act, useTools } from "@/pages/operate";

const STATE: Record<WorldChange["state"], { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  applied: { label: "in the game", variant: "default" },
  wanted: { label: "waiting to be placed", variant: "secondary" },
  failed: { label: "not placed", variant: "destructive" },
  removed: { label: "taken out", variant: "outline" },
};

/** What the last look at a change's place on the planetary map saw. The time follows it. */
const mapLookText = (look: NonNullable<WorldChange["map"]>) =>
  look.on === true ? "On the planetary map: the game had it when the service last looked," : look.on === false ? "Not on the planetary map yet: the game did not have it when the service last looked," : "The planetary map could not be asked when the service last looked,";

/** One change's state, as a badge. */
export const WorldBadge = ({ state, result }: { state: WorldChange["state"]; result?: string }) => (
  // a change whose zone is not up says which zone it waits for
  <Badge variant={STATE[state].variant}>{state === "wanted" && waitsForZone(result) ? result : STATE[state].label}</Badge>
);

/**
 * Zones: every zone the game has, whether it is up, since when, what waits for it, and the switch
 * "do not use". It is on this page because a zone is where the world's things are placed: what
 * waits is listed right under it.
 */
export function ZonesCard() {
  const zones = useLoad(() => api.zones(), []);
  const [busy, setBusy] = useState("");
  async function use(z: ZoneLine, on: boolean) {
    setBusy(z.zone);
    try {
      await api.setZoneUse(z.zone, on);
      toast.success(on ? `${zoneTitle(z.zone)} is used again: what waited for it is placed when it is up` : `${zoneTitle(z.zone)} is not used: nothing is placed there`);
      zones.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy("");
  }
  return (
    <Loading of={zones}>
      {(data) => (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Which zones are up</CardTitle>
            <CardDescription>
              A game server is made of zones: a planet&apos;s ground, a space zone, a dungeon. Some start with the game and the others when a player first travels there, and one can stop and start again on its own. On a zone that is not up nothing is tried
              and nothing fails: what is for it waits, and is placed within a minute of the zone coming up. Switch a zone to &quot;do not use&quot; and nothing is placed there at all.
              {data.problem ? ` ${data.problem}` : !data.game ? " The game is not up now." : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data.zones.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Zone</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead>Since</TableHead>
                    <TableHead>Waiting for it</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {zoneOrder(data.zones).map((z) => (
                    <TableRow key={z.zone}>
                      <TableCell>
                        {zoneTitle(z.zone)} {z.ground ? null : <span className="text-xs text-muted-foreground">(no ground)</span>}
                      </TableCell>
                      <TableCell>
                        <Badge variant={ZONE_STATES[z.state].variant} title={ZONE_STATES[z.state].about}>
                          {ZONE_STATES[z.state].label}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground" title={z.up ? z.since : z.wentDown}>
                        {zoneSince(z, ago)}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {waitingCount(z) ? (
                          <span className="flex flex-wrap gap-x-2">
                            <span>{waitingText(z)}:</span>
                            {z.waiting.changes ? <a href="#in-the-world">in the list below</a> : null}
                            {z.waiting.arcs.map((arc) => (
                              <Link key={arc} to={`/arcs/${arc}`}>
                                arc {arc}
                              </Link>
                            ))}
                            {z.waiting.stories.map((story) => (
                              <Link key={story} to={`/stories/${story}`}>
                                story {story}
                              </Link>
                            ))}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">nothing</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Button size="sm" variant="outline" disabled={busy === z.zone} aria-pressed={!z.use} onClick={() => use(z, !z.use)}>
                          {z.use ? "Do not use" : "Use again"}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty>No zone is known yet.</Empty>
            )}
          </CardContent>
        </Card>
      )}
    </Loading>
  );
}

export function WorldTable({ rows, onRemove, onKeep, busy }: { rows: WorldChange[]; onRemove?: (c: WorldChange) => void; onKeep?: (c: WorldChange) => void; busy?: boolean }) {
  if (!rows.length) return <Empty>Nothing.</Empty>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>State</TableHead>
          <TableHead>What and where</TableHead>
          <TableHead>Belongs to</TableHead>
          <TableHead>Last change</TableHead>
          {onRemove || onKeep ? <TableHead /> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => (
          <TableRow key={c.id}>
            <TableCell>
              <WorldBadge state={c.state} result={c.result} />
            </TableCell>
            <TableCell className="whitespace-normal">
              <div>{c.text}</div>
              {c.said?.length ? (
                <div className="mt-1 flex flex-col gap-0.5 border-l-2 pl-2 text-xs text-muted-foreground" aria-label="Said lately">
                  {c.said.map((line, n) => (
                    <div key={n}>
                      <span className="font-medium text-foreground">{line.who}:</span> <span className={line.unsaid ? "italic" : undefined}>{line.text}</span>
                      {line.unsaid ? <div className="text-amber-700 dark:text-amber-400">{unsaidNote(line.unsaid)}</div> : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {c.result && c.state !== "removed" && c.result !== "placed" && !waitsForZone(c.result) ? <div className="text-xs text-muted-foreground">{c.result}</div> : null}
              {c.map ? (
                <div className="text-xs text-muted-foreground" title={c.map.at}>
                  {mapLookText(c.map)} {when(c.map.at)} ({ago(c.map.at)})
                </div>
              ) : null}
              <div className="font-mono text-xs text-muted-foreground">{c.id}</div>
            </TableCell>
            <TableCell>
              {c.arc ? (
                <Link to={`/arcs/${c.arc}`}>
                  {c.arc}, phase {(c.phase ?? 0) + 1}
                </Link>
              ) : (
                <span className="text-muted-foreground">placed by hand</span>
              )}
            </TableCell>
            <TableCell className="text-muted-foreground tabular-nums" title={c.updated}>
              {when(c.updated)} <span className="text-xs">({ago(c.updated)})</span>
            </TableCell>
            {onRemove || onKeep ? (
              <TableCell>
                <div className="flex flex-wrap gap-2">
                  {onKeep && c.state === "applied" && c.kind !== "gcw" && c.kind !== "weather" ? (
                    <Button size="sm" variant="outline" disabled={busy} title="You saw it where it should be in game: keep its point in the lore for agents to use" onClick={() => onKeep(c)}>
                      Keep as a good spot
                    </Button>
                  ) : null}
                  {onRemove && !c.arc && c.state !== "removed" ? (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => onRemove(c)}>
                      Take out
                    </Button>
                  ) : null}
                </div>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function WorldPage() {
  const now = useLoad(() => api.get<WorldChange[]>("world"), []);
  const past = useLoad(() => api.get<WorldChange[]>("world?all=1"), []);
  const tools = useTools();
  const [busy, setBusy] = useState(false);
  const run = async (args: Record<string, unknown>, done: string) => {
    setBusy(true);
    const r = await act("world", args, done);
    setBusy(false);
    if (r && !r.isError) {
      now.reload();
      past.reload();
    }
  };
  /** A good spot: a person saw it working in game, and its point is kept in the lore. */
  const keep = async (c: WorldChange) => {
    setBusy(true);
    try {
      await api.keepSpot(c.id);
      toast.success("Kept as a good spot: it is a place in the lore, and agents are offered it first");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  return (
    <Page
      title="World"
      hint="What the game master has put into the world for every player: characters kept at a place, objects, pushes on a region's war score, a planet's weather. The game keeps none of the characters, objects and weather over a restart; they are put back from here."
      actions={
        tools?.actions ? (
          <Button variant="outline" disabled={busy} onClick={() => run({ action: "sync" }, "Looked: the game holds what it should")}>
            Look now
          </Button>
        ) : null
      }
    >
      <Section title="Zones">
        <ZonesCard />
      </Section>
      <Section title="In the world now">
        <span id="in-the-world" />
        <Loading of={now}>
          {(rows) =>
            rows.length ? (
              <Card>
                <CardContent className="flex flex-col gap-3">
                  <WorldTable rows={rows} busy={busy} onRemove={tools?.actions ? (c) => run({ action: "remove", change: c.id }, "Taken out") : undefined} onKeep={keep} />
                </CardContent>
              </Card>
            ) : (
              <Empty>Nothing is changed in the world. A phase of an arc can list changes, and a person can place one by hand on the Tools page (Change the world for everyone).</Empty>
            )
          }
        </Loading>
        {tools && !tools.actions ? <ActionsOff /> : null}
      </Section>
      <Section title="How it works">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Placed, watched, put back, taken out</CardTitle>
            <CardDescription>
              Every minute the service asks the game which zones are up and whether each thing is still there. What a restart took is placed again, of the whole game or of one zone alone. What is for a zone that is not up waits. A patrol&apos;s defeated characters come back by themselves. When a phase ends, what it put there leaves; a war score push is given back as the same points
              for the other side.
            </CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">A planet&apos;s weather</CardTitle>
            <CardDescription>
              Clear, mild, heavy or severe, for everyone on the planet; players see it within about 30 seconds, and how each looks depends on the planet. The game does not keep the weather over a restart (every planet starts clear) and cannot be asked what it is, so this service sets it again after each start, and taking a weather change out sets back what the game said was there before it. A weather set in game with an admin command (/admin setWeather) is not seen here: this page shows only what this service set. One weather change a planet at a time.
            </CardDescription>
          </CardHeader>
        </Card>
      </Section>
      <Section title="Taken out again">
        <Loading of={past}>{(rows) => <WorldTable rows={rows.filter((c) => c.state === "removed").slice(-30).reverse()} />}</Loading>
      </Section>
    </Page>
  );
}
