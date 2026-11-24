import { estimateMinutes, haversineM, suggestedMode, type TravelMode } from './geo';
import type { LatLng } from './types';

/** Real distance and time along the roads (or footpaths) from one point to another. */
export interface RoadRoute {
  distanceM: number;
  minutes: number;
}

// The routing servers' times assume empty roads; city traffic and parking add to that. Long trips
// are mostly highway and motorway, where traffic adds much less.
const CITY_TRAFFIC = 1.4;
const HIGHWAY_TRAFFIC = 1.1;
const CITY_KM = 20;
const HIGHWAY_KM = 100;

/** How much slower than empty roads a trip of this length is: 1.4x in town, easing to 1.1x for 100 km+. */
export function trafficFactor(distanceM: number): number {
  const km = distanceM / 1000;
  const t = Math.min(1, Math.max(0, (km - CITY_KM) / (HIGHWAY_KM - CITY_KM)));
  return CITY_TRAFFIC - (CITY_TRAFFIC - HIGHWAY_TRAFFIC) * t;
}
const PARKING_MIN = 2;
const WALK_KMH = 4.5;
/** A start or end point this far from any road means the route says little about the real trip. */
const MAX_SNAP_M = 1500;

const coord = (p: LatLng) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`;

/** OSRM route request (the free OpenStreetMap routing servers all speak this format). */
export function osrmUrl(base: string, from: LatLng, to: LatLng): string {
  return `${base}/route/v1/driving/${coord(from)};${coord(to)}?overview=false&alternatives=false&steps=false&generate_hints=false`;
}

/** The route from an OSRM answer, or null when the answer is unusable. */
export function parseOsrm(json: unknown, mode: TravelMode): RoadRoute | null {
  const j = json as {
    code?: string;
    routes?: { distance?: number; duration?: number }[];
    waypoints?: { distance?: number }[];
  } | null;
  if (!j || j.code !== 'Ok') return null;
  const r = j.routes?.[0];
  if (!r || typeof r.distance !== 'number' || typeof r.duration !== 'number') return null;
  if (!Number.isFinite(r.distance) || !Number.isFinite(r.duration) || r.distance < 0 || r.duration < 0) return null;
  if ((j.waypoints ?? []).some((w) => typeof w.distance === 'number' && w.distance > MAX_SNAP_M)) return null;
  return toRoute(r.distance, r.duration, mode);
}

/** Minutes for a trip the server measured: walking speed on foot; traffic and parking added by car. */
function toRoute(distanceM: number, durationS: number, mode: TravelMode): RoadRoute {
  const minutes = mode === 'walk' ? (distanceM / 1000 / WALK_KMH) * 60 : (durationS / 60) * trafficFactor(distanceM) + PARKING_MIN;
  return { distanceM, minutes: Math.max(1, Math.round(minutes)) };
}

/** One OSRM "table" request measures from one point to many places at once (for lists). */
export function osrmTableUrl(base: string, from: LatLng, to: readonly LatLng[]): string {
  return `${base}/table/v1/driving/${[from, ...to].map(coord).join(';')}?sources=0&annotations=distance,duration&generate_hints=false`;
}

/**
 * Routes from an OSRM table answer, one per destination (null where that place has no usable route),
 * or null when the whole answer is unusable.
 */
export function parseOsrmTable(json: unknown, mode: TravelMode, count: number): (RoadRoute | null)[] | null {
  const j = json as {
    code?: string;
    distances?: (number | null)[][];
    durations?: (number | null)[][];
    sources?: { distance?: number }[];
    destinations?: { distance?: number }[];
  } | null;
  if (!j || j.code !== 'Ok') return null;
  const dist = j.distances?.[0];
  const dur = j.durations?.[0];
  if (!Array.isArray(dist) || !Array.isArray(dur) || dist.length !== count + 1 || dur.length !== count + 1) return null;
  const snap = (w: { distance?: number } | undefined) => typeof w?.distance === 'number' && w.distance > MAX_SNAP_M;
  if (snap(j.sources?.[0])) return null;
  const out: (RoadRoute | null)[] = [];
  for (let i = 1; i <= count; i++) {
    const d = dist[i];
    const t = dur[i];
    const ok = typeof d === 'number' && typeof t === 'number' && Number.isFinite(d) && Number.isFinite(t) && d >= 0 && t >= 0 && !snap(j.destinations?.[i]);
    out.push(ok ? toRoute(d, t, mode) : null);
  }
  return out;
}

/** One car route through several points in order (the day planner's whole day in one request). */
export function osrmTripUrl(base: string, points: readonly LatLng[]): string {
  return `${base}/route/v1/driving/${points.map(coord).join(';')}?overview=false&alternatives=false&steps=false&generate_hints=false`;
}

/**
 * Each leg of a multi-stop car route as road km and driving minutes (traffic included), or null for a
 * leg the server couldn't place sensibly. Null when the whole answer is unusable.
 */
export function parseOsrmLegs(json: unknown, points: readonly LatLng[]): ({ km: number; minutes: number } | null)[] | null {
  const j = json as { code?: string; routes?: { legs?: { distance?: number; duration?: number }[] }[]; waypoints?: { distance?: number }[] } | null;
  const legs = j?.code === 'Ok' ? j.routes?.[0]?.legs : undefined;
  if (!Array.isArray(legs) || legs.length !== points.length - 1) return null;
  const farFromRoad = (i: number) => {
    const w = j?.waypoints?.[i]?.distance;
    return typeof w === 'number' && w > MAX_SNAP_M;
  };
  return legs.map((l, i) => {
    const d = l?.distance;
    const t = l?.duration;
    if (typeof d !== 'number' || typeof t !== 'number' || !Number.isFinite(d) || !Number.isFinite(t) || d < 0 || t < 0) return null;
    if (farFromRoad(i) || farFromRoad(i + 1) || d < haversineM(points[i], points[i + 1]) * 0.9) return null;
    const r = toRoute(d, t, 'drive');
    return { km: Math.round(d / 100) / 10, minutes: r.minutes };
  });
}

/**
 * What to show for the trip to a place. "road" is the real distance along the roads (what Google Maps
 * shows); "loading" while it is being measured; "straight" only when no routing server could answer.
 */
export interface RoadInfo {
  kind: 'loading' | 'road' | 'straight';
  distanceM: number;
  minutes: number;
  mode: TravelMode;
}

/** Walk for short trips, drive for longer ones, decided from the straight-line distance. */
export function tripMode(from: LatLng, to: LatLng): TravelMode {
  return suggestedMode(haversineM(from, to));
}

export function roadInfo(from: LatLng, to: LatLng, route: RoadRoute | null | undefined): RoadInfo {
  const mode = tripMode(from, to);
  if (route) return { kind: 'road', distanceM: route.distanceM, minutes: route.minutes, mode };
  const straight = haversineM(from, to);
  return { kind: route === null ? 'straight' : 'loading', distanceM: straight, minutes: estimateMinutes(straight, mode), mode };
}

/**
 * Roads are never shorter than the straight line. A route much shorter than it means the server
 * matched the wrong points, so the app keeps its own estimate instead.
 */
export function plausibleRoute(route: RoadRoute, straightM: number): boolean {
  return route.distanceM >= straightM * 0.9;
}

/** Cache key: points rounded to about 10 m, so small GPS jitter reuses the same answer. */
export function routeKey(from: LatLng, to: LatLng, mode: TravelMode): string {
  return `${mode}:${from.lat.toFixed(4)},${from.lng.toFixed(4)}>${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
}
