// A scene's cast group: a creature of the game, or a cast entry of the lore (#498). One of them.
import { useEffect, useState } from "react";
import { CatalogSelect } from "@/components/catalog-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Content } from "@/lib/api";
import { castSide, chooseCast, type CastSide } from "@/lib/cast-pick";

const NONE = "__none";

/** The lore's cast entries, read once for every group on the page. */
let entriesLoaded: Promise<Array<{ id: string; title: string }>> | undefined;
function castEntries(): Promise<Array<{ id: string; title: string }>> {
  entriesLoaded ??= api.get<Content[]>("content?kind=cast").then(
    (rows) => rows.filter((c) => c.state !== "archived").map((c) => ({ id: c.id, title: c.title })),
    () => [],
  );
  return entriesLoaded;
}

/** Who a group of a scene is: a creature, picked from the game, or a cast member of the lore. */
export function SceneCastFields({ id, held, onChange }: { id: string; held: Record<string, unknown>; onChange: (next: Record<string, unknown>) => void }) {
  const side = castSide(held);
  const [entries, setEntries] = useState<Array<{ id: string; title: string }>>([]);
  useEffect(() => {
    let current = true;
    void castEntries().then((rows) => current && setEntries(rows));
    return () => {
      current = false;
    };
  }, []);
  const setSide = (next: CastSide) => onChange(chooseCast(held, next, undefined));
  const castId = typeof held.cast === "string" ? held.cast : "";
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">A creature of the game, or a cast member of the lore. Not both.</p>
      <Select value={side} onValueChange={(v) => setSide(v as CastSide)}>
        <SelectTrigger id={id} className="w-full md:w-56" aria-label="Who they are">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="creature">a creature of the game</SelectItem>
          <SelectItem value="cast">a cast member</SelectItem>
        </SelectContent>
      </Select>
      {side === "cast" ? (
        <Select value={castId || NONE} onValueChange={(v) => onChange(chooseCast(held, "cast", v === NONE ? undefined : v))}>
          <SelectTrigger className="w-full md:w-72" aria-label="Cast member">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>cast member</SelectItem>
            {castId && !entries.some((c) => c.id === castId) ? <SelectItem value={castId}>{castId} (not in the lore)</SelectItem> : null}
            {entries.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <CatalogSelect id={`${id}-creature`} kind="creature" label="Creature" optional className="w-full md:w-96" value={typeof held.creature === "string" ? held.creature : undefined} onChange={(creature) => onChange(chooseCast(held, "creature", creature))} />
      )}
    </div>
  );
}
