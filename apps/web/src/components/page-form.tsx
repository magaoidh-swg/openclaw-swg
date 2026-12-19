// A plain form lends the Writer its tool while it is open (#481, step 5): a ticket's answer, a name's form, an arc's
// dates, the Settings page's (the arc schedule and each job's model), the Rules. The rules of the tool are lib/page-form.ts; this is where the form's values
// meet the Writer's one conversation (components/writer-provider.tsx), and where a person sees what it set (a line
// with Undo for each field of free text) and what it proposed (beside the saved value, with Use and Dismiss). Nothing
// here saves: the page's own button does. A form is one entry's: its marks and proposals go with that entry, and a
// page that draws the form for another entry keys it by the entry, so nothing carries over (#481 review).
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FILL } from "@/lib/page-context";
import { fill, fillAnswer, fillTool, shownFields, type PlainForm } from "@/lib/page-form";
import { useWriter } from "@/lib/writer";

export interface PageFormWriter {
  /** What the Writer set and nobody changed since, by field: the value it set and the one it replaced. */
  set: Readonly<Record<string, { value: string; was: string }>>;
  /** What the Writer proposed and nobody used or dismissed, by field. */
  proposals: Readonly<Record<string, string>>;
  /** What is saved, by field: what a proposal is shown beside. */
  saved: Readonly<Record<string, string>>;
  undo: (field: string) => void;
  take: (field: string) => void;
  dismiss: (field: string) => void;
}

export interface PageFormOptions {
  /** What the service holds now, by field: a proposal is judged against it and shown beside it, never the unsaved input. */
  saved: Readonly<Record<string, string>>;
  /** The person pressed Use on a proposal: the page's own change, as if they had chosen that value. Unset: it goes into the form. */
  use?: (field: string, value: string) => void;
  /** The person may use the form now (a page that shows it read-only lends nothing). */
  on?: boolean;
}

/**
 * Lends the Writer the form while it is drawn. `values`: the form as it is now. `apply`: the form takes these values
 * (as when the person types them).
 */
export function usePageForm(form: PlainForm, values: Readonly<Record<string, string>>, apply: (next: Record<string, string>) => void, options: PageFormOptions): PageFormWriter {
  const { saved, on = true } = options;
  const onUse = options.use;
  const { has, info, attach } = useWriter();
  const { kind, entry } = form;
  // what the Writer did is held for the form's entry: another entry's form starts with nothing of the one before
  const here = `${kind}\u0000${entry ?? ""}`;
  const [did, setDid] = useState<{ at: string; set: Record<string, { value: string; was: string }>; proposals: Record<string, string> }>({ at: here, set: {}, proposals: {} });
  const mine = did.at === here ? did : { at: here, set: {}, proposals: {} };
  const { set, proposals } = mine;
  const setSet = (change: (old: Record<string, { value: string; was: string }>) => Record<string, { value: string; was: string }>) => setDid((d) => (d.at === here ? { ...d, set: change(d.set) } : { at: here, set: change({}), proposals: {} }));
  const setProposals = (change: (old: Record<string, string>) => Record<string, string>) => setDid((d) => (d.at === here ? { ...d, proposals: change(d.proposals) } : { at: here, set: {}, proposals: change({}) }));
  const now = useRef({ form, values, apply, saved, setSet, setProposals });
  now.current = { form, values, apply, saved, setSet, setProposals };
  const ready = on && has && Boolean(info?.ready);
  useEffect(() => {
    if (!ready) return;
    const lent = attach(
      () => ({
        job: "chat",
        tools: [fillTool(now.current.form)],
        form: () => ({ kind: now.current.form.kind, ...(now.current.form.entry ? { entry: now.current.form.entry } : {}), fields: shownFields(now.current.form, now.current.values) }),
        run: async (tool, args) => {
          const { form: f, values: v, saved: s } = now.current;
          if (tool !== FILL) throw new Error(`${tool} is not a tool of this form.`);
          if (f.kind !== kind || f.entry !== entry) throw new Error("The form open now is another entry's than the one this was asked for: nothing was set.");
          const filled = fill(f, v, s, args);
          const answer = fillAnswer(f, filled);
          if (!filled.ok) throw new Error(answer);
          if (filled.set.length) {
            now.current.apply(filled.values);
            now.current.setSet((old) => ({ ...old, ...Object.fromEntries(filled.set.map((name) => [name, { value: filled.values[name] ?? "", was: old[name]?.was ?? v[name] ?? "" }])) }));
          }
          if (Object.keys(filled.proposed).length) now.current.setProposals((old) => ({ ...old, ...filled.proposed }));
          return answer;
        },
        onAsk: () => undefined,
      }),
      { kind, ...(entry ? { entry } : {}), job: "chat" },
    );
    return () => lent.detach();
  }, [ready, attach, kind, entry]);

  // a field the person changed since is theirs again: its mark goes
  const marked = Object.fromEntries(Object.entries(set).filter(([name, s]) => values[name] === s.value));
  return {
    set: marked,
    proposals,
    saved,
    undo: (field) => {
      const was = set[field];
      if (!was) return;
      apply({ ...values, [field]: was.was });
      setSet(({ [field]: _, ...rest }) => rest);
    },
    take: (field) => {
      const value = proposals[field];
      if (value === undefined) return;
      setProposals(({ [field]: _, ...rest }) => rest);
      if (onUse) onUse(field, value);
      else apply({ ...values, [field]: value });
    },
    dismiss: (field) => setProposals(({ [field]: _, ...rest }) => rest),
  };
}

/** Under a plain form: what the Writer set, each with Undo, and what it proposed beside what is saved, each with Use and Dismiss. */
export function PageFormLines({ form, writer, only }: { form: PlainForm; writer: PageFormWriter; only?: readonly string[] }) {
  const label = (name: string) => form.fields.find((f) => f.name === name)?.label ?? name;
  const words = (name: string, value: string) => form.fields.find((f) => f.name === name)?.choices?.find((c) => c.value === value)?.label ?? (value || "(empty)");
  // a page whose one form is drawn in several parts (Settings: the schedule, each job) shows each part's lines in it
  const mine = ([name]: [string, unknown]) => !only || only.includes(name);
  const set = Object.entries(writer.set).filter(mine);
  const proposed = Object.entries(writer.proposals).filter(mine);
  if (!set.length && !proposed.length) return null;
  return (
    <div aria-label="What the Writer did in this form" className="flex flex-col gap-1.5 rounded-md border border-dashed p-2 text-sm">
      {set.map(([name, s]) => (
        <div key={`set-${name}`} className="flex flex-wrap items-center gap-2">
          <span>
            Set by the Writer: <span className="font-medium">{label(name)}</span> → {words(name, s.value)}
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => writer.undo(name)}>
            Undo
          </Button>
        </div>
      ))}
      {proposed.map(([name, value]) => (
        <div key={`proposed-${name}`} className="flex flex-wrap items-center gap-2">
          <span>
            The Writer proposes: <span className="font-medium">{label(name)}</span>: saved {words(name, writer.saved[name] ?? "")} → {words(name, value)}
          </span>
          <Button type="button" size="sm" variant="secondary" onClick={() => writer.take(name)}>
            Use
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => writer.dismiss(name)}>
            Dismiss
          </Button>
        </div>
      ))}
    </div>
  );
}
