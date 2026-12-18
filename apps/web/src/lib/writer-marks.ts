// Which parts of an entry the Writer set and nobody has changed since (#433), as the form that holds the store
// gives them to its fields: `marks` of lib/form-state.ts. The mark itself is components/writer-mark.tsx.
import { createContext, useContext } from "react";

export const WriterMarksContext = createContext<Readonly<Record<string, string>>>({});

/** Whether the Writer set any of these parts of the entry (`title`, `data.quests`) and nobody has changed it since. */
export function useWriterSet(parts: readonly string[]): boolean {
  const marks = useContext(WriterMarksContext);
  return parts.some((part) => part in marks);
}
