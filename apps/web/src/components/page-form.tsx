// A plain form lends the Writer its tool while it is open (#481, step 5): a ticket's answer, a name's form, an arc's
// dates, the arc schedule, the Rules. The rules of the tool are lib/page-form.ts; this is where the form's values
// meet the Writer's one conversation (components/writer-provider.tsx), and where a person sees what it set (a line
// with Undo for each field) and what it proposed (Use, Dismiss). Nothing here saves: the page's own button does.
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
  undo: (field: string) => void;
  take: (field: string) => void;
  dismiss: (field: string) => void;
}

/**
 * Lends the Writer the form while it is drawn. `values`: the form as it is now. `apply`: the form takes these values
 * (as when the person types them). `use`: the person pressed Use on a proposal: the page's own change, as if they had
 * chosen that value (on the Rules page, the save that asks for the password where it is asked). `on`: the person may
 * use the form now (a page that shows it read-only lends nothing).
 */
export function usePageForm(form: PlainForm, values: Readonly<Record<string, string>>, apply: (next: Record<string, string>) => void, use?: (field: string, value: string) => void, on = true): PageFormWriter {
  const { has, info, attach } = useWriter();
  const [set, setSet] = useState<Record<string, { value: string; was: string }>>({});
  const [proposals, setProposals] = useState<Record<string, string>>({});
  const now = useRef({ form, values, apply });
  now.current = { form, values, apply };
  const ready = on && has && Boolean(info?.ready);
  const { kind, entry } = form;
  useEffect(() => {
    if (!ready) return;
    const lent = attach(
      () => ({
        job: "chat",
        tools: [fillTool(now.current.form)],
        form: () => ({ kind: now.current.form.kind, ...(now.current.form.entry ? { entry: now.current.form.entry } : {}), fields: shownFields(now.current.form, now.current.values) }),
        run: async (tool, args) => {
          const { form: f, values: v } = now.current;
          if (tool !== FILL) throw new Error(`${tool} is not a tool of this form.`);
          const filled = fill(f, v, args);
          const answer = fillAnswer(f, filled);
          if (!filled.ok) throw new Error(answer);
          if (filled.set.length) {
            now.current.apply(filled.values);
            setSet((old) => ({ ...old, ...Object.fromEntries(filled.set.map((name) => [name, { value: filled.values[name] ?? "", was: old[name]?.was ?? v[name] ?? "" }])) }));
          }
          if (Object.keys(filled.proposed).length) setProposals((old) => ({ ...old, ...filled.proposed }));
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
      if (use) use(field, value);
      else apply({ ...values, [field]: value });
    },
    dismiss: (field) => setProposals(({ [field]: _, ...rest }) => rest),
  };
}

/** Under a plain form: what the Writer set, each with Undo, and what it proposed, each with Use and Dismiss. */
export function PageFormLines({ form, writer }: { form: PlainForm; writer: PageFormWriter }) {
  const label = (name: string) => form.fields.find((f) => f.name === name)?.label ?? name;
  const words = (name: string, value: string) => form.fields.find((f) => f.name === name)?.choices?.find((c) => c.value === value)?.label ?? (value || "(empty)");
  const set = Object.entries(writer.set);
  const proposed = Object.entries(writer.proposals);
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
            The Writer proposes: <span className="font-medium">{label(name)}</span> → {words(name, value)}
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
