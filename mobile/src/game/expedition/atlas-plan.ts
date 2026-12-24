import { guidedDeparture, routeById, availableMapJourneys, destination, type PlaceId, type RouteId, type WorldProgress, type RecordsHouseAtlasStatus } from './profile';

export type AtlasLeg = {
  routeId: RouteId; from: PlaceId; to: PlaceId;
  km: number; days: number; prototypeReturn: boolean;
};
export type AtlasPlan = {
  legs: AtlasLeg[]; km: number; days: number;
};
type Candidate = AtlasPlan & { world: WorldProgress };

/** A session-only navigation preference, never an authorization or save field. */
export type AtlasTravelIntent = { target: PlaceId; outwardRiver: boolean };
export function remainingAtlasIntent(intent: AtlasTravelIntent | null, at: PlaceId, status: RecordsHouseAtlasStatus): AtlasTravelIntent | null {
  if (!intent) return null;
  if (intent.outwardRiver) return status==='needs-river'||status==='journey-active'?intent:null;
  return intent.target===at?null:intent;
}

// Planning only: this never creates a journey, updates a save, grants gate
// access, or authorizes a departure. Reevaluate actual eligibility at each stop.
export function planAtlasJourney(world: WorldProgress, target: PlaceId, riverSupported: boolean, guidedSupported = false): AtlasPlan | null {
  return searchAtlas(world,target,riverSupported,false,guidedSupported);
}

// Records House planning must actually end in the outward river arrival,
// rather than the shorter road to the same regional anchor. The itinerary
// is hypothetical; only a real saved voyage can authorize the visit.
export function planAtlasRiverArrival(world: WorldProgress, riverSupported: boolean, guidedSupported = false): AtlasPlan | null {
  return riverSupported?searchAtlas(world,'millmere',riverSupported,true,guidedSupported):null;
}

function searchAtlas(world: WorldProgress, target: PlaceId, riverSupported: boolean, requireRiverArrival: boolean, guidedSupported: boolean): AtlasPlan | null {
  if (world.journey) return null;
  const queue: Candidate[] = [{ world, legs: [], km: 0, days: 0 }];
  const settled = new Set<string>();
  while (queue.length) {
    queue.sort((a,b) => a.days-b.days || a.km-b.km || a.legs.length-b.legs.length);
    const current = queue.shift()!;
    const w = current.world;
    // Do not collapse a visit before earning a departure into one after it.
    const key = [w.at, w.completed.includes('WAY-02'), w.visited.includes('reedbank'),guidedSupported&&guidedDeparture(w)].join(':');
    // Test the goal before deduplication: a faster road arrival at Millmere
    // must not suppress a later, qualifying outward river arrival.
    const last = current.legs[current.legs.length-1];
    if (w.at === target && (!requireRiverArrival || (last?.routeId==='WAY-03' && last.from==='reedbank' && last.to==='millmere')))
      return { legs: current.legs, km: current.km, days: current.days };
    if (settled.has(key)) continue;
    settled.add(key);
    const guide = guidedSupported && guidedDeparture(w) ? routeById('WAY-07') : undefined;
    const available = availableMapJourneys(w,riverSupported);
    for (const route of guide ? [...available,guide] : available) {
      const to = destination(w.at,route);
      if (!to) continue;
      const leg: AtlasLeg = { routeId: route.id, from: w.at, to, km: route.km, days: route.days, prototypeReturn: w.at===route.to };
      const next = { ...w, at: to, gameDays: w.gameDays + leg.days, visited: [...new Set([...w.visited,to])], completed: [...new Set([...w.completed,route.id])] };
      queue.push({ world: next, legs: [...current.legs,leg], km: current.km+leg.km, days: current.days+leg.days });
    }
  }
  return null;
}
