import type { ReachWords } from "@/lib/access";

/** Who may reach this web application (#419): the warning, the list, and the address this page was seen from. */
export function ReachNotes({ words }: { words: ReachWords }) {
  return (
    <>
      {words.warning ? (
        <p role="alert" className="rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-300">
          {words.warning}
        </p>
      ) : null}
      {words.list ? <p className="text-foreground">{words.list}</p> : null}
      {words.seen ? <p>{words.seen}</p> : null}
    </>
  );
}
