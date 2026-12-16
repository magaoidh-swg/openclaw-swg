/**
 * The planet's map as players see it in game: banks, cantinas, starports, trainers, points of
 * interest, player cities. The game keeps it in memory on each planet's own server (buildings
 * register themselves when they load), so it is asked there, a page at a time, and remembered
 * here. Nothing in this file talks to the game.
 */

export interface MapPlace {
  /** The name on the map, as a person reads it. */
  name: string;
  /** The game's category: bank, cantina, starport, trainer, poi, city … */
  category: string;
  /** The game's sub-category, when it has one: trainer_medic, terminal_bazaar … */
  sub?: string;
  x: number;
  z: number;
}

export interface PlanetMap {
  planet: string;
  /** When it was read from the game (ISO). */
  read: string;
  places: MapPlace[];
}

/** Rows asked for in one call: the game cuts a reply at 1500 characters. */
export const MAP_PAGE = 18;
/** A map older than this is read again. Player cities and camps come and go. */
export const MAP_STALE_MS = 24 * 60 * 60 * 1000;

/** What the game's categories are called on a page. A category the game adds later gets its own id as words. */
const LABELS: Record<string, string> = {
  bank: "Bank",
  cantina: "Cantina",
  capitol: "Capitol",
  cloningfacility: "Cloning facility",
  garage: "Garage",
  guild: "Guild hall",
  guild_combat: "Combat guild hall",
  guild_commerce: "Commerce guild hall",
  guild_theater: "Theater",
  guild_university: "University",
  hotel: "Hotel",
  medicalcenter: "Medical center",
  shuttleport: "Shuttleport",
  starport: "Starport",
  themepark: "Theme park",
  city: "City",
  waypoint: "Waypoint",
  trainer: "Trainer",
  junkshop: "Junk shop",
  tavern: "Tavern",
  barracks: "Barracks",
  vendor: "Vendor",
  terminal: "Terminal",
  terminal_bank: "Bank terminal",
  terminal_bazaar: "Bazaar terminal",
  terminal_mission: "Mission terminal",
  rebel: "Rebel",
  imperial: "Imperial",
  rebel_hq: "Rebel headquarters",
  imperial_hq: "Imperial headquarters",
  camp: "Camp",
  cityhall: "City hall (player city)",
  theater: "Theater",
  poi: "Point of interest",
  museum: "Museum",
  salon: "Salon",
  space: "Space",
};

/**
 * The game's map categories a place of the game master's can be listed under: the ones the planets'
 * own maps use. A world change's `onMap` names one of these; the game refuses any other without a word.
 */
export const MAP_CATEGORIES: readonly string[] = Object.keys(LABELS).filter((id) => id !== "space");

const words = (id: string) => {
  const text = id.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** A category or sub-category for a person: "cloningfacility" is "Cloning facility", "trainer_medic" is "Trainer medic". */
export function categoryLabel(id: string): string {
  return LABELS[id] ?? words(id);
}

/** A name for a person. The game gives most as text; one it could not look up comes as "@table:mos_eisley". */
export function placeName(raw: string): string {
  const name = raw.trim();
  const m = /^@[A-Za-z0-9_/]+:([A-Za-z0-9_]+)$/.exec(name);
  if (!m) return name;
  return (m[1] ?? "")
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * The body of the method run on a planet's game server (the same way eval runs one): one page
 * of that planet's map, as "scene=<planet> total=<n> from=<i>" and then a row for each place:
 * category|sub-category|x|z|name.
 */
export const MAP_EVAL_BODY = `
int from = 0;
try { from = Integer.parseInt(args.getString("from")); } catch (Exception e) { from = 0; }
java.util.List<String> rows = new java.util.ArrayList<String>();
java.util.Set<String> seen = new java.util.HashSet<String>();
java.util.Set<String> asked = new java.util.HashSet<String>();
String[] cats = getPlanetaryMapCategories(null);
if (cats != null) {
    for (String cat : cats) {
        if (cat == null || !asked.add(cat)) continue;
        java.util.List<String> subs = new java.util.ArrayList<String>();
        subs.add(null);
        String[] under = getPlanetaryMapCategories(cat);
        if (under != null) for (String sub : under) if (sub != null && !subs.contains(sub)) subs.add(sub);
        for (String sub : subs) {
            map_location[] locs = getPlanetaryMapLocations(cat, sub);
            if (locs == null) continue;
            for (map_location l : locs) {
                if (l == null || !seen.add(String.valueOf(l.getLocationId()))) continue;
                String name = l.getLocationName();
                if (name == null) name = "";
                if (name.startsWith("@")) {
                    try { String text = getString(utils.unpackString(name)); if (text != null && text.length() > 0) name = text; } catch (Exception e) { }
                }
                String kind = l.getSubCategory();
                rows.add(cat + "|" + (kind == null ? "" : kind) + "|" + l.getX() + "|" + l.getY() + "|" + name.replace('|', ' ').replace('\\n', ' ').replace('\\r', ' '));
            }
        }
    }
}
StringBuilder sb = new StringBuilder("scene=" + getCurrentSceneName() + " total=" + rows.size() + " from=" + from + "\\n");
for (int i = from; i < rows.size() && i < from + ${MAP_PAGE}; i++) sb.append(rows.get(i)).append("\\n");
return sb.toString();
`.trim();

/** One page as the game returned it. Throws when the text is not a page. */
export function parseMapPage(text: string): { planet: string; total: number; from: number; places: MapPlace[] } {
  const lines = text.split("\n").map((l) => l.trim());
  const head = /^scene=([a-z0-9_]+) total=(\d+) from=(\d+)$/.exec(lines[0] ?? "");
  if (!head) throw new Error(`not a page of a map: ${(lines[0] ?? "").slice(0, 120)}`);
  const places: MapPlace[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split("|");
    if (cells.length < 5) continue; // an empty line, or the mark the game leaves where it cut a long reply
    const [category, sub, x, z] = cells;
    const name = placeName(cells.slice(4).join("|"));
    if (!category || !/^-?\d+$/.test(x ?? "") || !/^-?\d+$/.test(z ?? "")) continue;
    places.push({ name: name || categoryLabel(sub || category), category, ...(sub ? { sub } : {}), x: Number(x), z: Number(z) });
  }
  return { planet: head[1] ?? "", total: Number(head[2]), from: Number(head[3]), places };
}

/** A zone that can have a map of places: a planet's ground, not space, and not the database process the game lists with its zones. */
export function hasMap(scene: string): boolean {
  return /^[a-z][a-z0-9_]{1,31}$/.test(scene) && !/^(space_|database$)/.test(scene);
}

export interface FoundPlace extends MapPlace {
  planet: string;
}

/**
 * The places that match what was asked: a name ("mos eisley"), a kind of place ("cantina",
 * "medical", "trainer"), or both ("cantina mos eisley"). Every word must be in the place's name,
 * its category or its planet.
 */
export function searchMaps(maps: readonly PlanetMap[], query: string, planet?: string): FoundPlace[] {
  const asked = query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  const out: FoundPlace[] = [];
  for (const map of maps) {
    if (planet && map.planet !== planet) continue;
    for (const place of map.places) {
      const hay = [place.name, place.category, categoryLabel(place.category), place.sub ?? "", place.sub ? categoryLabel(place.sub) : "", map.planet].join(" ").toLowerCase().replace(/_/g, " ");
      if (asked.every((word) => hay.includes(word.replace(/_/g, " ")))) out.push({ ...place, planet: map.planet });
    }
  }
  return out;
}

/** One line an agent can read and copy from: `Cantina "Mos Eisley" | planet tatooine, x 3468, z -4855`. */
export function placeLine(place: FoundPlace): string {
  const kind = place.sub ? `${categoryLabel(place.category)}, ${categoryLabel(place.sub)}` : categoryLabel(place.category);
  return `${kind} "${place.name}"  | planet ${place.planet}, x ${place.x}, z ${place.z}`;
}

/** The categories a set of maps holds, with how many places each has, by name. */
export function categoriesOf(maps: readonly PlanetMap[]): Array<{ id: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const map of maps) for (const place of map.places) counts.set(place.category, (counts.get(place.category) ?? 0) + 1);
  return [...counts.entries()].map(([id, count]) => ({ id, label: categoryLabel(id), count })).sort((a, b) => a.label.localeCompare(b.label));
}
