// One of the game's names, picked and never typed (issue #432): a creature, an item, a buff, an object, a lair type.
// The list is searched in the running game as the person types (GET /api/catalog); what is saved is the game's own
// name, what is read is its label. A short list the game defines (experience types, bearings) is a plain select.
// When the game is not answering, the field takes the name typed and says that it is not checked.
import { useEffect, useRef, useState } from "react";
import { ChevronsUpDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type CatalogAnswer, type CatalogOne } from "@/lib/api";
import { CATALOG_KINDS, CATALOG_QUERY, isFixed, readableId, savedWords, typedProblem, type CatalogKind, type CatalogRow } from "@/lib/catalog";
import { cn } from "@/lib/utils";

// One request for each kind and text, shared by every field on the page and kept for a minute; an answer that says
// the game is not answering is asked for again after ten seconds.
const asked = new Map<string, { at: number; answer: Promise<CatalogAnswer | CatalogOne> }>();
function once<T extends CatalogAnswer | CatalogOne>(key: string, ask: () => Promise<T>): Promise<T> {
  const hit = asked.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.answer as Promise<T>;
  const answer = ask();
  asked.set(key, { at: Date.now(), answer });
  void answer.then(
    (a) => {
      if (a.problem) setTimeout(() => asked.get(key)?.answer === answer && asked.delete(key), 10_000);
    },
    () => asked.delete(key),
  );
  return answer;
}
const failed = (kind: CatalogKind, e: unknown): CatalogAnswer => ({ kind, rows: [], more: false, problem: `The list could not be read (${e instanceof Error ? e.message : String(e)}).` });
const search = (kind: CatalogKind, text: string) => once(`${kind}|q|${text.toLowerCase()}`, () => api.catalog(kind, text).catch((e: unknown) => failed(kind, e)));
const one = (kind: CatalogKind, id: string) => once(`${kind}|id|${id}`, () => api.catalogOne(kind, id).catch((): CatalogOne => ({ kind, id, state: "unchecked", rows: [], problem: "Not checked." })));

/** The rows that answer a text, read a moment after the person stops typing. Undefined while the first answer is on its way. */
function useRows(kind: CatalogKind, text: string, on: boolean): CatalogAnswer | undefined {
  const [got, setGot] = useState<{ key: string; answer: CatalogAnswer }>();
  const key = `${kind}|${text}`;
  useEffect(() => {
    if (!on) return;
    let current = true;
    const timer = setTimeout(
      () => {
        if (text && !CATALOG_QUERY.test(text)) return setGot({ key, answer: { kind, rows: [], more: false } });
        void search(kind, text).then((answer) => current && setGot({ key, answer }));
      },
      text ? 200 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [kind, text, on, key]);
  // the rows of the text before stay while the next ones are read, so the list does not blink
  return got?.answer;
}

/** What the game says about the saved name: its label, or that it has none of that name. */
function useSaved(kind: CatalogKind, id: string | undefined): CatalogOne | undefined {
  const [got, setGot] = useState<CatalogOne>();
  useEffect(() => {
    if (!id) return setGot(undefined);
    let current = true;
    void one(kind, id).then((answer) => current && setGot(answer));
    return () => {
      current = false;
    };
  }, [kind, id]);
  return got?.id === id ? got : undefined;
}

export interface CatalogSelectProps {
  kind: CatalogKind;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  /** What a screen reader calls the field. */
  label: string;
  id?: string;
  className?: string;
  invalid?: boolean;
  /** The field may be left empty: the select then offers "none". */
  optional?: boolean;
}

/** One of the game's names of a kind: searched as it is typed, picked with the keyboard or the mouse, saved as the game's own name. */
export function CatalogSelect(props: CatalogSelectProps) {
  return isFixed(props.kind) ? <FixedSelect {...props} /> : <SearchSelect {...props} />;
}

const NONE = "__none";

/** A short list the game defines, whole: a plain select. A saved name outside the list is kept and marked. */
function FixedSelect({ kind, value, onChange, label, id, className = "w-56", invalid, optional }: CatalogSelectProps) {
  const words = CATALOG_KINDS[kind];
  const list = useRows(kind, "", true);
  const rows = list?.rows ?? [];
  const known = !value || rows.some((r) => r.id === value);
  // rows that say what they are (a pose, a mood) are listed under that word, once
  const groups = new Map<string, CatalogRow[]>();
  for (const r of rows) groups.set(r.detail ?? "", [...(groups.get(r.detail ?? "") ?? []), r]);
  return (
    <div className="flex flex-col gap-1">
      <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? undefined : v)}>
        <SelectTrigger id={id} className={className} aria-label={label} aria-invalid={invalid}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{optional ? "none" : `choose, e.g. ${words.shown}`}</SelectItem>
          {value && !known ? <SelectItem value={value}>{list ? `${value} (not in the game's list)` : readableId(value)}</SelectItem> : null}
          {[...groups].map(([group, of]) => (
            <SelectGroup key={group}>
              {group && groups.size > 1 ? <SelectLabel className="capitalize">{group.replace(/^an? /, "")}</SelectLabel> : null}
              {of.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {list?.problem ? <p className="max-w-80 text-xs text-muted-foreground">{list.problem}</p> : null}
    </div>
  );
}

/** A long list, searched in the game as the person types. */
function SearchSelect({ kind, value, onChange, label, id, className = "w-64", invalid }: CatalogSelectProps) {
  const words = CATALOG_KINDS[kind];
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  // asked once when the field is drawn: a game that is not answering turns the field into a box for the name
  const probe = useRows(kind, "", true);
  const found = useRows(kind, text.trim(), open);
  const saved = useSaved(kind, value);
  const trigger = useRef<HTMLButtonElement>(null);
  const down = probe?.problem !== undefined;

  if (down) {
    const problem = typedProblem(kind, value ?? "");
    return (
      <div className="flex flex-col gap-1">
        <Input id={id} aria-label={label} aria-invalid={invalid || problem !== undefined} className={cn(className, "font-mono")} placeholder={words.example} value={value ?? ""} onChange={(e) => onChange(e.target.value.trim() || undefined)} />
        <p role={problem ? "alert" : undefined} className={cn("max-w-96 text-xs", problem ? "text-destructive" : "text-amber-700 dark:text-amber-400")}>
          {problem ?? `Not checked. ${probe?.problem ?? ""}`}
        </p>
      </div>
    );
  }

  const row: CatalogRow | undefined = saved?.rows[0];
  const note = value ? savedWords(kind, saved?.state, saved?.close) : undefined;
  const rows = found?.rows ?? [];
  return (
    <div className="flex flex-col gap-1">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setText("");
        }}
      >
        <PopoverTrigger asChild>
          <Button ref={trigger} id={id} type="button" variant="outline" role="combobox" aria-label={label} aria-expanded={open} aria-invalid={invalid || saved?.state === "unknown"} className={cn("h-auto min-h-9 justify-between py-1.5 font-normal", className, !value && "text-muted-foreground")}>
            <span className="flex min-w-0 flex-col items-start text-left">
              <span className="max-w-full truncate">{value ? (row?.label ?? readableId(value)) : `choose, e.g. ${words.shown}`}</span>
              {value ? <span className="max-w-full truncate font-mono text-xs text-muted-foreground">{value}</span> : null}
            </span>
            <ChevronsUpDownIcon className="size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-96 p-0" align="start">
          {/* the game does the searching: the list is shown as it was answered */}
          <Command shouldFilter={false}>
            <CommandInput value={text} onValueChange={setText} placeholder={`Search the game's ${words.what}s, e.g. ${words.search}`} />
            <CommandList>
              {found?.problem ? (
                <p className="p-3 text-sm text-muted-foreground">{found.problem}</p>
              ) : (
                <>
                  <CommandEmpty>{found ? `The game has no ${words.what} with "${text.trim()}" in its name.` : "Searching the game."}</CommandEmpty>
                  <CommandGroup>
                    {rows.map((r) => (
                      <CommandItem
                        key={r.id}
                        value={r.id}
                        data-checked={r.id === value}
                        onSelect={() => {
                          onChange(r.id);
                          setOpen(false);
                          setText("");
                          trigger.current?.focus();
                        }}
                      >
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{r.label}</span>
                          <span className="truncate text-xs text-muted-foreground">{r.detail ?? r.id}</span>
                        </span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                  {found?.more ? <p className="px-3 py-2 text-xs text-muted-foreground">More match: type more of the name.</p> : null}
                </>
              )}
            </CommandList>
            {value ? (
              <div className="border-t p-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => {
                    onChange(undefined);
                    setOpen(false);
                  }}
                >
                  Clear
                </Button>
              </div>
            ) : null}
          </Command>
        </PopoverContent>
      </Popover>
      {note ? (
        <p role={saved?.state === "unknown" ? "alert" : undefined} className={cn("max-w-96 text-xs", saved?.state === "unknown" ? "text-destructive" : "text-amber-700 dark:text-amber-400")}>
          {note}
        </p>
      ) : null}
    </div>
  );
}
