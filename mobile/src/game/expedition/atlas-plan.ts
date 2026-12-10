import { availableMapJourneys, destination, type PlaceId, type RouteId, type WorldProgress } from './profile';

export type AtlasLeg = {
  routeId: RouteId; from: PlaceId; to: PlaceId;
  km: number; days: number; prototypeReturn: boolean;
};
export type AtlasPlan = {
  legs: AtlasLeg[]; km: number; days: number;
};
type Candidate = AtlasPlan & { world: WorldProgress };

// Planning only: this never creates a journey, updates a save, grants gate
// access, or authorizes a departure. Reevaluate actual eligibility at each stop.
export function planAtlasJourney(world: WorldProgress, target: PlaceId, riverSupported: boolean): AtlasPlan | null {
  if (world.journey) return null;
  const queue: Candidate[] = [{ world, legs: [], km: 0, days: 0 }];
  const settled = new Set<string>();
  while (queue.length) {
    queue.sort((a,b) => a.days-b.days || a.km-b.km || a.legs.length-b.legs.length);
    const current = queue.shift()!;
    const w = current.world;
    // Only these two facts affect the current outward river gate.
    const key = [w.at, w.completed.includes('WAY-02'), w.visited.includes('reedbank')].join(':');
    if (settled.has(key)) continue;
    settled.add(key);
    if (w.at === target) return { legs: current.legs, km: current.km, days: current.days };
    for (const route of availableMapJourneys(w,riverSupported)) {
      const to = destination(w.at,route);
      if (!to) continue;
      const leg: AtlasLeg = { routeId: route.id, from: w.at, to, km: route.km, days: route.days, prototypeReturn: w.at===route.to };
      const next = { ...w, at: to, visited: [...new Set([...w.visited,to])], completed: [...new Set([...w.completed,route.id])] };
      queue.push({ world: next, legs: [...current.legs,leg], km: current.km+leg.km, days: current.days+leg.days });
    }
  }
  return null;
}
