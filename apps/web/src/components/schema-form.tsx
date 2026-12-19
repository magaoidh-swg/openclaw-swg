// Forms drawn from a JSON schema, so that nobody types JSON: a tool's arguments on the Tools page, and the details
// of a lore entry. A list gets rows with Add and Remove, a group gets its own fields, and a group with no fixed
// fields gets rows of a name and a value. Fields that belong to another action or kind are left out.
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CatalogSelect } from "@/components/catalog-select";
import { PlaceCheck, PlacePicker } from "@/components/place-picker";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SceneCastFields } from "@/components/scene-cast";
import { Part, PartsBar } from "@/components/parts";
import { marksOfWords, partLine } from "@/lib/parts";
import { useParts } from "@/lib/parts-state";
import { shapeProblems } from "@/lib/story-tools";
import { catalogKindOf } from "@/lib/catalog";
import { fieldsShown, isRecord, keepShown, oneOf, type FieldSpec } from "@/lib/schema";

const LONG = new Set(["text", "brief", "code", "undo", "query", "sql", "message", "say", "narrate"]);

type Change = (value: unknown) => void;

interface ControlProps {
  id: string;
  name: string;
  spec: FieldSpec;
  required: boolean;
  value: unknown;
  onChange: Change;
  /** What the group's `action` and `kind` hold now: a field's description may say which of the game's lists it takes for each. */
  chosen?: readonly string[];
  /** The planet of the step this control sits in, so a scene's cast picker can offer that planet's cast. */
  planet?: string;
}

/** One value: a box, a choice, a tick, one of the game's names picked from its list, a list with rows, or a group with its own fields. */
function Control({ id, name, spec, required, value, onChange, chosen, planet }: ControlProps): ReactNode {
  if (spec.type === "boolean") {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked ? true : undefined)} />
        yes
      </label>
    );
  }
  if (spec.enum) {
    return (
      <Select value={typeof value === "string" ? value : ""} onValueChange={(v) => onChange(v === "__none" ? undefined : v)}>
        <SelectTrigger id={id} className="w-full md:w-72">
          <SelectValue placeholder={required ? "choose" : "(not set)"} />
        </SelectTrigger>
        <SelectContent>
          {required ? null : <SelectItem value="__none">(not set)</SelectItem>}
          {spec.enum.map((v) => (
            <SelectItem key={v} value={v}>
              {v}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (spec.type === "integer" || spec.type === "number") {
    return (
      <Input
        id={id}
        className="md:w-40"
        type="number"
        min={spec.minimum}
        max={spec.maximum}
        step={spec.type === "integer" ? 1 : "any"}
        value={typeof value === "number" ? value : ""}
        onChange={(e) => onChange(e.target.value === "" || Number.isNaN(Number(e.target.value)) ? undefined : Number(e.target.value))}
      />
    );
  }
  if (spec.type === "array") return <Rows id={id} name={name} spec={spec} value={value} onChange={onChange} chosen={chosen} planet={planet} />;
  if (spec.type === "object") return <Group id={id} spec={spec} value={value} onChange={onChange} planet={planet} />;
  // a field whose description names one of the game's lists ("catalog kind=creature") is picked from it, never typed
  const catalog = catalogKindOf(spec.description, chosen);
  if (catalog) return <CatalogSelect id={id} kind={catalog} label={name.replaceAll("_", " ")} optional={!required} className="w-full md:w-96" value={typeof value === "string" ? value : undefined} onChange={onChange} />;
  if (LONG.has(name)) return <Textarea id={id} rows={4} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)} />;
  return <Input id={id} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || undefined)} />;
}

/** A list: one row for each entry, in order. A list of groups (a story's quests, steps, answers, cast, beats) folds: each row to one line (#590). */
function Rows({ id, name, spec, value, onChange, chosen, planet }: Omit<ControlProps, "required">) {
  const rows = Array.isArray(value) ? (value as unknown[]) : [];
  const item = spec.items ?? { type: "string" };
  const grouped = item.type === "object" || item.type === "array";
  const one = oneOf(name);
  const parts = useParts(grouped ? rows.length : 0, one);
  const write = (next: unknown[]) => onChange(next.length ? next : undefined);
  const move = (from: number, to: number) => {
    const next = [...rows];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    parts.moved(from, to);
    write(next);
  };
  const full = spec.maxItems !== undefined && rows.length >= spec.maxItems;
  const Name = one.charAt(0).toUpperCase() + one.slice(1);
  return (
    <div className="flex flex-col gap-2">
      {grouped ? <PartsBar parts={parts} label={name.replaceAll("_", " ")} /> : null}
      {rows.map((row, i) => {
        const remove = (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Remove ${one} ${i + 1}`}
            onClick={() => {
              parts.removed(i);
              write(rows.filter((_, n) => n !== i));
            }}
          >
            Remove
          </Button>
        );
        return grouped ? (
          <Part
            key={parts.key(i)}
            parts={parts}
            i={i}
            name={Name}
            line={partLine(one, row)}
            marks={marksOfWords(shapeProblems(item, row))}
            actions={
              <>
                <Button type="button" variant="ghost" size="sm" disabled={i === 0} aria-label={`Move ${one} ${i + 1} up`} onClick={() => move(i, i - 1)}>
                  Up
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={i === rows.length - 1} aria-label={`Move ${one} ${i + 1} down`} onClick={() => move(i, i + 1)}>
                  Down
                </Button>
                {remove}
              </>
            }
          >
            <Control id={`${id}-${i}`} name={name} spec={item} required value={row} planet={planet} onChange={(v) => write(rows.map((old, n) => (n === i ? (v ?? {}) : old)))} />
          </Part>
        ) : (
          <div key={i} className="flex items-center gap-2">
            <Control id={`${id}-${i}`} name={one} spec={item} required value={row} chosen={chosen} onChange={(v) => write(rows.map((old, n) => (n === i ? (v ?? "") : old)))} />
            {remove}
          </div>
        );
      })}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={full}
          onClick={() => {
            if (grouped) parts.added();
            write([...rows, grouped ? {} : ""]);
          }}
        >
          Add {/^[aeiou]/.test(one) ? "an" : "a"} {one}
        </Button>
        {full ? <span className="ml-2 text-xs text-muted-foreground">No more than {spec.maxItems}.</span> : null}
      </div>
    </div>
  );
}

/** A group: the fields its schema names, and rows of name and value where it allows others. */
export function Group({ id, spec, value, onChange, planet }: Pick<ControlProps, "id" | "spec" | "value" | "onChange" | "planet">) {
  const [all, setAll] = useState(false);
  const held = isRecord(value) ? value : {};
  const properties = spec.properties ?? {};
  const required = spec.required ?? [];
  const names = Object.keys(properties);
  const visible = all ? names : fieldsShown(properties, required, held);
  const hidden = names.length - visible.length;
  const set = (key: string, v: unknown) => {
    const next = { ...held };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onChange(all ? next : keepShown(properties, required, next));
  };
  const open = spec.additionalProperties ?? names.length === 0;
  const fixed = Object.fromEntries(Object.entries(held).filter(([key]) => key in properties));
  const others = Object.fromEntries(Object.entries(held).filter(([key]) => !(key in properties)));
  // Wherever a planet, an x and a z are asked for, the place can be picked from the game's own map.
  const placed = ["planet", "x", "z"].every((key) => visible.includes(key));
  const chosen = ["action", "kind"].map((key) => held[key]).filter((v): v is string => typeof v === "string");
  // a scene's cast group: a creature of the game or a cast entry of the lore, one control for the two fields
  const castPair = Boolean(properties.creature && properties.cast && /cast entry of the lore/.test(properties.cast.description ?? ""));
  const stepPlanet = typeof held.planet === "string" && held.planet ? held.planet : planet;
  const write = (next: Record<string, unknown>) => onChange(all ? next : keepShown(properties, required, next));
  return (
    <div className="flex flex-col gap-4">
      {castPair ? <SceneCastFields id={`${id}-who`} held={held} onChange={write} planet={stepPlanet} /> : null}
      {placed ? (
        <PlacePicker
          planet={typeof held.planet === "string" ? held.planet : undefined}
          onPick={(p) => onChange({ ...held, planet: p.planet, x: p.x, z: p.z, ...("place" in properties && !held.place ? { place: p.name.slice(0, 40) } : {}) })}
        />
      ) : null}
      {visible.filter((key) => !(castPair && (key === "creature" || key === "cast"))).map((key) => (
        <SchemaField key={key} path={`${id}-${key}`} name={key} spec={properties[key] ?? {}} required={required.includes(key)} value={held[key]} chosen={chosen} planet={key === "cast" && properties[key]?.type === "array" ? (typeof held.planet === "string" && held.planet ? held.planet : undefined) : undefined} onChange={(v) => set(key, v)} />
      ))}
      {placed && held.kind !== "gcw" && held.kind !== "weather" ? <PlaceCheck planet={held.planet} x={held.x} z={held.z} onUse={(x, z) => onChange({ ...held, x, z })} /> : null}
      {hidden > 0 || all ? (
        <div>
          <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => setAll(!all)}>
            {all ? "Show only the fields that apply" : `${hidden} more ${hidden === 1 ? "field belongs" : "fields belong"} to another choice. Show ${hidden === 1 ? "it" : "them"}`}
          </Button>
        </div>
      ) : null}
      {open ? <Pairs id={`${id}-more`} value={others} only={typeof spec.additionalProperties === "object" ? spec.additionalProperties.type : undefined} onChange={(more) => onChange({ ...fixed, ...more })} /> : null}
    </div>
  );
}

type Pair = [name: string, value: unknown];

const toObject = (pairs: Pair[]) => Object.fromEntries(pairs.filter(([name]) => name.trim()).map(([name, value]) => [name.trim(), value]));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const SHAPES = [
  ["text", "text"],
  ["number", "a number"],
  ["boolean", "yes or no"],
] as const;

/** Details with no fixed fields: a name and a value in each row. A value that is itself a list or a group is kept as it is. */
export function Pairs({ id, value, only, onChange, add = "Add a detail", placeholders = { name: "name", value: "value" } }: { id: string; value: Record<string, unknown>; only?: string; onChange: (value: Record<string, unknown>) => void; add?: string; placeholders?: { name: string; value: string } }) {
  const [rows, setRows] = useState<Pair[]>(() => Object.entries(value));
  let pairs = rows;
  // The value was changed from outside (another entry was loaded): start from it again.
  if (!same(toObject(rows), value)) {
    pairs = Object.entries(value);
    setRows(pairs);
  }
  const write = (next: Pair[]) => {
    setRows(next);
    onChange(toObject(next));
  };
  const change = (i: number, pair: Pair) => write(pairs.map((old, n) => (n === i ? pair : old)));
  const names = pairs.map(([name]) => name.trim()).filter(Boolean);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  return (
    <div className="flex flex-col gap-2">
      {pairs.map(([name, held], i) => {
        const shape = typeof held === "number" ? "number" : typeof held === "boolean" ? "boolean" : "text";
        return (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Input id={`${id}-${i}-name`} aria-label={`Detail ${i + 1} name`} className="w-44" placeholder={placeholders.name} value={name} onChange={(e) => change(i, [e.target.value, held])} />
            {Array.isArray(held) || isRecord(held) ? (
              <span className="text-sm text-muted-foreground">{Array.isArray(held) ? `a list of ${held.length}` : `a group of ${Object.keys(held).length} fields`}, kept as it was written</span>
            ) : (
              <>
                {only ? null : (
                  <Select value={shape} onValueChange={(v) => change(i, [name, v === "number" ? Number(held) || 0 : v === "boolean" ? true : held === undefined || held === null ? "" : String(held)])}>
                    <SelectTrigger className="w-32" aria-label={`Detail ${i + 1} is`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SHAPES.map(([key, words]) => (
                        <SelectItem key={key} value={key}>
                          {words}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                {shape === "boolean" ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" aria-label={`Detail ${i + 1} value`} checked={held === true} onChange={(e) => change(i, [name, e.target.checked])} />
                    yes
                  </label>
                ) : shape === "number" ? (
                  <Input aria-label={`Detail ${i + 1} value`} className="w-40" type="number" step="any" value={typeof held === "number" ? held : ""} onChange={(e) => change(i, [name, e.target.value === "" || Number.isNaN(Number(e.target.value)) ? 0 : Number(e.target.value)])} />
                ) : (
                  <Input aria-label={`Detail ${i + 1} value`} className="min-w-48 flex-1" placeholder={placeholders.value} value={typeof held === "string" ? held : ""} onChange={(e) => change(i, [name, e.target.value])} />
                )}
              </>
            )}
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove detail ${i + 1}`} onClick={() => write(pairs.filter((_, n) => n !== i))}>
              Remove
            </Button>
          </div>
        );
      })}
      {twice ? <p className="text-xs text-destructive">"{twice}" is there twice: the lower one is kept.</p> : null}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => write([...pairs, ["", ""]])}>
          {add}
        </Button>
      </div>
    </div>
  );
}

/** One named field of a form: its name, its control and what the schema says about it. */
export function SchemaField({ path, name, spec, required, value, onChange, chosen, planet }: { path: string; name: string; spec: FieldSpec; required: boolean; value: unknown; onChange: Change; chosen?: readonly string[]; planet?: string }) {
  const id = path;
  // A group that may be left out stays closed until it is asked for. (A quest that follows a quest has no end otherwise.)
  const closed = spec.type === "object" && !required && value === undefined;
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>
        <span className="font-mono text-xs">{name}</span>
        {required ? <span className="text-destructive">required</span> : null}
      </Label>
      {spec.description ? <p className="text-xs text-muted-foreground">{spec.description}</p> : null}
      {closed ? (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => onChange({})}>
            Add {name.replaceAll("_", " ")}
          </Button>
        </div>
      ) : spec.type === "object" ? (
        <div className="flex flex-col gap-3 rounded-md border p-3">
          <Control id={id} name={name} spec={spec} required={required} value={value} onChange={(v) => onChange(v ?? {})} />
          {required ? null : (
            <div>
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>
                Remove {name.replaceAll("_", " ")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Control id={id} name={name} spec={spec} required={required} value={value} chosen={chosen} planet={planet} onChange={onChange} />
      )}
    </div>
  );
}
