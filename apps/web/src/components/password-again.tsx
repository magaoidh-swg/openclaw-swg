// The web application's password, asked again (#277). A few controls could open the service to
// whoever reaches the page: a key for the Developer or QA mode, a mode that acts with nobody asked,
// a prompt version made live, a provider's key or address. The service asks for the password with
// each of them, whatever the session; an open deployment with no password refuses them with a sentence
// that says what to set instead, and the page shows it like any other refusal. One declared private
// (SWG_MCP_WEB=private, #386) never asks: the call goes through the first time, and no dialog shows.
import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AskAgain } from "@/lib/api";

type Ask = (why: string) => Promise<string | undefined>;

const AgainContext = createContext<Ask>(async () => undefined);

/** Nothing was done: the person closed the question without the password. */
export class NotGiven extends Error {
  constructor() {
    super("Nothing was changed: the password was not given.");
  }
}

/** Holds the one question for the password; a page asks it through `useAgain`. */
export function AgainProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<{ why: string; resolve: (password?: string) => void }>();
  const [password, setPassword] = useState("");
  const ask: Ask = (why) =>
    new Promise((resolve) => {
      setPassword("");
      setAsking({ why, resolve });
    });
  const close = (given?: string) => {
    asking?.resolve(given);
    setAsking(undefined);
    setPassword("");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password) close(password);
  };
  return (
    <AgainContext.Provider value={ask}>
      {children}
      <Dialog open={asking !== undefined} onOpenChange={(open) => (open ? undefined : close(undefined))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>The password, again</DialogTitle>
            <DialogDescription>{asking?.why} This is asked every time, because it could open the server to whoever reaches this page.</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-3" onSubmit={submit}>
            <Label htmlFor="password-again">The web application&apos;s password</Label>
            <Input id="password-again" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(undefined)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!password}>
                Go on
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AgainContext.Provider>
  );
}

/**
 * Run a call that may ask for the password again. The call is made without one first; when the
 * service asks, the person is asked, and the call is made again with what they typed, until it
 * goes through or they cancel (then `NotGiven` is thrown, and nothing was done).
 */
export function useAgain() {
  const ask = useContext(AgainContext);
  return async <T,>(call: (password?: string) => Promise<T>): Promise<T> => {
    let password: string | undefined;
    for (;;) {
      try {
        return await call(password);
      } catch (e) {
        if (!(e instanceof AskAgain)) throw e;
        password = await ask(e.message);
        if (password === undefined) throw new NotGiven();
      }
    }
  };
}
