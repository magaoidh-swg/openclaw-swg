// The swg-gamemaster web application: read-only views over the server's store.
// No framework and no build step. Every value from the server is put on the page as
// text (never as HTML): story text, player chat and tool results are not trusted.

const view = document.getElementById("view");
const $ = (id) => document.getElementById(id);

/** An element: h("td", { class: "when" }, "text", child…). Strings become text nodes. */
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

async function api(path) {
  const r = await fetch(`/api/${path}`, { credentials: "same-origin" });
  if (r.status === 401) {
    showLogin();
    throw new Error("signed out");
  }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `request failed (${r.status})`);
  return r.json();
}

const when = (ts) => {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
};
const ago = (ts) => {
  const s = Math.round((Date.now() - new Date(ts).getTime()) / 1000);
  if (!Number.isFinite(s)) return "";
  if (s < 90) return `${Math.max(s, 0)} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
const tag = (text, cls) => h("span", { class: `tag ${cls ?? ""}` }, text);
const link = (href, text) => h("a", { href }, text);
const playerLink = (p) => (p ? link(`#/character/${encodeURIComponent(p)}`, p) : "");
const storyLink = (id) => (id ? link(`#/story/${id}`, id) : "");
const pretty = (jsonText) => {
  try {
    return JSON.stringify(JSON.parse(jsonText), null, 2);
  } catch {
    return jsonText;
  }
};

function table(columns, rows, empty = "Nothing yet.") {
  if (!rows.length) return h("p", { class: "muted" }, empty);
  return h(
    "div",
    { class: "scroll" },
    h("table", {}, h("thead", {}, h("tr", {}, columns.map((c) => h("th", {}, c.title)))), h("tbody", {}, rows.map((r) => h("tr", {}, columns.map((c) => h("td", { class: c.class }, c.cell(r))))))),
  );
}

// ---------------------------------------------------------------- rows

const callColumns = [
  { title: "When", class: "when", cell: (c) => h("span", { title: c.ts }, when(c.ts)) },
  { title: "Who", cell: (c) => [tag(c.role, "role"), c.client ? ` ${c.client}` : ""] },
  { title: "Tool", cell: (c) => h("code", {}, c.tool) },
  { title: "", cell: (c) => tag(c.isError ? "failed" : "ok", c.isError ? "failed" : "ok") },
  { title: "ms", cell: (c) => c.ms },
  { title: "For", cell: (c) => [playerLink(c.player), c.player && c.story ? " · " : "", storyLink(c.story)] },
  {
    title: "Call",
    cell: (c) =>
      h("details", {}, h("summary", {}, c.args.length > 90 ? `${c.args.slice(0, 90)}…` : c.args), h("pre", {}, pretty(c.args)), h("pre", {}, c.result)),
  },
];

function eventText(e) {
  try {
    const v = JSON.parse(e.raw);
    const parts = [];
    for (const k of ["kind", "who", "text", "detail", "id", "scene"]) if (v[k] !== undefined && !(k === "scene" && e.scene)) parts.push(k === "kind" || k === "text" || k === "detail" ? String(v[k]) : `${k}=${v[k]}`);
    if (v.ok === false) parts.push("FAILED");
    return parts.join(" · ");
  } catch {
    return e.raw;
  }
}

const eventColumns = [
  { title: "When", class: "when", cell: (e) => h("span", { title: e.ts }, when(e.ts)) },
  { title: "Type", cell: (e) => tag(e.type) },
  { title: "Character", cell: (e) => playerLink(e.player) },
  { title: "Scene", cell: (e) => e.scene ?? "" },
  { title: "What", cell: (e) => h("details", {}, h("summary", {}, eventText(e).slice(0, 160)), h("pre", {}, pretty(e.raw))) },
];

const storyColumns = [
  { title: "Story", cell: (s) => link(`#/story/${s.id}`, s.title) },
  { title: "", cell: (s) => tag(s.status, s.status) },
  { title: "For", cell: (s) => playerLink(s.player) },
  { title: "Notes", cell: (s) => s.notes },
  { title: "Opened", class: "when", cell: (s) => when(s.created) },
  { title: "Last activity", class: "when", cell: (s) => h("span", { title: s.lastNote ?? s.updated }, ago(s.lastNote ?? s.updated)) },
];

// ---------------------------------------------------------------- pages

const pages = {
  async now() {
    const [o, stories, calls, events] = await Promise.all([api("overview"), api("stories?status=open"), api("calls?limit=15"), api("events?limit=15")]);
    const c = o.last24h ?? {};
    return [
      h("h1", {}, "Now"),
      h(
        "div",
        { class: "cards" },
        h("div", { class: "card" }, h("b", {}, c.openStories ?? 0), "open stories"),
        h("div", { class: "card" }, h("b", {}, c.calls ?? 0), "tool calls, 24 h"),
        h("div", { class: "card" }, h("b", {}, c.failedCalls ?? 0), "failed or refused, 24 h"),
        h("div", { class: "card" }, h("b", {}, c.events ?? 0), "game events, 24 h"),
      ),
      h("h2", {}, "Server"),
      h(
        "div",
        { class: "panel" },
        h("div", {}, `swg-gamemaster ${o.version ?? "?"} · driver ${o.driver ?? "?"} · ${o.tools ?? "?"} tools · store: ${o.store?.kind} (${o.store?.where}), schema ${o.store?.schema}`),
        h("div", { class: "muted" }, `Roles with a token: ${(o.roles ?? []).join(", ") || "none"}`),
        o.online ? h("pre", {}, o.online) : null,
        o.error ? h("div", { class: "muted" }, `Server details unavailable: ${o.error}`) : null,
      ),
      h("h2", {}, "Open stories"),
      table(storyColumns, stories, "No open stories."),
      h("h2", {}, "Latest tool calls"),
      table(callColumns, calls),
      h("h2", {}, "Latest game events"),
      table(eventColumns, events),
    ];
  },

  async stories(_arg, q) {
    const status = q.get("status") ?? "open";
    const rows = await api(`stories?status=${encodeURIComponent(status)}`);
    const pick = h(
      "select",
      { onchange: (e) => (location.hash = `#/stories?status=${e.target.value}`) },
      ["open", "closed", "all"].map((s) => h("option", { value: s, selected: s === status }, s)),
    );
    return [h("h1", {}, "Stories"), h("div", { class: "filters" }, "Show", pick), table(storyColumns, rows, "No stories.")];
  },

  async story(id) {
    const d = await api(`stories/${encodeURIComponent(id)}`);
    const s = d.story;
    const items = [
      ...d.notes.map((n) => ({ ts: n.ts, kind: n.kind, body: n.text })),
      ...d.calls.map((c) => ({ ts: c.ts, kind: "call", body: h("details", {}, h("summary", {}, [h("code", {}, c.tool), " ", tag(c.role, "role"), " ", tag(c.isError ? "failed" : "ok", c.isError ? "failed" : "ok")]), h("pre", {}, pretty(c.args)), h("pre", {}, c.result)) })),
      ...d.events.map((e) => ({ ts: e.ts, kind: e.type, body: eventText(e) })),
    ].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
    return [
      h("h1", {}, s.title, " ", tag(s.status, s.status)),
      h("p", { class: "muted" }, "For ", playerLink(s.player), ` · opened ${when(s.created)} · last activity ${ago(s.updated)} · `, h("code", {}, s.id)),
      h("h2", {}, "Brief"),
      h("div", { class: "panel brief" }, s.brief),
      h("h2", {}, `Timeline (${items.length})`),
      items.length
        ? h("div", { class: "panel" }, h("ul", { class: "timeline" }, items.map((i) => h("li", {}, h("span", { class: "muted", title: i.ts }, when(i.ts)), tag(i.kind), h("div", {}, i.body)))))
        : h("p", { class: "muted" }, "Nothing has happened yet."),
    ];
  },

  async characters() {
    const rows = await api("characters");
    return [
      h("h1", {}, "Characters"),
      h("p", { class: "muted" }, "Characters the game master has dealt with: named in a story, a tool call or a game event."),
      table(
        [
          { title: "Character", cell: (c) => playerLink(c.player) },
          { title: "Stories", cell: (c) => `${c.stories}${c.openStories ? ` (${c.openStories} open)` : ""}` },
          { title: "Tool calls", cell: (c) => c.calls },
          { title: "Game events", cell: (c) => c.events },
          { title: "Last seen", class: "when", cell: (c) => h("span", { title: c.lastSeen }, c.lastSeen ? ago(c.lastSeen) : "") },
        ],
        rows,
        "No characters yet.",
      ),
    ];
  },

  async character(name) {
    const d = await api(`characters/${encodeURIComponent(name)}`);
    return [
      h("h1", {}, d.player),
      h("h2", {}, "Stories"),
      table(storyColumns, d.stories, "No stories."),
      h("h2", {}, "What the game master did for this character"),
      table(callColumns, d.calls),
      h("h2", {}, "What the game reported"),
      table(eventColumns, d.events),
    ];
  },

  async activity(_arg, q) {
    const params = new URLSearchParams({ limit: "200" });
    for (const k of ["tool", "role", "player", "story"]) if (q.get(k)) params.set(k, q.get(k));
    if (q.get("errors") === "1") params.set("errors", "1");
    const rows = await api(`calls?${params}`);
    const go = (k, v) => {
      const n = new URLSearchParams(q);
      if (v) n.set(k, v);
      else n.delete(k);
      location.hash = `#/activity?${n}`;
    };
    const field = (k, placeholder) => h("input", { placeholder, value: q.get(k) ?? "", onchange: (e) => go(k, e.target.value.trim()) });
    return [
      h("h1", {}, "Activity"),
      h("p", { class: "muted" }, "Every tool call an agent made, newest first."),
      h(
        "div",
        { class: "filters" },
        field("tool", "tool, e.g. nge_actor"),
        field("role", "role"),
        field("player", "character"),
        field("story", "story id"),
        h("label", {}, h("input", { type: "checkbox", checked: q.get("errors") === "1", onchange: (e) => go("errors", e.target.checked ? "1" : "") }), " failed only"),
      ),
      table(callColumns, rows, "No calls match."),
    ];
  },

  async events(_arg, q) {
    const params = new URLSearchParams({ limit: "300" });
    for (const k of ["type", "player", "scene"]) if (q.get(k)) params.set(k, q.get(k));
    const rows = await api(`events?${params}`);
    const go = (k, v) => {
      const n = new URLSearchParams(q);
      if (v) n.set(k, v);
      else n.delete(k);
      location.hash = `#/events?${n}`;
    };
    const field = (k, placeholder) => h("input", { placeholder, value: q.get(k) ?? "", onchange: (e) => go(k, e.target.value.trim()) });
    return [
      h("h1", {}, "Events"),
      h("p", { class: "muted" }, "What the game reported through the bridge: logins, results of calls, what scene actors sensed."),
      h("div", { class: "filters" }, field("type", "type: login, scene, result…"), field("player", "character"), field("scene", "scene id")),
      table(eventColumns, rows, "No events match."),
    ];
  },
};

// ---------------------------------------------------------------- shell

let rendering = 0;
async function render() {
  const turn = ++rendering;
  const [, name = "now", ...rest] = location.hash.split("?")[0].split("/");
  const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
  const page = pages[name] ?? pages.now;
  for (const a of document.querySelectorAll("header nav a")) a.classList.toggle("on", a.getAttribute("href") === `#/${name}` || (name === "story" && a.getAttribute("href") === "#/stories") || (name === "character" && a.getAttribute("href") === "#/characters"));
  try {
    const content = await page(decodeURIComponent(rest.join("/")), q);
    if (turn !== rendering) return;
    const open = new Set([...view.querySelectorAll("details[open] > summary")].map((s) => s.textContent));
    const y = window.scrollY;
    view.replaceChildren(...content);
    // A live refresh keeps what the reader had opened, and their place.
    for (const s of view.querySelectorAll("details > summary")) if (open.has(s.textContent)) s.parentElement.open = true;
    window.scrollTo(0, y);
  } catch (e) {
    if (turn === rendering && e.message !== "signed out") view.replaceChildren(h("p", { class: "muted" }, `Could not load: ${e.message}`));
  }
}

let stream;
function startStream() {
  stream?.close();
  let first = true;
  stream = new EventSource("/api/stream");
  stream.addEventListener("heads", () => {
    $("live").classList.add("on");
    if (!first && !document.querySelector("input:focus")) render();
    first = false;
  });
  stream.onerror = () => $("live").classList.remove("on");
}

function showLogin() {
  stream?.close();
  $("app").hidden = true;
  $("login").hidden = false;
  $("password").focus();
}

async function showApp() {
  $("login").hidden = true;
  $("app").hidden = false;
  if (!location.hash) location.hash = "#/now";
  await render();
  startStream();
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-error").textContent = "";
  const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: $("password").value }) });
  if (r.ok) {
    $("password").value = "";
    showApp();
  } else {
    $("login-error").textContent = "Wrong password.";
  }
});
$("logout").addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  showLogin();
});
window.addEventListener("hashchange", () => {
  window.scrollTo(0, 0);
  render();
});

const me = await fetch("/api/me").then((r) => r.json()).catch(() => ({ signedIn: false }));
if (me.signedIn) showApp();
else showLogin();
