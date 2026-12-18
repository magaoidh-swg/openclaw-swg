// Who made a call when no agent's key named one, in a person's words: a person in this application, the
// application's own work, else the role.
import { roleWord } from "@/lib/team";

export const whoWord = (role: string): string => (role === "operator" ? "a person here" : role === "service" ? "this application" : roleWord(role));
