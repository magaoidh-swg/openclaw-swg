import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { has, type Feature, type ServerHas } from "@/lib/features";

/** What the service said this server has. Undefined until it has answered. */
const ServerContext = createContext<ServerHas | undefined>(undefined);

/** Asks the service once what this server has: the driver and the features do not change while it runs. */
export function ServerProvider({ children }: { children: ReactNode }) {
  const [server, setServer] = useState<ServerHas>();
  useEffect(() => {
    let current = true;
    api.tools().then(
      (t) => current && setServer({ driver: t.driver, features: t.features }),
      // It could not be asked: nothing is hidden, and each page says what it could not load.
      () => current && setServer({}),
    );
    return () => {
      current = false;
    };
  }, []);
  return <ServerContext value={server}>{children}</ServerContext>;
}

export const useServer = () => useContext(ServerContext);

/** Whether this server has a feature; false until the service has answered. */
export function useHas(): (needs: Feature | undefined) => boolean {
  const server = useServer();
  return (needs) => has(server, needs);
}
