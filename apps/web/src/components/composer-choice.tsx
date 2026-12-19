// The Writers' room chat's choice, in the composer's bottom row (#483): what a person is making, beside the attach button,
// and the model, before the send button. Each is one small control, so that the row holds both at 390 pixels and
// in a narrow panel. What they read as and offer is lib/composer-choice.ts; what a change keeps is lib/chat-choice.ts.
import { ChevronDownIcon } from "lucide-react";
import { Fragment, useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { studio } from "@/lib/api";
import { switchJob, switchProvider, type ChatChoice, type JobLike, type ProviderLike, type Thinking } from "@/lib/chat-choice";
import { MAKING_CHOICES, NOTHING_CHOSEN, SEASON, THINKING_CHOICES, effortWord, inMenu, jobOf, makingLabel, modelLabel, modelName, offered, onlyProvider, problemLine, shown } from "@/lib/composer-choice";
import { cn } from "@/lib/utils";

/** A control of the composer's row: small, with no border of its own inside the composer's. */
const IN_ROW = "h-7 gap-1 border-transparent bg-transparent px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground dark:bg-transparent dark:hover:bg-muted/50";

/** A select of the model's menu: as wide as its column, and a long name ends in an ellipsis instead of being cut. */
const IN_MENU = "w-full min-w-0 *:data-[slot=select-value]:!block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate";

/** What a person is making: each choice with what it is for. A season is not kept: it opens its form. */
export function MakingSelect({ choice, onChange, onSeason, jobs, providers }: { choice: ChatChoice | undefined; onChange: (c: ChatChoice) => void; onSeason: () => void; jobs: JobLike[]; providers: ProviderLike[] }) {
  const pick = (value: string) => {
    const job = jobOf(value);
    if (job) onChange(switchJob(choice ?? NOTHING_CHOSEN, job, jobs, providers));
    else onSeason();
  };
  return (
    <Select value={choice?.job ?? "chat"} onValueChange={pick}>
      <SelectTrigger size="sm" aria-label="What you are making" className={IN_ROW}>
        <SelectValue>{makingLabel(choice)}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" side="top" align="start" className="w-72 max-w-[calc(100vw-2rem)]">
        {MAKING_CHOICES.map((m) => (
          <Fragment key={m.value}>
            {m.value === SEASON ? <SelectSeparator /> : null}
            <SelectItem value={m.value} textValue={m.label}>
              <span className="flex flex-col gap-0.5">
                <span>{m.label}</span>
                <span className="text-xs whitespace-normal text-muted-foreground">{m.about}</span>
              </span>
            </SelectItem>
          </Fragment>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A provider's models, listed once the menu is opened; undefined while they are being listed, empty when it cannot list them. */
function useModels(provider: string, wanted: boolean): string[] | undefined {
  const [listed, setListed] = useState<{ provider: string; models: string[] }>();
  const known = listed?.provider === provider;
  useEffect(() => {
    if (!wanted || !provider || known) return;
    let current = true;
    studio.models(provider as never).then(
      (list) => current && setListed({ provider, models: list.models }),
      () => current && setListed({ provider, models: [] }),
    );
    return () => {
      current = false;
    };
  }, [provider, wanted, known]);
  return known ? listed.models : undefined;
}

/** The model: one control that reads as the model and its effort, and opens the provider, the model, the effort and thinking. */
export function ModelMenu({ choice, onChange, providers }: { choice: ChatChoice | undefined; onChange: (c: ChatChoice) => void; providers: ProviderLike[] }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const current = inMenu(choice, providers);
  const only = onlyProvider(choice, providers);
  const label = modelLabel(choice, providers);
  const has = shown(current, providers);
  const models = useModels(current.provider, open);
  // a model the provider does not list (one typed, or one it no longer has) stays a choice; a provider that lists none gets a box to type in
  const list = models?.length && current.model && !models.includes(current.model) ? [current.model, ...models] : models;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={modelName(choice, providers)} title={label.text} className={cn(IN_ROW, "min-w-0 shrink font-normal", label.unset && "text-destructive hover:text-destructive")}>
          <span className="truncate">{label.model}</span>
          {label.effort ? <span className="shrink-0">· {label.effort}</span> : null}
          <ChevronDownIcon className="size-4 text-muted-foreground" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-80 max-w-[calc(100vw-2rem)] gap-3 p-3">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
          {only ? (
            <>
              <span className="text-sm leading-none font-medium">Provider</span>
              <span id={`${id}-provider`} className="truncate px-2 text-xs" title="The only provider set up on the Settings page">
                {only.label}
              </span>
            </>
          ) : (
            <>
              <Label htmlFor={`${id}-provider`}>Provider</Label>
              <Select value={current.provider} onValueChange={(v) => onChange(switchProvider(current, v, providers))}>
                <SelectTrigger id={`${id}-provider`} size="sm" className={IN_MENU}>
                  <SelectValue placeholder="Choose a provider" />
                </SelectTrigger>
                <SelectContent>
                  {offered(choice, providers).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
          {has.model ? (
            <>
              <Label htmlFor={`${id}-model`}>Model</Label>
              {list === undefined ? (
                <span className="text-xs text-muted-foreground">Listing its models…</span>
              ) : list.length ? (
                <Select value={current.model} onValueChange={(model) => onChange({ ...current, model })}>
                  <SelectTrigger id={`${id}-model`} size="sm" className={IN_MENU}>
                    <SelectValue placeholder="Choose a model" />
                  </SelectTrigger>
                  <SelectContent>
                    {list.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input id={`${id}-model`} className="h-7" placeholder="qwen3:14b" value={current.model} onChange={(e) => onChange({ ...current, model: e.target.value })} />
              )}
            </>
          ) : null}
          {has.effort.length ? (
            <>
              <Label htmlFor={`${id}-effort`}>Effort</Label>
              <Select value={current.effort} onValueChange={(effort) => onChange({ ...current, effort })}>
                <SelectTrigger id={`${id}-effort`} size="sm" className={IN_MENU}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {has.effort.map((e) => (
                    <SelectItem key={e} value={e}>
                      {effortWord(e)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : null}
          {has.thinking ? (
            <>
              <Label htmlFor={`${id}-thinking`}>Thinking</Label>
              <Select value={current.thinking} onValueChange={(t) => onChange({ ...current, thinking: t as Thinking })}>
                <SelectTrigger id={`${id}-thinking`} size="sm" className={IN_MENU}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {THINKING_CHOICES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.word}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          Chosen for this conversation; new ones start from the models on the{" "}
          <Link className="underline underline-offset-3 hover:text-foreground" to="/settings">
            Settings
          </Link>{" "}
          page, where the keys are.
        </p>
      </PopoverContent>
    </Popover>
  );
}

/** What stops a send, beside the composer: a provider that is chosen and not set up. */
export function ChoiceProblem({ choice, providers }: { choice: ChatChoice | undefined; providers: ProviderLike[] }) {
  const problem = problemLine(choice, providers);
  if (!problem) return null;
  return (
    <p role="status" className="px-2.5 pt-1.5 text-xs text-destructive">
      {problem}{" "}
      <Link className="underline underline-offset-3" to="/settings">
        Open Settings
      </Link>
    </p>
  );
}
