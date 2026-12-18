// The planets of this game, picked and never typed: "where it applies" on a lore entry, and every planet of the forms. The list is the
// game's ground planets as the data API's zones list them, each marked running, not running or switched
// off. The service checks the same names again on save (packages/core/scope.ts).
import { WriterMark } from "@/components/writer-mark";
import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { namesHoliday, planetChoices, planetName, takesScope, type PlanetChoice } from "@/lib/scope";
import type { ContentKind } from "@/lib/api";

// One read for every picker on a page.
let loaded: Promise<PlanetChoice[]> | undefined;
const load = () => (loaded ??= api.zones().then((z) => planetChoices(z.zones)));

/** This game's ground planets, read once for the page; `problem` when they cannot be read. */
export function usePlanets(): { planets?: PlanetChoice[]; problem?: string } {
  const [state, setState] = useState<{ planets?: PlanetChoice[]; problem?: string }>({});
  useEffect(() => {
    let current = true;
    load().then(
      (planets) => current && setState({ planets }),
      (e: unknown) => {
        loaded = undefined;
        if (current) setState({ problem: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      current = false;
    };
  }, []);
  return state;
}

/**
 * "Where it applies", on the Lore editor. Everywhere (no planets), or on the planets ticked. A place shows its own
 * planet and a story the planets of its steps: neither takes one of its own. An event that names a holiday applies
 * everywhere: the game runs its holidays on every planet.
 */
export function WhereItApplies({ kind, data, value, onChange, own }: { kind: ContentKind; data: string; value: { on: boolean; planets: string[] }; onChange: (value: { on: boolean; planets: string[] }) => void; own?: string[] }) {
  const { planets, problem } = usePlanets();
  if (kind === "place" || kind === "story") {
    const list = own?.length ? own.map(planetName).join(", ") : kind === "place" ? "the planet in its details" : "the planets of its steps";
    return (
      <div className="flex flex-col gap-1.5">
        <Label>Where it applies</Label>
        <p className="text-sm text-muted-foreground">{kind === "place" ? `Its own planet: ${list}.` : `The planets of its steps: ${list}.`}</p>
      </div>
    );
  }
  if (!takesScope(kind)) return null;
  const holiday = kind === "event" && namesHoliday(data);
  const on = value.on && !holiday;
  const toggle = (planet: string, ticked: boolean) => onChange({ on: true, planets: ticked ? [...value.planets.filter((p) => p !== planet), planet] : value.planets.filter((p) => p !== planet) });
  return (
    <fieldset className="flex flex-col gap-1.5" aria-label="Where it applies">
      <legend className="mb-1 flex items-baseline gap-2 text-sm leading-none font-medium">
        Where it applies
        <WriterMark part="where" />
      </legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="where" checked={!on} onChange={() => onChange({ on: false, planets: value.planets })} /> Everywhere
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="where" checked={on} disabled={holiday} onChange={() => onChange({ on: true, planets: value.planets })} /> On these planets:
      </label>
      {holiday ? <p className="text-xs text-muted-foreground">The game&apos;s holidays run on every planet, so an event that names one applies everywhere.</p> : null}
      {on ? (
        problem ? (
          <p className="text-xs text-destructive">The planets cannot be read now: {problem}</p>
        ) : !planets ? (
          <p className="text-xs text-muted-foreground">Reading this game&apos;s planets.</p>
        ) : !planets.length ? (
          <p className="text-xs text-muted-foreground">This server has no list of planets, so an entry can only apply everywhere.</p>
        ) : (
          <div className="ml-6 grid gap-1 sm:grid-cols-2">
            {planets.map((p) => (
              <label key={p.planet} className="flex items-baseline gap-2 text-sm">
                <input type="checkbox" aria-label={p.label} checked={value.planets.includes(p.planet)} onChange={(e) => toggle(p.planet, e.target.checked)} />
                <span>{p.label}</span>
                {p.note ? <span className={`text-xs ${p.off ? "text-destructive" : "text-muted-foreground"}`}>{p.note}</span> : null}
              </label>
            ))}
          </div>
        )
      ) : null}
      {on && !value.planets.length ? <p className="text-xs text-muted-foreground">Tick at least one planet, or choose Everywhere.</p> : null}
      <p className="text-xs text-muted-foreground">Agents on these planets are told about it, and agents elsewhere are not. Everywhere is the default.</p>
    </fieldset>
  );
}

const NONE = "__none";

/**
 * One planet, picked from this game's ground planets: the planet of a world change, of the weather, of a phase's
 * `until`, of a pattern, of a place. `none` is the label of the empty choice ("every planet", "any planet"); without it
 * a planet must be picked. A value the game does not have (written before, or by hand) is shown as such, to be changed.
 */
export function PlanetSelect({ id, value, onChange, label, none, className, disabled }: { id?: string; value: string | undefined; onChange: (planet: string | undefined) => void; label: string; none?: string; className?: string; disabled?: boolean }) {
  const { planets } = usePlanets();
  const known = planets?.some((p) => p.planet === value) ?? true;
  return (
    <Select value={value ? value : NONE} disabled={disabled} onValueChange={(v) => onChange(v === NONE ? undefined : v)}>
      <SelectTrigger id={id} className={className ?? "w-36"} aria-label={label}>
        <SelectValue placeholder="planet" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{none ?? "planet"}</SelectItem>
        {value && !known ? <SelectItem value={value}>{value} (not a planet of this game)</SelectItem> : null}
        {(planets ?? []).map((p) => (
          <SelectItem key={p.planet} value={p.planet}>
            {p.label}
            {p.off ? " (switched off)" : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
