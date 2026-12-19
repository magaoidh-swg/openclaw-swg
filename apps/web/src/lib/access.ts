// How this web application is reached (#386), in the words the pages use: behind a password,
// declared private, or open. Set only in this application's configuration, never on a page.
// No React here: tested from packages/web/access.test.ts.

export type WebAccess = "password" | "private" | "open";

export interface AccessWords {
  /** The state's name, as the Settings page shows it. */
  title: string;
  /** What it means for whoever reaches the page. */
  means: string;
  /** What the person who runs the service sets to change it. */
  change: string;
}

/** The nine controls an open web application refuses and a password asks for again (packages/web/again.ts). */
export const OWNER_CONTROLS = [
  "making a Developer or Tester key",
  "letting an agent act with nobody asked",
  "making a prompt version live",
  "loosening the ruleset",
  "switching an agent's tool back on",
  "adding a test character the ruleset holds",
  "approving a grant by hand the ruleset held",
  "showing the audit report",
  "saving a provider's key or address",
] as const;

const LIST = `${OWNER_CONTROLS.slice(0, -1).join(", ")} and ${OWNER_CONTROLS[OWNER_CONTROLS.length - 1]}`;

export const ACCESS_WORDS: Readonly<Record<WebAccess, AccessWords>> = {
  password: {
    title: "Behind a password",
    means: `You signed in with the web application's password. ${cap(LIST)} ask for it again every time, whatever your session.`,
    change: "Set by SWG_MCP_WEB_PASSWORD in this application's configuration.",
  },
  private: {
    title: "Declared private",
    means: `The person who runs this server declared that only the owner can reach this web application, so it has no password and does everything the owner can here without asking for one: ${LIST}. Only this page can do them: a request another web site makes in your browser is refused. If anyone else can reach this address, this is not true: set a password instead.`,
    change: "Set by SWG_MCP_WEB=private in this application's configuration. No page can set it or take it back.",
  },
  open: {
    title: "Open, no password",
    means: `Anyone who reaches this address could be using it, so it never does what could open the server to them: ${LIST}. Each says what the person who runs this application sets instead.`,
    change: "Set by SWG_MCP_WEB=open in this application's configuration. SWG_MCP_WEB_PASSWORD gives the owner every control behind a password; SWG_MCP_WEB=private, only when nobody but the owner can reach this address, gives them without one.",
  },
};

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The state a view reports; an older service that sends only `open` is read as open or password. */
export function accessOf(view: { access?: unknown; open?: unknown; auth?: unknown } | undefined): WebAccess | undefined {
  if (!view) return undefined;
  if (view.access === "password" || view.access === "private" || view.access === "open") return view.access;
  if (view.open === true || view.auth === false) return "open";
  if (view.open === false || view.auth === true) return "password";
  return undefined;
}

/** Who may reach this web application (#419): the addresses it is served to, and the one this page was reached from. */
export interface Reach {
  /** SWG_MCP_WEB_ALLOW as written; null: every address that can connect to the port. */
  allow: string[] | null;
  /** The address the service judged this page's request by. */
  from?: string;
  /** `from` passed the request on and is not named in SWG_MCP_WEB_PROXIES: it is a proxy's address, not this page's. */
  unnamedProxy?: boolean;
}

export interface ReachWords {
  /** Under private with no list: what that means, plainly, and what to set. */
  warning?: string;
  /** The list, when there is one. */
  list?: string;
  /** The address this page was reached from, to help choose the list. */
  seen?: string;
}

/** The words for the reach of this web application under its access state. No list under private is a warning. */
export function reachWords(access: WebAccess | undefined, reach: Reach | undefined): ReachWords {
  if (!reach) return {};
  const seen = reach.from
    ? reach.unnamedProxy
      ? `This application saw this page's request come through ${reach.from}, which passed it on and is not named in SWG_MCP_WEB_PROXIES: that is a proxy's address, not yours. Name this stack's web and studio containers there, and this line shows the address your page is seen from.`
      : `This application saw this page's request come from ${reach.from}.`
    : undefined;
  if (reach.allow?.length)
    return {
      list: `Served only to these addresses (SWG_MCP_WEB_ALLOW): ${reach.allow.join(", ")}. Any other machine or container gets "not served" before anything runs, on the pages, the data API and the Studio service. The MCP endpoint (/mcp) is not covered: coding agents reach it from anywhere, with their keys.`,
      ...(seen ? { seen } : {}),
    };
  if (access === "private")
    return {
      warning:
        "No address list is set, so every machine and container that can connect to this web application's port is treated as the owner: on a shared host that includes other containers and virtual machines, and anything on the network the port is published on. Each can do all the owner can here, a Developer key included. Set SWG_MCP_WEB_ALLOW to the addresses the owner uses (for example 192.168.1.0/24), with SWG_MCP_WEB_PROXIES naming this stack's web and studio containers.",
      ...(seen ? { seen } : {}),
    };
  return seen ? { seen } : {};
}
