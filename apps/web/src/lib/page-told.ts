// What the parts of a page report of what they show now (#481, step 2): a list its counts, chosen selects and sort. The Writer's
// provider (components/writer-provider.tsx) holds the reports and reads them at each request; the rules of what is
// told are lib/page-context.ts. This file is the context and its hook.
import { createContext, useContext, useEffect, useId } from "react";
import type { ListReport } from "@/lib/page-context";

export interface Telling {
  /** A part of the page says what it shows now; undefined when it shows nothing any more. */
  tell: (id: string, report: ListReport | undefined) => void;
}

export const PageToldContext = createContext<Telling>({ tell: () => undefined });

/** Reports what a part of the page shows, for as long as it is drawn. */
export function useTell(report: ListReport | undefined): void {
  const { tell } = useContext(PageToldContext);
  const id = useId();
  const said = report ? JSON.stringify(report) : "";
  useEffect(() => {
    tell(id, said ? (JSON.parse(said) as ListReport) : undefined);
  }, [tell, id, said]);
  useEffect(() => () => tell(id, undefined), [tell, id]);
}
