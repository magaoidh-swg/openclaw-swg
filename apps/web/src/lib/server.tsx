import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { has, type Feature, type ServerHas } from "@/lib/features";
import { accessOf, type WebAccess } from "@/lib/access";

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

/**
 * Whether a Tester key can be made on this server: it has the qa mode, with its test list (#380, #388). Undefined until
 * the service has answered, or when it could not be asked.
 */
export function useTester(): boolean | undefined {
  const [tester, setTester] = useState<boolean>();
  useEffect(() => {
    let current = true;
    // asked once: a server's modes do not change while it runs
    api.modes().then(
      (m) => current && setTester(m.modes.some((mode) => mode.name === "qa" && Boolean(mode.testCharacters))),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return tester;
}

/** How this web application is reached (#386, #417): password, private or open. Undefined until the service has answered. */
export function useAccess(): WebAccess | undefined {
  const [access, setAccess] = useState<WebAccess>();
  useEffect(() => {
    let current = true;
    // asked once: it is set in the service's environment and does not change while it runs
    api.me().then(
      (m) => current && setAccess(accessOf(m)),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return access;
}
