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

/** Fetch a value, again whenever the store changes or `reload` is called. */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]): Loaded<T> {
  const { tick } = useLive();
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let current = true;
    load()
      .then((data) => current && setState({ data, loading: false }))
      .catch((e: unknown) => {
        if (e instanceof SignedOut) window.dispatchEvent(new Event("gm:signed-out"));
        else if (current) setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e), loading: false }));
      });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, again]);
  return { ...state, reload: () => setAgain((n) => n + 1) };
}
