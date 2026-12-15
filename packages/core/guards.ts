/** Guards every driver applies the same way. */

/**
 * Stopping a game server is the owner's call: nobody online and a fresh backup
 * are conditions, not permission. Throws unless `confirmed` is exactly true for
 * stop and restart; start needs nothing.
 */
export function requireOwnerForStop(action: unknown, confirmed: unknown): void {
  if ((action === "stop" || action === "restart") && confirmed !== true) {
    throw new Error(`${action} stops the whole galaxy: it needs confirmed_by_owner=true, set only when the owner asked for it in this conversation`);
  }
}

export const OWNER_STOP_NOTE =
  "stop and restart also need confirmed_by_owner=true: set it only when the owner asked for a stop or restart in this conversation. A backup existing and nobody being online are not permission. start needs no confirmation.";

export const OWNER_STOP_PARAM = {
  type: "boolean",
  description: "stop and restart: true only when the owner asked for exactly this in this conversation.",
} as const;
