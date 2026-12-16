// Pick a place from the game's own map: the planet, the kind of place (bank, cantina, starport, trainer, point of
// interest …) and the place. The map is what a player sees in game; this server reads it from each planet's game
// server and remembers it.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type PlaceCheck as Check, type Places } from "@/lib/api";
import { ago } from "@/lib/format";

export interface PickedPlace {
  planet: string;
  x: number;
  z: number;
  /** The place as a person would say it: "Cantina, Mos Eisley". */
  name: string;
}

// One read for every picker on a page.
let loaded: Promise<Places> | undefined;
const load = (refresh = false) => (loaded = !loaded || refresh ? api.places(refresh) : loaded);

const title = (planet: string) => planet.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/**
 * One small line under a planet, an x and a z: what the planet's game server says about the point. "A player can
 * stand here", or what is wrong with it and the nearest good point, with a button that takes it. Nothing is shown
 * until all three are filled in.
 */
export function PlaceCheck({ planet, x, z, onUse }: { planet: unknown; x: unknown; z: unknown; onUse?: (x: number, z: number) => void }) {
  const [said, setSaid] = useState<{ key: string; check?: Check; problem?: string }>();
  const filled = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()));
  const key = typeof planet === "string" && /^[a-z][a-z0-9_]{1,31}$/.test(planet) && filled(x) && filled(z) ? `${planet} ${Math.round(Number(x))} ${Math.round(Number(z))}` : "";
  useEffect(() => {
    if (!key) return;
    let current = true;
    // not at every keystroke
    const wait = setTimeout(() => {
      const [p = "", px = "0", pz = "0"] = key.split(" ");
      api.placeCheck(p, Number(px), Number(pz)).then(
        (check) => current && setSaid({ key, check }),
        (e: unknown) => current && setSaid({ key, problem: e instanceof Error ? e.message : String(e) }),
      );
    }, 600);
    return () => {
      current = false;
      clearTimeout(wait);
    };
  }, [key]);
  if (!key) return null;
  if (said?.key !== key) return <p className="text-xs text-muted-foreground">Asking the game about this point.</p>;
  const check = said.check;
  if (!check) return <p className="text-xs text-muted-foreground">The point was not checked: {said.problem}</p>;
  const text = check.text.replace(/^./, (c) => c.toUpperCase());
  const near = check.near;
  return (
    <p className={`text-xs ${check.state === "bad" ? "text-destructive" : "text-muted-foreground"}`} role={check.state === "bad" ? "alert" : undefined}>
      {text}.
      {near && onUse ? (
        <Button type="button" variant="link" size="sm" className="ml-1 h-auto p-0 text-xs" onClick={() => onUse(near.x, near.z)}>
          Use it
        </Button>
      ) : null}
    </p>
  );
}

export function PlacePicker({ onPick, planet: startPlanet, label = "Pick from the game's map" }: { onPick: (place: PickedPlace) => void; planet?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<Places>();
  const [busy, setBusy] = useState(false);
  const [planet, setPlanet] = useState(startPlanet ?? "");
  const [category, setCategory] = useState("");
  const [chosen, setChosen] = useState("");
  const read = (refresh: boolean) => {
    setBusy(true);
    load(refresh)
      .then(setPlaces, (e: unknown) => setPlaces({ planets: [], categories: [], problem: e instanceof Error ? e.message : String(e) }))
      .finally(() => setBusy(false));
  };
  useEffect(() => {
    if (open && !places) read(false);
    // only when it is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) {
    return (
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          {label}
        </Button>
      </div>
    );
  }
  const map = places?.planets.find((p) => p.planet === planet);
  const kinds = [...new Set((map?.places ?? []).map((p) => p.category))].map((id) => ({ id, label: places?.categories.find((c) => c.id === id)?.label ?? id, count: (map?.places ?? []).filter((p) => p.category === id).length })).sort((a, b) => a.label.localeCompare(b.label));
  const list = (map?.places ?? [])
    .map((p, n) => ({ ...p, n }))
    .filter((p) => p.category === category)
    .sort((a, b) => a.name.localeCompare(b.name) || a.x - b.x);
  const pick = list.find((p) => String(p.n) === chosen);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-dashed p-3 text-sm">
      {!places || busy ? (
        <p className="text-muted-foreground">Reading the map from the game. The first time takes up to a minute.</p>
      ) : places.problem || !places.planets.length ? (
        <p className="text-muted-foreground">{places.problem ?? "The game gave no map. It may not be running."}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={planet}
            onValueChange={(v) => {
              setPlanet(v);
              setCategory("");
              setChosen("");
            }}
          >
            <SelectTrigger className="w-40" aria-label="Planet">
              <SelectValue placeholder="planet" />
            </SelectTrigger>
            <SelectContent>
              {places.planets.map((p) => (
                <SelectItem key={p.planet} value={p.planet}>
                  {title(p.planet)} ({p.places.length})
                </SelectItem>
              ))}
              {(places.notStarted ?? []).map((p) => (
                <SelectItem key={p} value={p} disabled>
                  {title(p)} ({places.off?.includes(p) ? "switched off: nothing is placed there" : "not started: its map is read when someone first travels there"})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={category}
            onValueChange={(v) => {
              setCategory(v);
              setChosen("");
            }}
            disabled={!map}
          >
            <SelectTrigger className="w-56" aria-label="Kind of place">
              <SelectValue placeholder="kind of place" />
            </SelectTrigger>
            <SelectContent>
              {kinds.map((k) => (
                <SelectItem key={k.id} value={k.id}>
                  {k.label} ({k.count})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={chosen} onValueChange={setChosen} disabled={!category}>
            <SelectTrigger className="w-80" aria-label="Place">
              <SelectValue placeholder="place" />
            </SelectTrigger>
            <SelectContent>
              {list.map((p) => (
                <SelectItem key={p.n} value={String(p.n)}>
                  {p.name}
                  {p.label && p.label !== kinds.find((k) => k.id === category)?.label ? `, ${p.label}` : ""} ({p.x}, {p.z})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            size="sm"
            disabled={!pick}
            onClick={() => {
              if (!pick) return;
              onPick({ planet, x: pick.x, z: pick.z, name: `${pick.label}, ${pick.name}` });
              setOpen(false);
            }}
          >
            Use this place
          </Button>
        </div>
      )}
      {places?.notStarted?.length ? (
        <p className="text-xs text-muted-foreground">
          The game starts some planets when it boots and the others when a player first travels there. A planet that has not started has no map to read yet: {places.notStarted.map(title).join(", ")}.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>{map ? `The map of ${title(map.planet)} was read ${ago(map.read)}.` : "What a player sees on the map in game: banks, cantinas, starports, trainers, points of interest, player cities."}</span>
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" disabled={busy} onClick={() => read(true)}>
          Read the map again
        </Button>
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
    </div>
  );
}
