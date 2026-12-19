// A fact of the game on the war (#499): a side holds a war region, by more than half of its score or by at least a share.
// The region is picked from the game's own war score table, by planet, never typed; the service checks it again on
// save. Used by a phase's until (the arc form) and a theme's (its time). Who holds it is read by the service from the
// game's score every few minutes; what cannot be read is never taken for true.
import { useState } from "react";
import { PlanetSelect } from "@/components/planet-picker";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { regionLabel, regionPlanet, regionsOf, type WarRegion } from "@/lib/arc-form";
import type { WarUntil } from "@/lib/arcs";

const NONE = "__none";
const Words = ({ children }: { children: React.ReactNode }) => <span className="text-muted-foreground">{children}</span>;

export function WarUntilFields({ label, regions, value, onChange, invalid }: { label: (what: string) => string; regions: readonly WarRegion[]; value: Partial<WarUntil>; onChange: (patch: Partial<WarUntil>) => void; invalid?: (what: "region" | "side" | "share") => boolean }) {
  const [picked, setPicked] = useState<string>();
  const planet = regionPlanet(regions, value.region) ?? picked;
  const here = regionsOf(regions, planet);
  const known = !value.region || regions.some((r) => r.name === value.region);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={value.side ?? "imperial"} onValueChange={(v) => onChange({ side: v as "imperial" | "rebel" })}>
        <SelectTrigger className="w-32" aria-label={label("side")} aria-invalid={invalid?.("side")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="imperial">the Empire</SelectItem>
          <SelectItem value="rebel">the Rebels</SelectItem>
        </SelectContent>
      </Select>
      <Words>{value.side === "rebel" ? "hold" : "holds"} at least</Words>
      <Input
        aria-label={label("least share")}
        aria-invalid={invalid?.("share")}
        className="w-20"
        type="number"
        min={51}
        max={100}
        placeholder="51"
        value={value.share ?? ""}
        onChange={(e) => onChange({ share: e.target.value === "" || Number.isNaN(Number(e.target.value)) ? undefined : Math.floor(Number(e.target.value)) })}
      />
      <Words>% (empty: more than half) of</Words>
      <PlanetSelect
        label={label("region planet")}
        className="w-36"
        value={planet}
        onChange={(p) => {
          setPicked(p);
          if (p !== planet) onChange({ region: undefined });
        }}
      />
      <Select value={value.region ?? NONE} disabled={!planet && known} onValueChange={(v) => onChange({ region: v === NONE ? undefined : v })}>
        <SelectTrigger className="w-72" aria-label={label("region")} aria-invalid={invalid?.("region")}>
          <SelectValue>{regionLabel(regions, value.region) ?? value.region ?? (planet ? "region" : "choose the planet first")}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{planet ? "region" : "choose the planet first"}</SelectItem>
          {value.region && !known ? <SelectItem value={value.region}>{value.region} (not a war region of this game)</SelectItem> : null}
          {here.map((r) => (
            <SelectItem key={r.name} value={r.name}>
              {r.label ? (
                <span className="flex flex-col items-start">
                  <span>{r.label}</span>
                  <span className="font-mono text-xs text-muted-foreground">{r.name}</span>
                </span>
              ) : (
                r.name
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!regions.length ? <p className="basis-full text-xs text-muted-foreground">The game&apos;s war score table cannot be read now, so no region can be picked.</p> : null}
    </div>
  );
}
