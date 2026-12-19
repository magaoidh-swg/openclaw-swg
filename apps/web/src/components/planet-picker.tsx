// The planets of this game, picked and never typed: "who and where" on a lore entry (its planets, and for a theme, an event
// and an arc its sides and levels, #496), and every planet of the forms. The list is the
// game's ground planets as the data API's zones list them, each marked running, not running or switched
// off. The service checks the same names again on save (packages/core/scope.ts).
import { WriterMark } from "@/components/writer-mark";
import { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { forEveryone, LEVEL_MAX, LEVEL_MIN, levelsProblem, namesHoliday, planetChoices, planetName, SIDES, sideName, takesScope, takesWho, type FormLevels, type PlanetChoice } from "@/lib/scope";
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

/** Who and where as the form holds it (Where in lib/form-state.ts). */
type WhereValue = { on: boolean; planets: string[]; sides?: string[]; levels?: FormLevels };

const ANY = "__any";

/** One end of the levels, picked from 1 to 90, or left at the lowest or the highest. */
function LevelSelect({ id, label, value, none, onChange, disabled }: { id: string; label: string; value: number | undefined; none: string; onChange: (level: number | undefined) => void; disabled?: boolean }) {
  return (
    <Select value={value === undefined ? ANY : String(value)} disabled={disabled} onValueChange={(v) => onChange(v === ANY ? undefined : Number(v))}>
      <SelectTrigger id={id} className="w-36" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{none}</SelectItem>
        {Array.from({ length: LEVEL_MAX - LEVEL_MIN + 1 }, (_, i) => LEVEL_MIN + i).map((level) => (
          <SelectItem key={level} value={String(level)}>
            {level}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Which sides and levels a theme, an event or an arc is for, under its planets. None ticked is every side; a level
 * left at "any" is the lowest or the highest. The service holds them: an agent is told the entry only for a character
 * of those sides and levels, and an arc's ledger takes no other (packages/core/scope.ts).
 */
function WhoItIsFor({ kind, data, value, onChange }: { kind: ContentKind; data: string; value: WhereValue; onChange: (value: WhereValue) => void }) {
  const everyone = forEveryone(kind, data);
  const sides = value.sides ?? [];
  const levels = value.levels ?? {};
  const named = sides.length > 0 || levels.min !== undefined || levels.max !== undefined;
  const tick = (side: string, ticked: boolean) => onChange({ ...value, sides: SIDES.filter((s) => (s === side ? ticked : sides.includes(s))) });
  const setLevel = (end: "min" | "max", level: number | undefined) => {
    const next: FormLevels = { ...levels };
    if (level === undefined) delete next[end];
    else next[end] = level;
    onChange({ ...value, levels: next });
  };
  const problem = levelsProblem(levels);
  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <div className="flex flex-col gap-1.5" role="group" aria-label="Which sides">
        <span className="text-sm font-medium">Which sides</span>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {SIDES.map((side) => (
            <label key={side} className="flex items-center gap-2 text-sm">
              <input type="checkbox" aria-label={sideName(side)} disabled={Boolean(everyone)} checked={!everyone && sides.includes(side)} onChange={(e) => tick(side, e.target.checked)} />
              {sideName(side)}
              {side === "neutral" ? <span className="text-xs text-muted-foreground">(a character on leave counts as neutral)</span> : null}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">None ticked, or all three: every side.</p>
      </div>
      <div className="flex flex-col gap-1.5" role="group" aria-label="Which levels">
        <span className="text-sm font-medium">Which levels</span>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Label htmlFor="levels-min" className="font-normal">From</Label>
          <LevelSelect id="levels-min" label="The lowest level" value={levels.min} none={`any level (${LEVEL_MIN})`} disabled={Boolean(everyone)} onChange={(level) => setLevel("min", level)} />
          <Label htmlFor="levels-max" className="font-normal">to</Label>
          <LevelSelect id="levels-max" label="The highest level" value={levels.max} none={`any level (${LEVEL_MAX})`} disabled={Boolean(everyone)} onChange={(level) => setLevel("max", level)} />
        </div>
        {problem ? <p className="text-xs text-destructive">{problem}</p> : null}
      </div>
      {everyone ? (
        <p className={`text-xs ${named ? "text-destructive" : "text-muted-foreground"}`}>
          {everyone}
          {named ? " Its sides and levels would be refused on save: take them out." : ""}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">An agent is told it only for a character of these sides and levels, as the game reports them{kind === "arc" ? ", and the arc's ledger takes no other character" : ""}. When the game cannot say a character&apos;s side or level, nothing is hidden and the agent is told who it is for. Every side and every level is the default.</p>
      )}
    </div>
  );
}

/**
 * "Who and where", on the Server lore editor (#197, #496). Everywhere (no planets), or on the planets ticked; for a theme,
 * an event and an arc also which sides and levels it is for. A place shows its own planet and a story the planets of
 * its steps: neither takes one of its own. An event that names a holiday applies everywhere: the game runs its
 * holidays on every planet.
 */
export function WhereItApplies({ kind, data, value, onChange, own }: { kind: ContentKind; data: string; value: WhereValue; onChange: (value: WhereValue) => void; own?: string[] }) {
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
  const toggle = (planet: string, ticked: boolean) => onChange({ ...value, on: true, planets: ticked ? [...value.planets.filter((p) => p !== planet), planet] : value.planets.filter((p) => p !== planet) });
  const who = takesWho(kind);
  return (
    <fieldset className="flex flex-col gap-1.5" aria-label={who ? "Who and where" : "Where it applies"}>
      <legend className="mb-1 flex items-baseline gap-2 text-sm leading-none font-medium">
        {who ? "Who and where" : "Where it applies"}
        <WriterMark part="where" />
      </legend>
      {who ? <span className="text-sm font-medium">Where</span> : null}
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="where" checked={!on} onChange={() => onChange({ ...value, on: false })} /> Everywhere
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="where" checked={on} disabled={holiday} onChange={() => onChange({ ...value, on: true })} /> On these planets:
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
      {who ? <WhoItIsFor kind={kind} data={data} value={value} onChange={onChange} /> : null}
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
