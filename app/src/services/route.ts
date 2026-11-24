import { haversineM, type TravelMode } from '@/lib/geo';
import { fetchJson, hedged } from '@/lib/http';
import { osrmTableUrl, osrmTripUrl, osrmUrl, parseOsrm, parseOsrmLegs, parseOsrmTable, plausibleRoute, routeKey, tripMode, type RoadRoute } from '@/lib/route';
import type { LatLng } from '@/lib/types';

// Free OpenStreetMap routing servers (no key). A later server is only asked if the one before is slow
// or fails. Walking has one footpath server; when it is busy ("bandwidth limit exceeded") the car
// servers measure along the streets instead, and the time is still worked out at walking speed.
const SERVERS: Record<TravelMode, string[]> = {
  drive: ['https://routing.openstreetmap.de/routed-car', 'https://router.project-osrm.org'],
  walk: ['https://routing.openstreetmap.de/routed-foot', 'https://router.project-osrm.org', 'https://routing.openstreetmap.de/routed-car'],
};
const HEDGE_MS = 2500;
const TIMEOUT_MS = 8000;
/** A 50-place table can take the busy free server 9 s or more. */
const TABLE_TIMEOUT_MS = 14000;
/** The free servers refuse a request sent while another is running (HTTP 429): wait, then try once more. */
const RETRY_AFTER_MS = 1200;
const CACHE_MAX = 600;
/** Places per table request; public servers limit how many points one request may have. */
const TABLE_CHUNK = 50;

export interface RouteDeps {
  fetchJsonImpl?: typeof fetchJson;
  /** Pause before the one retry (tests set 0). */
  retryAfterMs?: number;
}

export interface Destination extends LatLng {
  id: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createRouteService({ fetchJsonImpl = fetchJson, retryAfterMs = RETRY_AFTER_MS }: RouteDeps = {}) {
  const cache = new Map<string, RoadRoute>();
  // One request at a time: the free routing servers answer requests in a row, but refuse ones sent
  // in parallel. A request whose screen has moved on is dropped from the line without being sent.
  let line: Promise<unknown> = Promise.resolve();
  function inLine<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const run = line.then(() => {
      if (signal?.aborted) throw new Error('Aborted');
      return task();
    });
    line = run.catch(() => {});
    return run;
  }
  /** Sends `task` in line; if it fails (often "too many requests"), waits and tries once more. */
  async function withRetry<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    try {
      return await inLine(task, signal);
    } catch (e) {
      if (signal?.aborted) throw e;
      await sleep(retryAfterMs);
      return inLine(task, signal);
    }
  }
  const remember = (key: string, route: RoadRoute) => {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(key, route);
  };
  /** A route measured earlier, without asking any server. */
  function peek(from: LatLng, to: LatLng): RoadRoute | undefined {
    return cache.get(routeKey(from, to, tripMode(from, to)));
  }
  /** Road distance and time, or null when no server answers usefully (the app then shows its estimate). */
  async function roadRoute(from: LatLng, to: LatLng, mode: TravelMode, signal?: AbortSignal): Promise<RoadRoute | null> {
    const key = routeKey(from, to, mode);
    const hit = cache.get(key);
    if (hit) return hit;
    const straightM = haversineM(from, to);
    try {
      const route = await withRetry(
        () =>
          hedged(
            SERVERS[mode].map((base) => async (s: AbortSignal) => {
              const r = parseOsrm(await fetchJsonImpl(osrmUrl(base, from, to), { timeoutMs: TIMEOUT_MS, retries: 0, signal: s }), mode);
              if (!r || !plausibleRoute(r, straightM)) throw new Error('No usable route');
              return r;
            }),
            HEDGE_MS,
            signal
          ),
        signal
      );
      remember(key, route);
      return route;
    } catch {
      return null; // Failures are not cached: the next look tries again.
    }
  }

  async function table(from: LatLng, to: Destination[], mode: TravelMode, signal?: AbortSignal): Promise<(RoadRoute | null)[]> {
    try {
      return await withRetry(
        () =>
          hedged(
            SERVERS[mode].map((base) => async (s: AbortSignal) => {
              const r = parseOsrmTable(await fetchJsonImpl(osrmTableUrl(base, from, to), { timeoutMs: TABLE_TIMEOUT_MS, retries: 0, signal: s }), mode, to.length);
              if (!r) throw new Error('No usable table');
              return r;
            }),
            HEDGE_MS,
            signal
          ),
        signal
      );
    } catch {
      return to.map(() => null);
    }
  }

  /**
   * Road distance and time to many places at once (for lists), keyed by place id: walking routes for
   * nearby places, car routes for the rest. Null for a place no server could measure. Places are
   * measured in the order given, 50 at a time, and `onProgress` gets the figures so far after each
   * batch, so the top of a list fills in first.
   */
  async function roadRoutes(
    from: LatLng,
    places: readonly Destination[],
    signal?: AbortSignal,
    onProgress?: (soFar: Map<string, RoadRoute | null>) => void
  ): Promise<Map<string, RoadRoute | null>> {
    const out = new Map<string, RoadRoute | null>();
    const todo: Record<TravelMode, Destination[]> = { walk: [], drive: [] };
    for (const p of places) {
      const mode = tripMode(from, p);
      const hit = cache.get(routeKey(from, p, mode));
      if (hit) out.set(p.id, hit);
      else if (!todo[mode].some((q) => q.id === p.id)) todo[mode].push(p);
    }
    // Nearby (walking) places first: they are at the top of a list sorted by distance.
    for (const mode of ['walk', 'drive'] as const) {
      const list = todo[mode];
      if (list.length === 1) {
        out.set(list[0].id, await roadRoute(from, list[0], mode, signal));
        onProgress?.(new Map(out));
        continue;
      }
      for (let i = 0; i < list.length; i += TABLE_CHUNK) {
        if (signal?.aborted) return out;
        const chunk = list.slice(i, i + TABLE_CHUNK);
        const found = await table(from, chunk, mode, signal);
        chunk.forEach((p, j) => {
          const r = found[j];
          const usable = r && plausibleRoute(r, haversineM(from, p)) ? r : null;
          if (usable) remember(routeKey(from, p, mode), usable);
          out.set(p.id, usable);
        });
        onProgress?.(new Map(out));
      }
    }
    return out;
  }

  /**
   * Every leg of a day out (start → stops → back to start) measured along the roads by car, in one
   * request. Null when no server answers; the planner then keeps its estimates.
   */
  async function tripLegs(points: readonly LatLng[], signal?: AbortSignal): Promise<({ km: number; minutes: number } | null)[] | null> {
    if (points.length < 2) return [];
    try {
      return await withRetry(
        () =>
          hedged(
            SERVERS.drive.map((base) => async (s: AbortSignal) => {
              const legs = parseOsrmLegs(await fetchJsonImpl(osrmTripUrl(base, points), { timeoutMs: TABLE_TIMEOUT_MS, retries: 0, signal: s }), points);
              if (!legs) throw new Error('No usable route');
              return legs;
            }),
            HEDGE_MS,
            signal
          ),
        signal
      );
    } catch {
      return null;
    }
  }

  return { roadRoute, roadRoutes, peek, tripLegs };
}

export const routes = createRouteService();
