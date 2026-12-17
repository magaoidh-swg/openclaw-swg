/**
 * The arcs as the roadmap reads them (packages/core/roadmap.ts), from the store: the data API's
 * Roadmap page and the agents' `arc action=roadmap`, `situation` and `canon` read the same rows the
 * same way. Patterns are left out: they are never started.
 */
import { outcomesOf, phasesOf } from "./arc.js";
import { patternOf } from "./pattern.js";
import type { RoadmapArc } from "./roadmap.js";
import { scheduleOf } from "./schedule.js";
import type { Store } from "./store.js";

const REGION_PLANET = /^gcw_region_([a-z0-9]+?)_\d+$/;

export async function roadmapArcs(store: Store): Promise<RoadmapArc[]> {
  const runs = await store.listArcRuns();
  const places = await store.listArcSchedules();
  const contents = (await store.listContent({ kind: "arc" })).filter((c) => !patternOf(c));
  return contents.map((c) => {
    const phases = phasesOf(c);
    const run = runs.find((r) => r.arc === c.id);
    const place = places.find((p) => p.arc === c.id);
    const planets = [...new Set(phases.flatMap((p) => (p.world ?? []).map((w) => w.planet ?? REGION_PLANET.exec(w.region ?? "")?.[1]).filter((x): x is string => !!x)))];
    return {
      id: c.id,
      title: c.title,
      summary: c.summary,
      state: c.state,
      schedule: scheduleOf(c),
      phases,
      planets,
      outcomes: Object.fromEntries(outcomesOf(c).map((o) => [o.id, o.label])),
      ...(run ? { run: { state: run.state, started: run.started, ...(run.ended ? { ended: run.ended } : {}), phase: run.phase, phaseStarted: run.phaseStarted, ...(run.outcome ? { outcome: run.outcome } : {}), ...(run.endCause ? { endCause: run.endCause } : {}) } } : {}),
      ...(place ? { place: { state: place.state, status: place.status } } : {}),
    };
  });
}
