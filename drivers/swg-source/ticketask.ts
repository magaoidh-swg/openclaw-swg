/**
 * How a support ticket asks its player "is it fixed?" in a window. The ticket desk (tickets.ts)
 * knows no game; the game's side (verbs.ts) registers the asker here under the server's settings,
 * the same key the desk is kept under. No asker, or one that answers undefined: the desk sends a
 * tell, as it did before the bridge could open a window.
 */

/** Opens a yes/no window for the ticket's player. The question's id when the window is open; undefined when the game cannot ask (then a tell is sent). */
export type TicketAsker = (ticket: number, player: string, question: string, signal?: AbortSignal) => Promise<string | undefined>;

const askers = new WeakMap<object, TicketAsker>();

export const setTicketAsker = (settings: object, asker: TicketAsker): void => void askers.set(settings, asker);
export const ticketAskerOf = (settings: object): TicketAsker | undefined => askers.get(settings);

/**
 * Asks the reporter of a /report "what happened?" in a text window, once, when they typed no reason.
 * The question's id when the window is open; a sentence saying why not when it could not be opened.
 */
export type ReasonAsker = (ticket: number, player: string, question: string, signal?: AbortSignal) => Promise<{ id?: string; why?: string }>;

const reasonAskers = new WeakMap<object, ReasonAsker>();

export const setReasonAsker = (settings: object, asker: ReasonAsker): void => void reasonAskers.set(settings, asker);
export const reasonAskerOf = (settings: object): ReasonAsker | undefined => reasonAskers.get(settings);
