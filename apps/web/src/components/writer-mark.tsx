// The mark on a field or a row the Writer set (#433): there until a person changes that field, takes the change
// back, or saves. Which parts are marked is the form's state (`marks` in lib/form-state.ts); the form that holds
// the store gives them to its fields here, so that an editor far down the page needs no new argument.
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { useWriterSet, WriterMarksContext } from "@/lib/writer-marks";

/** Around a form: the parts of its entry the Writer set and nobody has changed since. */
export function WriterMarks({ marks, children }: { marks: Readonly<Record<string, string>>; children: ReactNode }) {
  return <WriterMarksContext.Provider value={marks}>{children}</WriterMarksContext.Provider>;
}

/**
 * Beside a field's label, with the part of the entry the field shows (`title`, `where`, `data.mobile`): there while
 * the field holds what the Writer set. Several parts: there while any of them does (a block that shows them together).
 */
export function WriterMark({ part }: { part: string | readonly string[] }) {
  return useWriterSet(typeof part === "string" ? [part] : part) ? (
    <Badge variant="secondary" className="h-auto px-1.5 py-0 text-[0.7rem] font-normal" title="It goes when you change the field or save.">
      Set by the Writer
    </Badge>
  ) : null;
}
