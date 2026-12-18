// A suggestion for one field (#433): a Suggest button beside the field's label, and under the field the value the
// Writer suggested with Use and Dismiss. The value is not in the form until Use is pressed. What the form offers
// is given by the form that holds the store (lib/suggesting.ts); what a suggestion is, lib/suggest.ts.
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SuggestingContext, useSuggesting, type Suggesting } from "@/lib/suggesting";

/** Around a form: what its fields can ask the Writer for, and what it suggested. */
export function SuggestingFields({ value, children }: { value: Suggesting; children: ReactNode }) {
  return <SuggestingContext.Provider value={value}>{children}</SuggestingContext.Provider>;
}

/** Beside a field's label: asks the Writer for one value for it. Nothing where the form offers none for this field. */
export function SuggestButton({ field, label }: { field: string; label: string }) {
  const { fields, ask, busy, asking } = useSuggesting();
  if (!fields.includes(field)) return null;
  return (
    <Button type="button" variant="ghost" size="xs" className="h-auto px-1.5 py-0 text-xs font-normal text-muted-foreground" aria-label={`Suggest: ${label}`} disabled={busy} onClick={() => ask(field)}>
      {asking === field ? "Suggesting…" : "Suggest"}
    </Button>
  );
}

/** Under a field: what the Writer suggested for it, until the person uses it or dismisses it. */
export function Suggested({ field, label }: { field: string; label: string }) {
  const { suggestions, use, dismiss } = useSuggesting();
  const suggestion = suggestions[field];
  if (!suggestion) return null;
  return (
    <div role="group" aria-label={`Suggested: ${label}`} className="flex flex-col gap-2 rounded-md border border-dashed p-2 text-sm">
      <p className="max-h-48 overflow-auto whitespace-pre-wrap">{suggestion.shown}</p>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" size="xs" aria-label={`Use the suggested ${label}`} onClick={() => use(field)}>
          Use
        </Button>
        <Button type="button" variant="ghost" size="xs" aria-label={`Dismiss the suggested ${label}`} onClick={() => dismiss(field)}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}
