// Where an address's `#name` points: the id of an element on the page. A page whose cards are drawn
// after its data arrives scrolls to it then (apps/web/src/hooks/use-scroll-to-hash.ts), because the
// browser only scrolls to a hash whose element is already there when the address changes.

/** The element id a location hash names, or undefined for none. `#qa` is `qa`; `#a%20b` is `a b`. */
export function anchorOf(hash: string): string | undefined {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw) || undefined;
  } catch {
    return raw;
  }
}
