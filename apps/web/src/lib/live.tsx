import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { SignedOut } from "@/lib/api";

/** A number that changes whenever the server's store changes; data hooks refetch on it. */
const LiveContext = createContext<{ tick: number; connected: boolean }>({ tick: 0, connected: false });

export function LiveProvider({ children }: { children: ReactNode }) {
  const [tick, setTick] = useState(0);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    const stream = new EventSource("/api/stream");
    stream.addEventListener("heads", () => {
      setConnected(true);
      setTick((t) => t + 1);
    });
    stream.onerror = () => setConnected(false);
    return () => stream.close();
  }, []);
  return <LiveContext value={{ tick, connected }}>{children}</LiveContext>;
}

export const useLive = () => useContext(LiveContext);

export interface Loaded<T> {
  data?: T;
  error?: string;
  loading: boolean;
  reload: () => void;
}

/**
 * Fetch a value, again whenever the store changes or `reload` is called. `keyed`: the value is one entry's (a ticket's,
 * a lore entry's): while another entry's is fetched, the one before is not shown, so that nothing drawn from it (a form
 * the Writer filled) carries over to the next (#481 review). Otherwise the value before stays until the new one comes.
 */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[], { keyed = false }: { keyed?: boolean } = {}): Loaded<T> {
  const { tick } = useLive();
  const key = keyed ? JSON.stringify(deps) : "";
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean; key: string }>({ loading: true, key });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let current = true;
    load()
      .then((data) => current && setState({ data, loading: false, key }))
      .catch((e: unknown) => {
        if (e instanceof SignedOut) window.dispatchEvent(new Event("gm:signed-out"));
        else if (current) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e), loading: false, key }));
      });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, again]);
  const reload = () => setAgain((n) => n + 1);
  if (state.key !== key) return { loading: true, reload };
  const { key: _, ...loaded } = state;
  return { ...loaded, reload };
}
